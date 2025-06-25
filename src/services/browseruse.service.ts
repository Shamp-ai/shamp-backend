import axios from 'axios';

const BROWSER_USE_API_KEY = process.env.BROWSER_USE_API_KEY!;
const BASE_URL = 'https://api.browser-use.com/api/v1';

function getHeaders() {
  return {
    'Authorization': `Bearer ${BROWSER_USE_API_KEY}`,
    'Content-Type': 'application/json',
  };
}

// Helper to handle system message logic
function applySystemMessageOptions(payload: any, extendSystemMessage?: string, overrideSystemMessage?: string) {
  if (overrideSystemMessage) {
    payload.override_system_message = overrideSystemMessage;
    // If override is set, do not set extend
    delete payload.extend_system_message;
  } else if (extendSystemMessage) {
    payload.extend_system_message = extendSystemMessage;
  }
}

// Start a new browser automation task
export async function runBrowserUseTask({
  task,
  model = 'gpt-4o',
  useVision = true,
  extendSystemMessage,
  overrideSystemMessage,
  messageContext,
  browserSettings, // Pass browser settings (e.g., { user_data_dir: null })
  agentSettings,   // Pass agent settings if needed
  saveBrowserData = false,
  useAdBlock = true,
  useProxy = false,
  highlightElements = false,
  secrets,
  allowedDomains,
  browserViewportWidth,
  browserViewportHeight,
  maxAgentSteps,
}: {
  task: string;
  model?: string;
  useVision?: boolean;
  extendSystemMessage?: string;
  overrideSystemMessage?: string;
  messageContext?: string;
  browserSettings?: any; // e.g., { user_data_dir: null } for fresh session
  agentSettings?: any;
  saveBrowserData?: boolean;
  useAdBlock?: boolean;
  useProxy?: boolean;
  highlightElements?: boolean;
  secrets?: Record<string, string>;
  allowedDomains?: string[];
  browserViewportWidth?: number;
  browserViewportHeight?: number;
  maxAgentSteps?: number;
}) {
  const payload: any = {
    task,
    model,
    use_vision: useVision,
  };
  applySystemMessageOptions(payload, extendSystemMessage, overrideSystemMessage);
  if (messageContext) payload.message_context = messageContext;
  if (browserSettings) payload.browser_settings = browserSettings;
  if (agentSettings) payload.agent_settings = agentSettings;
  payload.save_browser_data = !!saveBrowserData;
  if (useAdBlock) payload.use_adblock = useAdBlock;
  if (useProxy) payload.use_proxy = useProxy;
  payload.highlight_elements = !!highlightElements;
  if (secrets && Object.keys(secrets).length) payload.secrets = secrets;
  if (allowedDomains && allowedDomains.length) payload.allowed_domains = allowedDomains;
  if (typeof browserViewportWidth === 'number') payload.browser_viewport_width = browserViewportWidth;
  if (typeof browserViewportHeight === 'number') payload.browser_viewport_height = browserViewportHeight;
  if (typeof maxAgentSteps === 'number') payload.max_agent_steps = maxAgentSteps;
  // To guarantee a fresh session, pass browserSettings: { user_data_dir: null }
  const response = await axios.post(`${BASE_URL}/run-task`, payload, { headers: getHeaders() });
  return response.data; // Contains taskId, live_url, etc.
}

// Get task status/details
export async function getBrowserUseTask(taskId: string) {
  const response = await axios.get(`${BASE_URL}/task/${taskId}`, { headers: getHeaders() });
  return response.data;
}

// Get task status (status only)
export async function getBrowserUseTaskStatus(taskId: string) {
  const response = await axios.get(`${BASE_URL}/task/${taskId}/status`, { headers: getHeaders() });
  // If the response is a string, wrap it in an object
  if (typeof response.data === 'string') {
    return { status: response.data };
  }
  return response.data;
}

// Get task screenshots (correct endpoint)
export async function getBrowserUseTaskScreenshots(taskId: string) {
  const response = await axios.get(`${BASE_URL}/task/${taskId}/screenshots`, { headers: getHeaders() });
  return response.data;
}

// Get task GIF
export async function getBrowserUseTaskGif(taskId: string) {
  const response = await axios.get(`${BASE_URL}/task/${taskId}/gif`, { headers: getHeaders() });
  return response.data;
}

// Get task media
export async function getBrowserUseTaskMedia(taskId: string) {
  const response = await axios.get(`${BASE_URL}/task/${taskId}/media`, { headers: getHeaders() });
  return response.data;
}

// Stop a running task (correct endpoint)
export async function stopBrowserUseTask(taskId: string) {
  // API expects task_id in query string. No JSON body required.
  return axios.put(
    `${BASE_URL}/stop-task?task_id=${encodeURIComponent(taskId)}`,
    null,
    { headers: getHeaders() }
  );
}

// Pause a running task (correct endpoint)
export async function pauseBrowserUseTask(taskId: string) {
  return axios.put(
    `${BASE_URL}/pause-task?task_id=${encodeURIComponent(taskId)}`,
    null,
    { headers: getHeaders() }
  );
}

// Resume a paused task (correct endpoint)
export async function resumeBrowserUseTask(taskId: string) {
  return axios.put(
    `${BASE_URL}/resume-task?task_id=${encodeURIComponent(taskId)}`,
    null,
    { headers: getHeaders() }
  );
}

// Delete the stored browser profile for the authenticated Browser-Use user.
// Useful to ensure each test starts with a clean slate, especially when
// credentials or saved session data may interfere with subsequent runs.
// Docs: https://docs.browser-use.com/cloud/api-v10/delete-browser-profile-for-user
export async function deleteBrowserProfileForUser() {
  const response = await axios.post(
    `${BASE_URL}/delete-browser-profile-for-user`,
    null,
    { headers: getHeaders() }
  );
  return response.data;
}

// You can add more functions for other endpoints as needed (e.g., scheduling, etc.) 