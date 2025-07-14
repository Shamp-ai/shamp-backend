import React from "react";
import EmailLayout from "../components/EmailLayout";
import { Text } from "@react-email/components";
import PrimaryButton from "../components/PrimaryButton";

interface PasswordResetProps {
  /** Recipient first name (optional) */
  firstName?: string;
  resetUrl: string;
}

export default function PasswordReset({ firstName, resetUrl }: PasswordResetProps) {
  return (
    <EmailLayout previewText="Reset your Shamp password" headerTitle="Reset your password">
      <Text style={{ fontSize: "16px", lineHeight: 1.5 }}>Hi {firstName || 'there'},</Text>
      <Text style={{ fontSize: "16px", lineHeight: 1.5 }}>
        We received a request to reset your password. Click the button below to create a new one.
      </Text>
      <PrimaryButton href={resetUrl}>Reset Password</PrimaryButton>
      <Text style={{ fontSize: "14px", lineHeight: 1.5, marginTop: "24px", color: "#6B7280" }}>
        If you didn’t request a password reset, you can ignore this email.
      </Text>
      <Text style={{ fontSize: "14px", lineHeight: 1.5, color: "#6B7280" }}>
        This link will expire in 1&nbsp;hour.
      </Text>
    </EmailLayout>
  );
} 