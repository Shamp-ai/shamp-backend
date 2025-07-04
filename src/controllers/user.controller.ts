import { Request, Response } from "express";
import User from "../models/user.model";
import Workspace from "../models/workspace.model";
import WorkspaceMembership from "../models/workspaceMembership.model";
import { validatePassword, capitalizeName } from "../utils/validation";
import jwt from 'jsonwebtoken';
import * as googleAuthService from '../services/googleAuth.service';
import bcrypt from 'bcryptjs';
import { sendEmail } from '../services/resend.service';
import WorkspaceSettings from "../models/workspaceSettings.model";
import { 
  getUserWorkspaceRole, 
  getWorkspaceMembers, 
  checkWorkspaceAccess,
  getUserDefaultWorkspace 
} from "../utils/permissions";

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
      if (existingUser.provider === 'google') {
        return res.status(409).json({ error: "You already created an account with Google for this email. Please log in with Google or use the 'Forgot password' flow to set a password for this account." });
      }
      return res.status(409).json({ error: "An account with this email already exists." });
    }
    // Hash the password
    const hashedPassword = await bcrypt.hash(password, 10);
    // Generate a verification token (JWT)
    const verificationToken = jwt.sign(
      { email },
      process.env.JWT_SECRET!,
      { expiresIn: '1d' }
    );
    // Create user in MongoDB (unverified by default)
    const user = await User.create({
      firstName,
      lastName,
      email,
      password: hashedPassword,
      profilePicture,
      provider: 'email',
      role: invitedBy ? 'member' : 'admin',
      invitedBy: invitedBy || null,
      emailVerified: false,
      verificationToken,
    });
    // If this is a root admin, create default workspace settings row (if not exists)
    if (!invitedBy) {
      try {
        const existingWs = await WorkspaceSettings.findOne({ adminId: user._id });
        if (!existingWs) {
          await WorkspaceSettings.create({ adminId: user._id }); // uses default 50
        }
      } catch (e) {
        console.warn('Failed to create workspace settings for new admin:', (e as Error).message);
      }
    }
    // Issue JWT for login
    const token = jwt.sign(
      { userId: user._id, email: user.email, role: user.role },
      process.env.JWT_SECRET!,
      { expiresIn: '1d' }
    );
    // Send verification email
    const frontendLoginUrl = `${process.env.FRONTEND_URL}?verified=1`;
    const backendVerifyUrl = `${process.env.BACKEND_URL || 'http://localhost:4000'}/api/users/verify-email?token=${verificationToken}&callbackURL=${encodeURIComponent(frontendLoginUrl)}`;
    await sendEmail({
      to: user.email,
      subject: 'Verify your email address',
      html: `<p>Click the link to verify your email: <a href='${backendVerifyUrl}'>Verify Email</a></p>`,
      text: `Click the link to verify your email: ${backendVerifyUrl}`
    });
    return res.status(201).json({ user, token });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

export const getUsers = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }
    
    // Check if user has admin role in this workspace
    const userRole = await getUserWorkspaceRole(req.user._id, req.workspaceId);
    if (userRole !== 'admin') {
      return res.status(403).json({ error: "Forbidden: Only workspace admins can access user list" });
    }

    // Get all members of this workspace
    const workspaceMembers = await getWorkspaceMembers(req.workspaceId);
    
    const formatted = workspaceMembers.map(member => ({
      _id: member.user._id,
      fullName: `${member.user.firstName ?? ''} ${member.user.lastName ?? ''}`.trim(),
      email: member.user.email,
      role: member.role, // workspace role, not user.role
      profilePicture: member.user.profilePicture ?? '',
    }));

    res.json(formatted);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

export const updateUser = async (req: Request, res: Response) => {
  try {
    if (!req.user || req.user._id.toString() !== req.params.id) {
      return res.status(403).json({ error: "Forbidden: You can only update your own details." });
    }
    
    // Capitalize names if they are being updated
    const updateData = { ...req.body };
    if (updateData.firstName) {
      updateData.firstName = capitalizeName(updateData.firstName);
    }
    if (updateData.lastName) {
      updateData.lastName = capitalizeName(updateData.lastName);
    }
    
    const user = await User.findByIdAndUpdate(req.params.id, updateData, { new: true });
    if (!user) return res.status(404).json({ error: "User not found" });
    res.json(user);
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
};

export const deleteUser = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }
    
    // Check if user has admin role in this workspace
    const userRole = await getUserWorkspaceRole(req.user._id, req.workspaceId);
    if (userRole !== 'admin') {
      return res.status(403).json({ error: "Forbidden: Only workspace admins can delete users" });
    }
    
    // Check if target user exists and is in this workspace
    const targetMembership = await WorkspaceMembership.findOne({
      workspace: req.workspaceId,
      user: req.params.id,
      isActive: true
    }).populate('user');
    
    if (!targetMembership) {
      return res.status(404).json({ error: "User not found in this workspace" });
    }
    
    // Prevent admin from deleting themselves
    if (req.params.id === req.user._id) {
      return res.status(403).json({ error: "Forbidden: You cannot delete yourself" });
    }
    
    // Check if target user is the workspace owner
    const workspace = await Workspace.findById(req.workspaceId);
    if (workspace && workspace.ownerId.toString() === req.params.id) {
      return res.status(403).json({ error: "Forbidden: Cannot delete workspace owner" });
    }
    
    // Remove workspace membership (soft delete)
    targetMembership.isActive = false;
    await targetMembership.save();
    
    res.json({ message: "User removed from workspace" });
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
  const user = await User.findOne({ email });
  if (!user) {
    return res.status(400).json({ error: "No account found with this email." });
  }
  if (!user.password) {
    return res.status(400).json({ error: "This account does not have a password set. Please log in with Google or use 'Forgot password' to set a password." });
  }
  const isMatch = await bcrypt.compare(password, user.password || '');
  if (!isMatch) {
    return res.status(400).json({ error: "Incorrect password. Please try again." });
  }
  if (!user.emailVerified) {
    return res.status(400).json({ error: "Please verify your email address before logging in." });
  }
  // Issue JWT
  const token = jwt.sign(
    { userId: user._id, email: user.email, role: user.role },
    process.env.JWT_SECRET!,
    { expiresIn: '1d' }
  );
  res.setHeader("set-auth-token", token);
  return res.status(200).json({ user, token });
};

export const inviteUser = async (req: Request, res: Response) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).json({ error: "Only admins can invite users." });
    }
    const { email } = req.body;
    if (!email) {
      return res.status(400).json({ error: "Email is required." });
    }
    // Simple email format validation
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return res.status(400).json({ error: "A valid email is required." });
    }
    // Look up inviter info to personalise email
    const inviter = await User.findById(req.user._id);
    const inviterName = inviter ? `${inviter.firstName || ''} ${inviter.lastName || ''}`.trim() || inviter.email : 'A teammate';

    // Generate invite token (valid for 2 days)
    const token = jwt.sign(
      { inviterId: req.user._id, email },
      INVITE_SECRET,
      { expiresIn: '2d' }
    );
    // Send invite email using sendEmail helper
    const inviteUrl = `${process.env.FRONTEND_URL}/accept-invite?token=${token}`;
    await sendEmail({
      to: email,
      subject: `${inviterName} invited you to join Shamp!`,
      html: `<p><strong>${inviterName}</strong> has invited you to join their Shamp workspace.</p><p><a href="${inviteUrl}">Click here to accept your invite</a>. This link will expire in 2 days.</p>`,
      text: `${inviterName} has invited you to join their Shamp workspace. Accept the invite within 2 days: ${inviteUrl}`
    });
    res.json({ message: "Invite sent." });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

export const acceptInvite = async (req: Request, res: Response) => {
  try {
    const { token, password, firstName, lastName, profilePicture } = req.body;
    if (!token || !password || !firstName || !lastName) {
      return res.status(400).json({ error: "token, firstName, lastName and password are required." });
    }
    // Validate names
    if (!firstName.trim() || !lastName.trim()) {
      return res.status(400).json({ error: "First and last name cannot be empty." });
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
    // Hash the password
    const hashedPassword = await bcrypt.hash(password, 10);
    // Create user as member, with invitedBy, and set emailVerified true
    const user = await User.create({
      firstName,
      lastName,
      email: payload.email,
      password: hashedPassword,
      profilePicture,
      provider: 'email',
      role: 'member',
      invitedBy: payload.inviterId,
      emailVerified: true,
    });
    // Issue JWT (optional: log in immediately)
    const jwtToken = jwt.sign(
      { userId: user._id, email: user.email, role: user.role },
      process.env.JWT_SECRET!,
      { expiresIn: '1d' }
    );
    res.status(201).json({ user, token: jwtToken });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Start Google OAuth (redirect to Google)
export const startGoogleAuth = (req: Request, res: Response) => {
  const { invitedBy, inviteToken } = req.query;
  // Pass invite info as JSON string in state
  const state = JSON.stringify({ invitedBy, inviteToken });
  const url = googleAuthService.getGoogleAuthUrl(state);
  res.redirect(url);
};

// Google OAuth callback
export const handleGoogleCallback = async (req: Request, res: Response) => {
  try {
    const { code, state } = req.query;
    const inviteInfo = state ? JSON.parse(state as string) : {};
    const googleUser = await googleAuthService.getGoogleUser(code as string);

    if (!googleUser.email) {
      return res.status(400).send('Google account has no email.');
    }

    // Find or create user
    let user = await User.findOne({ email: googleUser.email });
    if (!user) {
      user = await User.create({
        email: googleUser.email,
        provider: 'google',
        firstName: googleUser.name?.split(' ')[0] || '',
        lastName: googleUser.name?.split(' ').slice(1).join(' ') || '',
        profilePicture: googleUser.picture,
        role: inviteInfo.invitedBy ? 'member' : 'admin',
        invitedBy: inviteInfo.invitedBy || null,
        emailVerified: true,
      });
    } else {
      if (inviteInfo.invitedBy && user.role !== 'member') {
        user.role = 'member';
        user.invitedBy = inviteInfo.invitedBy;
      }
      if (!user.emailVerified) {
        user.emailVerified = true;
      }
      // Update profilePicture if logging in with Google and picture is available
      if (googleUser.picture && user.profilePicture !== googleUser.picture) {
        user.profilePicture = googleUser.picture;
      }
      // Optionally update names as well
      if (googleUser.name) {
        const [firstName, ...lastName] = googleUser.name.split(' ');
        user.firstName = firstName || user.firstName;
        user.lastName = lastName.join(' ') || user.lastName;
      }
      await user.save();
    }

    // Ensure workspace settings for root admin
    if (!inviteInfo.invitedBy) {
      try {
        const existingWs = await WorkspaceSettings.findOne({ adminId: user._id });
        if (!existingWs) {
          await WorkspaceSettings.create({ adminId: user._id });
        }
      } catch (e) {
        console.warn('Failed to create workspace settings for Google admin:', (e as Error).message);
      }
    }

    // Issue JWT
    const token = jwt.sign(
      { userId: user._id, email: user.email, role: user.role },
      process.env.JWT_SECRET!,
      { expiresIn: '1d' }
    );

    // Redirect to frontend with token (or set cookie)
    res.redirect(`${process.env.FRONTEND_URL}/home?token=${token}`);
  } catch (err) {
    console.error('Google OAuth error:', err);
    res.status(500).send('Google authentication failed');
  }
};

export const requestPasswordReset = async (req: Request, res: Response) => {
  const { email } = req.body;
  if (!email) {
    return res.status(400).json({ error: "Email is required." });
  }
  const user = await User.findOne({ email });
  if (!user) {
    // Always return success for security
    return res.json({ message: "If an account with that email exists, a password reset link has been sent." });
  }
  // Generate reset token (JWT)
  const resetToken = jwt.sign(
    { email: user.email },
    process.env.JWT_SECRET!,
    { expiresIn: '1h' }
  );
  user.resetPasswordToken = resetToken;
  await user.save();
  // Send reset email
  const resetUrl = `${process.env.FRONTEND_URL}/reset-password?token=${resetToken}`;
  await sendEmail({
    to: user.email,
    subject: 'Reset your password',
    html: `<p>Click the link to reset your password: <a href='${resetUrl}'>Reset Password</a></p>`,
    text: `Click the link to reset your password: ${resetUrl}`
  });
  return res.json({ message: "If an account with that email exists, a password reset link has been sent." });
};

export const resetPassword = async (req: Request, res: Response) => {
  const { token, newPassword } = req.body;
  if (!token || !newPassword) {
    return res.status(400).json({ error: "Token and new password are required." });
  }
  if (!validatePassword(newPassword)) {
    return res.status(400).json({
      error: "Password must be at least 8 characters and include lowercase, uppercase, number, and special character."
    });
  }
  let decoded: any;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET!);
  } catch {
    return res.status(400).json({ error: "Invalid or expired reset token." });
  }
  const user = await User.findOne({ email: decoded.email, resetPasswordToken: token });
  if (!user) {
    return res.status(400).json({ error: "Invalid or expired reset token." });
  }
  user.password = await bcrypt.hash(newPassword, 10);
  user.resetPasswordToken = undefined;
  await user.save();
  return res.json({ message: "Password has been reset successfully." });
};

export const verifyEmail = async (req: Request, res: Response) => {
  const { token, callbackURL } = req.query;
  if (!token || typeof token !== 'string') {
    return res.status(400).send('Missing or invalid token');
  }
  try {
    // Decode the token
    const decoded: any = jwt.verify(token, process.env.JWT_SECRET!);
    const email = decoded.email;
    if (!email) {
      throw new Error('Invalid token payload');
    }
    // Find the user
    const user = await User.findOne({ email });
    if (!user) {
      return res.status(404).send('User not found');
    }
    if (user.emailVerified) {
      // Already verified
      if (callbackURL && typeof callbackURL === 'string') {
        return res.redirect(`${callbackURL}`);
      }
      return res.send('Email already verified!');
    }
    // Optionally: check verificationToken matches (for extra security)
    // if (user.verificationToken && user.verificationToken !== token) {
    //   return res.status(400).send('Invalid or expired verification token');
    // }
    // Mark as verified
    user.emailVerified = true;
    user.verificationToken = undefined;
    await user.save();
    if (callbackURL && typeof callbackURL === 'string') {
      return res.redirect(`${callbackURL}`);
    }
    return res.send('Your email has been verified. You can now log in.');
  } catch (err: any) {
    return res.status(400).send('Verification failed: ' + (err.message || 'Invalid token'));
  }
};

// -------- Password helpers -------------------------------------------------

export const hasPassword = async (req: Request, res: Response) => {
  try {
    if (!req.user) return res.status(401).json({ error: "Not authenticated" });
    const user = await User.findById(req.user._id).select("password");
    if (!user) return res.status(404).json({ error: "User not found" });
    res.json({ hasPassword: !!user.password });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

export const changePassword = async (req: Request, res: Response) => {
  try {
    if (!req.user) return res.status(401).json({ error: "Not authenticated" });
    const { currentPassword, newPassword } = req.body;
    if (!newPassword) return res.status(400).json({ error: "newPassword is required" });
    if (!validatePassword(newPassword)) {
      return res.status(400).json({ error: "Password must be at least 8 characters and include lowercase, uppercase, number, and special character." });
    }
    const user = await User.findById(req.user._id);
    if (!user) return res.status(404).json({ error: "User not found" });

    if (user.password) {
      // User already has password; verify currentPassword
      if (!currentPassword) {
        return res.status(400).json({ error: "currentPassword is required" });
      }
      const match = await bcrypt.compare(currentPassword, user.password);
      if (!match) return res.status(400).json({ error: "Current password is incorrect" });
    }

    // Hash new password
    const hashed = await bcrypt.hash(newPassword, 10);
    user.password = hashed;
    await user.save();
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};



// Get workspace maxAgentStepsDefault
export const getWorkspaceMaxAgentSteps = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }
    
    const workspace = await Workspace.findById(req.workspaceId);
    if (!workspace) {
      return res.status(404).json({ error: "Workspace not found" });
    }
    
    res.json({ maxAgentStepsDefault: workspace.maxAgentStepsDefault });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Update workspace maxAgentStepsDefault (admin only)
export const updateWorkspaceMaxAgentSteps = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }
    
    // Check if user has admin role in this workspace
    const userRole = await getUserWorkspaceRole(req.user._id, req.workspaceId);
    if (userRole !== 'admin') {
      return res.status(403).json({ error: "Only workspace admins can update settings" });
    }
    
    const { maxAgentStepsDefault } = req.body;
    if (typeof maxAgentStepsDefault !== 'number' || maxAgentStepsDefault < 50 || maxAgentStepsDefault > 150) {
      return res.status(400).json({ error: "maxAgentStepsDefault must be a number between 50 and 150." });
    }
    
    const workspace = await Workspace.findByIdAndUpdate(
      req.workspaceId,
      { maxAgentStepsDefault },
      { new: true }
    );
    
    if (!workspace) {
      return res.status(404).json({ error: "Workspace not found" });
    }
    
    res.json({ maxAgentStepsDefault: workspace.maxAgentStepsDefault });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Get workspace owner info
export const getWorkspaceAdmin = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }
    
    const workspace = await Workspace.findById(req.workspaceId).populate('ownerId', 'firstName lastName email profilePicture');
    if (!workspace) {
      return res.status(404).json({ error: "Workspace not found" });
    }
    
    const owner = workspace.ownerId as any;
    if (!owner) {
      return res.status(404).json({ error: "Workspace owner not found" });
    }
    
    res.json({
      firstName: owner.firstName,
      lastName: owner.lastName,
      email: owner.email,
      profilePicture: owner.profilePicture
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
}; 