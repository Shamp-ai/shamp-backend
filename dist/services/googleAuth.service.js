"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getGoogleAuthUrl = getGoogleAuthUrl;
exports.getGoogleUser = getGoogleUser;
const google_auth_library_1 = require("google-auth-library");
const clientId = process.env.GOOGLE_CLIENT_ID;
const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
const redirectUri = process.env.GOOGLE_REDIRECT_URI;
const oAuth2Client = new google_auth_library_1.OAuth2Client(clientId, clientSecret, redirectUri);
function getGoogleAuthUrl(state) {
    return oAuth2Client.generateAuthUrl({
        access_type: 'offline',
        scope: ['profile', 'email'],
        prompt: 'select_account',
        state,
    });
}
async function getGoogleUser(code) {
    const { tokens } = await oAuth2Client.getToken(code);
    oAuth2Client.setCredentials(tokens);
    const ticket = await oAuth2Client.verifyIdToken({
        idToken: tokens.id_token,
        audience: clientId,
    });
    const payload = ticket.getPayload();
    return {
        email: payload?.email,
        name: payload?.name,
        picture: payload?.picture,
        googleId: payload?.sub,
        emailVerified: payload?.email_verified,
    };
}
