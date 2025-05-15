import { Request, Response, NextFunction } from "express";
import { betterAuthService } from "../services/betterAuth.service";
import User from "../models/user.model";
import { fromNodeHeaders } from "better-auth/node";

export const requireAuth = async (req: Request, res: Response, next: NextFunction) => {
  const headers = fromNodeHeaders(req.headers);
  const userInfo = await betterAuthService.getSession(headers);
  if (!userInfo || !userInfo.email) {
    return res.status(401).json({ error: "Invalid or expired token" });
  }
  // Find the user in your DB
  const user = await User.findOne({ email: userInfo.email });
  if (!user) {
    return res.status(401).json({ error: "User not found" });
  }
  req.user = { _id: user._id.toString(), role: user.role };
  next();
};

export function extractBearerToken(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith("Bearer ")) {
    req.token = authHeader.substring(7); // Remove "Bearer "
  }
  next();
} 