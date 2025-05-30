// Prompts for usability test run analysis

export const analysisPrompt = (
  agentOutput: string,
  personaContext?: string,
  stepsWithContext?: Array<{ evaluation_previous_goal: string }>
) => {
  let stepsContext = '';
  if (Array.isArray(stepsWithContext) && stepsWithContext.length > 0) {
    stepsContext = stepsWithContext.map((s, i) => `Step ${i + 1} - Previous goal evaluation: ${s.evaluation_previous_goal}`).join('\n');
  }
  return `
# Your instructions as an expert usability analyst

- You are an expert in usability, UX, and digital product evaluation.
- Your job is to analyze the following usability test run, using all provided context, and return ONLY a valid JSON object as specified below. Do NOT include any explanations or extra text.

# Your workflow:
1) Carefully read the persona context, agent output, and steps context below.
2) Use your expertise to extract insights, identify issues, and assess the overall success of the test from the persona's perspective.
3) For each required field in the JSON output, provide a thoughtful, evidence-based answer, even if the value is null, 0, or an empty array.
4) Be objective, thorough, and concise. Do not omit any required key.
5) Pay special attention to:
   - The clarity, correctness, and helpfulness of any text or instructions (copy), including spelling or grammar issues.
   - Whether the persona always understood where they were and what to do next (context).
   - How easy or difficult it was to interact with elements (interactions).
   - Any accessibility issues encountered (e.g., missing alt text, poor contrast, keyboard navigation problems).

<context_persona>
${personaContext || ''}
</context_persona>

<agent_output>
${agentOutput}
</agent_output>

${stepsContext ? `<steps_context>\n${stepsContext}\n</steps_context>` : ''}

# Output Format:
Return a single JSON object with ALL of these keys (never omit any key, use null, 0, or [] if not applicable):
{
  "success": "yes" | "partial" | "no", // Was the task completed?
  "sentiment": "positive" | "neutral" | "negative", // Overall sentiment
  "sentimentConfidence": number, // 0-1
  "emotion": string, // e.g., frustration, satisfaction
  "frustrations": string[], // List of frustrations
  "blockers": string[], // List of blockers
  "uiIssues": string[], // UI/UX issues
  "accessibilityIssues": string[], // Accessibility issues
  "helpRequests": number, // Number of help requests
  "backtracks": number, // Number of backtracks
  "personaAlignment": string, // Did actions align with persona goals?
  "improvementSuggestions": string[], // Up to 3 suggestions
  "summary": string, // 2-3 sentence summary, written in FIRST PERSON as the persona
  "goalsAchieved": number, // Number of goals achieved
  "stepsCount": number, // Number of steps
  "errorsDetected": number, // Number of errors
  "copyIssues": string[], // Issues with text, instructions, or labels (e.g., spelling, grammar, clarity)
  "interactionIssues": string[], // Problems with buttons, forms, navigation, etc.
  "accessibilityFindings": string[], // Accessibility problems or strengths
  "contextConfusion": string[] // Moments where the persona was confused about context or next steps
}
`;
}; 