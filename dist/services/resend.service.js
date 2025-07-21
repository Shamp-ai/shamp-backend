"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.sendEmail = sendEmail;
const resend_1 = require("resend");
const resend = new resend_1.Resend(process.env.RESEND_API_KEY);
const EMAIL_FROM = process.env.EMAIL_FROM || 'onboarding@resend.dev';
/**
 * Send an email using Resend
 * @param {Object} params
 * @param {string} params.to - Recipient email address
 * @param {string} params.subject - Email subject
 * @param {string} [params.html] - HTML content
 * @param {string} [params.text] - Plain text content
 */
async function sendEmail({ to, subject, html, text }) {
    const emailOptions = {
        from: EMAIL_FROM,
        to: [to],
        subject,
    };
    if (html)
        emailOptions.html = html;
    if (text)
        emailOptions.text = text;
    const { error } = await resend.emails.send(emailOptions);
    if (error) {
        console.error('Resend email error:', error);
        throw new Error('Failed to send email');
    }
}
