import { Request, Response } from "express";
import User from "../models/user.model";
import Workspace from "../models/workspace.model";
import WorkspaceMembership from "../models/workspaceMembership.model";
import { validatePassword, capitalizeName, validateEmail } from "../utils/validation";
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import * as googleAuthService from '../services/googleAuth.service';
import bcrypt from 'bcryptjs';
import { sendEmail } from '../services/resend.service';
import { sendTemplatedEmail } from '../services/emailTemplate.service';
import { 
  getUserWorkspaceRole, 
  getWorkspaceMembers
} from "../utils/permissions";
import { createCustomer } from "../services/autumn.service";
import Project from "../models/project.model";
import Test from "../models/test.model";
import Persona from "../models/persona.model";
import TestRun from "../models/testrun.model";
import Artifact from "../models/artifact.model";
import Notification from "../models/notification.model";
import Issue from "../models/issue.model";
import BatchTest from "../models/batchTest.model";
import BatchPersona from "../models/batchPersona.model";
import TestSchedule from "../models/testSchedule.model";
import { deleteMemoriesByTestIds } from "../services/agentMemory.service";
import { cancelProduct } from "../services/autumn.service";
import TTSAudio from "../models/ttsAudio.model";
import { CloudinaryService } from "../services/cloudinary.service";
import { deleteVoice } from "../services/elevenlabs.service";
import { handleUnexpectedError } from "../utils/errors";

const INVITE_SECRET = process.env.INVITE_SECRET || 'supersecret';

// Helper to set auth cookie consistently
function setAuthCookie(res: Response, token: string) {
  res.cookie('auth', token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 15 * 60 * 1000, // 15 minutes
  });
}

// Silent session refresh: verify existing auth cookie via requireAuth middleware,
// then issue a fresh cookie with a new 15-minute window.
export const refreshSession = async (req: Request, res: Response) => {
  try {
    if (!req.user) return res.status(401).json({ error: 'Not authenticated' });
    const token = jwt.sign(
      { userId: req.user._id },
      process.env.JWT_SECRET!,
      { expiresIn: '15m' }
    );
    setAuthCookie(res, token);

    // Refresh CSRF cookie if missing or older than 12h (simple heuristic)
    const currentCsrf = req.cookies?.csrf as string | undefined;
    if (!currentCsrf) {
      const csrfToken = crypto.randomBytes(24).toString('hex');
      res.cookie('csrf', csrfToken, {
        httpOnly: false,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        maxAge: 24 * 60 * 60 * 1000,
      });
    }
    return res.status(204).send();
  } catch (err) {
    return res.status(500).json({ error: 'Failed to refresh session' });
  }
};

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
    // Validate email format
    if (!validateEmail(email)) {
      return res.status(400).json({ error: "A valid email is required." });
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
    // Create user in MongoDB (verified by default for direct signups)
    const user = await User.create({
      firstName,
      lastName,
      email,
      password: hashedPassword,
      profilePicture,
      provider: 'email',
      // role removed – admin rights handled via workspace membership
      emailVerified: false,
      verificationToken,
    });

    // Create default workspace for the new user
    const workspace = await Workspace.create({
      name: `${firstName}'s Workspace`,
      ownerId: user._id,
      maxAgentStepsDefault: 50 // Default value
    });

    // Create workspace membership (user is admin of their own workspace)
    await WorkspaceMembership.create({
      workspace: workspace._id,
      user: user._id,
      role: 'admin',
      isActive: true,
      joinedAt: new Date()
    });

    // Set the user's default workspace
    user.defaultWorkspace = (workspace as any)._id;
    await user.save();

    // Seed Free plan in Autumn for this new workspace and capture potential checkout URL
    let checkoutUrl: string | undefined;
    try {
      await createCustomer({
        workspaceId: (workspace as any)._id.toString(),
        customerName: `${firstName} ${lastName}`.trim(),
        customerEmail: user.email,
      });
      checkoutUrl = undefined;
    } catch (billingErr) {
      console.error('Failed to seed Free plan in Autumn:', billingErr);
      // do not block signup – continue
    }

    // Issue JWT for login
    const token = jwt.sign(
      { userId: user._id, email: user.email },
      process.env.JWT_SECRET!,
      { expiresIn: '1d' }
    );

    // Set HttpOnly auth cookie
    setAuthCookie(res, token);
    // Send verification email
    const frontendLoginUrl = `${process.env.FRONTEND_URL}?verified=1`;
    const backendVerifyUrl = `${process.env.BACKEND_URL || 'http://localhost:4000'}/api/users/verify-email?token=${verificationToken}&callbackURL=${encodeURIComponent(frontendLoginUrl)}`;
    await sendTemplatedEmail({
      to: user.email,
      subject: 'Verify your email address',
      template: 'verify-email',
      data: {
        firstName,
        verifyUrl: backendVerifyUrl,
      },
    });
    // Notify admin about new signup
    try {
      await sendEmail({
        to: 'kerebipreye@gmail.com',
        subject: '🆕 New Shamp user signup',
        text: `A new user ${firstName} ${lastName} has just signed up with the email: ${user.email}`,
        html: `<p>A new user <strong>${firstName} ${lastName}</strong> has just signed up with the email: <strong>${user.email}</strong></p>`,
      });
    } catch (notifyErr) {
      console.error('Failed to send admin notification for new signup:', notifyErr);
    }
    return res.status(201).json({ user, token, checkoutUrl });
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to create account');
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
    handleUnexpectedError(res, err, 'Failed to fetch users');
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
    handleUnexpectedError(res, err, 'Failed to update user');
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
    
    // Remove workspace membership (hard delete)
    await WorkspaceMembership.findByIdAndDelete(targetMembership._id);
    
    res.json({ message: "User removed from workspace" });
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to delete user');
  }
};

export const getCurrentUser = async (req: Request, res: Response) => {
  try {
    if (!req.user) return res.status(401).json({ error: "Not authenticated" });
    const user = await User.findById(req.user._id).populate('defaultWorkspace', 'name');
    if (!user) return res.status(404).json({ error: "User not found" });
    
    const userObj = user.toObject();
    delete userObj.password;
    
    // Add workspace context information
    let currentWorkspace = null;
    let currentWorkspaceRole = null;
    
    // If there's a current workspace context, get workspace info and user's role
    if (req.workspaceId) {
      try {
        const workspace = await Workspace.findById(req.workspaceId);
        const userRole = await getUserWorkspaceRole(req.user._id, req.workspaceId);
        
        if (workspace && userRole) {
          currentWorkspace = {
            _id: workspace._id,
            name: workspace.name,
            ownerId: workspace.ownerId
          };
          currentWorkspaceRole = userRole;
        }
      } catch (err) {
        console.warn('Error fetching current workspace info:', err);
      }
    }
    
    // Get all workspaces the user belongs to for workspace switching
    const userWorkspaces = await WorkspaceMembership.find({
      user: req.user._id,
      isActive: true
    }).populate('workspace', 'name ownerId').sort({ joinedAt: 1 });
    
    const workspaces = userWorkspaces.map(membership => ({
      _id: membership.workspace._id,
      name: (membership.workspace as any).name,
      role: membership.role,
      isOwner: (membership.workspace as any).ownerId.toString() === req.user._id,
      joinedAt: membership.joinedAt
    }));
    
    res.json({
      ...userObj,
      currentWorkspace,
      currentWorkspaceRole,
      workspaces,
      defaultWorkspace: user.defaultWorkspace
    });
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to fetch current user');
  }
};

export const emailLogin = async (req: Request, res: Response) => {
  try {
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
      { userId: user._id, email: user.email },
      process.env.JWT_SECRET!,
      { expiresIn: '1d' }
    );
    res.setHeader("set-auth-token", token);
    setAuthCookie(res, token);
    return res.status(200).json({ user, token });
  } catch (err) {
    handleUnexpectedError(res, err, 'Login failed');
  }
};

export const inviteUser = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }
    
    // Check if user has admin role in this workspace
    const userRole = await getUserWorkspaceRole(req.user._id, req.workspaceId);
    if (userRole !== 'admin') {
      return res.status(403).json({ error: "Only workspace admins can invite users" });
    }
    
    const { email } = req.body;
    if (!email) {
      return res.status(400).json({ error: "Email is required." });
    }
    // Validate email format using shared util
    if (!validateEmail(email)) {
      return res.status(400).json({ error: "A valid email is required." });
    }
    
    // Check if user already exists and if they're already a member of this workspace
    const existingUser = await User.findOne({ email });
    if (existingUser) {
      const existingMembership = await WorkspaceMembership.findOne({
        workspace: req.workspaceId,
        user: existingUser._id,
        isActive: true
      });
      if (existingMembership) {
        return res.status(409).json({ error: "User is already a member of this workspace" });
      }
    }
    
    // Look up inviter info to personalise email
    const inviter = await User.findById(req.user._id);
    const inviterName = inviter ? `${inviter.firstName || ''} ${inviter.lastName || ''}`.trim() || inviter.email : 'A teammate';

    // Generate invite token (valid for 2 days) - includes workspaceId
    const token = jwt.sign(
      { inviterId: req.user._id, workspaceId: req.workspaceId, email },
      INVITE_SECRET,
      { expiresIn: '2d' }
    );
    
    // Get workspace name for email
    const workspace = await Workspace.findById(req.workspaceId);
    const workspaceName = workspace?.name || 'a Shamp workspace';
    
    // Send different emails based on whether user already exists
    if (existingUser) {
      // Existing user - send join workspace email
      const joinUrl = `${process.env.FRONTEND_URL}/join-workspace?token=${token}`;
      await sendTemplatedEmail({
        to: email,
        subject: `${inviterName} invited you to join ${workspaceName}!`,
        template: 'invite-existing',
        data: { inviterName, workspaceName, joinUrl, expiresInDays: 2 }
      });
    } else {
      // New user - send account creation email
    const inviteUrl = `${process.env.FRONTEND_URL}/accept-invite?token=${token}`;
    await sendTemplatedEmail({
      to: email,
      subject: `${inviterName} invited you to join ${workspaceName}!`,
      template: 'invite-new',
      data: { inviterName, workspaceName, inviteUrl, expiresInDays: 2 }
    });
    }
    
    const userType = existingUser ? 'existing user' : 'new user';
    res.json({ 
      message: "Invite sent.",
      userType // Optional: let frontend know what type of invite was sent
    });
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to send invite');
  }
};

export const acceptInvite = async (req: Request, res: Response) => {
  try {
    const { token, password, firstName, lastName, profilePicture } = req.body;
    if (!token) {
      return res.status(400).json({ error: "token is required." });
    }
    
    // Verify token
    let payload: any;
    try {
      payload = jwt.verify(token, INVITE_SECRET);
    } catch {
      return res.status(400).json({ error: "Invalid or expired invite token." });
    }

    // Extract workspaceId from token
    const { workspaceId, inviterId, email } = payload;
    if (!workspaceId || !inviterId || !email) {
      return res.status(400).json({ error: "Invalid invite token format." });
    }

    // Check if workspace exists
    const workspace = await Workspace.findById(workspaceId);
    if (!workspace) {
      return res.status(400).json({ error: "Workspace not found." });
    }

    // Check if user already exists
    const existingUser = await User.findOne({ email });
    
    if (existingUser) {
      // Case B: User with existing account
      // Check if they're already a member of this workspace
      const existingMembership = await WorkspaceMembership.findOne({
        workspace: workspaceId,
        user: existingUser._id,
        isActive: true
      });
      
      if (existingMembership) {
        return res.status(409).json({ error: "You are already a member of this workspace." });
      }
      
      // Create workspace membership for existing user
      await WorkspaceMembership.create({
        workspace: workspaceId,
        user: existingUser._id,
        role: 'member',
        isActive: true,
        joinedAt: new Date()
      });
      
      // Issue JWT for login
      const jwtToken = jwt.sign(
        { userId: existingUser._id, email: existingUser.email },
        process.env.JWT_SECRET!,
        { expiresIn: '1d' }
      );

      return res.status(200).json({ 
        user: existingUser, 
        token: jwtToken,
        message: "Successfully joined workspace!"
      });
    } else {
      // Case A: New user account
      if (!password || !firstName || !lastName) {
        return res.status(400).json({ error: "password, firstName, and lastName are required for new accounts." });
      }
      
      // Validate names
      if (!firstName.trim() || !lastName.trim()) {
        return res.status(400).json({ error: "First and last name cannot be empty." });
      }
      
    // Hash the password
    const hashedPassword = await bcrypt.hash(password, 10);
      
      // Create new user (without deprecated invitedBy field)
    const user = await User.create({
      firstName,
      lastName,
        email,
      password: hashedPassword,
      profilePicture,
      provider: 'email',
        // role removed – workspace roles are handled per workspace
      emailVerified: true,
    });
      
      // Create workspace membership for the new user in inviter's workspace
      await WorkspaceMembership.create({
        workspace: workspaceId,
        user: user._id,
        role: 'member',
        isActive: true,
        joinedAt: new Date()
      });

      // Also create a **default personal workspace** for the new user (mirrors normal signup flow)
      const personalWs = await Workspace.create({
        name: `${firstName}'s Workspace`,
        ownerId: user._id,
        maxAgentStepsDefault: 50,
      });

      await WorkspaceMembership.create({
        workspace: personalWs._id,
        user: user._id,
        role: 'admin',
        isActive: true,
        joinedAt: new Date(),
      });

      user.defaultWorkspace = (personalWs as any)._id;
      await user.save();

      // Seed Free plan in Autumn for personal workspace
      try {
        await createCustomer({
          workspaceId: (personalWs as any)._id.toString(),
          customerName: `${firstName} ${lastName}`.trim(),
          customerEmail: user.email,
        });
        var checkoutUrl = undefined;
      } catch (e) {
        console.error('Failed to seed Free plan for invitee:', e);
      }

      // Issue JWT for login
      const jwtToken = jwt.sign(
        { userId: user._id, email: user.email },
        process.env.JWT_SECRET!,
        { expiresIn: '1d' }
      );

      // Notify admin about new user account created via invite
      try {
        await sendEmail({
          to: 'kerebipreye@gmail.com',
          subject: '🆕 New Shamp user signup (Invite)',
          text: `A new user ${firstName} ${lastName} has created an account via invite with the email: ${user.email}`,
          html: `<p>A new user <strong>${firstName} ${lastName}</strong> has created an account via invite with the email: <strong>${user.email}</strong></p>`,
        });
      } catch (notifyErr) {
        console.error('Failed to send admin notification for new signup via invite:', notifyErr);
      }

      return res.status(201).json({
        user,
        token: jwtToken,
        checkoutUrl,
        message: 'Account created and joined workspace!',
      });
    }
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to accept invite');
  }
};

// Start Google OAuth (redirect to Google)
export const startGoogleAuth = (req: Request, res: Response) => {
  const { inviteToken } = req.query;
  // Pass invite token directly in state (if present)
  const state = inviteToken ? JSON.stringify({ inviteToken }) : JSON.stringify({});
  const url = googleAuthService.getGoogleAuthUrl(state);
  res.redirect(url);
};

// Google OAuth callback
export const handleGoogleCallback = async (req: Request, res: Response) => {
  try {
    const { code, state } = req.query;
    const stateInfo = state ? JSON.parse(state as string) : {};
    const googleUser = await googleAuthService.getGoogleUser(code as string);

    if (!googleUser.email) {
      return res.status(400).send('Google account has no email.');
    }

    let invitePayload: any = null;
    // If there's an invite token, verify it
    if (stateInfo.inviteToken) {
      try {
        invitePayload = jwt.verify(stateInfo.inviteToken, INVITE_SECRET);
      } catch (err) {
        console.warn('Invalid invite token in Google OAuth:', err);
        // Continue without invite - user can still sign up normally
      }
    }

    // Find or create user
    let user = await User.findOne({ email: googleUser.email });
    let isNewUser = false;
    
    if (!user) {
      isNewUser = true;
      user = await User.create({
        email: googleUser.email,
        provider: 'google',
        firstName: googleUser.name?.split(' ')[0] || '',
        lastName: googleUser.name?.split(' ').slice(1).join(' ') || '',
        profilePicture: googleUser.picture,
        // role removed – handled by membership
        emailVerified: true,
      });
    } else {
      // Update existing user info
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

    // Handle invite if present
    if (invitePayload && invitePayload.workspaceId && invitePayload.email === googleUser.email) {
      // Check if workspace exists
      const workspace = await Workspace.findById(invitePayload.workspaceId);
      if (workspace) {
        // Check if user is already a member
        const existingMembership = await WorkspaceMembership.findOne({
          workspace: invitePayload.workspaceId,
          user: user._id,
          isActive: true
        });
        
        if (!existingMembership) {
          // Create workspace membership
          await WorkspaceMembership.create({
            workspace: invitePayload.workspaceId,
            user: user._id,
            role: 'member',
            isActive: true,
            joinedAt: new Date()
          });
        }
      }
    }

    // Prepare JWT and base redirect URL early so we can include them in billing checkout success URL
    const token = jwt.sign(
      { userId: user._id, email: user.email },
      process.env.JWT_SECRET!,
      { expiresIn: '1d' }
    );

    // Set auth cookie for OAuth flow
    setAuthCookie(res, token);
    const redirectUrl = invitePayload
      ? `${process.env.FRONTEND_URL}/home?invited=true`
      : `${process.env.FRONTEND_URL}/home`;

    // Variable to hold potential checkout URL coming from Autumn
    let checkoutUrl: string | undefined;

    // Create default workspace for new users
    if (isNewUser) {
      try {
        // Create default workspace for the new user
        const workspace = await Workspace.create({
          name: `${user.firstName}'s Workspace`,
          ownerId: user._id,
          maxAgentStepsDefault: 50 // Default value
        });

        // Create workspace membership (user is admin of their own workspace)
        await WorkspaceMembership.create({
          workspace: workspace._id,
          user: user._id,
          role: 'admin',
          isActive: true,
          joinedAt: new Date()
        });

        // Set the user's default workspace
        user.defaultWorkspace = (workspace as any)._id;

        // Seed Free plan in Autumn for this new workspace – capture checkout URL if returned
        try {
          await createCustomer({
            workspaceId: (workspace as any)._id.toString(),
            customerName: `${user.firstName} ${user.lastName}`.trim(),
            customerEmail: user.email,
          });
          checkoutUrl = undefined;
        } catch (billingErr) {
          console.error('Failed to seed Free plan in Autumn (Google OAuth):', billingErr);
        }

        await user.save();

        // Notify admin about new Google OAuth signup
        try {
          await sendEmail({
            to: 'kerebipreye@gmail.com',
            subject: '🆕 New Shamp user signup (Google)',
            text: `A new user ${user.firstName} ${user.lastName} has signed up via Google OAuth with the email: ${user.email}`,
            html: `<p>A new user <strong>${user.firstName} ${user.lastName}</strong> has signed up via Google OAuth with the email: <strong>${user.email}</strong></p>`,
          });
        } catch (notifyErr) {
          console.error('Failed to send admin notification for new Google signup:', notifyErr);
        }
      } catch (e) {
        console.warn('Failed to create workspace for Google user:', (e as Error).message);
      }
    }

    // Redirect either to checkout or straight to the app
    if (checkoutUrl) {
      return res.redirect(checkoutUrl);
    }

    return res.redirect(redirectUrl);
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
  await sendTemplatedEmail({
    to: user.email,
    subject: 'Reset your password',
    template: 'password-reset',
    data: {
      firstName: user.firstName || '',
      resetUrl,
    },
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
    handleUnexpectedError(res, err, 'Failed to check password');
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
    handleUnexpectedError(res, err, 'Failed to change password');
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
    handleUnexpectedError(res, err, 'Failed to get workspace max agent steps');
  }
};

// Update workspace settings (admin only)
export const updateWorkspace = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }
    
    // Check if user has admin role in this workspace
    const userRole = await getUserWorkspaceRole(req.user._id, req.workspaceId);
    
    if (userRole !== 'admin') {
      // Check if user is the workspace owner but doesn't have admin membership
      const workspaceForOwnerCheck = await Workspace.findById(req.workspaceId);
      if (workspaceForOwnerCheck && workspaceForOwnerCheck.ownerId.toString() === req.user._id) {
        // Create or update workspace membership for owner
        await WorkspaceMembership.findOneAndUpdate(
          { workspace: req.workspaceId, user: req.user._id },
          {
            workspace: req.workspaceId,
            user: req.user._id,
            role: 'admin',
            isActive: true,
            joinedAt: new Date()
          },
          { upsert: true, new: true }
        );
      } else {
        return res.status(403).json({ error: "Only workspace admins can update workspace settings" });
      }
    }
    
    const { name, description, maxAgentStepsDefault } = req.body;
    
    // Validation
    const updateData: any = {};
    
    if (name !== undefined) {
      if (typeof name !== 'string' || name.trim().length === 0) {
        return res.status(400).json({ error: "Workspace name must be a non-empty string" });
      }
      if (name.trim().length > 100) {
        return res.status(400).json({ error: "Workspace name must be less than 100 characters" });
      }
      updateData.name = name.trim();
    }
    
    if (description !== undefined) {
      if (typeof description !== 'string') {
        return res.status(400).json({ error: "Description must be a string" });
      }
      if (description.length > 500) {
        return res.status(400).json({ error: "Description must be less than 500 characters" });
      }
      updateData.description = description.trim();
    }
    
    if (maxAgentStepsDefault !== undefined) {
    if (typeof maxAgentStepsDefault !== 'number' || maxAgentStepsDefault < 50 || maxAgentStepsDefault > 150) {
        return res.status(400).json({ error: "maxAgentStepsDefault must be a number between 50 and 150" });
      }
      updateData.maxAgentStepsDefault = maxAgentStepsDefault;
    }
    
    // Check if there's anything to update
    if (Object.keys(updateData).length === 0) {
      return res.status(400).json({ error: "At least one field (name, description, maxAgentStepsDefault) must be provided" });
    }
    
    const workspace = await Workspace.findByIdAndUpdate(
      req.workspaceId,
      updateData,
      { new: true, runValidators: true }
    );
    
    if (!workspace) {
      return res.status(404).json({ error: "Workspace not found" });
    }
    
    res.json({
      _id: workspace._id,
      name: workspace.name,
      description: workspace.description,
      maxAgentStepsDefault: workspace.maxAgentStepsDefault,
      ownerId: workspace.ownerId
    });
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to update workspace');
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
    handleUnexpectedError(res, err, 'Failed to get workspace admin');
  }
};

export const joinWorkspaceViaInvite = async (req: Request, res: Response) => {
  try {
    const { token } = req.body;
    if (!token) {
      return res.status(400).json({ error: "Invite token is required." });
    }
    
    if (!req.user) {
      return res.status(401).json({ error: "Not authenticated. Please log in first." });
    }
    
    // Verify invite token
    let payload: any;
    try {
      payload = jwt.verify(token, INVITE_SECRET);
    } catch {
      return res.status(400).json({ error: "Invalid or expired invite token." });
    }

    // Extract workspaceId from token
    const { workspaceId, inviterId, email } = payload;
    if (!workspaceId || !inviterId || !email) {
      return res.status(400).json({ error: "Invalid invite token format." });
    }
    
    // Verify the invite is for the current user's email
    const currentUser = await User.findById(req.user._id).select('email');
    if (!currentUser) {
      return res.status(404).json({ error: "User not found." });
    }
    
    if (email !== currentUser.email) {
      return res.status(400).json({ error: "This invite is for a different email address." });
    }

    // Check if workspace exists
    const workspace = await Workspace.findById(workspaceId);
    if (!workspace) {
      return res.status(400).json({ error: "Workspace not found." });
    }
    
    // Check if user is already a member of this workspace
    const existingMembership = await WorkspaceMembership.findOne({
      workspace: workspaceId,
      user: req.user._id,
      isActive: true
    });
    
    if (existingMembership) {
      return res.status(409).json({ error: "You are already a member of this workspace." });
    }
    
    // Create workspace membership
    await WorkspaceMembership.create({
      workspace: workspaceId,
      user: req.user._id,
      role: 'member',
      isActive: true,
      joinedAt: new Date()
    });

    // Fetch inviter to include their name in the response
    const inviter = await User.findById(inviterId).select('firstName lastName email');
    const inviterName = inviter ? `${inviter.firstName || ''} ${inviter.lastName || ''}`.trim() || inviter.email : undefined;
    
    res.json({ 
      message: "Successfully joined workspace!",
      workspaceName: workspace.name,
      inviterName
    });
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to join workspace via invite');
  }
};

// Seamless join workspace - handles authentication automatically
export const seamlessJoinWorkspace = async (req: Request, res: Response) => {
  try {
    const { token } = req.body;
    if (!token) {
      return res.status(400).json({ error: "Invite token is required." });
    }
    
    // Verify invite token
    let payload: any;
    try {
      payload = jwt.verify(token, INVITE_SECRET);
    } catch {
      return res.status(400).json({ error: "Invalid or expired invite token." });
    }

    // Extract data from token
    const { workspaceId, inviterId, email } = payload;
    if (!workspaceId || !inviterId || !email) {
      return res.status(400).json({ error: "Invalid invite token format." });
    }
    
    // Find user by email from the invite token
    let user = await User.findOne({ email });
    if (!user) {
      return res.status(404).json({ error: "User not found. Please create an account first." });
    }

    // Check if workspace exists
    const workspace = await Workspace.findById(workspaceId);
    if (!workspace) {
      return res.status(400).json({ error: "Workspace not found." });
    }
    
    // Check if user is already a member of this workspace
    const existingMembership = await WorkspaceMembership.findOne({
      workspace: workspaceId,
      user: user._id,
      isActive: true
    });
    
    if (existingMembership) {
      // User is already a member, just return auth token and workspace info
      const authToken = jwt.sign(
        { userId: user._id, email: user.email },
        process.env.JWT_SECRET!,
        { expiresIn: '1d' }
      );
      
      // Get inviter info
      const inviter = await User.findById(inviterId).select('firstName lastName email');
      const inviterName = inviter ? `${inviter.firstName || ''} ${inviter.lastName || ''}`.trim() || inviter.email : undefined;
      
      return res.json({ 
        message: "You are already a member of this workspace!",
        workspaceName: workspace.name,
        inviterName,
        token: authToken,
        user: {
          _id: user._id,
          firstName: user.firstName,
          lastName: user.lastName,
          email: user.email,
          profilePicture: user.profilePicture
        }
      });
    }
    
    // Create workspace membership
    await WorkspaceMembership.create({
      workspace: workspaceId,
      user: user._id,
      role: 'member',
      isActive: true,
      joinedAt: new Date()
    });

    // Generate auth token for the user
    const authToken = jwt.sign(
      { userId: user._id, email: user.email },
      process.env.JWT_SECRET!,
      { expiresIn: '1d' }
    );

    // Fetch inviter to include their name in the response
    const inviter = await User.findById(inviterId).select('firstName lastName email');
    const inviterName = inviter ? `${inviter.firstName || ''} ${inviter.lastName || ''}`.trim() || inviter.email : undefined;
    
    res.json({ 
      message: "Successfully joined workspace!",
      workspaceName: workspace.name,
      inviterName,
      token: authToken,
      user: {
        _id: user._id,
        firstName: user.firstName,
        lastName: user.lastName,
        email: user.email,
        profilePicture: user.profilePicture
      }
    });
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to join workspace');
  }
}; 

// -------- Hard delete user & all owned data ----------------------------------

/**
 * Permanently delete a user _and_ all data they own (workspaces they created plus
 * any records tied to those workspaces). This is **destructive** and cannot be
 * undone – use with care.
 *
 * Auth: user must be authenticated and deleting their own account (or future
 * super-admin could bypass by passing a userId param – not implemented now).
 */
export const actualDeleteUser = async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({ error: "Not authenticated" });
    }

    const userId = req.user._id;

    // 1. Find workspaces owned by this user
    const ownedWorkspaces = await Workspace.find({ ownerId: userId }).select("_id");
    const workspaceIds = ownedWorkspaces.map((w) => w._id);

    // Collect test ids before we wipe tests so we can delete agent memories
    const testsInOwnedWorkspaces = await Test.find({ workspace: { $in: workspaceIds } }).select("_id");
    const testIdsForMemDeletion = testsInOwnedWorkspaces.map((t: any) => t._id.toString());

    // 2. Before wiping collections, delete TTS audio (Cloudinary + DB) and ElevenLabs voices tied to personas in these workspaces
    if (workspaceIds.length > 0) {

      // --- Clean up ElevenLabs voices and Cloudinary audio ---
      try {
        // Fetch personas in the owned workspaces to gather voice IDs
        const personasInWs = await Persona.find({ workspace: { $in: workspaceIds } }).select("_id elevenLabsVoiceId");
        const personaIds = personasInWs.map((p: any) => p._id);
        const voiceIds = personasInWs.map((p: any) => p.elevenLabsVoiceId).filter(Boolean);

        // Delete ElevenLabs voices (best-effort)
        await Promise.all(
          voiceIds.map((vid: string) => deleteVoice(vid).catch(() => null))
        );

        // Delete cached TTS audio in Cloudinary and DB
        const audios = await TTSAudio.find({ persona: { $in: personaIds } });
        await Promise.all(
          audios.map(async (audio: any) => {
            try {
              const m = audio.url.match(/\/persona_narrations\/([^\\.\/]+)\./);
              if (m && m[1]) {
                await CloudinaryService.deleteAudio(`persona_narrations/${m[1]}`);
              }
            } catch {}
          })
        );
        await TTSAudio.deleteMany({ persona: { $in: personaIds } });
      } catch (cleanupErr) {
        console.error("Failed to clean up TTS audio / voices during user delete:", cleanupErr);
      }

      // 3. Delete all data scoped to those workspaces (in parallel for speed)

      await Promise.all([
        Project.deleteMany({ workspace: { $in: workspaceIds } }),
        Test.deleteMany({ workspace: { $in: workspaceIds } }),
        BatchTest.deleteMany({ workspace: { $in: workspaceIds } }),
        Persona.deleteMany({ workspace: { $in: workspaceIds } }),
        BatchPersona.deleteMany({ workspace: { $in: workspaceIds } }),
        TestRun.deleteMany({ workspace: { $in: workspaceIds } }),
        TestSchedule.deleteMany({ workspace: { $in: workspaceIds } }),
        Artifact.deleteMany({ workspace: { $in: workspaceIds } }),
        Notification.deleteMany({ workspace: { $in: workspaceIds } }),
        Issue.deleteMany({ workspace: { $in: workspaceIds } }),
        WorkspaceMembership.deleteMany({ workspace: { $in: workspaceIds } }),
      ]);

      // Finally delete the workspaces themselves
      await Workspace.deleteMany({ _id: { $in: workspaceIds } });

      // Attempt to cancel the product subscription(s) in Autumn for each workspace (best-effort)
      await Promise.all(
        workspaceIds.map((wsId) =>
          cancelProduct({ workspaceId: (wsId as any).toString(), productId: "free" }).catch(() => null)
        )
      );
    }

    // Delete agent memories tied to tests we just removed
    try {
      await deleteMemoriesByTestIds(testIdsForMemDeletion);
    } catch (memErr) {
      console.error("Failed to delete agent memories:", memErr);
    }

    // 3. Remove memberships the user holds in workspaces they don't own
    await WorkspaceMembership.deleteMany({ user: userId });

    // 4. Delete any stray notifications addressed to this user (safety)
    await Notification.deleteMany({ user: userId });

    // 5. Delete the user record
    await User.findByIdAndDelete(userId);

    return res.json({ success: true });
  } catch (err) {
    console.error("actualDeleteUser error:", err);
    res.status(500).json({ error: (err as Error).message || "Failed to delete user" });
  }
}; 