"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.default = Footer;
const jsx_runtime_1 = require("react/jsx-runtime");
const components_1 = require("@react-email/components");
const wrapper = {
    backgroundColor: "#F9FAFB",
    padding: "24px 20px",
    textAlign: "center",
};
const textStyle = {
    fontSize: "12px",
    color: "#6B7280",
    margin: 0,
    fontFamily: 'Inter, Helvetica, Arial, sans-serif',
    lineHeight: 1.4,
};
function Footer({ showDisclaimer = false }) {
    const year = new Date().getFullYear();
    return ((0, jsx_runtime_1.jsxs)(components_1.Section, { style: wrapper, children: [(0, jsx_runtime_1.jsxs)(components_1.Text, { style: textStyle, children: ["\u00A9 ", year, " Shamp \u2014 All rights reserved."] }), showDisclaimer && ((0, jsx_runtime_1.jsx)(components_1.Text, { style: { ...textStyle, marginTop: "4px" }, children: "You received this email because someone invited you to a workspace on Shamp." }))] }));
}
