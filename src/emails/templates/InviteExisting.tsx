import React from "react";
import EmailLayout from "../components/EmailLayout";
import { Text } from "@react-email/components";
import PrimaryButton from "../components/PrimaryButton";

interface InviteExistingProps {
  inviterName: string;
  workspaceName: string;
  joinUrl: string;
  expiresInDays?: number;
}

export default function InviteExisting({ inviterName, workspaceName, joinUrl, expiresInDays = 2 }: InviteExistingProps) {
  return (
    <EmailLayout previewText={`${inviterName} invited you to join ${workspaceName} on Shamp`} headerTitle={workspaceName} showDisclaimer>
      <Text style={{ fontSize: "16px", lineHeight: 1.5 }}>Hi there,</Text>
      <Text style={{ fontSize: "16px", lineHeight: 1.5 }}>
        <strong>{inviterName}</strong> has invited you to join the workspace <strong>{workspaceName}</strong> on Shamp.
      </Text>
      <Text style={{ fontSize: "16px", lineHeight: 1.5 }}>
        Click the button below to accept the invitation and jump straight in.
      </Text>
      <PrimaryButton href={joinUrl}>Join {workspaceName}</PrimaryButton>
      <Text style={{ fontSize: "14px", lineHeight: 1.5, marginTop: "24px", color: "#6B7280" }}>
        This link expires in {expiresInDays} days.
      </Text>
      <Text style={{ fontSize: "14px", lineHeight: 1.5, color: "#6B7280" }}>
        If you weren’t expecting this invitation, you can safely ignore this email.
      </Text>
    </EmailLayout>
  );
} 