import React from "react";
import { Section, Img, Text } from "@react-email/components";

interface HeaderProps {
  /** Optional page title shown under the logo (centre-aligned) */
  title?: string;
  /** Absolute HTTPS URL to the logo. Defaults to EMAIL_LOGO_URL env or fallback CDN */
  logoUrl?: string;
}

const wrapper: React.CSSProperties = {
  backgroundColor: "#FAFF7F",
  padding: "24px 0",
  textAlign: "center",
};

const imgStyle: React.CSSProperties = {
  maxWidth: "140px",
  height: "auto",
};

const titleStyle: React.CSSProperties = {
  fontSize: "20px",
  fontWeight: 600,
  color: "#18181B",
  marginTop: "12px",
  fontFamily: 'Inter, Helvetica, Arial, sans-serif',
};

export default function Header({ title, logoUrl }: HeaderProps) {
  const resolvedLogo =
    logoUrl || process.env.EMAIL_LOGO_URL ||
    "https://res.cloudinary.com/demo/image/upload/v1680000000/shamp-logo-dark.png"; // TODO: replace with real URL
  return (
    <Section style={wrapper}>
      <Img src={resolvedLogo} alt="Shamp logo" style={imgStyle} />
      {title && <Text style={titleStyle}>{title}</Text>}
    </Section>
  );
} 