import { Resend } from 'resend';

const resend = new Resend(process.env.RESEND_API_KEY!);
const EMAIL_FROM = process.env.EMAIL_FROM || 'onboarding@resend.dev';

/**
 * Send an email using Resend
 * @param {Object} params
 * @param {string} params.to - Recipient email address
 * @param {string} params.subject - Email subject
 * @param {string} [params.html] - HTML content
 * @param {string} [params.text] - Plain text content
 */
export async function sendEmail({ to, subject, html, text }: { to: string; subject: string; html?: string; text?: string }) {
  const emailOptions: any = {
    from: EMAIL_FROM,
    to: [to],
    subject,
  };
  if (html) emailOptions.html = html;
  if (text) emailOptions.text = text;

  const { error } = await resend.emails.send(emailOptions);
  if (error) {
    console.error('Resend email error:', error);
    throw new Error('Failed to send email');
  }
} 