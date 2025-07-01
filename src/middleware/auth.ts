import { Request, Response, NextFunction } from "express";
import { betterAuthService } from "../services/betterAuth.service";
import User from "../models/user.model";
import { fromNodeHeaders } from "better-auth/node";
import jwt from "jsonwebtoken";

export const requireAuth = async (req: Request, res: Response, next: NextFunction) => {
  // 1. Check for Bearer JWT
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith("Bearer ")) {
    const token = authHeader.substring(7);
    try {
      const payload = jwt.verify(token, process.env.JWT_SECRET!);
      // Find the user in your DB
      const user = await User.findById((payload as any).userId);
      if (!user) return res.status(401).json({ error: "User not found" });
      req.user = { _id: user._id.toString(), role: user.role, invitedBy: user.invitedBy };
      return next();
    } catch (err) {
      console.error('JWT verification error:', err);
    return res.status(401).json({ error: "Invalid or expired token" });
  }
  }
  // No valid JWT found
  return res.status(401).json({ error: "Invalid or expired token" });
};

export function extractBearerToken(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith("Bearer ")) {
    req.token = authHeader.substring(7); // Remove "Bearer "
  }
  next();
} 