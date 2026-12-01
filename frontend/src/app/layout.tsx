/**
 * Purpose: Define the Next.js App Router root HTML layout and global Tailwind stylesheet import.
 * Role: page
 * Patterns: none
 * Tests: frontend/tests/HomePage.test.tsx
 * Invariants: Wraps all routes in semantic HTML with metadata; zero client-only side effects.
 */

import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "Money Plan",
  description:
    "Multi-user flexible income, Spending Plan, Pressure Relief, wealth forecasting, and recovery tracker.",
};

export interface RootLayoutProps {
  children: ReactNode;
}

export default function RootLayout({ children }: RootLayoutProps) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-50 text-slate-900 antialiased">{children}</body>
    </html>
  );
}
