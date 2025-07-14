import React from "react";
import { Button } from "@react-email/components";

interface PrimaryButtonProps {
  href: string;
  children: React.ReactNode;
}

export default function PrimaryButton({ href, children }: PrimaryButtonProps) {
  return (
    <Button
      href={href}
      style={{
        backgroundColor: "#FAFF7F",
        color: "#18181B",
        padding: "12px 24px",
        borderRadius: "6px",
        fontWeight: 600,
        textDecoration: "none",
        display: "inline-block",
        fontFamily: 'Inter, Helvetica, Arial, sans-serif',
      }}
    >
      {children}
    </Button>
  );
} 