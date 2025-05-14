// Service for Better Auth integration
// See: https://www.better-auth.com/docs/introduction

import { betterAuth } from "better-auth";
import { mongodbAdapter } from "better-auth/adapters/mongodb";
import { APIError } from "better-auth/api";
import bcrypt from "bcryptjs";
import User from "../models/user.model";
import { getNativeDb } from "../lib/mongo";
import { Resend } from "resend";

// Send email using Resend
async function sendEmail({ to, subject, text, html }: { to: string; subject: string; text?: string; html?: string }) {
  const resend = new Resend(process.env.RESEND_API_KEY!);
  const EMAIL_FROM = process.env.EMAIL_FROM || "onboarding@resend.dev";
  // Only include html or text if they are defined
  const emailOptions: any = {
    from: EMAIL_FROM,
    to: [to],
    subject,
  };
  if (html) emailOptions.html = html;
  if (text) emailOptions.text = text;

  const { error } = await resend.emails.send(emailOptions);
  if (error) {
    console.error("Resend email error:", error);
    throw new Error("Failed to send verification email");
  }
}

let authInstance: ReturnType<typeof betterAuth> | null = null;

function getAuth() {
  if (!authInstance) {
    const db = getNativeDb();
    if (!db) throw new Error("MongoDB is not connected yet.");
    authInstance = betterAuth({
      database: mongodbAdapter(db),
      emailAndPassword: {
        enabled: true,
      },
      emailVerification: {
        sendOnSignUp: true,
        sendVerificationEmail: async ({ user, url, token }, request) => {
          await sendEmail({
            to: user.email,
            subject: "Verify your email address",
            text: `Click the link to verify your email: ${url}`,
            html: `<p>Click the link to verify your email: <a href='${url}'>Verify Email</a></p>`
          });
        },
      },
      socialProviders: {
        google: {
          clientId: process.env.GOOGLE_CLIENT_ID!,
          clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
          prompt: "select_account",
        },
      },
    });
  }
  return authInstance;
}

// According to docs, betterAuth is a configuration object, not a function
// Use betterAuth.api directly if available

export const betterAuthService = {
  async googleOAuthCallback({ idToken, accessToken }: { idToken: string; accessToken: string }) {
    try {
      const auth = getAuth();
      // Use the Better Auth SDK's signIn.social for Google
      const response = await auth.api.signInSocial({
        body: {
          provider: "google",
          idToken: {
            token: idToken,
            accessToken: accessToken,
          },
        },
      });
      // Handle redirect or missing user/token
      if ((response as any).redirect || !(response as any).user || !(response as any).token) {
        return { error: { message: "Google sign-in did not return user and token. Additional redirect or manual handling may be required." } };
      }
      const { user, token } = response as any;
      // Upsert user in local MongoDB
      await User.findOneAndUpdate(
        { email: user.email },
        {
          email: user.email,
          provider: 'google',
          firstName: user.firstName || user.name?.split(' ')[0] || '',
          lastName: user.lastName || user.name?.split(' ')[1] || '',
          profilePicture: user.profilePicture || user.image || '',
          role: 'admin',
        },
        { upsert: true, new: true }
      );
      return { user, token };
    } catch (error: any) {
      return { error: { message: error.message } };
    }
  },

  async emailSignup({ firstName, lastName, email, password, profilePicture, provider }: { firstName: string; lastName: string; email: string; password: string; profilePicture?: string; provider?: string }) {
    try {
      // Hash the password before sending to Better Auth
      const hashedPassword = await bcrypt.hash(password, 10);
      const response = await getAuth().api.signUpEmail({
        body: {
          email,
          password: hashedPassword,
          name: firstName + " " + lastName,
          ...(profilePicture ? { image: profilePicture } : {}),
        },
      });
      const { user, token } = response;
      // Upsert user in local MongoDB with provider and role
      await User.findOneAndUpdate(
        { email },
        {
          email,
          provider: provider || 'email',
          firstName,
          lastName,
          profilePicture,
          role: 'admin',
        },
        { upsert: true, new: true }
      );
      return { user, token };
    } catch (error) {
      if (error instanceof APIError) {
        // Return a structured error for the controller to handle
        return { error: { message: error.message, status: error.status } };
      }
      throw error;
    }
  },

  async emailLogin({ email, password }: { email: string; password: string }) {
    // Call Better Auth API to authenticate user
    // 1. POST to Better Auth /login endpoint
    // 2. Handle response, return session info
  },

  async getSession(token: string) {
    // Validate session token with Better Auth
    // 1. GET /session or similar endpoint
    // 2. Return user info if valid
  },

  async verifyEmailToken(token: string) {
    try {
      const auth = getAuth();
      const result = await auth.api.verifyEmail({ query: { token } });
      return { success: true, result };
    } catch (error: any) {
      return { error: { message: error.message } };
    }
  },
}; 