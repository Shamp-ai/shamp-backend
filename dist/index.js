"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const dotenv_1 = __importDefault(require("dotenv"));
const mongo_1 = require("./lib/mongo");
const user_routes_1 = __importDefault(require("./routes/user.routes"));
const project_routes_1 = __importDefault(require("./routes/project.routes"));
const persona_routes_1 = __importDefault(require("./routes/persona.routes"));
const scheduledTestRun_service_1 = require("./services/scheduledTestRun.service");
// Load environment variables from .env file in backend directory
dotenv_1.default.config({ path: __dirname + '/../.env' });
const app = (0, express_1.default)();
const PORT = process.env.PORT || 4000;
app.use(express_1.default.json());
app.get("/health", (_req, res) => {
    res.status(200).json({ status: "ok" });
});
// Routes
app.use("/api/users", user_routes_1.default);
app.use("/api/projects", project_routes_1.default);
app.use("/api/personas", persona_routes_1.default);
// Add email verification endpoint
app.get("/api/auth/verify-email", async (req, res) => {
    const { token, callbackURL } = req.query;
    try {
        if (!token || typeof token !== "string") {
            return res.status(400).send("Missing or invalid token");
        }
        // Use Better Auth API to verify the email
        const auth = (await Promise.resolve().then(() => __importStar(require("./services/betterAuth.service")))).betterAuthService;
        const result = await auth.verifyEmailToken(token);
        if (result.error) {
            return res.status(400).send(result.error.message || "Verification failed");
        }
        // Redirect to callbackURL if provided, else show success
        if (callbackURL && typeof callbackURL === "string") {
            return res.redirect(callbackURL);
        }
        return res.send("Email verified successfully!");
    }
    catch (err) {
        res.status(500).send("Internal server error");
    }
});
(0, mongo_1.connectDB)().then(() => {
    app.listen(PORT, () => {
        console.log(`Server running on port ${PORT}`);
    });
});
// Start the scheduled test run worker
(0, scheduledTestRun_service_1.startScheduledTestRunWorker)();
