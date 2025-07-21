"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.analyzeTestRunOutput = analyzeTestRunOutput;
exports.analyzeTestOutputs = analyzeTestOutputs;
exports.analyzeBatchTestOutputs = analyzeBatchTestOutputs;
const openai_1 = __importDefault(require("openai"));
const analysis_prompts_1 = require("../prompts/analysis.prompts");
const firecrawlMemory_service_1 = require("./firecrawlMemory.service");
const openai = new openai_1.default({ apiKey: process.env.OPENAI_API_KEY });
/**
 * Extract basic stats from agent output (rule-based pass)
 */
function extractBasicStats(agentOutput) {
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
async function analyzeTestRunOutput(agentOutput, personaContext, stepsWithContext) {
    const basicStats = extractBasicStats(agentOutput);
    // Fetch relevant best practices for context
    let bestPractices = [];
    try {
        const query = personaContext ? `${personaContext}\n${agentOutput}` : agentOutput;
        bestPractices = await (0, firecrawlMemory_service_1.searchBestPracticeMemories)({ query, topK: 3 });
    }
    catch (err) {
        bestPractices = [];
    }
    // Use the new robust analysis prompt, now with best practices
    const prompt = (0, analysis_prompts_1.analysisPrompt)(agentOutput, personaContext, stepsWithContext, bestPractices);
    let llmAnalysis = {};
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
    }
    catch (err) {
        try {
            const jsonStart = llmRaw.indexOf('{');
            const jsonEnd = llmRaw.lastIndexOf('}');
            if (jsonStart !== -1 && jsonEnd !== -1) {
                llmAnalysis = JSON.parse(llmRaw.slice(jsonStart, jsonEnd + 1));
            }
            else {
                llmAnalysis = { raw: llmRaw };
            }
        }
        catch (parseErr) {
            llmAnalysis = { raw: llmRaw, error: 'Failed to parse LLM output', parseErr: String(parseErr) };
            console.error('LLM analysis parse error:', parseErr, 'Raw:', llmRaw);
        }
        console.error('LLM analysis error:', err);
    }
    if (typeof llmAnalysis.goalsAchieved !== 'number')
        llmAnalysis.goalsAchieved = basicStats.goalsAchieved;
    if (typeof llmAnalysis.stepsCount !== 'number')
        llmAnalysis.stepsCount = basicStats.stepsCount;
    if (typeof llmAnalysis.errorsDetected !== 'number')
        llmAnalysis.errorsDetected = basicStats.errorsDetected;
    if (typeof llmAnalysis.helpRequests !== 'number')
        llmAnalysis.helpRequests = basicStats.helpRequests;
    if (typeof llmAnalysis.backtracks !== 'number')
        llmAnalysis.backtracks = basicStats.backtracks;
    return llmAnalysis;
}
/**
 * Aggregate analysis for all test runs of a test.
 * Returns a high-level summary and stats across all runs.
 */
async function analyzeTestOutputs(testId) {
    // Fetch the test and all its runs
    const test = await (await Promise.resolve().then(() => __importStar(require('../models/test.model')))).default.findById(testId).populate('persona');
    if (!test)
        throw new Error('Test not found');
    const TestRun = (await Promise.resolve().then(() => __importStar(require('../models/testrun.model')))).default;
    const testRuns = await TestRun.find({ test: testId });
    if (!testRuns.length)
        throw new Error('No test runs found for this test');
    // Collect analyses from each test run (if available)
    const runAnalyses = testRuns.map(run => run.analysis).filter(Boolean);
    if (!runAnalyses.length)
        throw new Error('No analyses found for test runs');
    // Prepare context for the prompt
    let personaName = '';
    if (test.persona && typeof test.persona === 'object' && 'name' in test.persona) {
        personaName = test.persona.name;
    }
    const prompt = (0, analysis_prompts_1.aggregateAnalysisPrompt)(test.name, personaName, test.description || '', runAnalyses);
    // Call LLM for aggregate analysis
    let llmAggregate = {};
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
    }
    catch (err) {
        try {
            const jsonStart = llmRaw.indexOf('{');
            const jsonEnd = llmRaw.lastIndexOf('}');
            if (jsonStart !== -1 && jsonEnd !== -1) {
                llmAggregate = JSON.parse(llmRaw.slice(jsonStart, jsonEnd + 1));
            }
            else {
                llmAggregate = { raw: llmRaw };
            }
        }
        catch (parseErr) {
            llmAggregate = { raw: llmRaw, error: 'Failed to parse LLM output', parseErr: String(parseErr) };
            console.error('LLM aggregate analysis parse error:', parseErr, 'Raw:', llmRaw);
        }
        console.error('LLM aggregate analysis error:', err);
    }
    // Save the aggregate analysis to the test
    if (!Array.isArray(test.analysis))
        test.analysis = [];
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
async function analyzeBatchTestOutputs(batchTestId, runIds) {
    // Fetch the batch test and all its runs
    const BatchTest = (await Promise.resolve().then(() => __importStar(require('../models/batchTest.model')))).default;
    const Test = (await Promise.resolve().then(() => __importStar(require('../models/test.model')))).default;
    const Persona = (await Promise.resolve().then(() => __importStar(require('../models/persona.model')))).default;
    const batchTest = await BatchTest.findById(batchTestId)
        .populate({ path: 'testRuns', populate: { path: 'persona' } })
        .populate({ path: 'batchPersona', populate: { path: 'personas' } })
        .populate('test');
    if (!batchTest)
        throw new Error('BatchTest not found');
    if (!Array.isArray(batchTest.testRuns) || batchTest.testRuns.length === 0)
        throw new Error('No test runs found for this batch test');
    // Build personaAnalyses array (filter runs if runIds provided)
    let runsToProcess = batchTest.testRuns;
    if (Array.isArray(runIds) && runIds.length) {
        const idSet = new Set(runIds.map(String));
        runsToProcess = runsToProcess.filter((run) => idSet.has(String(run._id)));
    }
    const personaAnalyses = runsToProcess.map((run) => {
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
    if (!personaAnalyses.length)
        throw new Error('No analyses found for test runs');
    // Prepare context for the prompt
    const test = batchTest.test;
    const testName = test && typeof test === 'object' && 'name' in test ? String(test.name) : '';
    const testDescription = test && typeof test === 'object' && 'description' in test ? String(test.description) : '';
    const prompt = (0, analysis_prompts_1.aggregateBatchTestAnalysisPrompt)(testName, testDescription, personaAnalyses);
    // Call LLM for aggregate analysis
    const OpenAI = (await Promise.resolve().then(() => __importStar(require('openai')))).default;
    const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    let llmAggregate = {};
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
    }
    catch (err) {
        try {
            const jsonStart = llmRaw.indexOf('{');
            const jsonEnd = llmRaw.lastIndexOf('}');
            if (jsonStart !== -1 && jsonEnd !== -1) {
                llmAggregate = JSON.parse(llmRaw.slice(jsonStart, jsonEnd + 1));
            }
            else {
                llmAggregate = { raw: llmRaw };
            }
        }
        catch (parseErr) {
            llmAggregate = { raw: llmRaw, error: 'Failed to parse LLM output', parseErr: String(parseErr) };
            console.error('LLM aggregate analysis parse error:', parseErr, 'Raw:', llmRaw);
        }
        console.error('LLM aggregate analysis error:', err);
    }
    // Save the aggregate analysis to the batch test
    if (!Array.isArray(batchTest.analysis))
        batchTest.analysis = [];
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
