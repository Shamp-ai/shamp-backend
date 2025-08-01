import React from "react";
import EmailLayout from "../components/EmailLayout";
import { Text } from "@react-email/components";
import PrimaryButton from "../components/PrimaryButton";

interface WorkspaceTestsFinishedProps {
  firstName?: string;
  workspaceName: string;
  testsCount: number;
  workspaceLink: string;
}

export default function WorkspaceTestsFinished({ firstName = "there", workspaceName, testsCount, workspaceLink }: WorkspaceTestsFinishedProps) {
  return (
    <EmailLayout previewText={`Workspace tests completed`} headerTitle={workspaceName}>
      <Text style={{ fontSize: "16px", lineHeight: 1.5 }}>Hi {firstName},</Text>
      <Text style={{ fontSize: "16px", lineHeight: 1.5 }}>
        The test suite for your workspace <strong>{workspaceName}</strong> has finished running.
      </Text>
      <Text style={{ fontSize: "16px", lineHeight: 1.5 }}>
        {testsCount} {testsCount === 1 ? "test" : "tests"} {testsCount === 1 ? "has" : "have"} completed. You can now review the results.
      </Text>
      <PrimaryButton href={workspaceLink}>Open workspace</PrimaryButton>
    </EmailLayout>
  );
}
