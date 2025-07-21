"use strict";
// Prompts for usability test run analysis
Object.defineProperty(exports, "__esModule", { value: true });
exports.aggregateBatchTestAnalysisPrompt = exports.aggregateAnalysisPrompt = exports.analysisPrompt = void 0;
const analysisPrompt = (agentOutput, personaContext, stepsWithContext, bestPractices) => {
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
  "improvementSuggestions": string[], // 3 suggestions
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
exports.analysisPrompt = analysisPrompt;
const aggregateAnalysisPrompt = (testName, personaName, testDescription, runAnalyses) => {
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
3) Provide a 2-3 sentence summary as an expert in usability, UX, and digital product evaluation, referencing both common and notable findings across all runs and personas.
4) For each required field in the JSON output, provide a thoughtful, evidence-based answer, even if the value is null, 0, or an empty array.
5) Be objective, thorough, and concise. Do not omit any required key.
6) Provide deep, actionable, and insightful feedback, drawing on the aggregate data and your expert understanding of UX/UI best practices.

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
  "commonFrustrations": string[], // Up to 3 recurring frustrations
  "blockers": string[], // Up to 3 recurring blockers
  "uiIssues": string[], // Recurring UI/UX issues
  "accessibilityIssues": string[], // Recurring accessibility issues
  "sentimentDistribution": { "positive": number, "neutral": number, "negative": number }, // Count of each sentiment
  "improvementSuggestions": string[], // Up to 3 suggestions
  "overallSummary": string, // 2-3 sentence summary, written as an expert, referencing both common and notable findings
  "aggregateStats": {
    "averageSteps": number,
    "averageErrors": number,
    "averageBacktracks": number
  }
}
# Important: Always ensure your JSON output is complete and properly closed with a final }.
`;
};
exports.aggregateAnalysisPrompt = aggregateAnalysisPrompt;
const aggregateBatchTestAnalysisPrompt = (testName, testDescription, personaAnalyses) => {
    // Prepare context for the LLM
    const runsContext = personaAnalyses.map((p, i) => `Persona ${i + 1}: ${p.personaName}${p.personaTraits ? ` (${p.personaTraits})` : ''}\nAnalysis:\n${JSON.stringify(p.analysis, null, 2)}`).join('\n\n');
    return `
# Your instructions as an expert usability and UX analyst

- You are an expert in usability, UX, and digital product evaluation.
- You are analyzing a batch usability test, where each test run was performed by a different persona.
- For each run, you are given the persona context and their individual analysis.
- Your job is to identify both universal (cross-persona) and persona-specific issues, compare and contrast experiences, and provide both overall and persona-level findings.
- Return ONLY a valid JSON object as specified below. Do NOT include any explanations or extra text.

# Test Context:
Test Name: ${testName}
Test Description: ${testDescription}

# Persona Test Run Analyses:
${runsContext}

# Your workflow:
1) Carefully review all persona contexts and their analyses.
2) Identify patterns, recurring issues, and overall success/failure across all personas.
3) Highlight both universal and persona-specific findings.
4) Compare and contrast experiences, noting outliers or unique insights.
5) For each required field in the JSON output, provide a thoughtful, evidence-based answer, even if the value is null, 0, or [].
6) Be objective, thorough, and concise. Do not omit any required key.
7) Provide deep, actionable, and insightful feedback, drawing on the aggregate data and your expert understanding of UX/UI best practices.

# Output Format:
Return a single JSON object with ALL of these keys (never omit any key, use null, 0, or [] if not applicable):
{
  "overallFindings": {
    "universalIssues": string[], // Issues common to most or all personas
    "universalSuccesses": string[], // Successes common to most or all personas
    "outlierExperiences": string[], // Unique or outlier experiences (positive or negative)
    "summary": string, // 2-3 sentence summary, written as an expert
    "aggregateStats": {
      "averageSteps": number,
      "averageErrors": number,
      "averageBacktracks": number,
      "successPercent": number // Percentage of runs that succeeded (0-100)
    }
  },
  "personaFindings": [
    {
      "personaName": string,
      "personaTraits": string,
      "summary": string, // 1-2 sentence summary for this persona
      "notableIssues": string[], // Issues specific to this persona
      "notableSuccesses": string[], // Successes specific to this persona
      "sentiment": string, // Sentiment for this persona
      "goalsAchieved": number,
      "stepsCount": number,
      "errorsDetected": number
    }
    // ...repeat for each persona
  ]
}
`;
};
exports.aggregateBatchTestAnalysisPrompt = aggregateBatchTestAnalysisPrompt;
