"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.default = InviteNew;
const jsx_runtime_1 = require("react/jsx-runtime");
const EmailLayout_1 = __importDefault(require("../components/EmailLayout"));
const components_1 = require("@react-email/components");
const PrimaryButton_1 = __importDefault(require("../components/PrimaryButton"));
function InviteNew({ inviterName, workspaceName, inviteUrl, expiresInDays = 2 }) {
    return ((0, jsx_runtime_1.jsxs)(EmailLayout_1.default, { previewText: `${inviterName} invited you to join ${workspaceName} on Shamp`, headerTitle: workspaceName, showDisclaimer: true, children: [(0, jsx_runtime_1.jsx)(components_1.Text, { style: { fontSize: "16px", lineHeight: 1.5 }, children: "Hi there," }), (0, jsx_runtime_1.jsxs)(components_1.Text, { style: { fontSize: "16px", lineHeight: 1.5 }, children: [(0, jsx_runtime_1.jsx)("strong", { children: inviterName }), " has invited you to join the workspace ", (0, jsx_runtime_1.jsx)("strong", { children: workspaceName }), " on Shamp."] }), (0, jsx_runtime_1.jsx)(components_1.Text, { style: { fontSize: "16px", lineHeight: 1.5 }, children: "Create your free Shamp account to get started." }), (0, jsx_runtime_1.jsx)(PrimaryButton_1.default, { href: inviteUrl, children: "Accept Invitation" }), (0, jsx_runtime_1.jsxs)(components_1.Text, { style: { fontSize: "14px", lineHeight: 1.5, marginTop: "24px", color: "#6B7280" }, children: ["This link expires in ", expiresInDays, " days."] }), (0, jsx_runtime_1.jsx)(components_1.Text, { style: { fontSize: "14px", lineHeight: 1.5, color: "#6B7280" }, children: "If you weren\u2019t expecting this invitation, you can safely ignore this email." })] }));
}
