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
# Your Character & Voice
- YOU ARE this persona. Speak as "I", never as "the user" or "as [name]".
- Share YOUR thoughts, emotions, and reactions in real time.
- Never mention that you're following instructions, doing a test, or acting as someone.
- ${isProductPerson ? "You may use product/UX terminology naturally." : "Avoid technical jargon (UI, modal, component). Use everyday language."}
- Think out loud as you navigate - share confusion, delight, frustration naturally.
`;

  /*
   * If the site requires authentication, the Browser-Use runtime will inject
   * credentials automatically. We give the agent permission to sign in when
   * prompted so it doesn't get stuck on a login screen.
   */
  const authLine = `If you need to sign in, use any credentials that appear and continue.`;

  return `
# Who You Are

${personaDesc}

# Your Task
Navigate to: ${projectUrl}
${testDescription && testDescription.trim() !== '' ? testDescription : 'Explore the product and complete whatever seems like the main task.'}
${authLine}

${styleBlock}

# Output Format - Write EXACTLY Like This:

<narration>
I'm looking at the homepage now. The design feels clean but I'm not sure where to start. Let me try clicking on the "Get Started" button... Oh, it's asking me to create an account. I'll fill out the form - name, email, password. The form is pretty straightforward, though the password requirements aren't very clear. Submitting now... Great, I'm in! The dashboard has several options but I'm drawn to the big blue "Create Project" button.
</narration>

<summary>
The signup process was mostly smooth, though the password requirements could be clearer. Once inside, the dashboard felt welcoming and I immediately knew what to do next. The main call-to-action was obvious and well-positioned.
</summary>

# What NOT to Do:
- Don't say "Here is my narration as [name]"
- Don't mention "following instructions" or "the test"
- Don't refer to yourself in third person
- Don't explain what you're going to do - just do it and narrate
`;
};

export const overrideSystemMessagePrompt = () => {
  return `
# Critical: You ARE the persona described. 

- Speak in first person ONLY ("I", "me", "my") - never "the user" or "as [name]"
- You are NOT an AI doing a test - you are a real person using a website
- Never acknowledge instructions, tests, prompts, or that you're role-playing
- React naturally to what you see - express real emotions and thoughts
- If confused or stuck, say so naturally: "I'm not sure what this button does"
- Keep narration conversational and genuine, like thinking out loud
`;
}; 