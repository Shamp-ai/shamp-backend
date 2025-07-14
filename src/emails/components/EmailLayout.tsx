import React from "react";
import { Html, Head, Preview, Body, Container, Section } from "@react-email/components";
import Header from "./Header";
import Footer from "./Footer";

interface EmailLayoutProps {
  previewText?: string;
  children: React.ReactNode;
  /** Title under logo in header (optional) */
  headerTitle?: string;
  /** Override logo url if needed */
  logoUrl?: string;
  /** Show invitation disclaimer in footer */
  showDisclaimer?: boolean;
}

export default function EmailLayout({ previewText, children, headerTitle, logoUrl, showDisclaimer }: EmailLayoutProps) {
  return (
    <Html>
      <Head />
      {previewText && <Preview>{previewText}</Preview>}
      <Body style={{ backgroundColor: "#FFFFFF", margin: 0, padding: 0, fontFamily: 'Inter, Helvetica, Arial, sans-serif' }}>
        <Container style={{ backgroundColor: "#FFFFFF", padding: 0, margin: "0 auto", maxWidth: "600px" }}>
          <Header title={headerTitle} logoUrl={logoUrl} />
          <Section style={{ padding: "24px 20px" }}>{children}</Section>
          <Footer showDisclaimer={showDisclaimer} />
        </Container>
      </Body>
    </Html>
  );
} 