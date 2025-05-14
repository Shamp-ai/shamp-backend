import express, { Request, Response } from "express";
import dotenv from "dotenv";
import { connectDB } from "./lib/mongo";
import userRoutes from "./routes/user.routes";

// Load environment variables from .env file in backend directory
dotenv.config({ path: __dirname + '/../.env' });
console.log("Loaded MONGODB_URI:", process.env.MONGODB_URI);

const app = express();
const PORT = process.env.PORT || 4000;

app.use(express.json());

app.get("/health", (_req: Request, res: Response) => {
  res.status(200).json({ status: "ok" });
});

app.use("/api/users", userRoutes);

connectDB().then(() => {
  app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
  });
}); 