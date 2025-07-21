"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.default = EmailLayout;
const jsx_runtime_1 = require("react/jsx-runtime");
const components_1 = require("@react-email/components");
const Header_1 = __importDefault(require("./Header"));
const Footer_1 = __importDefault(require("./Footer"));
function EmailLayout({ previewText, children, headerTitle, logoUrl, showDisclaimer }) {
    return ((0, jsx_runtime_1.jsxs)(components_1.Html, { children: [(0, jsx_runtime_1.jsx)(components_1.Head, {}), previewText && (0, jsx_runtime_1.jsx)(components_1.Preview, { children: previewText }), (0, jsx_runtime_1.jsx)(components_1.Body, { style: { backgroundColor: "#FFFFFF", margin: 0, padding: 0, fontFamily: 'Inter, Helvetica, Arial, sans-serif' }, children: (0, jsx_runtime_1.jsxs)(components_1.Container, { style: { backgroundColor: "#FFFFFF", padding: 0, margin: "0 auto", maxWidth: "600px" }, children: [(0, jsx_runtime_1.jsx)(Header_1.default, { title: headerTitle, logoUrl: logoUrl }), (0, jsx_runtime_1.jsx)(components_1.Section, { style: { padding: "24px 20px" }, children: children }), (0, jsx_runtime_1.jsx)(Footer_1.default, { showDisclaimer: showDisclaimer })] }) })] }));
}
