import OpenAI from 'openai';
import { analysisPrompt } from '../prompts/analysis.prompts';
import { searchBestPracticeMemories } from './firecrawlMemory.service';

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

  // Fetch relevant best practices for context
  let bestPractices: any[] = [];
  try {
    const query = personaContext ? `${personaContext}\n${agentOutput}` : agentOutput;
    bestPractices = await searchBestPracticeMemories({ query, topK: 5 });
  } catch (err) {
    bestPractices = [];
  }

  // Use the new robust analysis prompt, now with best practices
  const prompt = analysisPrompt(agentOutput, personaContext, stepsWithContext, bestPractices);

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