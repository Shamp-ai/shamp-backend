import React from "react";
import EmailLayout from "../components/EmailLayout";
import { Text } from "@react-email/components";
import PrimaryButton from "../components/PrimaryButton";

interface ProjectTestsStartedProps {
  firstName?: string;
  projectName: string;
  testsCount: number;
  projectLink: string;
}

export default function ProjectTestsStarted({ firstName = "there", projectName, testsCount, projectLink }: ProjectTestsStartedProps) {
  return (
    <EmailLayout previewText={`Your tests for ${projectName} have started`} headerTitle={projectName}>
      <Text style={{ fontSize: "16px", lineHeight: 1.5 }}>Hi {firstName},</Text>
      <Text style={{ fontSize: "16px", lineHeight: 1.5 }}>
        Your test suite for <strong>{projectName}</strong> has just started running.
      </Text>
      <Text style={{ fontSize: "16px", lineHeight: 1.5 }}>
        {testsCount} {testsCount === 1 ? "test" : "tests"} {(testsCount === 1 ? "has" : "have")} been launched. We'll notify you when they finish.
      </Text>
      <PrimaryButton href={projectLink}>View test runs</PrimaryButton>
    </EmailLayout>
  );
}
