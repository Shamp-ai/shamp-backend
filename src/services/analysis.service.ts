import OpenAI from 'openai';

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY! });

/**
 * Extract basic stats from agent output (rule-based pass)
 */
function extractBasicStats(agentOutput: string) {
  const stepsCount = (agentOutput.match(/step\s*\d+/gi) || []).length;
  const errorsDetected = (agentOutput.match(/error|fail|problem|issue|exception|crash/gi) || []).length;
  const goalsAchieved = (agentOutput.match(/goal( |-)achiev(ed|ement|e)/gi) || []).length;
  const helpRequests = (agentOutput.match(/help|support|assist|hint/gi) || []).length;
  const backtracks = (agentOutput.match(/back|previous|undo|return/gi) || []).length;
  return { stepsCount, errorsDetected, goalsAchieved, helpRequests, backtracks };
}

/**
 * Analyze a test run's agent output using LLM for insights and scoring.
 * Returns a rich object with all advanced metrics and insights.
 */
export async function analyzeTestRunOutput(agentOutput: string, personaContext?: string) {
  const basicStats = extractBasicStats(agentOutput);
  const personaLine = personaContext ? `\nPersona context: ${personaContext}\n` : '';
  const prompt = `Analyze the following usability test output from a digital agent.

- Was the task completed successfully, partially, or not at all?
- What was the overall sentiment and emotion (e.g., frustration, satisfaction)?
- List any major frustrations, blockers, or UI/UX issues.
- Did the agent backtrack, get confused, or request help?
- Did the agent encounter accessibility issues?
- Did the agent's actions align with the persona's goals?
- Suggest up to 3 actionable improvements for the product or test flow.
- Summarize the key findings in 2-3 sentences.
- Estimate the confidence in your sentiment assessment (0-1).
- Estimate the number of goals achieved, steps taken, errors detected, help requests, and backtracks if possible.
${personaLine}
Respond ONLY in valid JSON with these keys:
{
  "success": "yes" | "partial" | "no",
  "sentiment": "positive" | "neutral" | "negative",
  "sentimentConfidence": number,
  "emotion": string,
  "frustrations": string[],
  "blockers": string[],
  "uiIssues": string[],
  "accessibilityIssues": string[],
  "helpRequests": number,
  "backtracks": number,
  "personaAlignment": string,
  "improvementSuggestions": string[],
  "summary": string,
  "goalsAchieved": number,
  "stepsCount": number,
  "errorsDetected": number
}

Example:
{
  "success": "partial",
  "sentiment": "negative",
  "sentimentConfidence": 0.7,
  "emotion": "frustration",
  "frustrations": ["Could not find the submit button"],
  "blockers": ["Form validation unclear"],
  "uiIssues": ["Button not visible"],
  "accessibilityIssues": ["No keyboard navigation"],
  "helpRequests": 2,
  "backtracks": 1,
  "personaAlignment": "The agent's actions were mostly aligned with the persona's goals, but some steps were missed.",
  "improvementSuggestions": ["Make the submit button more prominent", "Improve form validation messages"],
  "summary": "The agent struggled to complete the task due to UI and accessibility issues.",
  "goalsAchieved": 1,
  "stepsCount": 6,
  "errorsDetected": 2
}

Agent Output:
${agentOutput}
`;

  let llmAnalysis: any = {};
  let llmRaw = '';
  try {
    // Use OpenAI JSON mode if available
    const completion = await openai.chat.completions.create({
      model: 'gpt-4.1',
      messages: [{ role: 'system', content: prompt }],
      max_tokens: 600,
      response_format: { type: 'json_object' } // JSON mode
    });
    llmRaw = completion.choices[0].message.content || '';
    llmAnalysis = JSON.parse(llmRaw);
  } catch (err) {
    // Fallback: try to parse any JSON in the response
    try {
      const jsonStart = llmRaw.indexOf('{');
      const jsonEnd = llmRaw.lastIndexOf('}');
      if (jsonStart !== -1 && jsonEnd !== -1) {
        llmAnalysis = JSON.parse(llmRaw.slice(jsonStart, jsonEnd + 1));
      } else {
        llmAnalysis = { raw: llmRaw };
      }
    } catch (parseErr) {
      llmAnalysis = { raw: llmRaw, error: 'Failed to parse LLM output', parseErr: String(parseErr) };
      // Log error for monitoring
      console.error('LLM analysis parse error:', parseErr, 'Raw:', llmRaw);
    }
    // Log LLM call error for monitoring
    console.error('LLM analysis error:', err);
  }

  // Merge in basic stats if LLM didn't provide them
  if (typeof llmAnalysis.goalsAchieved !== 'number') llmAnalysis.goalsAchieved = basicStats.goalsAchieved;
  if (typeof llmAnalysis.stepsCount !== 'number') llmAnalysis.stepsCount = basicStats.stepsCount;
  if (typeof llmAnalysis.errorsDetected !== 'number') llmAnalysis.errorsDetected = basicStats.errorsDetected;
  if (typeof llmAnalysis.helpRequests !== 'number') llmAnalysis.helpRequests = basicStats.helpRequests;
  if (typeof llmAnalysis.backtracks !== 'number') llmAnalysis.backtracks = basicStats.backtracks;

  return llmAnalysis;
} 