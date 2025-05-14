import { Request, Response } from "express";
import User from "../models/user.model";
import { betterAuthService } from "../services/betterAuth.service";
import { validatePassword, capitalizeName } from "../utils/validation";

export const createUserAccount = async (req: Request, res: Response) => {
  try {
    let { firstName, lastName, email, password, profilePicture } = req.body;
    // Input validation
    if (!firstName || !lastName || !email || !password) {
      return res.status(400).json({ error: "firstName, lastName, email, and password are required." });
    }
    // Password validation
    if (!validatePassword(password)) {
      return res.status(400).json({
        error: "Password must be at least 8 characters and include lowercase, uppercase, number, and special character."
      });
    }
    // Capitalize first and last names
    firstName = capitalizeName(firstName);
    lastName = capitalizeName(lastName);
    // Check if user already exists
    const existingUser = await User.findOne({ email });
    if (existingUser) {
      return res.status(409).json({ error: "An account with this email already exists." });
    }
    // Ensure provider is set to 'email'
    const result = await betterAuthService.emailSignup({ firstName, lastName, email, password, profilePicture, provider: 'email' });
    if (result.error) {
      const status = Number(result.error.status);
      return res.status(Number.isNaN(status) ? 400 : status).json({ error: result.error.message });
    }
    return res.status(201).json(result);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

export const getUsers = async (req: Request, res: Response) => {
  try {
    if (!req.user) return res.status(401).json({ error: "Not authenticated" });
    // Fetch the user from DB to check role
    const currentUser = await User.findById(req.user._id);
    if (!currentUser || currentUser.role !== "admin") {
      return res.status(403).json({ error: "Forbidden: Admins only." });
    }
    const users = await User.find();
    res.json(users);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

export const updateUser = async (req: Request, res: Response) => {
  try {
    const user = await User.findByIdAndUpdate(req.params.id, req.body, { new: true });
    if (!user) return res.status(404).json({ error: "User not found" });
    res.json(user);
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
};

export const deleteUser = async (req: Request, res: Response) => {
  try {
    const user = await User.findByIdAndDelete(req.params.id);
    if (!user) return res.status(404).json({ error: "User not found" });
    res.json({ message: "User deleted" });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

export const getCurrentUser = async (req: Request, res: Response) => {
  try {
    if (!req.user) return res.status(401).json({ error: "Not authenticated" });
    const user = await User.findById(req.user._id);
    if (!user) return res.status(404).json({ error: "User not found" });
    const userObj = user.toObject();
    delete userObj.password;
    res.json(userObj);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

export const emailLogin = async (req: Request, res: Response) => {
  const { email, password } = req.body;
  if (!email || !password) {
    return res.status(400).json({ error: "Email and password are required." });
  }
  const result = await betterAuthService.emailLogin({ email, password });
  if (result.error) {
    return res.status(400).json({ error: result.error.message });
  }
  return res.status(200).json(result);
};

export const syncUser = async (req: Request, res: Response) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({ error: "No token provided" });
    }
    const token = authHeader.split(" ")[1];
    const userInfo = await betterAuthService.getSession(token);
    if (!userInfo) {
      return res.status(401).json({ error: "Invalid or expired token" });
    }
    // Upsert user in MongoDB
    const user = await User.findOneAndUpdate(
      { email: userInfo.email },
      {
        email: userInfo.email,
        firstName: userInfo.name?.split(" ")[0] || "",
        lastName: userInfo.name?.split(" ")[1] || "",
        profilePicture: userInfo.image,
        provider: "google",
        role: "admin", // or logic to determine role
      },
      { upsert: true, new: true }
    );
    res.json({ user });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
}; 