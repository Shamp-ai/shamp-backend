"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.default = VerifyEmail;
const jsx_runtime_1 = require("react/jsx-runtime");
const EmailLayout_1 = __importDefault(require("../components/EmailLayout"));
const components_1 = require("@react-email/components");
const PrimaryButton_1 = __importDefault(require("../components/PrimaryButton"));
function VerifyEmail({ firstName, verifyUrl }) {
    return ((0, jsx_runtime_1.jsxs)(EmailLayout_1.default, { previewText: "Verify your email address", headerTitle: "Welcome to Shamp", children: [(0, jsx_runtime_1.jsxs)(components_1.Text, { style: { fontSize: "16px", lineHeight: 1.5 }, children: ["Hi ", firstName, ","] }), (0, jsx_runtime_1.jsx)(components_1.Text, { style: { fontSize: "16px", lineHeight: 1.5 }, children: "Thanks for signing up! Please confirm your email address to activate your account." }), (0, jsx_runtime_1.jsx)(PrimaryButton_1.default, { href: verifyUrl, children: "Verify Email" }), (0, jsx_runtime_1.jsx)(components_1.Text, { style: { fontSize: "14px", lineHeight: 1.5, marginTop: "24px", color: "#6B7280" }, children: "If the button doesn\u2019t work, copy and paste the link below into your browser:" }), (0, jsx_runtime_1.jsx)(components_1.Text, { style: { fontSize: "14px", lineHeight: 1.5, color: "#3B82F6" }, children: verifyUrl })] }));
}
