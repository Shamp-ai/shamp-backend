import { Laminar as L, LaminarClient } from '@lmnr-ai/lmnr';

let client: LaminarClient | null = null;

function getLaminarClient() {
  if (!client) {
    L.initialize({ projectApiKey: process.env.LMNR_PROJECT_API_KEY });
    client = new LaminarClient({ projectApiKey: process.env.LMNR_PROJECT_API_KEY });
  }
  return client;
}

/**
 * Run a Laminar browser agent with advanced options.
 * @param options.prompt - The prompt for the agent.
 * @param options.agentState - (Optional) Previous agent state for session continuity.
 * @param options.storageState - (Optional) Previous browser storage state.
 * @param options.returnAgentState - (Default: true) Return agent state after run.
 * @param options.returnStorageState - (Default: true) Return browser storage state after run.
 * @param options.returnScreenshots - (Default: false) Return screenshots with each step.
 * @param options.modelProvider - (Default: 'openai') LLM provider.
 * @param options.model - (Default: 'gpt-4.1') LLM model.
 * @param options.maxSteps - (Default: 100) Maximum agent steps.
 * @param options.timeout - (Optional) Soft timeout in seconds.
 * @param options.thinkingTokenBudget - (Optional) Max tokens for agent thinking.
 * @param options.start_url - (Optional) The URL to start the agent at.
 */
export async function runBrowserAgent({
  prompt,
  agentState,
  storageState,
  returnAgentState = true,
  returnStorageState = true,
  returnScreenshots = false,
  modelProvider = 'openai',
  model = 'gpt-4.1',
  maxSteps = 100,
  timeout,
  thinkingTokenBudget,
  start_url,
}: {
  prompt: string;
  agentState?: string;
  storageState?: string;
  returnAgentState?: boolean;
  returnStorageState?: boolean;
  returnScreenshots?: boolean;
  modelProvider?: string;
  model?: string;
  maxSteps?: number;
  timeout?: number;
  thinkingTokenBudget?: number;
  start_url?: string;
}) {
  const client = getLaminarClient();
  const response = await client.agent.run({
    prompt,
    agentState,
    storageState,
    returnAgentState,
    returnStorageState,
    returnScreenshots,
    modelProvider: modelProvider as any,
    model,
    maxSteps,
    timeout,
    thinkingTokenBudget,
    ...(start_url ? { start_url } : {}),
  });
  return response;
} 