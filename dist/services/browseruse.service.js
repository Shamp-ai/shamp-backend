"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.runBrowserUseTask = runBrowserUseTask;
exports.getBrowserUseTask = getBrowserUseTask;
exports.getBrowserUseTaskStatus = getBrowserUseTaskStatus;
exports.getBrowserUseTaskScreenshots = getBrowserUseTaskScreenshots;
exports.getBrowserUseTaskGif = getBrowserUseTaskGif;
exports.getBrowserUseTaskMedia = getBrowserUseTaskMedia;
exports.stopBrowserUseTask = stopBrowserUseTask;
exports.pauseBrowserUseTask = pauseBrowserUseTask;
exports.resumeBrowserUseTask = resumeBrowserUseTask;
exports.deleteBrowserProfileForUser = deleteBrowserProfileForUser;
const axios_1 = __importDefault(require("axios"));
const BROWSER_USE_API_KEY = process.env.BROWSER_USE_API_KEY;
const BASE_URL = 'https://api.browser-use.com/api/v1';
function getHeaders() {
    return {
        'Authorization': `Bearer ${BROWSER_USE_API_KEY}`,
        'Content-Type': 'application/json',
    };
}
// Helper to handle system message logic
function applySystemMessageOptions(payload, extendSystemMessage, overrideSystemMessage) {
    if (overrideSystemMessage) {
        payload.override_system_message = overrideSystemMessage;
        // If override is set, do not set extend
        delete payload.extend_system_message;
    }
    else if (extendSystemMessage) {
        payload.extend_system_message = extendSystemMessage;
    }
}
// Start a new browser automation task
async function runBrowserUseTask({ task, model = 'gpt-4o', useVision = true, extendSystemMessage, overrideSystemMessage, messageContext, browserSettings, // Pass browser settings (e.g., { user_data_dir: null })
agentSettings, // Pass agent settings if needed
saveBrowserData = false, useAdBlock = true, useProxy = false, highlightElements = false, secrets, allowedDomains, browserViewportWidth, browserViewportHeight, maxAgentSteps, }) {
    const payload = {
        task,
        model,
        use_vision: useVision,
    };
    applySystemMessageOptions(payload, extendSystemMessage, overrideSystemMessage);
    if (messageContext)
        payload.message_context = messageContext;
    if (browserSettings)
        payload.browser_settings = browserSettings;
    if (agentSettings)
        payload.agent_settings = agentSettings;
    payload.save_browser_data = !!saveBrowserData;
    if (useAdBlock)
        payload.use_adblock = useAdBlock;
    if (useProxy)
        payload.use_proxy = useProxy;
    payload.highlight_elements = !!highlightElements;
    if (secrets && Object.keys(secrets).length)
        payload.secrets = secrets;
    if (allowedDomains && allowedDomains.length)
        payload.allowed_domains = allowedDomains;
    if (typeof browserViewportWidth === 'number')
        payload.browser_viewport_width = browserViewportWidth;
    if (typeof browserViewportHeight === 'number')
        payload.browser_viewport_height = browserViewportHeight;
    if (typeof maxAgentSteps === 'number')
        payload.max_agent_steps = maxAgentSteps;
    // To guarantee a fresh session, pass browserSettings: { user_data_dir: null }
    const response = await axios_1.default.post(`${BASE_URL}/run-task`, payload, { headers: getHeaders() });
    return response.data; // Contains taskId, live_url, etc.
}
// Get task status/details
async function getBrowserUseTask(taskId) {
    const response = await axios_1.default.get(`${BASE_URL}/task/${taskId}`, { headers: getHeaders() });
    return response.data;
}
// Get task status (status only)
async function getBrowserUseTaskStatus(taskId) {
    const response = await axios_1.default.get(`${BASE_URL}/task/${taskId}/status`, { headers: getHeaders() });
    // If the response is a string, wrap it in an object
    if (typeof response.data === 'string') {
        return { status: response.data };
    }
    return response.data;
}
// Get task screenshots (correct endpoint)
async function getBrowserUseTaskScreenshots(taskId) {
    const response = await axios_1.default.get(`${BASE_URL}/task/${taskId}/screenshots`, { headers: getHeaders() });
    return response.data;
}
// Get task GIF
async function getBrowserUseTaskGif(taskId) {
    const response = await axios_1.default.get(`${BASE_URL}/task/${taskId}/gif`, { headers: getHeaders() });
    return response.data;
}
// Get task media
async function getBrowserUseTaskMedia(taskId) {
    const response = await axios_1.default.get(`${BASE_URL}/task/${taskId}/media`, { headers: getHeaders() });
    return response.data;
}
// Stop a running task (correct endpoint)
async function stopBrowserUseTask(taskId) {
    // API expects task_id in query string. No JSON body required.
    return axios_1.default.put(`${BASE_URL}/stop-task?task_id=${encodeURIComponent(taskId)}`, null, { headers: getHeaders() });
}
// Pause a running task (correct endpoint)
async function pauseBrowserUseTask(taskId) {
    return axios_1.default.put(`${BASE_URL}/pause-task?task_id=${encodeURIComponent(taskId)}`, null, { headers: getHeaders() });
}
// Resume a paused task (correct endpoint)
async function resumeBrowserUseTask(taskId) {
    return axios_1.default.put(`${BASE_URL}/resume-task?task_id=${encodeURIComponent(taskId)}`, null, { headers: getHeaders() });
}
// Delete the stored browser profile for the authenticated Browser-Use user.
// Useful to ensure each test starts with a clean slate, especially when
// credentials or saved session data may interfere with subsequent runs.
// Docs: https://docs.browser-use.com/cloud/api-v10/delete-browser-profile-for-user
async function deleteBrowserProfileForUser() {
    const response = await axios_1.default.post(`${BASE_URL}/delete-browser-profile-for-user`, null, { headers: getHeaders() });
    return response.data;
}
// You can add more functions for other endpoints as needed (e.g., scheduling, etc.) 
