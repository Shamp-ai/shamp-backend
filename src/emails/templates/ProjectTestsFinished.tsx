import React from "react";
import EmailLayout from "../components/EmailLayout";
import { Text } from "@react-email/components";
import PrimaryButton from "../components/PrimaryButton";

interface ProjectTestsFinishedProps {
  firstName?: string;
  projectName: string;
  testsCount: number;
  projectLink: string;
}

export default function ProjectTestsFinished({ firstName = "there", projectName, testsCount, projectLink }: ProjectTestsFinishedProps) {
  return (
    <EmailLayout previewText={`Your tests for ${projectName} are complete`} headerTitle={projectName}>
      <Text style={{ fontSize: "16px", lineHeight: 1.5 }}>Hi {firstName},</Text>
      <Text style={{ fontSize: "16px", lineHeight: 1.5 }}>
        Your test suite for <strong>{projectName}</strong> has completed.
      </Text>
      <Text style={{ fontSize: "16px", lineHeight: 1.5 }}>
        {testsCount} {testsCount === 1 ? "test" : "tests"} {(testsCount === 1 ? "has" : "have")} finished running. You can now review the results.
      </Text>
      <PrimaryButton href={projectLink}>View results</PrimaryButton>
    </EmailLayout>
  );
}
