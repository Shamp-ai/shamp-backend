import React from "react";
import EmailLayout from "../components/EmailLayout";
import { Text } from "@react-email/components";
import PrimaryButton from "../components/PrimaryButton";

interface VerifyEmailProps {
  firstName: string;
  verifyUrl: string;
}

export default function VerifyEmail({ firstName, verifyUrl }: VerifyEmailProps) {
  return (
    <EmailLayout previewText="Verify your email address" headerTitle="Welcome to Shamp">
      <Text style={{ fontSize: "16px", lineHeight: 1.5 }}>Hi {firstName},</Text>
      <Text style={{ fontSize: "16px", lineHeight: 1.5 }}>
        Thanks for signing up! Please confirm your email address to activate your account.
      </Text>
      <PrimaryButton href={verifyUrl}>Verify Email</PrimaryButton>
      <Text style={{ fontSize: "14px", lineHeight: 1.5, marginTop: "24px", color: "#6B7280" }}>
        If the button doesn’t work, copy and paste the link below into your browser:
      </Text>
      <Text style={{ fontSize: "14px", lineHeight: 1.5, color: "#3B82F6" }}>{verifyUrl}</Text>
    </EmailLayout>
  );
} 