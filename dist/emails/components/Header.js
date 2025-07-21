"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.default = Header;
const jsx_runtime_1 = require("react/jsx-runtime");
const components_1 = require("@react-email/components");
const wrapper = {
    backgroundColor: "#EDF2FF", // secondary color
    padding: "24px 0",
    textAlign: "center",
};
const imgStyle = {
    maxWidth: "140px",
    height: "auto",
};
const titleStyle = {
    fontSize: "20px",
    fontWeight: 600,
    color: "#18181B",
    marginTop: "12px",
    fontFamily: 'Inter, Helvetica, Arial, sans-serif',
};
function Header({ title, logoUrl }) {
    // Ensure absolute HTTPS URL for email clients
    const resolvedLogo = (() => {
        const envUrl = logoUrl || process.env.EMAIL_LOGO_URL;
        if (envUrl && /^(https?:)?\/\//i.test(envUrl))
            return envUrl; // already absolute
        // Cloudinary fallback (replace with your production asset)
        return "https://res.cloudinary.com/dzgpauhnx/image/upload/v1752489961/email-assets/Shamp-logo-light_ks9sqk.svg";
    })();
    return ((0, jsx_runtime_1.jsxs)(components_1.Section, { style: wrapper, children: [(0, jsx_runtime_1.jsx)(components_1.Img, { src: resolvedLogo, alt: "Shamp logo", style: imgStyle }), title && (0, jsx_runtime_1.jsx)(components_1.Text, { style: titleStyle, children: title })] }));
}
