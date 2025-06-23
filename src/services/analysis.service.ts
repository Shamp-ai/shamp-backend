import OpenAI from 'openai';
import { analysisPrompt, aggregateAnalysisPrompt, aggregateBatchTestAnalysisPrompt } from '../prompts/analysis.prompts';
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
    bestPractices = await searchBestPracticeMemories({ query, topK: 3 });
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
      max_tokens: 1500,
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

/**
 * Aggregate analysis for all test runs of a test.
 * Returns a high-level summary and stats across all runs.
 */
export async function analyzeTestOutputs(testId: string) {
  // Fetch the test and all its runs
  const test = await (await import('../models/test.model')).default.findById(testId).populate('persona');
  if (!test) throw new Error('Test not found');
  const TestRun = (await import('../models/testrun.model')).default;
  const testRuns = await TestRun.find({ test: testId });
  if (!testRuns.length) throw new Error('No test runs found for this test');

  // Collect analyses from each test run (if available)
  const runAnalyses = testRuns.map(run => run.analysis).filter(Boolean);
  if (!runAnalyses.length) throw new Error('No analyses found for test runs');

  // Prepare context for the prompt
  let personaName = '';
  if (test.persona && typeof test.persona === 'object' && 'name' in test.persona) {
    personaName = (test.persona as any).name;
  }
  const prompt = aggregateAnalysisPrompt(
    test.name,
    personaName,
    test.description || '',
    runAnalyses
  );

  // Call LLM for aggregate analysis
  let llmAggregate: any = {};
  let llmRaw = '';
  try {
    const completion = await openai.chat.completions.create({
      model: 'gpt-4.1',
      messages: [{ role: 'system', content: prompt }],
      max_tokens: 1500,
      temperature: 0.3,
      response_format: { type: 'json_object' }
    });
    llmRaw = completion.choices[0].message.content || '';
    llmAggregate = JSON.parse(llmRaw);
  } catch (err) {
    try {
      const jsonStart = llmRaw.indexOf('{');
      const jsonEnd = llmRaw.lastIndexOf('}');
      if (jsonStart !== -1 && jsonEnd !== -1) {
        llmAggregate = JSON.parse(llmRaw.slice(jsonStart, jsonEnd + 1));
      } else {
        llmAggregate = { raw: llmRaw };
      }
    } catch (parseErr) {
      llmAggregate = { raw: llmRaw, error: 'Failed to parse LLM output', parseErr: String(parseErr) };
      console.error('LLM aggregate analysis parse error:', parseErr, 'Raw:', llmRaw);
    }
    console.error('LLM aggregate analysis error:', err);
  }

  // Save the aggregate analysis to the test
  if (!Array.isArray(test.analysis)) test.analysis = [];
  test.analysis.push({
    result: llmAggregate,
    createdAt: new Date(),
    triggeredBy: undefined // Optionally pass userId if available
  });
  if (test.analysis.length > 10) {
    test.analysis = test.analysis.slice(-10);
  }
  await test.save();
  return test.analysis[test.analysis.length - 1];
}

export async function analyzeBatchTestOutputs(batchTestId: string, runIds?: string[]) {
  // Fetch the batch test and all its runs
  const BatchTest = (await import('../models/batchTest.model')).default;
  const Test = (await import('../models/test.model')).default;
  const Persona = (await import('../models/persona.model')).default;
  const batchTest = await BatchTest.findById(batchTestId)
    .populate({ path: 'testRuns', populate: { path: 'persona' } })
    .populate({ path: 'batchPersona', populate: { path: 'personas' } })
    .populate('test');
  if (!batchTest) throw new Error('BatchTest not found');
  if (!Array.isArray(batchTest.testRuns) || batchTest.testRuns.length === 0) throw new Error('No test runs found for this batch test');

  // Build personaAnalyses array (filter runs if runIds provided)
  let runsToProcess: any[] = batchTest.testRuns;
  if (Array.isArray(runIds) && runIds.length) {
    const idSet = new Set(runIds.map(String));
    runsToProcess = runsToProcess.filter((run:any) => idSet.has(String(run._id)));
  }

  const personaAnalyses = runsToProcess.map((run: any) => {
    let personaName = '';
    let personaTraits = '';
    if (run.persona && typeof run.persona === 'object') {
      personaName = run.persona.name || '';
      if (run.persona.traits) {
        personaTraits = typeof run.persona.traits === 'string' ? run.persona.traits : JSON.stringify(run.persona.traits);
      }
    }
    return {
      personaName,
      personaTraits,
      analysis: run.analysis
    };
  }).filter(p => p.analysis);
  if (!personaAnalyses.length) throw new Error('No analyses found for test runs');

  // Prepare context for the prompt
  const test = batchTest.test;
  const testName = test && typeof test === 'object' && 'name' in test ? String((test as any).name) : '';
  const testDescription = test && typeof test === 'object' && 'description' in test ? String((test as any).description) : '';
  const prompt = aggregateBatchTestAnalysisPrompt(
    testName,
    testDescription,
    personaAnalyses
  );

  // Call LLM for aggregate analysis
  const OpenAI = (await import('openai')).default;
  const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY! });
  let llmAggregate: any = {};
  let llmRaw = '';
  try {
    const completion = await openai.chat.completions.create({
      model: 'gpt-4.1',
      messages: [{ role: 'system', content: prompt }],
      max_tokens: 1500,
      temperature: 0.3,
      response_format: { type: 'json_object' }
    });
    llmRaw = completion.choices[0].message.content || '';
    llmAggregate = JSON.parse(llmRaw);
  } catch (err) {
    try {
      const jsonStart = llmRaw.indexOf('{');
      const jsonEnd = llmRaw.lastIndexOf('}');
      if (jsonStart !== -1 && jsonEnd !== -1) {
        llmAggregate = JSON.parse(llmRaw.slice(jsonStart, jsonEnd + 1));
      } else {
        llmAggregate = { raw: llmRaw };
      }
    } catch (parseErr) {
      llmAggregate = { raw: llmRaw, error: 'Failed to parse LLM output', parseErr: String(parseErr) };
      console.error('LLM aggregate analysis parse error:', parseErr, 'Raw:', llmRaw);
    }
    console.error('LLM aggregate analysis error:', err);
  }

  // Save the aggregate analysis to the batch test
  if (!Array.isArray(batchTest.analysis)) batchTest.analysis = [];
  batchTest.analysis.push({
    result: llmAggregate,
    createdAt: new Date(),
    triggeredBy: undefined // Optionally pass userId if available
  });
  if (batchTest.analysis.length > 10) {
    batchTest.analysis = batchTest.analysis.slice(-10);
  }
  await batchTest.save();
  return batchTest.analysis[batchTest.analysis.length - 1];
} 