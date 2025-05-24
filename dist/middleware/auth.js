"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.requireAuth = void 0;
exports.extractBearerToken = extractBearerToken;
const betterAuth_service_1 = require("../services/betterAuth.service");
const user_model_1 = __importDefault(require("../models/user.model"));
const node_1 = require("better-auth/node");
const requireAuth = async (req, res, next) => {
    const headers = (0, node_1.fromNodeHeaders)(req.headers);
    const userInfo = await betterAuth_service_1.betterAuthService.getSession(headers);
    if (!userInfo || !userInfo.email) {
        return res.status(401).json({ error: "Invalid or expired token" });
    }
    // Find the user in your DB
    const user = await user_model_1.default.findOne({ email: userInfo.email });
    if (!user) {
        return res.status(401).json({ error: "User not found" });
    }
    req.user = { _id: user._id.toString(), role: user.role };
    next();
};
exports.requireAuth = requireAuth;
function extractBearerToken(req, res, next) {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith("Bearer ")) {
        req.token = authHeader.substring(7); // Remove "Bearer "
    }
    next();
}
