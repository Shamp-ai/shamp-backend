import React from "react";
import EmailLayout from "../components/EmailLayout";
import { Text } from "@react-email/components";
import PrimaryButton from "../components/PrimaryButton";

interface ScheduleUpcomingProps {
  testName: string;
  personaName: string;
  runTime: string;
  scheduleLink: string;
}

export default function ScheduleUpcoming({ testName, personaName, runTime, scheduleLink }: ScheduleUpcomingProps) {
  return (
    <EmailLayout previewText="Your scheduled test run is starting soon" headerTitle="Scheduled test run">
      <Text style={{ fontSize: "16px", lineHeight: 1.5 }}>Hi there,</Text>
      <Text style={{ fontSize: "16px", lineHeight: 1.5 }}>
        Your scheduled test run for <strong>{testName}</strong> with persona <strong>{personaName}</strong> is starting in 30&nbsp;minutes.
      </Text>
      <Text style={{ fontSize: "16px", lineHeight: 1.5 }}>Scheduled time: {runTime}</Text>
      <PrimaryButton href={scheduleLink}>View schedule details</PrimaryButton>
    </EmailLayout>
  );
} 