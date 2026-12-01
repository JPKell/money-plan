# Money Plan Multi-User Web App: System Architecture & Agentic Design Plan

## 1. Architectural Overview & Design Principles

This document defines the foundational system architecture, multi-user data model, containerization strategy, and agentic development methodology for a **Money Plan** web application. It is written as an actionable specification for an AI coding agent.

### Core Architectural Principles
1. **Modular Domain Boundaries:** Separate the application into decoupled domain modules—Flexible Income & Cash-Flow Engine, Spending Plan, Pressure Relief & Debt Amortization, Savings Goals & Prudent Reserve, Investment Portfolio & Forecasting, Recovery Suite, and Identity/RBAC—communicating through typed service interfaces.
2. **Multi-Tenant Isolation by Default:** Scope every domain entity and query to an authenticated `user_id` from day one. Sponsor/sponsee access is layered on via explicit, revocable read-only permission grants rather than retrofitted later.
3. **Adapter Pattern for External AI Services:** Isolate AI receipt extraction behind a strict interface so vision/OCR providers can be swapped and automated tests can run deterministically against local fixtures.
4. **Dev/Prod Container Parity & AI Tool-First Workflow:** Separate development and production Docker environments, paired with the shared **`project-dev` MCP server** (`.agents/plugins/dev-tools/`), SQLite knowledge graph, starter templates (`.agents/templates/`), and lifecycle hooks so AI agents navigate, scaffold, lint, validate headers, and test code deterministically.

---

## 2. Recommended Tech Stack

| Layer | Recommended Choice | Architectural Rationale |
| :--- | :--- | :--- |
| **Frontend** | Next.js (App Router, TypeScript/JavaScript) + Tailwind CSS | Modular component architecture, clear server/client boundary, and responsive views for cash flow, debt, and recovery tracking. |
| **Backend / API** | FastAPI (Python 3.12, Pydantic v2) | Strict runtime schema validation, automatic OpenAPI contract generation, `Decimal`-safe financial arithmetic, and native alignment with the repository's `.agents/` Python 3.12 + Ruff + `pytest` toolkit. |
| **Database** | PostgreSQL 16 | ACID compliance for financial ledgers, relational foreign-key integrity, native UUID and JSONB support. |
| **ORM & Migrations** | SQLAlchemy + Alembic (Python) | Declarative models as the single source of truth with versioned, reversible schema migrations. |
| **AI Receipt Adapter** | Vision-capable LLM API (structured JSON output) | Stateless extraction service returning typed receipt payloads behind an interchangeable adapter interface. |
| **Auth & RBAC** | Session/JWT Auth (FastAPI-Users or custom JWT/Session service) | Supports role claims (`member`, `sponsee`, `sponsor`) and permission-scoped middleware. |
| **Containerization** | Docker + Docker Compose (`DevDockerfile` / `Dockerfile`) | Isolated `dev` container (multi-agent CLIs + SDK + MCP toolkit venv + hot-reload) and hardened `prod` multi-stage container. |

> **Toolkit Stack Alignment Note:** `.agents/config.json`, `.agents/ruff.toml`, `.agents/plugins/dev-tools/`, and `.agents/templates/` are configured for **Python 3.12 (`app/`, `tests/`) and TypeScript/JavaScript (`frontend/src/`, `frontend/tests/`)** with `.py`, `.js`, `.ts`, and `.tsx` Tree-sitter AST indexing, `ruff`, `pytest`, Vitest (`tests.js_command`), and role templates (`router`, `service`, `repository`, `schema`, `util`, `page`, `component`, `test`).

---

## 3. System Modules & Structural Design

The application is organized into seven core backend/frontend modules sharing a unified authentication and authorization layer.

### 3.1 Flexible Income & Monthly Cash-Flow Module
- **Responsibility:** Normalizes diverse, fluctuating pay structures—including fixed salaries, variable biweekly paychecks, fluctuating hourly shifts, and multi-rate gig/bit work—into a unified monthly cash-flow picture, effective hourly take-home rate, and shortfall forecast.
- **Supported Pay Structures:**
  - `fixed_monthly`: Static monthly salary or benefit amount.
  - `biweekly_variable` / `weekly_variable`: Recurring paychecks where net take-home varies due to fluctuating deductions or overtime.
  - `hourly_variable`: Fluctuating schedules (e.g., 20–30 hours/week) where both paycheck amounts and hours worked vary.
  - `gig_bit_work`: Individual jobs or contracts with varying hourly rates (e.g., $20/hr vs. $60/hr) or flat fees, supporting per-job currency tagging (e.g., USD, CAD) normalized to the user's base currency.
- **Structural Components:**
  - **Income Source Registry:** Stores per-user income streams, pay cadence, lookback window configuration (e.g., last 60/90 days or N paychecks), and projection mode (`rolling_average`, `conservative_two_paycheck`, `hourly_extrapolation`, or `monthly_actuals`).
  - **Paycheck & Gig Job Ledger:** Persists historical paycheck records (`pay_date`, `net_amount`, optional `gross_amount`, `hours_worked`) as well as individual gig/bit-work entries (`job_date`, `client_or_label`, `hourly_rate`, `hours_worked`, `net_amount`, `currency`, `base_currency_amount`).
  - **Normalization, Rate Extrapolation & Shortfall Forecasting Engine:**
    - **Biweekly/Weekly Averaging:** Aggregates historical `net_amount` values over the configured lookback window to compute `average_net_paycheck` and normalizes to monthly (`average_net_paycheck * 26 / 12` for biweekly, or a conservative 2-paycheck baseline `average_net_paycheck * 2`).
    - **Hourly Take-Home Rate Extrapolation:** Computes `effective_hourly_take_home_rate = SUM(net_amount) / SUM(hours_worked)` across recorded paychecks or weighted gig jobs.
    - **Schedule-Based Shortfall Forecaster:** Accepts upcoming scheduled weekly hours (e.g., a sponsee's scheduled 22 hours this week) and multiplies by `effective_hourly_take_home_rate` to project expected pay and flag potential shortfalls against weekly/monthly expense baselines in advance.
  - **Unified Monthly Cash-Flow Aggregator:** Exposes a single `MonthlyCashFlowSummary` pairing all monthly income entries (salary, paychecks, gig jobs) with monthly expense totals so users can log and review net monthly cash flow in one streamlined view.

### 3.2 Spending Plan & Customizable Category Module
- **Responsibility:** Manages monthly budget baselines, pre-populated yet customizable category hierarchies, spending limits, financial transactions, and AI-assisted receipt ingestion.
- **Structural Components:**
  - **Preset Category Seeder & Customization Service:**
    - **Pre-Populated Baseline:** Automatically seeds a comprehensive default catalog on account/plan creation so users start by trimming or adjusting presets rather than building from a blank slate:
      - *Fixed Essentials (`fixed_essential`):* Housing (Rent/Mortgage), Utilities (Electricity, Gas, Water), Internet & Phone, Insurance (Health, Auto, Renter's/Home), Childcare/Dependent Care, Taxes/Required Deductions.
      - *Variable Living (`variable`):* Groceries, Household Supplies, Transportation & Fuel/Transit, Medical/Pharmacy & Copays, Clothing & Personal Care, Dining Out / Coffee, Entertainment & Recreation, Pet Care, Gifts & Holidays.
      - *Debt & Pressure Relief (`debt_payment`):* Credit Card Minimums, Personal/Unsecured Loans, Medical Debt Payments, Tax/Back-Owed Payment Plans, Pressure Relief Pool (Extra Principal).
      - *Savings & Recovery (`savings`):* Prudent Reserve (Emergency Fund), Sinking Funds (Annual/Irregular Bills), Retirement/Long-Term Savings.
    - **Full User Flexibility:** Every preset category can be removed (deleted if unused, or soft-archived via `is_archived` if transactions exist), renamed, reordered (`sort_order`), grouped under parent categories (`parent_category_id`), or supplemented with custom line items.
    - **Dynamic AI Prompt Context:** Passes the user's active category list into the AI receipt extraction adapter so suggested categories always match the user's current active structure.
  - **Baseline & Allocation Engine:** Consumes `MonthlyCashFlowSummary` from the Income & Cash-Flow Module and contrasts it against fixed essentials, planned debt repayments, prudent reserve allocations, and unallocated surplus.
  - **Streamlined Monthly & Daily Ledger Service:** Supports both quick monthly expense logging alongside variable income and granular daily transaction tracking against daily, weekly, and monthly category caps.
  - **Receipt Extraction Pipeline:** Request-scoped adapter that accepts an uploaded image/PDF, invokes the Vision LLM with a strict JSON schema (`merchant`, `date`, `total_amount`, `currency`, `line_items[]`, `suggested_category`, `confidence_score`), and persists a `pending_confirmation` receipt record prior to ledger commit.

### 3.3 Pressure Relief & Multi-Debt Amortization Module
- **Responsibility:** Evaluates overall solvency, models both single-account and cumulative multi-debt payoff timelines, supports reverse target-date solving across individual or combined liabilities, and provides interactive what-if forecasting.
- **Structural Components:**
  - **Solvency Computation Engine:** Consumes normalized monthly net income and fixed-essential baselines (with optional scenario overrides) alongside the unsecured debt ledger to calculate net monthly margin and debt-to-income ratios.
  - **Debt Ledger Service:** Maintains unsecured debt records (`balance`, `apr`, `min_payment`, `planned_payment`, `target_payoff_date`, `status`) across credit cards, lines of credit, and other liabilities.
  - **Single-Account & Multi-Debt Portfolio Amortization Engine:**
    - **Baseline Payoff & Monthly Interest:** Converts annual `APR` to monthly periodic rate (`r = APR / 12`) using `Decimal` arithmetic, computing monthly interest accrual, month-by-month amortization schedules, expected payoff dates, and total lifetime interest (with guardrails for negative amortization when `payment <= balance * r`).
    - **Multi-Debt Rollover Simulator:** Simulates all active debts simultaneously as a unified portfolio. As each individual debt hits `$0`, its minimum/planned payment automatically rolls over into the next target liability according to the chosen strategy (`avalanche` highest APR first, `snowball` lowest balance first, or custom priority), outputting a combined debt-free date and total portfolio interest.
    - **Reverse Target-Date Solver (Single & Portfolio-Wide):**
      - *Single Account:* Solves `PMT = P * r / (1 - (1 + r)^(-n))` (or `P / n` at `0%` APR) for a target payoff date.
      - *Aggregate Portfolio:* Given an overall `target_debt_free_date` across all active debts (e.g., two credit cards and a line of credit), uses bounded numerical search (bisection over the multi-debt rollover simulation) to find the exact **total monthly payment** required for all liabilities to reach `$0` by that date while respecting each account's minimum payment floor, and checks feasibility against the Spending Plan solvency margin.
    - **Hypothetical Delta Simulator (What-If Forecasting):** Compares baseline single or multi-debt schedules against hypothetical adjustments (`+ΔPMT` extra monthly pool or `+ΔP` hypothetical new charge) to quantify immediate monthly interest impact, total lifetime interest saved or added, and timeline shift.
  - **PRG Meeting Exporter:** Generates a clean, read-only summary (Markdown/PDF) of income, essentials, debt portfolio totals, and payoff projections for Pressure Relief Group meetings.

### 3.4 Savings Goals & Prudent Reserve Module
- **Responsibility:** Enables users to define concrete savings targets (such as a Prudent Reserve, sinking funds for irregular expenses, or milestone goals), track funding progress, and allocate monthly Spending Plan surplus.
- **Structural Components:**
  - **Goal Registry Service:** Stores user-defined targets (`name`, `goal_type` such as `prudent_reserve`, `sinking_fund`, or `custom`, `target_amount`, `current_amount`, `target_date`, `priority_order`, `linked_category_id`, `status`).
  - **Contribution & Progress Engine:** Records deposits/withdrawals (`savings_contributions`) and computes percent funded, remaining balance, and required monthly savings rate to hit `target_date` (`(target_amount - current_amount) / remaining_months`).
  - **Surplus Allocation Integrator:** Connects directly to the Spending Plan Baseline & Allocation Engine so unallocated monthly surplus can be partitioned by rule or priority across Savings Goals, Investment Contributions, and extra Pressure Relief debt payments without double-counting available cash flow.

### 3.5 Investment Portfolio Tracking & Forecasting Module
- **Responsibility:** Tracks long-term investment holdings across diverse asset classes and models compound portfolio growth over time alongside overall net worth.
- **Supported Asset Classes:**
  - `mutual_fund`, `stock`, `etf`, `bond`, `gic_cd`, `retirement_account`, and `other`.
- **Structural Components:**
  - **Holdings Registry Service:** Stores per-user investment accounts/assets (`account_name`, `asset_class`, `ticker_or_label`, `current_value`, `expected_annual_return_pct`, `monthly_contribution`, `currency`, `compounding_frequency`).
  - **Compound Growth & Accumulation Forecaster:** Computes `Decimal`-accurate multi-year projections (e.g., 1–30+ years) combining existing principal compounding and recurring monthly contributions, generating time-series growth curves (total projected value vs. total principal contributed vs. compounded returns) and asset-class allocation breakdowns.
  - **Net-Worth & Surplus Integration:** Aggregates total investment assets with savings balances minus total unsecured debt for a unified net-worth snapshot, while allowing recurring `monthly_contribution` amounts to link directly to Spending Plan savings/investment categories.

### 3.6 Recovery Suite Module
- **Responsibility:** Tracks behavioral triggers and daily zero-debting commitments independently of financial ledger math.
- **Structural Components:**
  - **Trigger Event Store:** Persists structured emotional/situational trigger records and supports time-windowed pattern aggregations (top emotions, urge-to-spend conversion rates).
  - **Abstinence State Machine:** Enforces a unique `(user_id, checkin_date)` daily commitment record and computes consecutive streak metrics and calendar-month summaries using the user's configured timezone.

### 3.7 Multi-User & Sponsor/Sponsee Framework
- **Responsibility:** Handles identity, authentication, tenant isolation, and delegated read-only oversight without compromising sponsee privacy.
- **Structural Components:**
  - **Tenant-Scoped Data Access Layer:** Every repository/service method requires `actor_user_id` and `target_user_id`. By default, `actor_user_id == target_user_id`.
  - **Sponsor Link State Machine:** Manages invite generation (time-limited tokens), acceptance, and revocation between a `sponsor_id` and `sponsee_id`.
  - **Granular Permission Middleware:** Evaluates sponsee-controlled boolean flags (`share_abstinence`, `share_spending_summary`, `share_triggers`, `share_prg`) before returning any aggregated read-only view to a linked sponsor. Raw merchant names, individual paychecks, gig clients, investment holdings, or sensitive notes remain restricted unless explicitly permitted.

---

## 4. Relational Data Model Blueprint

All tables use UUID primary keys, `created_at`/`updated_at` timestamps, and explicit `user_id` foreign keys with B-tree indexes for fast tenant-scoped queries.

| Table | Key Columns | Structural Role & Constraints |
| :--- | :--- | :--- |
| `users` | `id`, `email`, `display_name`, `password_hash`, `role`, `currency`, `timezone` | Core identity; unique `email`; `role` enum (`member`, `sponsee`, `sponsor`). |
| `sponsor_links` | `id`, `sponsor_id`, `sponsee_id`, `status`, `share_abstinence`, `share_spending_summary`, `share_triggers`, `share_prg` | Unique `(sponsor_id, sponsee_id)`; `status` enum (`pending`, `active`, `revoked`). |
| `income_sources` | `id`, `user_id`, `name`, `pay_structure`, `fixed_monthly_amount`, `target_weekly_hours`, `lookback_days`, `projection_mode`, `is_active` | Configures fixed, biweekly variable, hourly, or gig income streams; `pay_structure` enum (`fixed_monthly`, `biweekly_variable`, `weekly_variable`, `hourly_variable`, `gig_bit_work`). |
| `paycheck_records` | `id`, `user_id`, `income_source_id`, `pay_date`, `net_amount`, `gross_amount`, `hours_worked` | Historical paycheck ledger used for rolling averages and hourly take-home rate extrapolation; indexed on `(income_source_id, pay_date)`. |
| `gig_jobs` | `id`, `user_id`, `income_source_id`, `job_date`, `label`, `hourly_rate`, `hours_worked`, `net_amount`, `currency`, `base_currency_amount` | Individual bit-work/gig entries with variable pay rates, hours, and currency normalization; indexed on `(user_id, job_date)`. |
| `spending_plans` | `id`, `user_id`, `month_year`, `computed_monthly_net_income`, `income_override_amount`, `daily_limit`, `weekly_limit` | Unique `(user_id, month_year)`; snapshots normalized income from `income_sources` with optional monthly override. |
| `budget_categories` | `id`, `plan_id`, `user_id`, `parent_category_id`, `name`, `type`, `planned_amount`, `sort_order`, `is_system_template`, `is_archived` | Pre-seeded from the default catalog with full user CRUD, hierarchical grouping (`parent_category_id`), and removal/soft-archiving (`is_archived`); `type` enum (`fixed_essential`, `variable`, `debt_payment`, `savings`). |
| `transactions` | `id`, `user_id`, `category_id`, `receipt_id`, `date`, `amount`, `merchant`, `is_unsecured_debt`, `notes` | Ledger entries; indexed on `(user_id, date)`. |
| `receipts` | `id`, `user_id`, `file_path`, `raw_ocr_json`, `extraction_status`, `confirmed_at` | Stores raw extraction payload (`JSONB`) and confirmation state. |
| `debts` | `id`, `user_id`, `creditor_name`, `debt_type`, `balance`, `apr`, `min_payment`, `planned_payment`, `target_payoff_date`, `status` | Unsecured debt obligations (`NUMERIC`/`DECIMAL`) used by the Solvency, Portfolio Amortization, and Reverse Target-Date Engines. |
| `savings_goals` | `id`, `user_id`, `linked_category_id`, `name`, `goal_type`, `target_amount`, `current_amount`, `target_date`, `priority_order`, `status` | Tracks Prudent Reserve, sinking funds, and custom targets (`NUMERIC`/`DECIMAL`); `goal_type` enum (`prudent_reserve`, `sinking_fund`, `custom`). |
| `savings_contributions` | `id`, `user_id`, `goal_id`, `transaction_id`, `contributed_at`, `amount`, `notes` | Ledger of deposits/withdrawals toward savings goals; indexed on `(goal_id, contributed_at)`. |
| `investment_holdings` | `id`, `user_id`, `linked_category_id`, `account_name`, `asset_class`, `ticker_or_label`, `current_value`, `expected_annual_return_pct`, `monthly_contribution`, `currency` | Stores portfolio assets (`NUMERIC`/`DECIMAL`) across `mutual_fund`, `stock`, `etf`, `bond`, `gic_cd`, `retirement_account`, and `other`. |
| `investment_snapshots` | `id`, `user_id`, `holding_id`, `recorded_at`, `value`, `contribution_amount` | Historical valuation and contribution checkpoints for tracking actual vs. projected portfolio growth. |
| `trigger_logs` | `id`, `user_id`, `occurred_at`, `urge_intensity`, `emotions`, `situation`, `spent_money`, `amount`, `alternative_action` | `emotions` stored as `TEXT[]` or `JSONB` for tag aggregation. |
| `abstinence_checkins` | `id`, `user_id`, `checkin_date`, `is_abstinent`, `reflection_note` | Unique `(user_id, checkin_date)` constraint to guarantee one record per day. |

---

## 5. Docker Container Architecture (Development vs. Deployment)

The repository must maintain two separate container definitions so development ergonomics never compromise production security or footprint.

### 5.1 Development Container (`DevDockerfile` + `docker-compose.dev.yml`)
- **Base Image & Existing Definition:** Build from the repository's root `DevDockerfile` (`python:3.12-slim-bookworm` + `uv` + Node.js 22 LTS + `git`, `curl`, `ripgrep`, `sqlite3`, Playwright, and multi-agent CLIs `agy`/`claude`/`codex`), extending with `postgresql-client` as needed.
- **Volume Strategy:** Bind-mount source code (`./:/workspace`) while keeping isolated Python virtualenvs outside `/workspace` (`/opt/dev-tools-venv` for the `project-dev` MCP toolkit and `/opt/app-venv` via `APP_VENV` for app dependencies, plus named volume for `node_modules` if applicable) so host/container binary symlinks never collide.
- **Live Reloading:** Run dev servers with file-watching (`uvicorn app.main:app --reload`, plus frontend dev server if separate).
- **Compose Services:**
  - `app` (or `frontend` + `backend`): Builds from `DevDockerfile`; exposes local dev ports (`8000`, `3000`, `9999`).
  - `db`: `postgres:16-alpine` with persistent volume `pgdata_dev` and `pg_isready` healthcheck.
  - `test-db` (optional): Ephemeral `tmpfs`-backed Postgres instance for fast, isolated test runs.
- **Pre-installed Verification Tools:** Isolated `project-dev` MCP toolkit (`DEV_TOOLS_PYTHON=/opt/dev-tools-venv/bin/python` running `ruff`, Tree-sitter, and knowledge-graph sync) and app test environment (`APP_VENV=/opt/app-venv` with `pytest`, `alembic`, `mypy`, and optional JS runner). Agents invoke tests and linting through the **`project-dev` MCP tools** (`run_tests`, `affected_tests`, `lint_and_headers`) rather than raw shell `pytest`/`ruff`.

### 5.2 Deployment Container (`Dockerfile` + `docker-compose.prod.yml`)
- **Multi-Stage Build:**
  1. **Builder Stage:** Installs dependencies, compiles TypeScript / Next.js standalone output, bundles assets, and prunes dev dependencies.
  2. **Runner Stage:** Minimal runtime base (`node:22-alpine` or `python:3.12-slim`), copying only compiled build artifacts and production runtime dependencies.
- **Security & Hardening:**
  - Executes under a dedicated non-root user (`USER appuser`).
  - Zero `.env` files, test fixtures, or build toolchains in the final image.
  - All secrets (`DATABASE_URL`, `AUTH_SECRET`, `AI_API_KEY`) injected at runtime via environment variables or Docker secrets.
- **Operational Readiness:**
  - `HEALTHCHECK` probing `/api/health` (verifies HTTP server + database connectivity).
  - Controlled pre-start migration step (init container or release command) to avoid multi-worker migration race conditions.
  - Optional reverse proxy service (Caddy or Nginx) in `docker-compose.prod.yml` for TLS termination and static asset caching.

---

## 6. Tool-First Development & MCP Workflow (Agentic Code Writing)

This repository uses the shared **`project-dev`** MCP server (`.agents/plugins/dev-tools/`, exposed in Antigravity as `dev-tools_project-dev` and in Claude Code / Codex as `project-dev`) backed by a live SQLite knowledge graph (`.agents/state/knowledge_graph.db`: Tree-sitter AST + import-resolved call graph + optional OpenWeightGym summaries/embeddings with an offline BM25 fallback), role starter templates (`.agents/templates/`), and multi-agent lifecycle hooks. Every coding agent—Antigravity, Claude Code, and Codex—must use these tools from Milestone 0 onward so navigation, scaffolding, contract enforcement, and verification remain deterministic and token-efficient.

### 6.1 Required MCP Tools (Use First — Before Broad File Reads or Shell Commands)

All `project-dev` tools are configured for eager loading (`.mcp.json`, `.claude/settings.json`, `.codex/config.toml`). Use them as the primary navigation, scaffolding, and verification interface:

| Phase | MCP Tool | When to Call It | Replaces |
| :--- | :--- | :--- | :--- |
| **Orient** | `repo_map(role?, scope?, depth?, limit?, include_summaries?)` | Start of every session or milestone. On large repos call `depth=1` first for a per-directory overview, then narrow with `scope`. | `find`, `ls -R`, reading 10+ files blindly |
| **Read Less** | `outline(path)` / `get_source(symbol, path?)` | Before reading any source file: `outline` shows symbols, signatures, and line ranges; `get_source` returns just the body you need. | Reading whole files |
| **Text Search** | `search_text(pattern, scope?, regex?, file_glob?)` | Finding string literals, config keys, env vars, routes, or error messages (things that are not symbols). | Shell `grep` / `rg` |
| **Rules** | `get_conventions(topic)` | Before creating or editing code in any role (`router`, `service`, `repository`, etc.) or named pattern. | Reading `.agents/RULES.md` / `.agents/config.json` manually |
| **New Modules** | `find_similar(query, role?, limit?)` → `scaffold_module(path, role, purpose, patterns?, invariants?, with_test?)` | Before creating any new file: find the closest existing module, then scaffold the file and its linked test stub from `.agents/templates/` with a valid header. | Guessing layout; hand-writing headers |
| **Edits / Refactors** | `lookup_symbol(symbol, path?, include_impact?, limit?)` | Before modifying any existing class, function, method, or interface — returns the definition plus import-resolved callers, internal callees, importers, and covering tests. | `grep` / `rg` for references |
| **Testing** | `affected_tests(paths?, run?)` / `run_tests(scope?)` | While iterating, `affected_tests(run=true)` runs only tests covering changed files; `run_tests()` for the full suite. Compact failure-only JSON. | Shell `pytest` (blocked by `PreToolUse` hook) |
| **Lint & Contracts** | `lint_and_headers(scope?)` | After edits, to validate Ruff rules (`.agents/ruff.toml`), required module headers, and header drift in one call. | Shell `ruff` (blocked by `PreToolUse` hook) |
| **Graph Sync** | `index_status()` / `reindex(full?, sync_remote?)` | At milestone completion (or after bulk multi-file scaffolding when `hook:stop` capped remote summaries). | Manual index checks |
| **Adoption Audit** | `tool_metrics(limit?)` | End of each milestone to verify MCP adoption, payload sizes, estimated tokens saved, and missed MCP opportunities. | Guessing whether tooling works |

> **Rule of thumb:** Discover with MCP first (`repo_map` → `outline` / `lookup_symbol` / `get_source` / `search_text` / `find_similar` / `get_conventions`), then `read_file` only the exact line ranges you need to edit. Never run raw shell `pytest` or `ruff`, and never hand-edit `.agents/state/`.

### 6.2 Role Vocabulary, Named Patterns, Module Headers & Starter Templates

All architectural conventions live in `.agents/RULES.md` and `.agents/config.json`, while mechanical Python formatting/lint rules live in `.agents/ruff.toml`.

- **Allowed `Role` tags** (exactly one per module in `header_required_dirs`, currently `app/`):
  - `router` — HTTP/RPC/CLI endpoints, request parsing, auth guards, response formatting (thin layer; delegates to `service`/`repository`).
  - `service` — Core domain workflows, orchestration, external AI adapters, state transitions (no raw HTTP request objects; raises typed domain errors).
  - `repository` — Database queries, persistence, transactions, schema/migrations (parameterized queries; tenant-scoped by `user_id`).
  - `schema` — Pydantic/dataclass DTOs, validation models, shared domain types (pure data/validators; zero I/O).
  - `page` — Top-level UI views, screens, or page-level frontend controllers.
  - `component` — Reusable UI widgets, renderers, or client helpers.
  - `util` — Pure, stateless helpers (e.g., `Decimal` financial math, date/timezone helpers, formatting; no DB/network/framework deps).
  - `test` — Automated contract and boundary tests (deterministic and isolated).
- **Configured `Patterns`** (referenced in `Patterns:` headers so `get_conventions` and `find_similar` retrieve real precedents):
  - `thin-router`, `service-layer`, `repository-pattern`, `structured-errors`, `contract-first-test`, `none`.
- **Required Module Header** (top docstring `"""..."""` for `.py`, leading `/** ... */` JSDoc block for `.js`):
  ```text
  Purpose: One-sentence summary of what this module does.
  Role: service
  Patterns: service-layer, structured-errors
  Tests: tests/test_example.py
  Invariants: Key constraints that must always hold (or none).
  ```
  `Exposes` and `Depends on` are derived automatically from the AST when omitted; if written manually, `lint_and_headers` verifies them against the code and reports **header drift** (missing symbols or nonexistent `Tests:` paths).
- **Starter Templates (`.agents/templates/`):**
  - `scaffold_module(path, role, purpose, patterns, invariants, with_test)` renders `.agents/templates/<role><ext>.tmpl` (falling back to `default<ext>.tmpl`) and writes the validated module header, plus creates the linked test stub from `test<ext>.tmpl` (`tests/test_<stem>.py` or `tests/<stem>.test.js`) and runs a local incremental reindex.
  - `get_conventions(<role>)` automatically points at the matching starter template while the project has no real examples yet.
  - Templates use Python `str.format` placeholders (`{header}`, `{class_name}`, `{func_name}`, `{module}`, `{stem}`, plus `{first_symbol}` and `{import_path}` for test templates; literal braces are doubled as `{{` / `}}`). Customize these Day-0 templates in Milestone 0 to match this project's FastAPI/SQLAlchemy/Pydantic conventions.

### 6.3 Repository Anchors & Automated Guardrails

- **Repository Anchors:**
  - `AGENTS.md` (with `CLAUDE.md` pointing to `@AGENTS.md`): Root agent instructions, MCP workflow, header formats, and non-negotiable boundaries.
  - `.agents/config.json`, `.agents/RULES.md`, `.agents/ruff.toml`, `.agents/templates/`: Single source of truth for indexed directories, roles, patterns, lint rules, and starter templates.
  - `.mcp.json`, `.claude/settings.json`, `.codex/config.toml`, `.codex/hooks.json`, `.agents/plugins/dev-tools/hooks.json`: MCP server registration and cross-agent lifecycle hooks.
  - `Makefile` (Root): Convenience commands for container/migration/schema tasks (`make dev`, `make migrate`, `make schema-sync`, `make prod-build`). **Do not wrap or bypass `pytest`/`ruff` via shell commands for code verification**—use MCP `run_tests` / `affected_tests` and `lint_and_headers`.
  - `.env.example`: Documents all required environment variables with safe placeholder values.
- **Automated Lifecycle Hooks (`.agents/plugins/dev-tools/src/hook_handler.py`):**
  - **`PreToolUse` Guardrails:** Automatically denies raw shell `pytest`, raw shell `ruff check`/`ruff format`, edits or shell writes to `.agents/state/`, and edits to secret files (`.env`, `.env.local`, `.env.production`, `secrets.json`).
  - **`PostToolUse` Sync & Telemetry:** Runs a fast local-only AST/header reindex after edits to indexed source files and logs non-MCP fallback usage for `tool_metrics()`.
  - **`Stop` Hook:** Incrementally syncs knowledge-graph summaries/embeddings after each turn (capped at 6 remote summaries per turn; run `reindex(full=False, sync_remote=True)` after large multi-file scaffolding).
- **Domain Guardrails:**
  - **Tenant Isolation:** Every domain repository/service method must require `actor_user_id` and `target_user_id`, scoping all queries by `user_id` by default.
  - **Financial Precision:** All monetary amounts, APRs, amortization schedules, savings progress, and compound projections must use `Decimal` arithmetic (`NUMERIC`/`DECIMAL` in PostgreSQL)—never binary `float`.
  - **Migration Safety:** Inspect auto-generated Alembic migration scripts before applying them and verify clean downgrade/rollback behavior.
  - **Fail-Closed Auth:** Authentication middleware must reject requests if `AUTH_SECRET` is unset; test bypasses are strictly confined to test fixtures.
  - **Deterministic AI Mocking:** The Vision LLM receipt adapter must sit behind a typed interface so tests run deterministically against static JSON fixtures with zero external network calls.
  - **Ask First:** Confirm with the user before adding third-party dependencies, making breaking database schema changes, or editing shared core interfaces outside the current milestone's scope.

### 6.4 Per-Task Tool-First Execution Loop (Follow in Order)

Execute every vertical slice (migration → schema/repository/service/router → boundary tests → UI) using this exact loop:

1. **Orient:** Call `repo_map(scope=...)` at session start; call `get_conventions(<role or pattern>)` for the area being touched.
2. **Impact / Precedent Check:**
   - Creating a new module → call `find_similar("<purpose>", role="<role>")`, then `scaffold_module(path, role, purpose, patterns, invariants)` to generate the file and its linked test stub with a valid header.
   - Modifying an existing symbol → call `outline("<file>")`, then `lookup_symbol("<symbol>")` for callers, callees, importers, and covering tests, then `get_source("<symbol>")` for the exact body before making minimal targeted edits.
3. **Tests First (TDD & Boundary Contracts):** Write or update the linked test file (`Tests:`) first—including happy-path assertions, financial edge cases, and at least one cross-tenant authorization boundary test (verifying User A cannot access User B's records)—then run `run_tests(scope="<test_file>")` to confirm the expected initial failure.
4. **Implement with Valid Headers:** Implement typed, modular code respecting `.agents/RULES.md` boundaries, keeping the required module header (`Purpose`, `Role`, `Patterns`, `Tests`, `Invariants`) valid and documenting public functions/classes (purpose, params, return value, side effects).
5. **Verify via MCP Tools:**
   - Run `affected_tests(run=true)` while iterating until green, then `run_tests()` for the full suite.
   - Run `lint_and_headers()` until `"ok": true` with zero Ruff, header, or drift issues.
6. **Sync, Audit & Parity (End of Milestone):**
   - Run `index_status()`. If `stale_summaries` or `stale_embeddings` are non-empty (e.g., after bulk multi-file scaffolding), call `reindex(full=False, sync_remote=True)`.
   - Run `tool_metrics()` at milestone sign-off to confirm high MCP adoption and zero unexpected guardrail blocks.
   - Periodically build the production `Dockerfile` (`docker build -t money-plan:prod .`) and verify `/api/health` passes.

### 6.5 Milestone Definition of Done

A milestone is **not complete** until every item below passes:
- [ ] `run_tests()` returns `"ok": true` with zero failures/errors.
- [ ] `lint_and_headers()` returns `"ok": true` with zero header, drift, or Ruff lint issues.
- [ ] `index_status()` returns `"fresh": true` with `invalid_headers: []`.
- [ ] Every new/changed file has a valid module header matching `.agents/RULES.md` and is reflected in `repo_map()`.
- [ ] `tool_metrics()` confirms clean MCP tool adoption with no unresolved guardrail violations.

---

## 7. Phased Implementation Roadmap (With Plan-Time Module Contracts)

Every milestone declares its **Plan-Time Module Table** upfront so `scaffold_module`, module headers (`Role`, `Patterns`, `Tests`), and automated tests align from the start.

### Milestone 0: Project Tooling Bootstrap (Do Before Writing Feature Code)
- **Deliverables:**
  1. **Customize `.agents/config.json`**: Confirm `project_name` (`money-plan`), `source_dirs` (`["app", "tests"]`, plus any frontend source dir if added), `header_required_dirs` (`["app"]`), `extensions` (`[".py", ".js"]`), `roles`, `patterns`, `tests.js_command` (e.g., `["npx", "vitest", "run"]` once frontend tests exist), and `embeddings.suite_application` / `summaries.suite_application`.
  2. **Customize `.agents/RULES.md` & `AGENTS.md`**: Add Money Plan domain invariants in Section 4 of `.agents/RULES.md` (`user_id` tenant scoping on all queries, `Decimal`-only financial math, sponsor read-only permission flags, mockable AI receipt adapter) and keep `CLAUDE.md` pointing to `@AGENTS.md`.
  3. **Customize Day-0 Starter Templates (`.agents/templates/`)**: Tailor `router.py.tmpl`, `service.py.tmpl`, `repository.py.tmpl`, `schema.py.tmpl`, `util.py.tmpl`, `test.py.tmpl` (and `.js.tmpl` equivalents) to FastAPI/Pydantic/SQLAlchemy conventions so `scaffold_module` and `get_conventions` generate idiomatic starter code from file #1.
  4. **Initialize Toolkit & Index**: Run `.agents/plugins/dev-tools/setup.sh` (creates/verifies isolated toolkit venv and runs initial `--full` index) and verify `.venv` or container `APP_VENV` has `requirements.txt` dependencies installed so `run_tests()` executes cleanly.
- **Verification Gate:** `index_status()` returns `fresh: true` with `invalid_headers: []`; `lint_and_headers()` returns `ok: true`; `repo_map()` succeeds.

---

### Milestone 1: Core Infrastructure, Database & Auth
- **Deliverables:** Repo scaffold (`app/`, `tests/`, `requirements.txt`), `docker-compose.dev.yml` (using `DevDockerfile`, Postgres `db`, ephemeral `test-db`), `Makefile` (`dev`, `migrate`, `schema-sync`), Alembic setup, `users` schema, fail-closed JWT/session auth, `/api/health`.
- **Plan-Time Module Table:**

| File | Action | `Role` | `Patterns` | `Tests` | Key symbols |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `app/utils/errors.py` | create (`scaffold_module`) | `util` | `structured-errors` | `tests/test_errors.py` | `DomainError`, `AuthError`, `AuthorizationError` |
| `app/schemas/auth.py` | create (`scaffold_module`) | `schema` | `none` | `tests/test_auth.py` | `UserCreate`, `UserRead`, `AuthContext`, `TokenPayload` |
| `app/repositories/user_repository.py` | create (`scaffold_module`) | `repository` | `repository-pattern` | `tests/test_user_repository.py` | `UserRepository` |
| `app/services/auth_service.py` | create (`scaffold_module`) | `service` | `service-layer, structured-errors` | `tests/test_auth_service.py` | `AuthService`, `require_auth_context` |
| `app/routers/auth_router.py` | create (`scaffold_module`) | `router` | `thin-router, structured-errors` | `tests/test_auth_router.py` | `router` (`POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`) |
| `app/main.py` | create (`scaffold_module`) | `router` | `thin-router` | `tests/test_health.py` | `create_app`, `health_check` (`GET /api/health`) |

- **Verification Gate:** `make dev` boots and `/api/health` returns `200 OK`; fail-closed `AUTH_SECRET` and auth tests pass via `run_tests()`; `lint_and_headers()`, `index_status()`, and `tool_metrics()` pass Milestone DoD.

---

### Milestone 2: Flexible Income, Spending Plan & AI Receipt Adapter
- **Deliverables:** `income_sources`, `paycheck_records`, `gig_jobs`, `spending_plans`, `budget_categories`, `transactions`, `receipts` migrations/models; Income Normalization & Shortfall Forecaster; Preset Category Seeder + custom CRUD/soft-archiving; Vision LLM adapter + deterministic JSON mock fixtures.
- **Plan-Time Module Table:**

| File | Action | `Role` | `Patterns` | `Tests` | Key symbols |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `app/schemas/income.py` | create (`scaffold_module`) | `schema` | `none` | `tests/test_income_service.py` | `IncomeSourceCreate`, `PaycheckCreate`, `GigJobCreate`, `MonthlyCashFlowSummary` |
| `app/utils/income_math.py` | create (`scaffold_module`) | `util` | `none` | `tests/test_income_math.py` | `normalize_biweekly_net`, `compute_effective_hourly_rate`, `forecast_schedule_shortfall` |
| `app/repositories/income_repository.py` | create (`scaffold_module`) | `repository` | `repository-pattern` | `tests/test_income_repository.py` | `IncomeRepository` |
| `app/services/income_service.py` | create (`scaffold_module`) | `service` | `service-layer, structured-errors` | `tests/test_income_service.py` | `IncomeService` |
| `app/routers/income_router.py` | create (`scaffold_module`) | `router` | `thin-router, structured-errors` | `tests/test_income_router.py` | `router` |
| `app/schemas/spending_plan.py` | create (`scaffold_module`) | `schema` | `none` | `tests/test_spending_plan_service.py` | `SpendingPlanRead`, `BudgetCategoryCreate`, `TransactionCreate`, `ReceiptExtraction` |
| `app/repositories/spending_plan_repository.py` | create (`scaffold_module`) | `repository` | `repository-pattern` | `tests/test_spending_plan_repository.py` | `SpendingPlanRepository` |
| `app/services/category_seeder.py` | create (`scaffold_module`) | `service` | `service-layer` | `tests/test_category_seeder.py` | `DEFAULT_DA_CATEGORIES`, `seed_default_categories` |
| `app/services/receipt_adapter.py` | create (`scaffold_module`) | `service` | `service-layer, structured-errors` | `tests/test_receipt_adapter.py` | `ReceiptExtractorProtocol`, `VisionLLMReceiptAdapter`, `MockReceiptAdapter` |
| `app/services/spending_plan_service.py` | create (`scaffold_module`) | `service` | `service-layer, structured-errors` | `tests/test_spending_plan_service.py` | `SpendingPlanService` |
| `app/routers/spending_plan_router.py` | create (`scaffold_module`) | `router` | `thin-router, structured-errors` | `tests/test_spending_plan_router.py` | `router` |

- **Verification Gate:** `run_tests()` verifies biweekly averaging, multi-rate gig rollups, schedule shortfall forecasting, preset category seeding & removal/soft-archiving, tenant isolation, and mocked receipt parsing; `lint_and_headers()`, `index_status()`, and `tool_metrics()` pass Milestone DoD.

---

### Milestone 3: Pressure Relief, Savings Goals & Investment Forecasting
- **Deliverables:** `debts`, `savings_goals`, `savings_contributions`, `investment_holdings`, `investment_snapshots` migrations/models; Solvency Engine; `Decimal` Multi-Debt Rollover & Reverse Target-Date Solver; What-If Delta Simulator; Savings & Surplus Allocator; Compound Investment Growth Forecaster; PRG Markdown/PDF summary exporter.
- **Plan-Time Module Table:**

| File | Action | `Role` | `Patterns` | `Tests` | Key symbols |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `app/schemas/pressure_relief.py` | create (`scaffold_module`) | `schema` | `none` | `tests/test_debt_service.py` | `DebtCreate`, `AmortizationSchedule`, `TargetDateSolution`, `WhatIfDeltaResult` |
| `app/utils/amortization_math.py` | create (`scaffold_module`) | `util` | `structured-errors` | `tests/test_amortization_math.py` | `simulate_single_debt`, `simulate_portfolio_rollover`, `solve_target_date_payment`, `simulate_what_if_delta` |
| `app/repositories/debt_repository.py` | create (`scaffold_module`) | `repository` | `repository-pattern` | `tests/test_debt_repository.py` | `DebtRepository` |
| `app/services/debt_service.py` | create (`scaffold_module`) | `service` | `service-layer, structured-errors` | `tests/test_debt_service.py` | `DebtService`, `export_prg_summary` |
| `app/routers/debt_router.py` | create (`scaffold_module`) | `router` | `thin-router, structured-errors` | `tests/test_debt_router.py` | `router` |
| `app/schemas/savings_investments.py` | create (`scaffold_module`) | `schema` | `none` | `tests/test_investment_service.py` | `SavingsGoalCreate`, `SurplusAllocationPlan`, `InvestmentHoldingCreate`, `GrowthProjection` |
| `app/utils/investment_math.py` | create (`scaffold_module`) | `util` | `none` | `tests/test_investment_math.py` | `project_compound_growth`, `compute_required_monthly_savings` |
| `app/repositories/savings_repository.py` | create (`scaffold_module`) | `repository` | `repository-pattern` | `tests/test_savings_repository.py` | `SavingsRepository` |
| `app/repositories/investment_repository.py` | create (`scaffold_module`) | `repository` | `repository-pattern` | `tests/test_investment_repository.py` | `InvestmentRepository` |
| `app/services/savings_service.py` | create (`scaffold_module`) | `service` | `service-layer, structured-errors` | `tests/test_savings_service.py` | `SavingsService` |
| `app/services/investment_service.py` | create (`scaffold_module`) | `service` | `service-layer, structured-errors` | `tests/test_investment_service.py` | `InvestmentService` |
| `app/routers/wealth_router.py` | create (`scaffold_module`) | `router` | `thin-router, structured-errors` | `tests/test_wealth_router.py` | `router` |

- **Verification Gate:** `run_tests()` passes across financial edge cases (zero-APR, negative amortization, multi-debt rollover, portfolio target-date bisection solver, delta forecasting, surplus splitting, multi-year compound investment growth, PRG export); `lint_and_headers()`, `index_status()` (with `reindex(sync_remote=True)` if needed), and `tool_metrics()` pass Milestone DoD.

---

### Milestone 4: Recovery Suite
- **Deliverables:** `trigger_logs` and `abstinence_checkins` migrations/models, unique `(user_id, checkin_date)` constraint, timezone-aware streak calculation service, and trigger pattern aggregation queries.
- **Plan-Time Module Table:**

| File | Action | `Role` | `Patterns` | `Tests` | Key symbols |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `app/schemas/recovery.py` | create (`scaffold_module`) | `schema` | `none` | `tests/test_recovery_service.py` | `TriggerLogCreate`, `TriggerPatternSummary`, `AbstinenceCheckinCreate`, `StreakSummary` |
| `app/utils/streak_math.py` | create (`scaffold_module`) | `util` | `none` | `tests/test_streak_math.py` | `compute_consecutive_streak`, `summarize_calendar_month` |
| `app/repositories/recovery_repository.py` | create (`scaffold_module`) | `repository` | `repository-pattern` | `tests/test_recovery_repository.py` | `RecoveryRepository` |
| `app/services/recovery_service.py` | create (`scaffold_module`) | `service` | `service-layer, structured-errors` | `tests/test_recovery_service.py` | `RecoveryService` |
| `app/routers/recovery_router.py` | create (`scaffold_module`) | `router` | `thin-router, structured-errors` | `tests/test_recovery_router.py` | `router` |

- **Verification Gate:** `run_tests()` verifies timezone boundaries, streak continuity, trigger aggregations, and unique daily check-in enforcement; `lint_and_headers()`, `index_status()`, and `tool_metrics()` pass Milestone DoD.

---

### Milestone 5: Multi-User Sponsor/Sponsee RBAC & Production Container
- **Deliverables:** `sponsor_links` state machine (time-limited invite, accept, revoke), granular sponsee-controlled permission middleware (`share_abstinence`, `share_spending_summary`, `share_triggers`, `share_prg`), read-only sponsor summary endpoints, hardened multi-stage `Dockerfile`, and `docker-compose.prod.yml`.
- **Plan-Time Module Table:**

| File | Action | `Role` | `Patterns` | `Tests` | Key symbols |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `app/schemas/sponsor.py` | create (`scaffold_module`) | `schema` | `none` | `tests/test_sponsor_service.py` | `SponsorInviteCreate`, `SponsorPermissionsUpdate`, `SponsorViewSummary` |
| `app/repositories/sponsor_repository.py` | create (`scaffold_module`) | `repository` | `repository-pattern` | `tests/test_sponsor_repository.py` | `SponsorRepository` |
| `app/services/sponsor_service.py` | create (`scaffold_module`) | `service` | `service-layer, structured-errors` | `tests/test_sponsor_service.py` | `SponsorService`, `authorize_sponsor_read` |
| `app/routers/sponsor_router.py` | create (`scaffold_module`) | `router` | `thin-router, structured-errors` | `tests/test_sponsor_router.py` | `router` |

- **Verification Gate:** `run_tests()` confirms strict tenant isolation by default, read-only sponsor access strictly gated by sponsee boolean flags, and redaction of private details; `lint_and_headers()`, `index_status()`, and `tool_metrics()` pass Milestone DoD; production `Dockerfile` builds cleanly and passes `/api/health`.
