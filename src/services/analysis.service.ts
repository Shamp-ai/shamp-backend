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
 * Optionally accepts stepsWithContext for richer context.
 */
export async function analyzeTestRunOutput(
  agentOutput: string,
  personaContext?: string,
  stepsWithContext?: Array<{ evaluation_previous_goal: string }>
) {
  const basicStats = extractBasicStats(agentOutput);

  let stepsContext = '';
  if (Array.isArray(stepsWithContext) && stepsWithContext.length > 0) {
    stepsContext = stepsWithContext.map((s, i) => `Step ${i + 1} - Previous goal evaluation: ${s.evaluation_previous_goal}`).join('\n');
  }

  const prompt = `INSTRUCTIONS:
You are an expert usability analyst. Analyze the following digital agent test run and output ONLY a valid JSON object as specified below. Do NOT include any explanations or extra text.

PERSONA CONTEXT:
${personaContext || ''}

AGENT OUTPUT:
${agentOutput}

${stepsContext ? `STEPS CONTEXT:\n${stepsContext}\n` : ''}

RESPONSE FORMAT:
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
  "errorsDetected": number // Number of errors
}
`;

  let llmAnalysis: any = {};
  let llmRaw = '';
  try {
    const completion = await openai.chat.completions.create({
      model: 'gpt-4.1',
      messages: [{ role: 'system', content: prompt }],
      max_tokens: 700,
      temperature: 0.3,
      response_format: { type: 'json_object' }
    });
    llmRaw = completion.choices[0].message.content || '';
    llmAnalysis = JSON.parse(llmRaw);
  } catch (err) {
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
      console.error('LLM analysis parse error:', parseErr, 'Raw:', llmRaw);
    }
    console.error('LLM analysis error:', err);
  }

  if (typeof llmAnalysis.goalsAchieved !== 'number') llmAnalysis.goalsAchieved = basicStats.goalsAchieved;
  if (typeof llmAnalysis.stepsCount !== 'number') llmAnalysis.stepsCount = basicStats.stepsCount;
  if (typeof llmAnalysis.errorsDetected !== 'number') llmAnalysis.errorsDetected = basicStats.errorsDetected;
  if (typeof llmAnalysis.helpRequests !== 'number') llmAnalysis.helpRequests = basicStats.helpRequests;
  if (typeof llmAnalysis.backtracks !== 'number') llmAnalysis.backtracks = basicStats.backtracks;

  return llmAnalysis;
} 