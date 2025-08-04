import dotenv from "dotenv";
dotenv.config({ path: __dirname + '/../.env' });
import express, { Request, Response } from "express";
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { attachCsrfCookie, requireCsrf } from './middleware/csrf';
import rateLimit from 'express-rate-limit';
import { createServer } from 'http';
import { Server as SocketIOServer } from 'socket.io';
import { connectDB } from "./lib/mongo";
import userRoutes from "./routes/user.routes";
import projectRoutes from "./routes/project.routes";
import personaRoutes from "./routes/persona.routes";
import { startScheduledTestRunWorker } from './services/scheduledTestRun.service';
import testScheduleRoutes from "./routes/testSchedule.routes";
import testRunRoutes from "./routes/testRun.routes";
import testRoutes from "./routes/test.routes";
import cron from 'node-cron';
import { extractUxUiBestPractices, runExtractUxUiBestPracticesController, runExtractBestPracticeFromUrlController } from './services/firecrawl.service';
import batchPersonaRoutes from "./routes/batchPersona.routes";
import batchTestRoutes from "./routes/batchTest.routes";
import batchTestRunRoutes from "./routes/batchTestRun.routes";
import notificationRoutes from "./routes/notification.routes";
import issueRoutes from "./routes/issue.routes";
import linkRoutes from "./routes/link.routes";
import searchRoutes from "./routes/search.routes";
import ttsRoutes from "./routes/tts.routes";
import jwt from "jsonwebtoken";
import User from "./models/user.model";
import billingRoutes from "./routes/billing.routes";

const app = express();
const server = createServer(app);
const io = new SocketIOServer(server, {
  cors: {
    origin: process.env.FRONTEND_URL || 'http://localhost:3000',
    credentials: true,
  },
});

// Socket.IO authentication middleware
io.use(async (socket, next) => {
  try {
    let token = socket.handshake.auth?.token as string | undefined;
    // Fallback to auth cookie when no token sent explicitly
    if (!token && socket.handshake.headers?.cookie) {
      const cookieHeader = socket.handshake.headers.cookie;
      const parsed: Record<string,string> = {};
      cookieHeader.split(';').forEach(part => {
        const [k,v] = part.trim().split('=');
        if (k) parsed[k] = decodeURIComponent(v||'');
      });
      token = parsed['auth'];
    }
    if (!token) {
      return next(new Error("Authentication error: No token provided"));
    }
    const payload = jwt.verify(token, process.env.JWT_SECRET!);
    // Optionally fetch user from DB
    const user = await User.findById((payload as any).userId);
    if (!user) {
      return next(new Error("Authentication error: User not found"));
    }
    // Attach user info to socket
    (socket as any).user = { _id: (user as any)._id.toString() };
    next();
  } catch (err) {
    next(new Error("Authentication error: Invalid or expired token"));
  }
});

app.set('io', io);
const PORT = process.env.PORT || 4000;

// Increase JSON body limit to accommodate file uploads (max ~75MB)
app.use(express.json({ limit: '75mb' }));
// Parse cookies
app.use(cookieParser());
// Set CSRF cookie if missing
app.use(attachCsrfCookie);
// Security middleware
app.use(helmet());
// Enable CORS for frontend (must run before CSRF so all responses include CORS headers)
app.use(cors({
  origin: process.env.FRONTEND_URL || 'http://localhost:3000',
  credentials: true,
  exposedHeaders: ['set-auth-token'],
}));

// CSRF validation for non-safe methods (runs after CORS)
app.use(requireCsrf);

// Selective rate-limiting
// 1. Auth-related routes: protect against brute-force
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10,                 // 10 attempts per IP
  standardHeaders: true,
  legacyHeaders: false,
});

// 2. Password reset endpoints: tighter limit
const pwLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
});

// 3. TTS generation (fallback – we already have custom limiter middleware)
const ttsLimiter = rateLimit({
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
app.post('/api/firecrawl/extract-best-practices', runExtractUxUiBestPracticesController);
app.post('/api/firecrawl/extract-single', runExtractBestPracticeFromUrlController);

app.get("/api/health", (_req: Request, res: Response) => {
  res.status(200).json({ status: "ok" });
});

// Routes
app.use("/api/users", userRoutes);
app.use("/api/projects", projectRoutes);
app.use("/api/personas", personaRoutes);
app.use("/api/batchpersonas", batchPersonaRoutes);
app.use("/api/testschedules", testScheduleRoutes);
app.use("/api/testruns", testRunRoutes);
app.use("/api/tests", testRoutes);
app.use("/api/batchtests", batchTestRoutes);
app.use("/api/batchtestruns", batchTestRunRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/issues", issueRoutes);
app.use("/api/search", searchRoutes);
app.use("/api/tts", ttsRoutes);
app.use("/api/billing", billingRoutes);

// Short link redirects (no CSRF needed, public)
app.use("/l", linkRoutes);

connectDB().then(() => {
  server.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
  });
});

// Start the scheduled test run worker and give it the io instance so it can
// broadcast real-time updates when a scheduled run starts.
startScheduledTestRunWorker(io);

// Schedule to run every Sunday at 2am
cron.schedule('0 2 * * 0', async () => {
  try {
    console.log('Running weekly UX/UI best practices extraction...');
    await extractUxUiBestPractices();
    console.log('Best practices updated.');
  } catch (err) {
    console.error('Error updating best practices:', err);
  }
}); 