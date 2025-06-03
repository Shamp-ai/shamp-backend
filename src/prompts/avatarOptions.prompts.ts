// Prompt for LLM to generate DiceBear avatar options based on persona details

export const avatarOptionsPrompt = (
  persona: {
    name: string;
    gender?: string;
    traits?: any;
    background?: string;
    description?: string;
    goals?: string[];
    frustrations?: string[];
    preferredDevices?: string[];
  },
  style: 'avataaars' | 'avataaars-neutral'
) => {
  const personaDetails = `
Name: ${persona.name}
Gender: ${persona.gender || 'N/A'}
Description: ${persona.description || ''}
Background: ${persona.background || ''}
Traits: ${JSON.stringify(persona.traits) || ''}
Goals: ${(persona.goals || []).join(', ')}
Frustrations: ${(persona.frustrations || []).join(', ')}
Preferred Devices: ${(persona.preferredDevices || []).join(', ')}
`;

  if (style === 'avataaars') {
    return `
Given the following persona details, generate the best DiceBear avatar options for the 'avataaars' style. Output a JSON object with keys: accessories, accessoriesProbability, clothing, eyebrows, eyes, facialHair, facialHairColor, facialHairProbability, hairColor, mouth, skinColor, top, topProbability. Only use valid values for each option as per the DiceBear avataaars documentation. If a field is not relevant, set it to null or omit it.

Persona Details:
${personaDetails}

# Output Format:
{
  "accessories": string | null,
  "accessoriesProbability": number | null,
  "clothing": string | null,
  "eyebrows": string | null,
  "eyes": string | null,
  "facialHair": string | null,
  "facialHairColor": string | null,
  "facialHairProbability": number | null,
  "hairColor": string | null,
  "mouth": string | null,
  "skinColor": string | null,
  "top": string | null,
  "topProbability": number | null
}
`;
  } else {
    return `
Given the following persona details, generate the best DiceBear avatar options for the 'avataaars-neutral' style. Output a JSON object with keys: eyebrows, eyes, mouth, nose, backgroundColor. Only use valid values for each option as per the DiceBear avataaars-neutral documentation. If a field is not relevant, set it to null or omit it.

Persona Details:
${personaDetails}

# Output Format:
{
  "eyebrows": string | null,
  "eyes": string | null,
  "mouth": string | null,
  "nose": string | null,
  "backgroundColor": string | null
}
`;
  }
}; 