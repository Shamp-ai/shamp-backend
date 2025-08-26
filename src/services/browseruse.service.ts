import axios from 'axios';
import BrowserUse from 'browser-use-sdk';

const BROWSER_USE_API_KEY = process.env.BROWSER_USE_API_KEY!;
const BASE_URL = 'https://api.browser-use.com/api/v1'; // v1 endpoints (tasks, profiles v1, uploads, etc.)

function getHeaders() {
  return {
    'Authorization': `Bearer ${BROWSER_USE_API_KEY}`,
    'Content-Type': 'application/json',
  };
}

// Initialize Browser Use SDK client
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

// Start a new browser automation task
export async function runBrowserUseTask({
  task,
  llm,
  startUrl,
  agentProfileId,
  browserSessionId,
  browserProfileId,
  includedFileNames,
  secrets,
}: {
  task: string;
  llm?: string;
  startUrl?: string;
  agentProfileId?: string;
  browserSessionId?: string;
  browserProfileId?: string;
  includedFileNames?: string[];
  secrets?: Record<string, string>;
}) {
  // Build SDK request (camelCase) – see https://docs.browser-use.com/api-reference/tasks/create-task
  const req: any = { task };
  // System message is handled via Agent Profiles; not set per task

  // Agent settings
  const agentSettings: any = {};
  if (llm) agentSettings.llm = llm;
  if (startUrl) agentSettings.startUrl = startUrl;
  if (agentProfileId) agentSettings.profileId = agentProfileId;
  // Some SDK/runtime versions read secrets at top-level; others allow agentSettings.secrets.
  // To maximize compatibility, include in both if provided.
  if (secrets && Object.keys(secrets).length) agentSettings.secrets = secrets;
  if (Object.keys(agentSettings).length) req.agentSettings = agentSettings;

  // Browser settings
  const browserSettings: any = {};
  if (browserSessionId) browserSettings.sessionId = browserSessionId;
  if (browserProfileId) browserSettings.profileId = browserProfileId;
  if (Object.keys(browserSettings).length) req.browserSettings = browserSettings;

  if (includedFileNames && includedFileNames.length) req.includedFileNames = includedFileNames;
  if (secrets && Object.keys(secrets).length) req.secrets = secrets;

  // Create task via SDK
  const result = await buClient.tasks.create(req);
  return result; // { id, sessionId }
}

// Get task status/details
export async function getBrowserUseTask(taskId: string) {
  // Use SDK retrieval per docs: https://docs.browser-use.com/api-reference/tasks/retrieve-task
  const result = await buClient.tasks.retrieve(taskId);
  return result;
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

// Get task screenshots (legacy v1 endpoint; steps now include screenshotUrl)
export async function getBrowserUseTaskScreenshots(taskId: string) {
  const response = await axios.get(`${BASE_URL}/task/${taskId}/screenshots`, { headers: getHeaders() });
  return response.data;
}

// Get task GIF
export async function getBrowserUseTaskGif(taskId: string) {
  const response = await axios.get(`${BASE_URL}/task/${taskId}/gif`, { headers: getHeaders() });
  return response.data;
}

// Get session info by sessionId via SDK
export async function getBrowserUseSession(sessionId: string) {
  return buClient.sessions.retrieve(sessionId);
}

// Get recording/public share via session (derive from task -> session)
export async function getBrowserUseTaskMedia(taskId: string): Promise<{ recordUrl?: string; publicShareUrl?: string }> {
  const task = await buClient.tasks.retrieve(taskId);
  const sessionId = (task as any)?.sessionId as string | undefined;
  if (!sessionId) return {};
  const session = await buClient.sessions.retrieve(sessionId);
  const s: any = session as any;
  return { recordUrl: s?.recordUrl, publicShareUrl: s?.publicShareUrl };
}

// Stop a running task (correct endpoint)
export async function stopBrowserUseTask(taskId: string) {
  // SDK: https://docs.browser-use.com/api-reference/tasks/update-task
  return buClient.tasks.update(taskId, { action: 'stop' });
}

// Pause a running task (correct endpoint)
export async function pauseBrowserUseTask(taskId: string) {
  return buClient.tasks.update(taskId, { action: 'pause' });
}

// Resume a paused task (correct endpoint)
export async function resumeBrowserUseTask(taskId: string) {
  return buClient.tasks.update(taskId, { action: 'resume' });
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
