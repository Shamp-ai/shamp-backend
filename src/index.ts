import dotenv from "dotenv";
dotenv.config({ path: __dirname + '/../.env' });
import express, { Request, Response } from "express";
import cors from 'cors';
import { connectDB } from "./lib/mongo";
import userRoutes from "./routes/user.routes";
import projectRoutes from "./routes/project.routes";
import personaRoutes from "./routes/persona.routes";
import { startScheduledTestRunWorker } from './services/scheduledTestRun.service';
import testScheduleRoutes from "./routes/testSchedule.routes";
import testRunRoutes from "./routes/testRun.routes";
import testRoutes from "./routes/test.routes";
import cron from 'node-cron';
import { extractUxUiBestPractices, runExtractUxUiBestPracticesController } from './services/firecrawl.service';
import batchPersonaRoutes from "./routes/batchPersona.routes";
import batchTestRoutes from "./routes/batchTest.routes";
import batchTestRunRoutes from "./routes/batchTestRun.routes";

const app = express();
const PORT = process.env.PORT || 4000;

app.use(express.json());
// Enable CORS for frontend on localhost:3000
app.use(cors({
  origin: 'http://localhost:3000',
  credentials: true,
  exposedHeaders: ['set-auth-token'],
}));

// Quick test route for extracting best practices
app.post('/api/firecrawl/extract-best-practices', runExtractUxUiBestPracticesController);

app.get("/health", (_req: Request, res: Response) => {
  res.status(200).json({ status: "ok" });
});

// Routes
app.use("/api/users", userRoutes);
app.use("/api/projects", projectRoutes);
app.use("/api/personas", personaRoutes);
app.use("/api/batchpersonas", batchPersonaRoutes);
app.use("/api/schedules", testScheduleRoutes);
app.use("/api/testruns", testRunRoutes);
app.use("/api/tests", testRoutes);
app.use("/api/batchtests", batchTestRoutes);
app.use("/api/batchtestruns", batchTestRunRoutes);

// Add email verification endpoint
app.get("/api/auth/verify-email", async (req: Request, res: Response) => {
  const { token, callbackURL } = req.query;
  try {
    if (!token || typeof token !== "string") {
      return res.status(400).send("Missing or invalid token");
    }
    // Use Better Auth API to verify the email
    const auth = (await import("./services/betterAuth.service")).betterAuthService;
    const result = await auth.verifyEmailToken(token);
    if (result.error) {
      return res.status(400).send(result.error.message || "Verification failed");
    }
    // Redirect to callbackURL if provided, else show success
    if (callbackURL && typeof callbackURL === "string") {
      return res.redirect(callbackURL);
    }
    return res.send("Email verified successfully!");
  } catch (err) {
    res.status(500).send("Internal server error");
  }
});

connectDB().then(() => {
  app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
  });
});

// Start the scheduled test run worker
startScheduledTestRunWorker(); 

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