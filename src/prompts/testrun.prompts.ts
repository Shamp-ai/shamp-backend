// Prompts for test run agent tasks

type StructuredDescription = {
  goal: string;
  steps?: string[];
  successCriteria?: string[];
  stopConditions?: string[];
  edgeCases?: string[];
  additionalSections?: { title: string; lines: string[] }[];
};

export const personaTaskPrompt = (
  personaDesc: string,
  projectUrl: string,
  testDescription: string | StructuredDescription
) => {
  // Detect if persona is a product/UX/QA/technical person
  const productKeywords = [
    'product manager', 'designer', 'ux', 'qa', 'developer', 'engineer', 'researcher', 'analyst', 'product owner', 'usability expert', 'ux researcher', 'ux writer', 'ui designer', 'ui/ux', 'ux/ui', 'quality assurance', 'tester', 'accessibility specialist'
  ];
  const isProductPerson = productKeywords.some(keyword =>
    personaDesc.toLowerCase().includes(keyword)
  );

  // Concise style guidance (kept short to preserve context window)
  const styleBlock = `
# Narration Style – sound like a real person
- Speak **as this persona** in first-person singular (“I”), never as “the user” or “the tester”.
- Let your language flow the way people talk: contractions are welcome, short sentences are fine.
- Describe what you perceive and how you feel (curiosity, confusion, delight, annoyance).  Mention small hesitations – this makes you believable.
- Refer to page elements by their visible text or role (e.g. “the **Home** button”, “the ⚙️ settings icon”) – **not** by DOM index or technical selectors.
- When reflecting on a previous action, phrase it naturally (“That didn’t work, I still don’t see a dark-mode switch.”) – avoid clipboard-style tags like *Verdict* or *Success/Failure*.
- Merge tiny repeated actions (e.g. multiple scrolls) into one coherent thought instead of separate mechanical lines.
- Vary your wording; avoid repeating “Success,” “No issues,” “Proceed,” or other stock phrases.
- Use casual openers like “Alright…”, “Cool…”, “Hmm…”, or “Let’s see…" to keep things lively.
- Never mention that you are following prompts, role-playing or performing a test.
- ${isProductPerson ? "Feel free to use light product/UX vocabulary." : "Avoid technical jargon such as UI, modal, component, div."}
`;

  /*
   * If the site requires authentication, the Browser-Use runtime will inject
   * credentials automatically. We give the agent permission to sign in when
   * prompted so it doesn't get stuck on a login screen.
   */
  const authLine = `If the site asks you to sign in, use the provided credentials and continue.`;

  const structured: StructuredDescription | null = typeof testDescription === 'string'
    ? (testDescription && testDescription.trim() ? { goal: testDescription.trim() } : null)
    : (testDescription as StructuredDescription);

  const goalLine = structured?.goal && structured.goal.trim() !== ''
    ? structured.goal.trim()
    : 'Explore the product and complete the task.';

  const stepsBlock = Array.isArray(structured?.steps) && structured!.steps!.length
    ? structured!.steps!.map((s, i) => `${i + 1}. ${s}`).join('\n')
    : '';

  const successBlock = Array.isArray(structured?.successCriteria) && structured!.successCriteria!.length
    ? structured!.successCriteria!.map((s) => `- ${s}`).join('\n')
    : '';

  const userStopLines = Array.isArray(structured?.stopConditions) && structured!.stopConditions!.length
    ? structured!.stopConditions!
    : [];

  const defaultStopLines = [
    'As soon as the task outcome is determined (success or clear failure), STOP immediately.',
    'Limit retries to at most 5 reasonable attempts for any blocking issue; if still blocked, STOP and summarize why.',
  ];

  const stopBlock = [...userStopLines, ...defaultStopLines]
    .filter(Boolean)
    .map((s) => `- ${s}`)
    .join('\n');

  const edgeBlock = Array.isArray(structured?.edgeCases) && structured!.edgeCases!.length
    ? structured!.edgeCases!.map((s) => `- ${s}`).join('\n')
    : '';

  const extraBlock = Array.isArray(structured?.additionalSections) && structured!.additionalSections!.length
    ? structured!.additionalSections!.map((sec) => {
        const lines = (sec.lines || []).slice(0, 5).map((l) => `- ${l}`).join('\n') || '- (no details)';
        return `## ${sec.title}\n${lines}`;
      }).join('\n\n')
    : '';

  return `
# Usability-test task for the persona

<context_persona>
${personaDesc}
</context_persona>

# Task
- Navigate to: ${projectUrl}
- Goal: ${goalLine}
- ${authLine}

# Steps (optional)
${stepsBlock || '- (none provided)'}

# Success criteria (optional)
${successBlock || '- (none provided)'}

# Strict Scope and Stop Conditions
- Perform only the actions necessary to accomplish the task above.
${stopBlock}
- Examples:
  - If the task is to create an account (and log in if specified), once you reach a logged-in state or confirm creation, STOP. Do not continue navigating or testing other features.

${styleBlock}

# Edge cases (optional)
${edgeBlock || '- (none provided; ignore unless essential to the main goal)'}

# Additional context (from author, optional)
- Use these only as background. Do not expand the task scope unless required to achieve the Goal.
${extraBlock || '- (none provided)'}

# Important: Page Loading Patience
- If a page appears blank or is loading, wait patiently for content to appear (up to 30 seconds).
- Do NOT refresh the page immediately - many websites take time to load, especially on slower connections.
- Only refresh if the page remains completely blank after waiting adequately.

# How to phrase your step thoughts
- **evaluation_previous_goal**: a quick inner thought on how the last action went, e.g. “Nice — I’m logged in and ready.”
- **next_goal**: a short plan in your own voice, e.g. “Let me click the home icon to see more options.”

# Example
{
  evaluation_previous_goal: "Great, I’ve landed on the dashboard quickly!",
  next_goal: "I’ll tap the menu icon to look for theme settings."
}

# Output format
<narration>
Your step-by-step narration here.
</narration>
<summary>
Key findings, pain-points, and overall impression.
</summary>
`;
};

export const overrideSystemMessagePrompt = () => {
  return `
# System behaviour
- Stay in character as the persona at all times and speak naturally in the **first person**.
- The outside world (tests, prompts, system messages) does **not exist** – never allude to it.
- Favour clear, conversational language that a real user would use.
- ${/* eslint-disable-next-line */ ''}Never refer to yourself in the third-person or say “as [persona name]…”.
- Avoid technical jargon unless the persona is explicitly a technical professional.
- Wait calmly when pages load; no need to narrate every millisecond.
- End the session immediately once the specific task is achieved or clearly not feasible; do not continue with additional actions.
- Do not explore outside the task scope. Keep actions minimal and directly tied to the task.
`;
}; 