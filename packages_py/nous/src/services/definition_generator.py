#!/usr/bin/env python3

"""
Definition Generation Service for NOUS
Generates semantic definitions for new concepts based on supertype hierarchy
"""

import os
import re
import logging
from typing import Dict, Any, List, Optional
import openai

from ..tools import ToolContext, build_registry
from ..transport import PortalRestClient

logger = logging.getLogger(__name__)

# How a stored discriminator clause may begin (library partial definitions).
_CLAUSE_STARTS = ("that ", "of which ", "intended ")


def to_clause(text: str) -> str:
    """
    The discriminator clause of a generated definition, as the Modelling forms
    store it in partial_definition (#1110): "that is intended for ...",
    "of which its colour is red". The form writes the full definition itself
    ("is a <supertype> " + the clause).

    The model tends to echo its whole prompt line ("red car : is a
    specialization of : vehicle :: is a vehicle that is painted red"), and
    sometimes names a different supertype there, so everything up to the
    clause is dropped.
    """
    clause = text.strip().strip('"').strip()
    if "::" in clause:
        clause = clause.split("::")[-1].strip()
    lowered = clause.lower()
    if re.match(r"^(is\s+an?|an?)\s", lowered):
        for marker in (" that ", " of which ", " which ", " intended "):
            i = lowered.find(marker)
            if i != -1:
                clause = clause[i + 1 :]
                break
    if clause.lower().startswith("which "):
        clause = "that " + clause[len("which ") :]
    if clause and not clause.lower().startswith(_CLAUSE_STARTS):
        clause = "that " + clause
    return clause.strip()


def supertype_name_of(hierarchy: Dict[str, Any], supertype_uid: str) -> str:
    """The picked supertype's own name: the fact that specializes it, found by
    UID, not by position in the hierarchy."""
    facts = (hierarchy or {}).get("facts") or []
    for fact in facts:
        if fact.get("lh_object_uid") == supertype_uid:
            return fact.get("lh_object_name") or "anything"
    return facts[0].get("lh_object_name", "anything") if facts else "anything"


def with_new_supertype(
    context: str, new_supertype: Dict[str, Any], under: str
) -> str:
    """The hierarchy context plus a supertype the form is still defining
    (#1111), e.g. a new aspect kind whose values want definitions. It isn't
    in the DB yet, so its line is added here, above the hierarchy of the
    supertype it sits under."""
    definition = (new_supertype.get("definition") or "").strip()
    line = (
        f"{new_supertype['name']} : is a specialization of : {under} :: "
        f"{definition or 'no definition available'}"
    )
    if not context or context == "No hierarchy context available.":
        return line
    return f"{line}\n{context}"


class DefinitionGenerator:
    """Service for generating semantic definitions"""

    def __init__(self, rest: PortalRestClient = None):
        # Initialize OpenAI client
        api_key = os.getenv('OPENAI_API_KEY')
        if not api_key:
            logger.warning("OPENAI_API_KEY not found in environment variables")
            self.openai_client = None
        else:
            self.openai_client = openai.AsyncOpenAI(api_key=api_key)

        # Reads go through Portal on the caller's credential (#988, ADR-026)
        # rather than straight at an unauthenticated Archivist.
        self.rest = rest or PortalRestClient()
        self.tools = build_registry()

    async def generate_definition(
        self,
        supertype_uid: str,
        new_kind_name: str,
        jwt: str = None,
        new_supertype: Optional[Dict[str, Any]] = None,
    ) -> str:
        """
        Generate a definition for a new concept based on its supertype hierarchy.

        Args:
            supertype_uid: UID of the supertype concept
            new_kind_name: Name of the new concept to define
            jwt: the requesting user's credential; the hierarchy read is
                collection-scoped like every other read
            new_supertype: a supertype the form is still defining (#1111),
                ``{"name", "definition"}``: it sits directly under
                ``supertype_uid``, and the new concept is defined under it

        Returns:
            The discriminator clause ("that ..."), or "" when there is no
            suggestion: the form then says so instead of inserting boilerplate
        """
        if not self.openai_client:
            logger.warning("OpenAI client not available, no definition suggested")
            return ""

        try:
            # Get specialization hierarchy through Portal, as the caller
            hierarchy = await self._get_specialization_hierarchy(supertype_uid, jwt)

            # Build context string from hierarchy
            hierarchy_context = self._build_hierarchy_context(hierarchy)
            
            supertype_name = supertype_name_of(hierarchy, supertype_uid)
            if new_supertype and (new_supertype.get("name") or "").strip():
                hierarchy_context = with_new_supertype(
                    hierarchy_context, new_supertype, supertype_name
                )
                supertype_name = new_supertype["name"].strip()
            definition = await self._generate_with_openai(
                hierarchy_context, new_kind_name, supertype_name
            )

            logger.info(f"Successfully generated definition for {new_kind_name}")
            return to_clause(definition)

        except Exception as e:
            logger.error(f"Error generating definition: {e}")
            return ""

    async def _get_specialization_hierarchy(
        self, supertype_uid: str, jwt: str = None
    ) -> Dict[str, Any]:
        """Get the supertype's specialization hierarchy, through Portal."""
        try:
            logger.info(f"Fetching specialization hierarchy for UID: {supertype_uid}")

            ctx = ToolContext(rest=self.rest, jwt=jwt)
            hierarchy_response = await self.tools.invoke(
                "get_specialization_hierarchy", ctx, {"uid": supertype_uid}
            )

            if not hierarchy_response or not hierarchy_response.get("facts"):
                logger.warning("No hierarchy facts returned for UID %s", supertype_uid)
                return {"facts": []}

            logger.info(f"Retrieved {len(hierarchy_response['facts'])} hierarchy facts")
            return hierarchy_response

        except Exception as e:
            # Deliberately NOT falling back to invented hierarchy facts. The
            # previous fallback fed the model a fictional taxonomy, so a failed
            # read produced a confident definition grounded in nothing — the
            # same "broken reads look like success" failure this work exists to
            # remove. An empty hierarchy degrades to the honest fallback
            # definition instead.
            logger.error(f"Error fetching hierarchy through Portal: {e}")
            return {"facts": []}

    def _build_hierarchy_context(self, hierarchy: Dict[str, Any]) -> str:
        """Build context string from hierarchy facts"""
        if not hierarchy or not hierarchy.get("facts"):
            return "No hierarchy context available."
        
        context_lines = []
        for fact in hierarchy["facts"]:
            lh_name = fact.get("lh_object_name", "unknown")
            rh_name = fact.get("rh_object_name", "unknown")
            
            # Handle partial_definition which may be None/null
            definition = fact.get("partial_definition")
            if not definition:
                definition = "no definition available"
            
            context_lines.append(f"{lh_name} : is a specialization of : {rh_name} :: {definition}")
        
        return "\n".join(context_lines)

    async def _generate_with_openai(
        self, hierarchy_context: str, new_kind_name: str, supertype_name: str
    ) -> str:
        """Generate the discriminator clause using OpenAI GPT"""
        system_prompt = f"""
You are an expert in ontology and concept hierarchies. You've been given a hierarchical structure of concepts, each defined in the format:

[Specific Concept] : is a specialization of : [General Concept] :: [Definition]

Your task is to define a new concept that follows this pattern. The definition should:
1. Be consistent with the existing hierarchy
2. Add specific characteristics that distinguish it from its parent concept
3. Be concise but informative
4. Use similar language and style as the existing definitions

Here's the hierarchy for context:

{hierarchy_context}

Reply with ONLY the clause that completes "is a {supertype_name} ...": a sentence fragment starting with "that", e.g. "that is intended for ...". Do not repeat the concept names or the words "is a {supertype_name}".
"""

        user_prompt = f"{new_kind_name} : is a specialization of : {supertype_name} :: is a {supertype_name} that"

        logger.debug(
            "Generating definition for %s with supertype %s", new_kind_name, supertype_name
        )

        try:
            response = await self.openai_client.chat.completions.create(
                model="gpt-4o-mini",
                messages=[
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_prompt}
                ],
                temperature=0.7,
                max_tokens=200
            )
            
            return response.choices[0].message.content.strip()
            
        except Exception as e:
            logger.error(f"OpenAI API error: {e}")
            raise

# Global instance
definition_generator = DefinitionGenerator()
