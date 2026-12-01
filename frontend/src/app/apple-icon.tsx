/**
 * Purpose: Generate the 180x180 Apple touch icon featuring the site's dollar-sign emblem.
 * Role: page
 * Patterns: none
 * Tests: frontend/tests/HomePage.test.tsx
 * Invariants: Pure static vector rendering with zero external network or font fetches.
 */

import { ImageResponse } from "next/og";

export const size = {
  width: 180,
  height: 180,
};

export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "linear-gradient(135deg, #0f172a 0%, #065f46 100%)",
          borderRadius: "36px",
        }}
      >
        <svg
          width="124"
          height="124"
          viewBox="0 0 24 24"
          fill="none"
          stroke="#ffffff"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <line x1="12" y1="2" x2="12" y2="22" />
          <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
        </svg>
      </div>
    ),
    { ...size },
  );
}
