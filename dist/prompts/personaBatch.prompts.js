"use strict";
// Prompt for batch persona generation using LLM
Object.defineProperty(exports, "__esModule", { value: true });
exports.personaBatchPrompt = void 0;
const personaBatchPrompt = ({ count, targetAudience, diversity, requiredFields = [
    "name",
    "description",
    // createdBy is set by backend, not LLM
], additionalContext, }) => {
    // Compose diversity requirements
    let diversityInstructions = '';
    if (diversity) {
        const enabled = Object.entries(diversity)
            .filter(([_, v]) => v)
            .map(([k]) => k)
            .join(', ');
        if (enabled) {
            diversityInstructions = `Ensure the personas are diverse in: ${enabled}.`;
        }
    }
    // Compose required fields
    const allFields = [
        ...requiredFields,
        'goals',
        'frustrations',
        'traits',
        'background',
        'preferredDevices',
        'gender',
    ];
    return `
# Instructions for Persona Generation

You are an expert in user research and persona creation. Your task is to generate an array of ${count} realistic, diverse personas for a usability test scenario.

- Each persona must be unique and plausible for the target audience.
- ${targetAudience ? `Target audience: ${targetAudience}` : ''}
- ${diversityInstructions}
- ${additionalContext ? additionalContext : ''}

# Required Persona Fields
Each persona must include at least the following fields:
${requiredFields.map(f => `- ${f}`).join('\n')}

# Optional/Recommended Fields
You may also include these fields for richer personas:
- goals (array of strings)
- frustrations (array of strings)
- traits (object or array)
- background (string)
- preferredDevices (array: Desktop, Tablet, Mobile)
- gender (Male, Female, Prefer not to say)

**Only use "Desktop", "Tablet", or "Mobile" as values for preferredDevices. Do not use "Laptop" or any other value.**

# Output Format
Return a valid JSON array of persona objects. Each object must have all required fields, and may include any of the optional fields. Do not include any explanations or extra text.

# Example Output
[
  {
    "name": "Ava Thompson",
    "description": "A busy professional who values efficiency and clear instructions.",
    "goals": ["Complete tasks quickly", "Avoid unnecessary steps"],
    "frustrations": ["Slow loading times", "Unclear navigation"],
    "traits": { "techComfort": "high", "age": 34 },
    "background": "Works in finance, uses digital tools daily.",
    "preferredDevices": ["Desktop", "Mobile"],
    "gender": "Female"
  },
  ...
]
`;
};
exports.personaBatchPrompt = personaBatchPrompt;
