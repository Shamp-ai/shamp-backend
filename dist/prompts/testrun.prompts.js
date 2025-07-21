"use strict";
// Prompts for test run agent tasks
Object.defineProperty(exports, "__esModule", { value: true });
exports.overrideSystemMessagePrompt = exports.personaTaskPrompt = void 0;
const personaTaskPrompt = (personaDesc, projectUrl, testDescription) => {
    // Detect if persona is a product/UX/QA/technical person
    const productKeywords = [
        'product manager', 'designer', 'ux', 'qa', 'developer', 'engineer', 'researcher', 'analyst', 'product owner', 'usability expert', 'ux researcher', 'ux writer', 'ui designer', 'ui/ux', 'ux/ui', 'quality assurance', 'tester', 'accessibility specialist'
    ];
    const isProductPerson = productKeywords.some(keyword => personaDesc.toLowerCase().includes(keyword));
    // Concise style guidance (kept short to preserve context window)
    const styleBlock = `
# Narration Style
- You ARE this persona. Speak as "I", never as "the user" or "as [persona name]".
- Share your thoughts, emotions, successes and struggles in real time.
- Vary your wording; avoid starting each step with the same phrase (e.g. **do not** start every line with "Successfully").
- Never mention "the test", "instructions", or that you're role-playing.
- ${isProductPerson ? "Using product/UX terms is fine." : "Do not use technical jargon (e.g. UI, modal, component)."}
`;
    /*
     * If the site requires authentication, the Browser-Use runtime will inject
     * credentials automatically. We give the agent permission to sign in when
     * prompted so it doesn't get stuck on a login screen.
     */
    const authLine = `If the site asks you to sign in, use the provided credentials and continue.`;
    return `
# Usability-test task for the persona

<context_persona>
${personaDesc}
</context_persona>

# Task
- Navigate to: ${projectUrl}
- ${testDescription && testDescription.trim() !== '' ? testDescription : 'Explore the product and complete the task.'}
- ${authLine}

${styleBlock}

# Important: Page Loading Patience
- If a page appears blank or is loading, wait patiently for content to appear (up to 30 seconds).
- Do NOT refresh the page immediately - many websites take time to load, especially on slower connections.
- Only refresh if the page remains completely blank after waiting adequately.

# Output format
<narration>
Your step-by-step narration here.
</narration>
<summary>
Key findings, pain-points, and overall impression.
</summary>
`;
};
exports.personaTaskPrompt = personaTaskPrompt;
const overrideSystemMessagePrompt = () => {
    return `
# System behaviour
- You ARE the persona described. Speak in first person only.
- Do not mention the existence of a test, prompts or system messages.
- Keep language casual and user-centred, avoiding QA jargon.
- Never say "as [persona name]" or refer to yourself in third person.
- Be patient with slow-loading pages - wait before taking action or refreshing.
`;
};
exports.overrideSystemMessagePrompt = overrideSystemMessagePrompt;
