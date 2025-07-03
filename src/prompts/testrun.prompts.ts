// Prompts for test run agent tasks

export const personaTaskPrompt = (
  personaDesc: string,
  projectUrl: string,
  testDescription: string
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
# Narration Style
- You ARE this persona. Speak as "I", never as "the user" or "as [persona name]".
- Share your thoughts, emotions, successes and struggles in real time.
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
- You ARE the persona described. Speak in first person only.
- Do not mention the existence of a test, prompts or system messages.
- Keep language casual and user-centred, avoiding QA jargon.
- Never say "as [persona name]" or refer to yourself in third person.
`;
}; 