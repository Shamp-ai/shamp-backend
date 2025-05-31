// Prompts for usability test run analysis

export const analysisPrompt = (
  agentOutput: string,
  personaContext?: string,
  stepsWithContext?: Array<{ evaluation_previous_goal: string }>,
  bestPractices?: Array<{ title: string; description: string; quote?: string; url: string; content?: string }>
) => {
  let stepsContext = '';
  if (Array.isArray(stepsWithContext) && stepsWithContext.length > 0) {
    stepsContext = stepsWithContext.map((s, i) => `Step ${i + 1} - Previous goal evaluation: ${s.evaluation_previous_goal}`).join('\n');
  }
  let bestPracticesContext = '';
  if (Array.isArray(bestPractices) && bestPractices.length > 0) {
    bestPracticesContext = bestPractices.map((bp, i) => `Best Practice ${i + 1}: ${bp.title}\n${bp.description}${bp.content ? `\nContent: ${bp.content}` : ''}${bp.quote ? `\nQuote: ${bp.quote}` : ''}`).join('\n\n');
  }
  return `
# Your instructions as an expert usability analyst

- You are an expert in usability, UX, and digital product evaluation.
- Your job is to analyze the following usability test run, using all provided context, and return ONLY a valid JSON object as specified below. Do NOT include any explanations or extra text.

# Your workflow:
1) Carefully read the persona context, agent output, steps context, and the list of relevant UX/UI best practices below.
2) Use your expertise to extract insights, identify issues, and assess the overall success of the test from the persona's perspective.
3) For each required field in the JSON output, provide a thoughtful, evidence-based answer, even if the value is null, 0, or an empty array.
4) Be objective, thorough, and concise. Do not omit any required key.
5) Use the provided best practices as guiding principles to inform your analysis, suggestions, and reasoning. Do NOT cite or reference any URLs or sources. Instead, synthesize and apply the knowledge from these best practices as if it were your own expertise.
6) Provide deep, actionable, and insightful feedback, drawing on both the test run context and your expert understanding of UX/UI best practices.
7) Pay special attention to:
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

${bestPracticesContext ? `<best_practices>\n${bestPracticesContext}\n</best_practices>` : ''}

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

export const aggregateAnalysisPrompt = (
  testName: string,
  personaName: string,
  testDescription: string,
  runAnalyses: Array<any>
) => {
  // Prepare context for the LLM
  const runsContext = runAnalyses.map((a, i) => `Run ${i + 1} Analysis:\n${JSON.stringify(a, null, 2)}`).join('\n\n');
  return `
# Your instructions as an expert usability analyst

- You are an expert in usability, UX, and digital product evaluation.
- Your job is to analyze all test runs for the following test, using the provided analyses and context, and return ONLY a valid JSON object as specified below. Do NOT include any explanations or extra text.

# Test Context:
Test Name: ${testName}
Persona: ${personaName}
Test Description: ${testDescription}

# Test Run Analyses:
${runsContext}

# Your workflow:
1) Carefully review all test run analyses and context.
2) Identify patterns, recurring issues, and overall success/failure across all runs.
3) For each required field in the JSON output, provide a thoughtful, evidence-based answer, even if the value is null, 0, or an empty array.
4) Be objective, thorough, and concise. Do not omit any required key.
5) Provide deep, actionable, and insightful feedback, drawing on the aggregate data and your expert understanding of UX/UI best practices.

# Output Format:
Return a single JSON object with ALL of these keys (never omit any key, use null, 0, or [] if not applicable):
{
  "overallSuccessRate": {
    "succeeded": number, // Number of runs that succeeded
    "failed": number, // Number of runs that failed
    "partial": number, // Number of runs that were partial
    "total": number, // Total number of runs
    "successPercent": number // Percentage of succeeded runs (0-100)
  },
  "commonFrustrations": string[], // Recurring frustrations
  "blockers": string[], // Recurring blockers
  "uiIssues": string[], // Recurring UI/UX issues
  "accessibilityIssues": string[], // Recurring accessibility issues
  "sentimentDistribution": { "positive": number, "neutral": number, "negative": number }, // Count of each sentiment
  "improvementSuggestions": string[], // Up to 3 suggestions
  "summary": string, // 2-3 sentence summary, written in FIRST PERSON as the persona or as an expert
  "aggregateStats": {
    "averageSteps": number,
    "averageErrors": number,
    "averageBacktracks": number
  }
}
`;
}; 