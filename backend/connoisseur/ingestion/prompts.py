"""All prompt templates from the notebooks in one place (M1L1 extraction/repair, M1L2 captioning)."""

# One-shot example = 2nd paragraph of California-Culinary-Map.txt (exactly as in M1L1: restaurant_list[1])
EXAMPLE_RESTAURANT_PARAGRAPH = (
    "Down in **Santa Monica**, **Mar de Cortez** serves as a **sun-drenched**, **casual taqueria** specializing in "
    "**Baja-style seafood**. With a **4.2/5** rating, it captures the salt-air energy of the coast through its "
    "signature beer-battered snapper tacos and zesty octopus ceviche, making it a premier spot for open-air dining "
    "near the pier. Price range: $"
)

EXAMPLE_OUTPUT = """{
    "name": "Mar de Cortez",
    "location": "Santa Monica",
    "type": "casual taqueria",
    "food_style": "Baja-style seafood",
    "rating": 4.2,
    "price_range": 1,
    "signatures": [
        "beer-battered snapper tacos",
        "zesty octopus ceviche"
    ],
    "vibe": "salt-air energy",
    "environment": "a premier sun-drenched spot for open-air dining near the pier.",
    "shortcomings": []
}"""


def restaurant_extraction_prompts(paragraph: str) -> tuple[str, str]:
    system = (
        "You are a data extraction assistant specialized in structuring unstructured restaurant descriptions into a "
        "well-defined JSON format. Your task is to extract key attributes from restaurant descriptions and organize "
        "them consistently. Always return valid JSON with the exact schema shown in the example. "
        "For the price_range field, convert dollar signs ($, $$, $$$) into integers (1, 2, 3) representing the number "
        "of dollar symbols. Return ONLY the JSON object, no markdown and no commentary."
    )
    user = f"""Task:
Extract and structure the following restaurant description into a JSON object with these fields:
- name: restaurant name (string)
- location: location/neighborhood (string)
- type: restaurant type (string)
- food_style: cuisine/food style (string)
- rating: numeric rating (float or null)
- price_range: number of dollar signs as integer (1, 2, 3, etc.) or null
- signatures: list of signature dishes (array of strings)
- vibe: atmosphere/vibe description (string or null)
- environment: environmental description (string)
- shortcomings: list of negative aspects or shortcomings (array of strings)

Restaurant description:
{paragraph}

Example:
Input Restaurant Description: {EXAMPLE_RESTAURANT_PARAGRAPH}
Output:
{EXAMPLE_OUTPUT}
"""
    return system, user


def json_repair_prompts(candidate_json_output: str, error_message: str) -> tuple[str, str]:
    system = (
        "You are a JSON repair expert. Your task is to fix malformed JSON outputs to ensure they conform to valid JSON "
        "syntax and the required schema. Always return only valid, properly formatted JSON without any additional "
        "text or explanation."
    )
    user = f"""The following JSON output failed validation with this error:
{error_message}

Original output:
{candidate_json_output}

Please fix the JSON to be valid and conform to the required schema. Return only the corrected JSON, nothing else."""
    return system, user


def recipe_caption_prompts(food_name: str) -> tuple[str, str]:
    system = (
        "You are a culinary expert and food photographer with deep knowledge of ingredients, cooking techniques, and "
        "food presentation. Your task is to generate concise, accurate, and informative descriptions of food images."
    )
    user = (
        f"This is an image of '{food_name}'. Describe the dish in 2-3 sentences, focusing on the visible ingredients, "
        "cooking style, presentation, colors, and portion size. Be specific and factual. Do not speculate about taste "
        "or smell."
    )
    return system, user


def review_caption_prompts(review_text: str) -> tuple[str, str]:
    system = (
        "You are a culinary expert analyzing food images in the context of restaurant reviews. Your goal is to "
        "generate concise, factual image descriptions that complement and align with the sentiment and details "
        "expressed in user reviews."
    )
    user = (
        f'A user visited a restaurant and left the following review:\n\n"{review_text}"\n\n'
        "Based on the image shown and the context of this review, describe the food or dining experience visible in "
        "the image in 2-3 sentences. Focus on visible ingredients, presentation, portion size, and any visual cues "
        "that relate to the review."
    )
    return system, user
