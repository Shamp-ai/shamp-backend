import { Laminar as L, LaminarClient } from '@lmnr-ai/lmnr';

let client: LaminarClient | null = null;

function getLaminarClient() {
  if (!client) {
    L.initialize({ projectApiKey: process.env.LMNR_PROJECT_API_KEY });
    client = new LaminarClient({ projectApiKey: process.env.LMNR_PROJECT_API_KEY });
  }
  return client;
}

export async function runBrowserAgent({ prompt }: { prompt: string }) {
  const client = getLaminarClient();
  const response = await client.agent.run({ prompt });
  return {
    result: response.result,
    traceId: (response as any).traceId,
    traceUrl: (response as any).traceUrl,
  };
} 