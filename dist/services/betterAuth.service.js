"use strict";
// Service for Better Auth integration
// See: https://www.better-auth.com/docs/introduction
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.betterAuthService = void 0;
const better_auth_1 = require("better-auth");
const mongodb_1 = require("better-auth/adapters/mongodb");
const api_1 = require("better-auth/api");
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const user_model_1 = __importDefault(require("../models/user.model"));
const mongo_1 = require("../lib/mongo");
const resend_1 = require("resend");
const plugins_1 = require("better-auth/plugins");
// Send email using Resend
async function sendEmail({ to, subject, text, html }) {
    const resend = new resend_1.Resend(process.env.RESEND_API_KEY);
    const EMAIL_FROM = process.env.EMAIL_FROM || "onboarding@resend.dev";
    // Only include html or text if they are defined
    const emailOptions = {
        from: EMAIL_FROM,
        to: [to],
        subject,
    };
    if (html)
        emailOptions.html = html;
    if (text)
        emailOptions.text = text;
    const { error } = await resend.emails.send(emailOptions);
    if (error) {
        console.error("Resend email error:", error);
        throw new Error("Failed to send verification email");
    }
}
let authInstance = null;
function getAuth() {
    if (!authInstance) {
        const db = (0, mongo_1.getNativeDb)();
        if (!db)
            throw new Error("MongoDB is not connected yet.");
        authInstance = (0, better_auth_1.betterAuth)({
            database: (0, mongodb_1.mongodbAdapter)(db),
            emailAndPassword: {
                enabled: true,
                sendResetPassword: async ({ user, url, token }, request) => {
                    await sendEmail({
                        to: user.email,
                        subject: "Reset your password",
                        text: `Click the link to reset your password: ${url}`,
                        html: `<p>Click the link to reset your password: <a href='${url}'>Reset Password</a></p>`
                    });
                },
            },
            emailVerification: {
                sendVerificationEmail: async ({ user, url, token }, request) => {
                    // Set your frontend URL here:
                    const frontendLoginUrl = 'http://localhost:3000/login?verified=1';
                    const urlObj = new URL(url);
                    // Remove any existing callbackURL param
                    urlObj.searchParams.delete('callbackURL');
                    // Add your callbackURL
                    urlObj.searchParams.append('callbackURL', frontendLoginUrl);
                    const verifyUrl = urlObj.toString();
                    await sendEmail({
                        to: user.email,
                        subject: "Verify your email address",
                        text: `Click the link to verify your email: ${verifyUrl}`,
                        html: `<p>Click the link to verify your email: <a href='${verifyUrl}'>Verify Email</a></p>`
                    });
                },
            },
            socialProviders: {
                google: {
                    clientId: process.env.GOOGLE_CLIENT_ID,
                    clientSecret: process.env.GOOGLE_CLIENT_SECRET,
                    prompt: "select_account",
                },
            },
            plugins: [(0, plugins_1.bearer)()],
        });
    }
    return authInstance;
}
// According to docs, betterAuth is a configuration object, not a function
// Use betterAuth.api directly if available
exports.betterAuthService = {
    async emailSignup({ firstName, lastName, email, password, profilePicture, provider, invitedBy }) {
        try {
            // Send the raw password to Better Auth (do not hash)
            const auth = getAuth();
            const response = await auth.api.signUpEmail({
                body: {
                    email,
                    password, // send raw password
                    name: firstName + " " + lastName,
                    ...(profilePicture ? { image: profilePicture } : {}),
                },
            });
            const { user, token } = response;
            // Hash the password for local storage
            const hashedPassword = await bcryptjs_1.default.hash(password, 10);
            // Upsert user in local MongoDB with provider, role, hashed password, and invitedBy if provided
            await user_model_1.default.findOneAndUpdate({ email }, {
                email,
                provider: provider || 'email',
                firstName,
                lastName,
                profilePicture,
                role: invitedBy ? 'member' : 'admin',
                password: hashedPassword,
                ...(invitedBy ? { invitedBy } : {}),
            }, { upsert: true, new: true });
            return { user, token };
        }
        catch (error) {
            if (error instanceof api_1.APIError) {
                // Return a structured error for the controller to handle
                return { error: { message: error.message, status: error.status } };
            }
            throw error;
        }
    },
    async emailLogin({ email, password }) {
        try {
            const auth = getAuth();
            // Use Better Auth SDK's signInEmail method
            const response = await auth.api.signInEmail({
                body: {
                    email,
                    password,
                },
            });
            const { user, token } = response;
            // Check if emailVerified is false
            if (!user.emailVerified) {
                return { error: { message: "Please verify your email address before logging in." } };
            }
            return { user, token };
        }
        catch (error) {
            if (error instanceof api_1.APIError) {
                return { error: { message: error.message, status: error.status } };
            }
            return { error: { message: error.message } };
        }
    },
    async getSession(headers) {
        try {
            const auth = getAuth();
            const response = await auth.api.getSession({ headers });
            if (!response || !response.user)
                return null;
            return response.user;
        }
        catch (error) {
            return null;
        }
    },
    async verifyEmailToken(token) {
        try {
            const auth = getAuth();
            const result = await auth.api.verifyEmail({ query: { token } });
            return { success: true, result };
        }
        catch (error) {
            return { error: { message: error.message } };
        }
    },
    async sendPasswordResetEmail(email, redirectTo) {
        try {
            const auth = getAuth();
            await auth.api.forgetPassword({
                body: { email, redirectTo }
            });
            return { success: true };
        }
        catch (error) {
            if (error instanceof api_1.APIError) {
                return { error: { message: error.message, status: error.status } };
            }
            return { error: { message: error.message } };
        }
    },
    async resetPassword(token, newPassword) {
        try {
            const auth = getAuth();
            await auth.api.resetPassword({
                body: { newPassword, token }
            });
            return { success: true };
        }
        catch (error) {
            if (error instanceof api_1.APIError) {
                return { error: { message: error.message, status: error.status } };
            }
            return { error: { message: error.message } };
        }
    },
};
