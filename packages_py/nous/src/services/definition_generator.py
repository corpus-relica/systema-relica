#!/usr/bin/env python3

"""
Definition Generation Service for NOUS
Generates semantic definitions for new concepts based on supertype hierarchy
"""

import os
import logging
from typing import Dict, Any, List, Optional
import openai
from ..clients.archivist import archivist_client

logger = logging.getLogger(__name__)


class DefinitionGenerator:
    """Service for generating semantic definitions"""

    def __init__(self):
        # Initialize OpenAI client
        api_key = os.getenv('OPENAI_API_KEY')
        if not api_key:
            logger.warning("OPENAI_API_KEY not found in environment variables")
            self.openai_client = None
        else:
            self.openai_client = openai.AsyncOpenAI(api_key=api_key)
        
        # Use the singleton Archivist client that gets connected in main.py
        self.archivist_client = archivist_client

    async def generate_definition(self, supertype_uid: int, new_kind_name: str) -> str:
        """
        Generate a definition for a new concept based on its supertype hierarchy.
        
        Args:
            supertype_uid: UID of the supertype concept
            new_kind_name: Name of the new concept to define
            
        Returns:
            Generated definition string
        """
        if not self.openai_client:
            logger.warning("OpenAI client not available, returning fallback definition")
            return f"A {new_kind_name} is a specialized type of concept that has specific characteristics and properties."

        try:
            print("!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!")
            # Get specialization hierarchy from Archivist
            hierarchy = await self._get_specialization_hierarchy(supertype_uid)
            print("!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!")
            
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

    async def _get_specialization_hierarchy(self, supertype_uid: int) -> Dict[str, Any]:
        """Get specialization hierarchy from Archivist"""
        try:
            logger.info(f"Fetching specialization hierarchy for UID: {supertype_uid}")
            
            # Call Archivist to get real hierarchy data
            hierarchy_response = await self.archivist_client.get_specialization_hierarchy(supertype_uid)
            
            if not hierarchy_response or not hierarchy_response.get("facts"):
                logger.warning("No hierarchy facts returned from Archivist")
                return {"facts": []}

            print("----------------------------------------------------------------")
            logger.info(f"Retrieved {len(hierarchy_response['facts'])} hierarchy facts")
            print("----------------------------------------------------------------")
            return hierarchy_response
            
        except Exception as e:
            logger.error(f"Error fetching hierarchy from Archivist: {e}")
            # Return fallback mock data if Archivist is unavailable
            logger.info("Using fallback mock hierarchy data")
            return {
                "facts": [
                    {
                        "lh_object_name": "physical object",
                        "rh_object_name": "thing", 
                        "partial_definition": "a thing that has physical presence and occupies space"
                    },
                    {
                        "lh_object_name": "concept",
                        "rh_object_name": "thing",
                        "partial_definition": "an abstract idea or mental construct"
                    }
                ]
            }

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
