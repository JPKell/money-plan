/**
 * Purpose: Provide the Web App Manifest with app title, theme colors, and dollar-sign icon for mobile home screen installs.
 * Role: page
 * Patterns: none
 * Tests: frontend/tests/HomePage.test.tsx
 * Invariants: References bundled Next.js App Router icon routes with zero external assets.
 */

import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Money Plan",
    short_name: "Money Plan",
    description:
      "Multi-user flexible income, Spending Plan, Pressure Relief, wealth forecasting, and recovery tracker.",
    start_url: "/",
    display: "standalone",
    background_color: "#f8fafc",
    theme_color: "#0f172a",
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
      },
      {
        src: "/apple-icon",
        sizes: "180x180",
        type: "image/png",
      },
    ],
  };
}
