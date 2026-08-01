#!/usr/bin/env python3

"""
Definition Generation Service for NOUS
Generates semantic definitions for new concepts based on supertype hierarchy
"""

import os
import logging
from typing import Dict, Any, List, Optional
import openai

from ..tools import ToolContext, build_registry
from ..transport import PortalRestClient

logger = logging.getLogger(__name__)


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
        self, supertype_uid: int, new_kind_name: str, jwt: str = None
    ) -> str:
        """
        Generate a definition for a new concept based on its supertype hierarchy.

        Args:
            supertype_uid: UID of the supertype concept
            new_kind_name: Name of the new concept to define
            jwt: the requesting user's credential; the hierarchy read is
                collection-scoped like every other read

        Returns:
            Generated definition string
        """
        if not self.openai_client:
            logger.warning("OpenAI client not available, returning fallback definition")
            return f"A {new_kind_name} is a specialized type of concept that has specific characteristics and properties."

        try:
            # Get specialization hierarchy through Portal, as the caller
            hierarchy = await self._get_specialization_hierarchy(supertype_uid, jwt)

            # Build context string from hierarchy
            hierarchy_context = self._build_hierarchy_context(hierarchy)
            
            # Generate definition using OpenAI
            definition = await self._generate_with_openai(hierarchy_context, new_kind_name, hierarchy)
            
            logger.info(f"Successfully generated definition for {new_kind_name}")
            return definition.strip()
            
        except Exception as e:
            logger.error(f"Error generating definition: {e}")
            # Return a fallback definition
            return f"A {new_kind_name} is a specialized type that requires further definition."

    async def _get_specialization_hierarchy(
        self, supertype_uid: int, jwt: str = None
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

    async def _generate_with_openai(self, hierarchy_context: str, new_kind_name: str, hierarchy: Dict[str, Any]) -> str:
        """Generate definition using OpenAI GPT"""
        
        # Get the immediate supertype name from hierarchy
        print("GENERATE WITH OPEN AI !!!!!!!!!!!!!!!!!!!!!!!!!!!!!!")
        supertype_name = "anything"  # default fallback
        if hierarchy.get("facts") and len(hierarchy["facts"]) > 0:
            supertype_name = hierarchy["facts"][0].get("lh_object_name", "anything")
        
        system_prompt = f"""
You are an expert in ontology and concept hierarchies. You've been given a hierarchical structure of concepts, each defined in the format:

[Specific Concept] : is a specialization of : [General Concept] :: [Definition]

Your task is to generate a logical and consistent definition for a new concept that follows this pattern. The definition should:
1. Be consistent with the existing hierarchy
2. Add specific characteristics that distinguish it from its parent concept
3. Be concise but informative
4. Use similar language and style as the existing definitions
  - should be a sentance fragment
  - should start with something like 'that is"

Here's the hierarchy for context:

{hierarchy_context}

Now, complete the following new entry in the same style:

[New Concept] : is a specialization of : [Parent Concept] :: is a [ParentConcept] that [specific characteristics or properties of the new concept]

Complete the definition, starting after the double colon (::).
"""

        user_prompt = f"{new_kind_name} : is a specialization of : {supertype_name} :: is a {supertype_name} that"

        print('@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@')
        print(f"Generating definition for {new_kind_name} with supertype {supertype_name}")
        print(f"System prompt: {system_prompt}")
        print(f"User prompt: {user_prompt}")
        print('@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@')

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
