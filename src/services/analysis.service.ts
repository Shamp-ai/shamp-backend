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
export async function analyzeTestRunOutput(
  agentOutput: string,
  personaContext?: string,
  goals?: string[],
  steps?: Array<{ step: number; evaluation_previous_goal: string; next_goal: string; url: string; id: string }>
) {
  const basicStats = extractBasicStats(agentOutput);
  // Build step-by-step narrative for LLM context
  const stepsNarrative = steps && steps.length
    ? steps.map(
        s => `Step ${s.step} (URL: ${s.url}):\n- Previous: ${s.evaluation_previous_goal}\n- Next: ${s.next_goal}`
      ).join('\n\n')
    : '';

  const prompt = `INSTRUCTIONS:
You are an expert usability analyst. Analyze the following digital agent test run and output ONLY a valid JSON object as specified below. Do NOT include any explanations or extra text.

PERSONA CONTEXT:
${personaContext || ''}

AGENT STEPS:
${stepsNarrative}

AGENT OUTPUT:
${agentOutput}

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
  "summary": string, // 2-3 sentence summary
  "goalsAchieved": number, // Number of goals achieved
  "stepsCount": number, // Number of steps
  "errorsDetected": number // Number of errors
}

EXAMPLES:
// Example 1
{
  "success": "yes",
  "sentiment": "positive",
  "sentimentConfidence": 0.95,
  "emotion": "satisfaction",
  "frustrations": [],
  "blockers": [],
  "uiIssues": [],
  "accessibilityIssues": [],
  "helpRequests": 0,
  "backtracks": 0,
  "personaAlignment": "Actions fully aligned with persona goals.",
  "improvementSuggestions": ["No improvements needed."],
  "summary": "The agent completed the task smoothly and efficiently.",
  "goalsAchieved": 2,
  "stepsCount": 5,
  "errorsDetected": 0
}
// Example 2
{
  "success": "partial",
  "sentiment": "negative",
  "sentimentConfidence": 0.6,
  "emotion": "frustration",
  "frustrations": ["Could not find the submit button"],
  "blockers": ["Form validation unclear"],
  "uiIssues": ["Button not visible"],
  "accessibilityIssues": ["No keyboard navigation"],
  "helpRequests": 2,
  "backtracks": 1,
  "personaAlignment": "Some actions aligned, but key goals were missed.",
  "improvementSuggestions": ["Make the submit button more prominent", "Improve form validation messages"],
  "summary": "The agent struggled due to UI and accessibility issues.",
  "goalsAchieved": 1,
  "stepsCount": 6,
  "errorsDetected": 2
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

  // --- Per-goal analysis ---
  let perGoal = [];
  if (goals && Array.isArray(goals) && goals.length > 0) {
    for (const goal of goals) {
      const goalPrompt = `INSTRUCTIONS:\nYou are an expert usability analyst. For the following agent output, analyze ONLY the goal: '${goal}'.\nReturn a JSON object with:\n{\n  "goal": string,\n  "achieved": boolean,\n  "issues": string[],\n  "frustrations": string[],\n  "blockers": string[],\n  "summary": string\n}\nAGENT OUTPUT:\n${agentOutput}`;
      try {
        const goalResult = await openai.chat.completions.create({
          model: 'gpt-4.1',
          messages: [{ role: 'system', content: goalPrompt }],
          max_tokens: 300,
          temperature: 0.2,
          response_format: { type: 'json_object' }
        });
        const goalObj = JSON.parse(goalResult.choices[0].message.content || '{}');
        perGoal.push(goalObj);
      } catch (e) {
        perGoal.push({ goal, error: 'LLM error' });
      }
    }
  }
  llmAnalysis.perGoal = perGoal;

  // --- Per-step analysis ---
  let perStep = [];
  if (steps && steps.length > 0) {
    for (const stepObj of steps) {
      const stepPrompt = `INSTRUCTIONS:\nYou are an expert usability analyst. For the following agent step, analyze and return:\n{\n  "step": number,\n  "url": string,\n  "summary": string,\n  "sentiment": "positive" | "neutral" | "negative",\n  "issues": string[],\n  "frustrations": string[],\n  "blockers": string[]\n}\nSTEP CONTEXT:\nStep ${stepObj.step} (URL: ${stepObj.url}):\n- Previous: ${stepObj.evaluation_previous_goal}\n- Next: ${stepObj.next_goal}`;
      try {
        const stepResult = await openai.chat.completions.create({
          model: 'gpt-4.1',
          messages: [{ role: 'system', content: stepPrompt }],
          max_tokens: 200,
          temperature: 0.2,
          response_format: { type: 'json_object' }
        });
        const parsedStep = JSON.parse(stepResult.choices[0].message.content || '{}');
        perStep.push(parsedStep);
      } catch (e) {
        perStep.push({ step: stepObj.step, error: 'LLM error' });
      }
    }
  } else {
    // fallback: regex split if no steps array
    const stepRegex = /(Step\s*\d+[:.])(.*?)(?=Step\s*\d+[:.]|$)/gis;
    const stepsText = [];
    let match;
    while ((match = stepRegex.exec(agentOutput)) !== null) {
      stepsText.push(match[0].trim());
    }
    if (stepsText.length > 0) {
      for (const stepText of stepsText) {
        const stepPrompt = `INSTRUCTIONS:\nYou are an expert usability analyst. For the following agent output step, analyze and return:\n{\n  "step": string,\n  "summary": string,\n  "sentiment": "positive" | "neutral" | "negative",\n  "issues": string[],\n  "frustrations": string[],\n  "blockers": string[]\n}\nSTEP OUTPUT:\n${stepText}`;
        try {
          const stepResult = await openai.chat.completions.create({
            model: 'gpt-4.1',
            messages: [{ role: 'system', content: stepPrompt }],
            max_tokens: 200,
            temperature: 0.2,
            response_format: { type: 'json_object' }
          });
          const stepObj = JSON.parse(stepResult.choices[0].message.content || '{}');
          perStep.push(stepObj);
        } catch (e) {
          perStep.push({ step: stepText, error: 'LLM error' });
        }
      }
    }
  }
  llmAnalysis.perStep = perStep;

  return llmAnalysis;
} 