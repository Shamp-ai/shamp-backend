import React from "react";
import { render } from "@react-email/render";
import { htmlToText } from "html-to-text";
import InviteExisting from "../emails/templates/InviteExisting";
import InviteNew from "../emails/templates/InviteNew";
import VerifyEmail from "../emails/templates/VerifyEmail";
import PasswordReset from "../emails/templates/PasswordReset";
import ScheduleUpcoming from "../emails/templates/ScheduleUpcoming";
import ProjectTestsFinished from "../emails/templates/ProjectTestsFinished";
import WorkspaceTestsFinished from "../emails/templates/WorkspaceTestsFinished";
import { sendEmail } from "./resend.service";

export type TemplateName = "invite-existing" | "invite-new" | "verify-email" | "password-reset" | "schedule-upcoming" | "project-tests-finished" | "workspace-tests-finished";

interface SendTemplatedParams {
  to: string | string[];
  subject: string;
  template: TemplateName;
  data: Record<string, any>;
}

async function renderTemplate(name: TemplateName, data: Record<string, any>): Promise<{ html: string; text: string }> {
  let element: JSX.Element;
  switch (name) {
    case "invite-existing":
      element = React.createElement(InviteExisting as any, data);
      break;
    case "invite-new":
      element = React.createElement(InviteNew as any, data);
      break;
    case "verify-email":
      element = React.createElement(VerifyEmail as any, data);
      break;
    case "password-reset":
      element = React.createElement(PasswordReset as any, data);
      break;
    case "schedule-upcoming":
      element = React.createElement(ScheduleUpcoming as any, data);
      break;
    case "project-tests-finished":
      element = React.createElement(ProjectTestsFinished as any, data);
      break;
    case "workspace-tests-finished":
      element = React.createElement(WorkspaceTestsFinished as any, data);
      break;
    default:
      throw new Error(`Unknown template: ${name}`);
  }
  const html = await render(element, { pretty: true });
  const text = htmlToText(html, { wordwrap: 130 });
  return { html, text };
}

export async function sendTemplatedEmail({ to, subject, template, data }: SendTemplatedParams) {
  const { html, text } = await renderTemplate(template, data);
  await sendEmail({ to: Array.isArray(to) ? (to as string[]).join(",") : to, subject, html, text });
} 