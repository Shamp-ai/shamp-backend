"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const dotenv_1 = __importDefault(require("dotenv"));
dotenv_1.default.config({ path: __dirname + '/../.env' });
const express_1 = __importDefault(require("express"));
const cors_1 = __importDefault(require("cors"));
const helmet_1 = __importDefault(require("helmet"));
const cookie_parser_1 = __importDefault(require("cookie-parser"));
const express_rate_limit_1 = __importDefault(require("express-rate-limit"));
const http_1 = require("http");
const socket_io_1 = require("socket.io");
const mongo_1 = require("./lib/mongo");
const user_routes_1 = __importDefault(require("./routes/user.routes"));
const project_routes_1 = __importDefault(require("./routes/project.routes"));
const persona_routes_1 = __importDefault(require("./routes/persona.routes"));
const scheduledTestRun_service_1 = require("./services/scheduledTestRun.service");
const testSchedule_routes_1 = __importDefault(require("./routes/testSchedule.routes"));
const testRun_routes_1 = __importDefault(require("./routes/testRun.routes"));
const test_routes_1 = __importDefault(require("./routes/test.routes"));
const node_cron_1 = __importDefault(require("node-cron"));
const firecrawl_service_1 = require("./services/firecrawl.service");
const batchPersona_routes_1 = __importDefault(require("./routes/batchPersona.routes"));
const batchTest_routes_1 = __importDefault(require("./routes/batchTest.routes"));
const batchTestRun_routes_1 = __importDefault(require("./routes/batchTestRun.routes"));
const notification_routes_1 = __importDefault(require("./routes/notification.routes"));
const issue_routes_1 = __importDefault(require("./routes/issue.routes"));
const search_routes_1 = __importDefault(require("./routes/search.routes"));
const tts_routes_1 = __importDefault(require("./routes/tts.routes"));
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const user_model_1 = __importDefault(require("./models/user.model"));
const billing_routes_1 = __importDefault(require("./routes/billing.routes"));
const app = (0, express_1.default)();
const server = (0, http_1.createServer)(app);
const io = new socket_io_1.Server(server, {
    cors: {
        origin: process.env.FRONTEND_URL || 'http://localhost:3000',
        credentials: true,
    },
});
// Socket.IO authentication middleware
io.use(async (socket, next) => {
    try {
        const token = socket.handshake.auth?.token;
        if (!token) {
            return next(new Error("Authentication error: No token provided"));
        }
        const payload = jsonwebtoken_1.default.verify(token, process.env.JWT_SECRET);
        // Optionally fetch user from DB
        const user = await user_model_1.default.findById(payload.userId);
        if (!user) {
            return next(new Error("Authentication error: User not found"));
        }
        // Attach user info to socket
        socket.user = { _id: user._id.toString() };
        next();
    }
    catch (err) {
        next(new Error("Authentication error: Invalid or expired token"));
    }
});
app.set('io', io);
const PORT = process.env.PORT || 4000;
app.use(express_1.default.json());
// Parse cookies
app.use((0, cookie_parser_1.default)());
// Security middleware
app.use((0, helmet_1.default)());
// Selective rate-limiting
// 1. Auth-related routes: protect against brute-force
const authLimiter = (0, express_rate_limit_1.default)({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 5, // 5 attempts per IP
    standardHeaders: true,
    legacyHeaders: false,
});
// 2. Password reset endpoints: tighter limit
const pwLimiter = (0, express_rate_limit_1.default)({
    windowMs: 15 * 60 * 1000,
    max: 5,
    standardHeaders: true,
    legacyHeaders: false,
});
// 3. TTS generation (fallback – we already have custom limiter middleware)
const ttsLimiter = (0, express_rate_limit_1.default)({
    windowMs: 60 * 1000, // 1 minute
    max: 5,
    standardHeaders: true,
    legacyHeaders: false,
});
// Mount the selective limiters before routers
app.use('/api/users/login', authLimiter);
app.use('/api/users/create-account', authLimiter);
app.use('/api/users/forgot-password', pwLimiter);
app.use('/api/users/reset-password', pwLimiter);
app.use('/api/tts', ttsLimiter);
// Enable CORS for frontend
app.use((0, cors_1.default)({
    origin: process.env.FRONTEND_URL || 'http://localhost:3000',
    credentials: true,
    exposedHeaders: ['set-auth-token'],
}));
// Trust proxy so req.secure works behind load balancer
if (process.env.NODE_ENV === 'production') {
    app.set('trust proxy', 1);
    app.use((req, res, next) => {
        if (!req.secure) {
            return res.redirect(`https://${req.headers.host}${req.url}`);
        }
        next();
    });
}
// Quick test routes for Firecrawl
app.post('/api/firecrawl/extract-best-practices', firecrawl_service_1.runExtractUxUiBestPracticesController);
app.post('/api/firecrawl/extract-single', firecrawl_service_1.runExtractBestPracticeFromUrlController);
app.get("/health", (_req, res) => {
    res.status(200).json({ status: "ok" });
});
// Routes
app.use("/api/users", user_routes_1.default);
app.use("/api/projects", project_routes_1.default);
app.use("/api/personas", persona_routes_1.default);
app.use("/api/batchpersonas", batchPersona_routes_1.default);
app.use("/api/testschedules", testSchedule_routes_1.default);
app.use("/api/testruns", testRun_routes_1.default);
app.use("/api/tests", test_routes_1.default);
app.use("/api/batchtests", batchTest_routes_1.default);
app.use("/api/batchtestruns", batchTestRun_routes_1.default);
app.use("/api/notifications", notification_routes_1.default);
app.use("/api/issues", issue_routes_1.default);
app.use("/api/search", search_routes_1.default);
app.use("/api/tts", tts_routes_1.default);
app.use("/api/billing", billing_routes_1.default);
(0, mongo_1.connectDB)().then(() => {
    server.listen(PORT, () => {
        console.log(`Server running on port ${PORT}`);
    });
});
// Start the scheduled test run worker and give it the io instance so it can
// broadcast real-time updates when a scheduled run starts.
(0, scheduledTestRun_service_1.startScheduledTestRunWorker)(io);
// Schedule to run every Sunday at 2am
node_cron_1.default.schedule('0 2 * * 0', async () => {
    try {
        console.log('Running weekly UX/UI best practices extraction...');
        await (0, firecrawl_service_1.extractUxUiBestPractices)();
        console.log('Best practices updated.');
    }
    catch (err) {
        console.error('Error updating best practices:', err);
    }
});
