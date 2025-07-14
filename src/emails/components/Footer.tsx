import React from "react";
import { Section, Text } from "@react-email/components";

interface FooterProps {
  showDisclaimer?: boolean;
}

const wrapper: React.CSSProperties = {
  backgroundColor: "#F9FAFB",
  padding: "24px 20px",
  textAlign: "center",
};

const textStyle: React.CSSProperties = {
  fontSize: "12px",
  color: "#6B7280",
  margin: 0,
  fontFamily: 'Inter, Helvetica, Arial, sans-serif',
  lineHeight: 1.4,
};

export default function Footer({ showDisclaimer = false }: FooterProps) {
  const year = new Date().getFullYear();
  return (
    <Section style={wrapper}>
      <Text style={textStyle}>© {year} Shamp — All rights reserved.</Text>
      {showDisclaimer && (
        <Text style={{ ...textStyle, marginTop: "4px" }}>
          You received this email because someone invited you to a workspace on
          Shamp.
        </Text>
      )}
    </Section>
  );
} 