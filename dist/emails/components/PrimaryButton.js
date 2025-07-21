"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.default = PrimaryButton;
const jsx_runtime_1 = require("react/jsx-runtime");
const components_1 = require("@react-email/components");
function PrimaryButton({ href, children }) {
    return ((0, jsx_runtime_1.jsx)(components_1.Button, { href: href, style: {
            backgroundColor: "#FAFF7F",
            color: "#18181B",
            padding: "12px 24px",
            borderRadius: "6px",
            fontWeight: 600,
            textDecoration: "none",
            display: "inline-block",
            fontFamily: 'Inter, Helvetica, Arial, sans-serif',
        }, children: children }));
}
