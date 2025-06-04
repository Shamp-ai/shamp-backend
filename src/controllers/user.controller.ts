import { Request, Response } from "express";
import User from "../models/user.model";
import { betterAuthService } from "../services/betterAuth.service";
import { validatePassword, capitalizeName } from "../utils/validation";
import { fromNodeHeaders } from "better-auth/node";
import jwt from 'jsonwebtoken';
import { Resend } from 'resend';
import NodeCache from 'node-cache';
import cookie from 'cookie';

const cache = new NodeCache({ stdTTL: 600 }); // 10 minutes TTL

const INVITE_SECRET = process.env.INVITE_SECRET || 'supersecret';

export const createUserAccount = async (req: Request, res: Response) => {
  try {
    let { firstName, lastName, email, password, profilePicture, invitedBy } = req.body;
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
    const result = await betterAuthService.emailSignup({ firstName, lastName, email, password, profilePicture, provider: 'email', invitedBy });
    if (result.error) {
      const status = Number(result.error.status);
      return res.status(Number.isNaN(status) ? 400 : status).json({ error: result.error.message });
    }
    // Invalidate cache for the admin group if invitedBy is present (member) or for self (admin)
    if (invitedBy) {
      cache.del(`users:${invitedBy}`);
    } else if (result.user && result.user.id) {
      cache.del(`users:${result.user.id}`);
    }
    return res.status(201).json(result);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

export const getUsers = async (req: Request, res: Response) => {
  try {
    if (!req.user) return res.status(401).json({ error: "Not authenticated" });
    // Fetch the user from DB to check role and admin group
    const currentUser = await User.findById(req.user._id);
    if (!currentUser || currentUser.role !== "admin" || currentUser.invitedBy) {
      // Only root admin (admin with no invitedBy) can access
      return res.status(403).json({ error: "Forbidden: Only the admin of an admin group can access this." });
    }
    const adminId = currentUser._id.toString();
    const cacheKey = `users:${adminId}`;
    const cached = cache.get(cacheKey);
    if (cached) {
      return res.json(cached);
    }
    // Return the admin and all their members
    const users = await User.find({
      $or: [
        { _id: currentUser._id },
        { invitedBy: currentUser._id }
      ]
    });
    cache.set(cacheKey, users);
    res.json(users);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

export const updateUser = async (req: Request, res: Response) => {
  try {
    if (!req.user || req.user._id.toString() !== req.params.id) {
      return res.status(403).json({ error: "Forbidden: You can only update your own details." });
    }
    const user = await User.findByIdAndUpdate(req.params.id, req.body, { new: true });
    if (!user) return res.status(404).json({ error: "User not found" });
    // Invalidate cache for the admin group if user is a member, or for self if admin
    if (user.invitedBy) {
      cache.del(`users:${user.invitedBy}`);
    } else {
      cache.del(`users:${user._id}`);
    }
    res.json(user);
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
};

export const deleteUser = async (req: Request, res: Response) => {
  try {
    if (!req.user) return res.status(401).json({ error: "Not authenticated" });
    // Fetch the requesting user and ensure they are a root admin
    const currentUser = await User.findById(req.user._id);
    if (!currentUser || currentUser.role !== "admin" || currentUser.invitedBy) {
      return res.status(403).json({ error: "Forbidden: Only the admin of an admin group can delete users in their group." });
    }
    // Fetch the user to be deleted
    const userToDelete = await User.findById(req.params.id);
    if (!userToDelete) return res.status(404).json({ error: "User not found" });
    // Prevent admin from deleting themselves
    if (userToDelete._id.toString() === currentUser._id.toString()) {
      return res.status(403).json({ error: "Forbidden: Admin cannot delete themselves." });
    }
    // Allow deletion only if the user is a direct member
    if (!userToDelete.invitedBy || userToDelete.invitedBy.toString() !== currentUser._id.toString()) {
      return res.status(403).json({ error: "Forbidden: You can only delete your direct members." });
    }
    await userToDelete.deleteOne();
    // Invalidate cache for the admin group
    cache.del(`users:${currentUser._id}`);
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
  // Explicitly check emailVerified before allowing login
  if (!result.user || result.user.emailVerified === false) {
    return res.status(400).json({ error: "Please verify your email address before logging in." });
  }
  // Set the token in a custom header
  res.setHeader("set-auth-token", result.token);
  return res.status(200).json(result);
};

export const syncUser = async (req: Request, res: Response) => {
  try {
    const headers = fromNodeHeaders(req.headers);
    const userInfo = await betterAuthService.getSession(headers);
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

export const inviteUser = async (req: Request, res: Response) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).json({ error: "Only admins can invite users." });
    }
    const { email, firstName, lastName } = req.body;
    if (!email || !firstName || !lastName) {
      return res.status(400).json({ error: "Missing required fields." });
    }
    // Generate invite token (valid for 7 days)
    const token = jwt.sign(
      { inviterId: req.user._id, email, firstName, lastName },
      INVITE_SECRET,
      { expiresIn: '7d' }
    );
    // Send invite email
    const resend = new Resend(process.env.RESEND_API_KEY!);
    const inviteUrl = `${process.env.FRONTEND_URL}/accept-invite?token=${token}`;
    await resend.emails.send({
      from: process.env.EMAIL_FROM || "onboarding@resend.dev",
      to: [email],
      subject: "You're invited to join Shamp!",
      html: `<p>Hello ${firstName},<br/>You've been invited to join Shamp. <a href="${inviteUrl}">Click here to accept your invite</a>.</p>`
    });
    res.json({ message: "Invite sent." });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

export const acceptInvite = async (req: Request, res: Response) => {
  try {
    const { token, password, profilePicture } = req.body;
    if (!token || !password) {
      return res.status(400).json({ error: "Token and password are required." });
    }
    // Verify token
    let payload: any;
    try {
      payload = jwt.verify(token, INVITE_SECRET);
    } catch {
      return res.status(400).json({ error: "Invalid or expired invite token." });
    }
    // Check if user already exists
    const existingUser = await User.findOne({ email: payload.email });
    if (existingUser) {
      return res.status(409).json({ error: "User already exists." });
    }
    // Create user as member, with invitedBy
    const result = await betterAuthService.emailSignup({
      firstName: payload.firstName,
      lastName: payload.lastName,
      email: payload.email,
      password,
      profilePicture,
      provider: 'email',
      invitedBy: payload.inviterId
    });
    if (result.error) {
      return res.status(400).json({ error: result.error.message });
    }
    res.status(201).json(result);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// --- Google OAuth ---
export const startGoogleAuth = async (req: Request, res: Response) => {
  try {
    const callbackURL = req.query.callbackURL as string || process.env.FRONTEND_URL + '/home';
    const url = await betterAuthService.getGoogleAuthUrl(callbackURL);
    return res.redirect(url);
  } catch (err) {
    res.status(500).send("Failed to start Google auth");
  }
};

export const googleAuthCallback = async (req: Request, res: Response) => {
  try {
    const result = await betterAuthService.handleGoogleCallback(req.query);
    if (result.error) {
      // Optionally redirect to error page
      return res.redirect(`${process.env.FRONTEND_URL}/login?error=${encodeURIComponent(result.error.message)}`);
    }
    // Set token in cookie (httpOnly, secure in production)
    res.setHeader('Set-Cookie', cookie.serialize('authToken', result.token, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      secure: process.env.NODE_ENV === 'production',
      maxAge: 60 * 60 * 24 * 7, // 1 week
    }));
    // Optionally sync user to your local DB here if needed
    // Redirect to frontend home or dashboard
    return res.redirect(req.query.callbackURL as string || process.env.FRONTEND_URL + '/home');
  } catch (err) {
    res.redirect(`${process.env.FRONTEND_URL}/login?error=Google+auth+failed`);
  }
}; 