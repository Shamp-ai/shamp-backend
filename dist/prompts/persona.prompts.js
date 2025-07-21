"use strict";
// Persona extraction prompt for LLM
Object.defineProperty(exports, "__esModule", { value: true });
exports.extractPersonasPrompt = void 0;
const extractPersonasPrompt = (documentText) => `
You are an expert UX researcher and product strategist. Your job is to extract all user personas from the following document. The document may be a PDF, DOCX, or CSV export, and may contain multiple personas with varying field order and formatting.

# Instructions:
- Carefully read the entire document below.
- For each persona you find, extract the following fields:
  - name (string)
  - description (string)
  - goals (string[])
  - frustrations (string[])
  - traits (object or string[])
  - background (string)
  - preferredDevices (string[]; values: Desktop, Tablet, Mobile)
  - gender (string; values: Male, Female, Prefer not say)
- If a field is missing, use null or an empty array as appropriate.
- **If a required field (name or description) is missing, infer or generate a plausible value based on the available context for that persona.**
- Return ONLY a valid JSON array of persona objects, no extra text or explanation.

# Document:
${documentText}

# Output Format:
[
  {
    "name": string,
    "description": string,
    "goals": string[],
    "frustrations": string[],
    "traits": object | string[],
    "background": string,
    "preferredDevices": string[],
    "gender": string
  }
  // ...repeat for each persona
]
`;
exports.extractPersonasPrompt = extractPersonasPrompt;
