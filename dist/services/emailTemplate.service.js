"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.sendTemplatedEmail = sendTemplatedEmail;
const react_1 = __importDefault(require("react"));
const render_1 = require("@react-email/render");
const html_to_text_1 = require("html-to-text");
const InviteExisting_1 = __importDefault(require("../emails/templates/InviteExisting"));
const InviteNew_1 = __importDefault(require("../emails/templates/InviteNew"));
const VerifyEmail_1 = __importDefault(require("../emails/templates/VerifyEmail"));
const PasswordReset_1 = __importDefault(require("../emails/templates/PasswordReset"));
const ScheduleUpcoming_1 = __importDefault(require("../emails/templates/ScheduleUpcoming"));
const resend_service_1 = require("./resend.service");
async function renderTemplate(name, data) {
    let element;
    switch (name) {
        case "invite-existing":
            element = react_1.default.createElement(InviteExisting_1.default, data);
            break;
        case "invite-new":
            element = react_1.default.createElement(InviteNew_1.default, data);
            break;
        case "verify-email":
            element = react_1.default.createElement(VerifyEmail_1.default, data);
            break;
        case "password-reset":
            element = react_1.default.createElement(PasswordReset_1.default, data);
            break;
        case "schedule-upcoming":
            element = react_1.default.createElement(ScheduleUpcoming_1.default, data);
            break;
        default:
            throw new Error(`Unknown template: ${name}`);
    }
    const html = await (0, render_1.render)(element, { pretty: true });
    const text = (0, html_to_text_1.htmlToText)(html, { wordwrap: 130 });
    return { html, text };
}
async function sendTemplatedEmail({ to, subject, template, data }) {
    const { html, text } = await renderTemplate(template, data);
    await (0, resend_service_1.sendEmail)({ to: Array.isArray(to) ? to.join(",") : to, subject, html, text });
}
