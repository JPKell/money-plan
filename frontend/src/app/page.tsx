/**
 * Purpose: Top-level Money Plan landing page hosting the interactive workbench.
 * Role: page
 * Patterns: none
 * Tests: frontend/tests/HomePage.test.tsx
 * Invariants: Delegates navigation, API interactions, and sub-views to DomainWorkbench; rendered dynamically so default dates never freeze at build time.
 */

import { DomainWorkbench } from "../components/DomainWorkbench";

export const dynamic = "force-dynamic";

export default function HomePage() {
  return (
    <div data-page="home">
      <DomainWorkbench />
    </div>
  );
}
