import React from "react";
import EmailLayout from "../components/EmailLayout";
import { Text } from "@react-email/components";
import PrimaryButton from "../components/PrimaryButton";

interface InviteNewProps {
  inviterName: string;
  workspaceName: string;
  inviteUrl: string;
  expiresInDays?: number;
}

export default function InviteNew({ inviterName, workspaceName, inviteUrl, expiresInDays = 2 }: InviteNewProps) {
  return (
    <EmailLayout previewText={`${inviterName} invited you to join ${workspaceName} on Shamp`} headerTitle={workspaceName} showDisclaimer>
      <Text style={{ fontSize: "16px", lineHeight: 1.5 }}>Hi there,</Text>
      <Text style={{ fontSize: "16px", lineHeight: 1.5 }}>
        <strong>{inviterName}</strong> has invited you to join the workspace <strong>{workspaceName}</strong> on Shamp.
      </Text>
      <Text style={{ fontSize: "16px", lineHeight: 1.5 }}>
        Create your free Shamp account to get started.
      </Text>
      <PrimaryButton href={inviteUrl}>Accept Invitation</PrimaryButton>
      <Text style={{ fontSize: "14px", lineHeight: 1.5, marginTop: "24px", color: "#6B7280" }}>
        This link expires in {expiresInDays} days.
      </Text>
      <Text style={{ fontSize: "14px", lineHeight: 1.5, color: "#6B7280" }}>
        If you weren’t expecting this invitation, you can safely ignore this email.
      </Text>
    </EmailLayout>
  );
} 