import axios from 'axios';
import BrowserUse from 'browser-use-sdk';

const BROWSER_USE_API_KEY = process.env.BROWSER_USE_API_KEY!;
const BASE_URL = 'https://api.browser-use.com/api/v1'; // v1 endpoints (tasks, profiles v1, uploads, etc.)
const BASE_URL_V2 = 'https://api.browser-use.com'; // v2 endpoints (Agent Profiles, etc.)

function getHeaders() {
  return {
    'Authorization': `Bearer ${BROWSER_USE_API_KEY}`,
    'Content-Type': 'application/json',
  };
}

// v2 APIs expect X-Browser-Use-API-Key, not Bearer
function getHeadersV2() {
  return {
    'X-Browser-Use-API-Key': BROWSER_USE_API_KEY,
    'Content-Type': 'application/json',
  };
}

// Initialize Browser Use SDK client (v2)
const buClient = new BrowserUse({ apiKey: BROWSER_USE_API_KEY });

// Map snake_case payload to SDK's camelCase for Agent Profiles
function mapAgentProfilePayloadToSdk(payload: Record<string, any>) {
  if (!payload) return {} as any;
  const mapped: Record<string, any> = {};
  if (payload.name !== undefined) mapped.name = payload.name;
  if (payload.description !== undefined) mapped.description = payload.description;
  if (payload.highlight_elements !== undefined) mapped.highlightElements = payload.highlight_elements;
  if (payload.max_agent_steps !== undefined) mapped.maxAgentSteps = payload.max_agent_steps;
  if (payload.allowed_domains !== undefined) mapped.allowedDomains = payload.allowed_domains;
  if (payload.flash_mode !== undefined) mapped.flashMode = payload.flash_mode;
  if (payload.thinking !== undefined) mapped.thinking = payload.thinking;
  if (payload.vision !== undefined) mapped.vision = payload.vision;
  if (payload.custom_system_prompt_extension !== undefined) mapped.customSystemPromptExtension = payload.custom_system_prompt_extension;
  return mapped;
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
  model = 'gpt-4o-mini',
  useVision = true,
  extendSystemMessage,
  overrideSystemMessage,
  messageContext,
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
  includedFileNames,
  browserProfileId,
}: {
  task: string;
  model?: string;
  useVision?: boolean;
  extendSystemMessage?: string;
  overrideSystemMessage?: string;
  messageContext?: string;
  // browserSettings?: any;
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
  includedFileNames?: string[];
  browserProfileId?: string;
}) {
  // Build SDK request (camelCase) – see https://docs.browser-use.com/api-reference/tasks/create-task
  const req: any = { task };
  if (messageContext) req.messageContext = messageContext;
  // Extend/override system message
  if (overrideSystemMessage) req.overrideSystemMessage = overrideSystemMessage;
  else if (extendSystemMessage) req.extendSystemMessage = extendSystemMessage;

  // Agent settings
  const mergedAgentSettings: any = { ...(agentSettings || {}) };
  if (model) mergedAgentSettings.model = model;
  if (useVision !== undefined) mergedAgentSettings.vision = !!useVision;
  if (highlightElements !== undefined) mergedAgentSettings.highlightElements = !!highlightElements;
  if (typeof maxAgentSteps === 'number') mergedAgentSettings.maxAgentSteps = maxAgentSteps;
  if (Object.keys(mergedAgentSettings).length) req.agentSettings = mergedAgentSettings;

  // Browser settings
  const browserSettings: any = {};
  if (saveBrowserData) browserSettings.saveBrowserData = true;
  if (useAdBlock !== undefined) browserSettings.useAdblock = !!useAdBlock;
  if (useProxy !== undefined) browserSettings.useProxy = !!useProxy;
  if (allowedDomains && allowedDomains.length) browserSettings.allowedDomains = allowedDomains;
  if (typeof browserViewportWidth === 'number') browserSettings.viewportWidth = browserViewportWidth;
  if (typeof browserViewportHeight === 'number') browserSettings.viewportHeight = browserViewportHeight;
  if (browserProfileId) browserSettings.browserProfileId = browserProfileId;
  if (Object.keys(browserSettings).length) req.browserSettings = browserSettings;

  if (includedFileNames && includedFileNames.length) req.includedFileNames = includedFileNames;
  if (secrets && Object.keys(secrets).length) req.secrets = secrets;

  // Create task via SDK
  const result = await buClient.tasks.create(req);
  return result; // { id, sessionId }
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


// ------------------- Browser Profile Management -------------------

/**
 * Create a Browser-Use profile.
 * Expected payload keys (per latest API spec):
 *   profile_name            – string (required)
 *   description             – string (optional)
 *   browser_viewport_width  – number (px)
 *   browser_viewport_height – number (px)
 *   persist                 – boolean (persist browser data)
 *   ad_blocker              – boolean
 *   proxy                   – boolean (enable proxy)
 *   proxy_country_code      – string ISO-3166 country code e.g. "us"
 */
export async function createBrowserProfile(payload: Record<string, any>) {
  const response = await axios.post(
    `${BASE_URL}/browser-profiles`,
    payload,
    { headers: getHeaders() }
  );
  return response.data; // Returns created profile object
}

// Delete an existing browser profile by ID
export async function deleteBrowserProfile(profileId: string) {
  const response = await axios.delete(
    `${BASE_URL}/browser-profiles/${encodeURIComponent(profileId)}`,
    { headers: getHeaders() }
  );
  return response.data;
}

// ------------------- Agent Profile Management -------------------

/**
 * Create a Browser-Use Agent Profile.
 * Expected payload keys (per latest API spec):
 *   name                            – string (required)
 *   description                     – string (optional)
 *   highlight_elements              – boolean
 *   max_agent_steps                 – number
 *   allowed_domains                 – string[]
 *   flash_mode                      – boolean
 *   thinking                        – boolean
 *   vision                          – boolean
 *   custom_system_prompt_extension  – string
 */
export async function createAgentProfile(payload: Record<string, any>) {
  const req = mapAgentProfilePayloadToSdk(payload);
  return buClient.agentProfiles.create(req);
}

/**
 * Update a Browser-Use Agent Profile by ID.
 * Only provided fields will be updated.
 */
export async function updateAgentProfile(profileId: string, payload: Record<string, any>) {
  const req = mapAgentProfilePayloadToSdk(payload);
  return buClient.agentProfiles.update(profileId, req);
}

// Delete an Agent Profile by ID
export async function deleteAgentProfile(profileId: string) {
  return buClient.agentProfiles.delete(profileId);
}

// ------------------- File Upload Management -------------------

/**
 * Request a presigned URL to upload a file to Browser-Use.
 * After uploading, use the returned file name in `included_file_names` when creating a task.
 * Docs: https://docs.browser-use.com/api-reference/upload-file-presigned-url
 */
export async function getFileUploadPresignedUrl({ fileName, contentType, data, filePath }: { fileName: string; contentType: string; data?: Buffer | Uint8Array; filePath?: string }): Promise<string> {
  // Step 1 – request presigned URL
  const presignResp = await axios.post(
    `${BASE_URL}/uploads/presigned-url`,
    { file_name: fileName, content_type: contentType },
    { headers: getHeaders() }
  );
  const { upload_url: uploadUrl, file_name: serverFileName } = presignResp.data as { upload_url: string; file_name: string };

  // Resolve bytes to upload (Buffer preferred, else read from path)
  let bytes: Buffer | Uint8Array;
  if (data) {
    bytes = data;
  } else if (filePath) {
    const fs = await import('fs');
    bytes = fs.readFileSync(filePath);
  } else {
    throw new Error('Either data or filePath must be provided');
  }

  // Step 2 – PUT upload
  const putResp = await axios.put(uploadUrl, bytes, {
    headers: { 'Content-Type': contentType },
    maxBodyLength: Infinity,
  });
  if (!(putResp.status >= 200 && putResp.status < 300)) {
    throw new Error(`File upload failed: HTTP ${putResp.status}`);
  }

  // Step 3 – return file name to include in tasks; if API didn't return a name, fall back to the original
  return serverFileName || fileName;
}
// You can add more functions for other endpoints as needed (e.g., scheduling, etc.) 
