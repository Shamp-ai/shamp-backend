"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.default = PasswordReset;
const jsx_runtime_1 = require("react/jsx-runtime");
const EmailLayout_1 = __importDefault(require("../components/EmailLayout"));
const components_1 = require("@react-email/components");
const PrimaryButton_1 = __importDefault(require("../components/PrimaryButton"));
function PasswordReset({ firstName, resetUrl }) {
    return ((0, jsx_runtime_1.jsxs)(EmailLayout_1.default, { previewText: "Reset your Shamp password", headerTitle: "Reset your password", children: [(0, jsx_runtime_1.jsxs)(components_1.Text, { style: { fontSize: "16px", lineHeight: 1.5 }, children: ["Hi ", firstName || 'there', ","] }), (0, jsx_runtime_1.jsx)(components_1.Text, { style: { fontSize: "16px", lineHeight: 1.5 }, children: "We received a request to reset your password. Click the button below to create a new one." }), (0, jsx_runtime_1.jsx)(PrimaryButton_1.default, { href: resetUrl, children: "Reset Password" }), (0, jsx_runtime_1.jsx)(components_1.Text, { style: { fontSize: "14px", lineHeight: 1.5, marginTop: "24px", color: "#6B7280" }, children: "If you didn\u2019t request a password reset, you can ignore this email." }), (0, jsx_runtime_1.jsx)(components_1.Text, { style: { fontSize: "14px", lineHeight: 1.5, color: "#6B7280" }, children: "This link will expire in 1\u00A0hour." })] }));
}
