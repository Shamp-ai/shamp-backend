"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.handleUnexpectedError = handleUnexpectedError;
/**
 * Logs the full error server-side and sends a safe 500 response to the client.
 * @param res Express response
 * @param err Unknown error caught
 * @param clientMessage Message to send to client (defaults to generic)
 */
function handleUnexpectedError(res, err, clientMessage = 'Internal server error') {
    console.error(err);
    res.status(500).json({ error: clientMessage });
}
