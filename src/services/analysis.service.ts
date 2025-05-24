import OpenAI from 'openai';

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY! });

/**
 * Analyze a test run's agent output using LLM for insights and scoring.
 * Returns an object: { success, sentiment, frustrations, summary }
 */
export async function analyzeTestRunOutput(agentOutput: string) {
  const prompt = `Analyze the following usability test output from a digital agent.\n\n- Was the task completed successfully?\n- What was the overall sentiment?\n- List any major frustrations or blockers.\n- Summarize the key findings in 2-3 sentences.\n\nRespond in JSON with keys: success (boolean), sentiment (positive|neutral|negative), frustrations (array), summary (string).\n\nAgent Output:\n${agentOutput}`;

  const completion = await openai.chat.completions.create({
    model: 'gpt-4.1',
    messages: [{ role: 'system', content: prompt }],
    max_tokens: 300,
  });
  const content = completion.choices[0].message.content || '';
  // Try to parse as JSON
  try {
    const jsonStart = content.indexOf('{');
    const jsonEnd = content.lastIndexOf('}');
    if (jsonStart !== -1 && jsonEnd !== -1) {
      return JSON.parse(content.slice(jsonStart, jsonEnd + 1));
    }
    return { raw: content };
  } catch {
    return { raw: content };
  }
} 