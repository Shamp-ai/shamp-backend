import dotenv from "dotenv";
dotenv.config({ path: __dirname + '/../.env' });
import express, { Request, Response } from "express";
import cors from 'cors';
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
import jwt from "jsonwebtoken";
import User from "./models/user.model";
// Autumn billing handler
import { autumnHandler } from "autumn-js/express";
import { fromNodeHeaders } from "better-auth/node"; // reused util for header conversion (optional)

const app = express();
const server = createServer(app);
const io = new SocketIOServer(server, {
  cors: {
    origin: 'http://localhost:3000',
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
    const payload = jwt.verify(token, process.env.JWT_SECRET!);
    // Optionally fetch user from DB
    const user = await User.findById((payload as any).userId);
    if (!user) {
      return next(new Error("Authentication error: User not found"));
    }
    // Attach user info to socket
    (socket as any).user = { _id: user._id.toString(), role: user.role };
    next();
  } catch (err) {
    next(new Error("Authentication error: Invalid or expired token"));
  }
});

app.set('io', io);
const PORT = process.env.PORT || 4000;

app.use(express.json());
// Enable CORS for frontend on localhost:3000
app.use(cors({
  origin: 'http://localhost:3000',
  credentials: true,
  exposedHeaders: ['set-auth-token'],
}));

// Quick test routes for Firecrawl
app.post('/api/firecrawl/extract-best-practices', runExtractUxUiBestPracticesController);
app.post('/api/firecrawl/extract-single', runExtractBestPracticeFromUrlController);

app.get("/health", (_req: Request, res: Response) => {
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

// ---------------- Autumn billing endpoints ----------------
// Expose /api/autumn/attach | check | track for client SDK calls
app.use(
  "/api/autumn",
  autumnHandler({
    identify: async (req) => {
      // Derive user from JWT Bearer (same secret used elsewhere)
      let user = null;
      const authHeader = req.headers.authorization;
      if (authHeader && authHeader.startsWith("Bearer ")) {
        const token = authHeader.substring(7);
        try {
          const payload: any = jwt.verify(token, process.env.JWT_SECRET!);
          user = await User.findById(payload.userId).select("_id firstName lastName email");
        } catch {/* ignore */}
      }
      return {
        customerId: user ? user._id.toString() : undefined,
        customerData: user
          ? { name: `${user.firstName} ${user.lastName}`.trim(), email: user.email }
          : undefined,
      };
    },
  })
);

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