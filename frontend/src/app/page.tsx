"use client";
/**
 * Purpose: Top-level Money Plan landing page hosting the interactive workbench.
 * Role: page
 * Patterns: none
 * Tests: frontend/tests/HomePage.test.tsx
 * Invariants: Delegates navigation, API interactions, and sub-views to DomainWorkbench.
 */

import { DomainWorkbench } from "../components/DomainWorkbench";

export default function HomePage() {
  return (
    <div data-page="home">
      <DomainWorkbench />
    </div>
  );
}
