---
name: pragmatic-refactor
description: Simplifies codebase by merging fragmented micro-modules into 10-12 clear domains, eliminating circular dependencies and fake generality, while preventing bloated files. Token-efficient and strictly verified.
---

# Pragmatic Refactoring & Consolidation Playbook

This skill governs the refactoring and architectural untangling of Inkmind Server. It balances discoverability, modularity, and simplicity without creating over-crowded mega-modules or over-fragmented micro-modules.

---

## 1. Architectural Scope: 10–12 Bounded Domain Modules

Do NOT cram everything into 5 crowded mega-modules (which creates spaghetti).
Do NOT scatter code across 31 micro-modules (which causes circular dependencies).
The target architecture consists of **10–12 explicit, well-bounded modules**:

1. `auth` – Sessions, tokens, password reset, login guards.
2. `staff` – Team members, roles, permissions, avatars.
3. `customers` – Customer records, contact details, VIP status, health history.
4. `leads` – Customer inquiry board and pipeline state.
5. `whatsapp` – WhatsApp Cloud API integration, webhook receiver, message delivery, media.
6. `conversations` – Inbox threads, conversation history, message storage.
7. `bot` – WhatsApp AI booking bot, prompt engine, turn management, tools.
8. `assistant` – Internal staff/owner MCP assistant for administrative queries.
9. `appointments` – Booking slots, rescheduling, cancellations, availability calculations.
10. `closures` – Studio closures, working hours, artist vacation blocks, Jewish holidays (Hebcal).
11. `projects` – Tattoo projects, stages, multi-session tracking.
12. `payments` – Deposits, session payments, ledger balance, payment receipts.
13. `settings` – Studio configuration, cancellation policy, AI preferences.

*(System-wide infrastructure remains in `src/infra/` [prisma, storage, mail, events] and external vendor SDKs in `src/integrations/` [ai, hebcal]).*

---

## 2. Standard Module Anatomy & File Taxonomy

Every module MUST follow a predictable, uniform file structure. Any developer opening a module folder must know immediately what each file does:

| File Pattern | Layer / Role | Responsibility & Contents | Forbidden Content |
| :--- | :--- | :--- | :--- |
| **`*.rules.ts`** | **Pure Domain** | Pure calculation functions, business rules, mathematical policies. Input -> Logic -> Output. | **NO DB (Prisma), NO HTTP, NO NestJS, NO Network.** Must be 100% testable without mocks. |
| **`*.controller.ts`** | **HTTP / API** | Thin HTTP routing, `@CurrentUser()` extraction, and Zod DTO validation. Calls one service method. | **NO business logic, NO Prisma calls.** |
| **`*.service.ts`** | **Orchestrator** | Business orchestration, Prisma database queries, transaction management, calling rules. | **NO HTTP req/res objects.** |
| **`*.dto.ts`** | **Data Contract** | Zod schemas and `createZodDto` classes for API validation and OpenAPI/Kotlin client generation. | **NO business logic or actions.** |
| **`*.client.ts`** | **External API** | Outbound HTTP calls to 3rd-party APIs (Meta WhatsApp API, Google Calendar API, Hebcal). | **NO studio domain logic.** |
| **`*.module.ts`** | **NestJS DI** | Module definition registering controllers, providers, and exported services. | Plain NestJS boilerplate only. |
| **`*.spec.ts`** | **Unit Test** | Unit test placed directly next to the file it tests (Colocation). | Production code. |
| **`README.md`** | **Documentation** | 5-10 lines: Module responsibility, owned database tables, and external callers. | Outdated docs. |

---

## 3. File Sizing & Bloat Rules

- **Healthy File Size:** Files MUST stay between **100 and 250 lines** (absolute maximum: 300 lines).
- **If a file exceeds 300 lines:**
  - DO NOT create a new micro-module!
  - Extract pure calculations into a `*.rules.ts` file **inside the same folder**.
  - Extract a focused secondary service (e.g. `whatsapp-webhook.service.ts`) **inside the same folder**.

---

## 4. Honest & Consistent Naming (No Fake Generality)

1. **Call things by their real-world name:**
   - 100% of customer messaging is WhatsApp -> Call the module `whatsapp`, NOT `chat`.
   - Do NOT create speculative generic interfaces (e.g. `GenericPaymentProvider`) when only concrete studio methods exist.
2. **Strict Prefix Consistency:**
   - Every file in a module MUST use the module name as its prefix:
     `src/modules/whatsapp/whatsapp.controller.ts`
     `src/modules/whatsapp/whatsapp.service.ts`
     `src/modules/whatsapp/whatsapp-bot.service.ts`
     `src/modules/whatsapp/whatsapp-api.client.ts`
     `src/modules/whatsapp/whatsapp.dto.ts`

---

## 5. Cross-Cutting Concerns (Guards, Pipes, Filters, Interceptors)

Apply the **Scope Rule**:
- **Global / Shared across modules:** Lives in `src/common/` (`src/common/auth/jwt-auth.guard.ts`, `src/common/filters/problem-details.filter.ts`).
- **Module-Specific:** Lives **inside that module** with its explicit role suffix (`src/modules/whatsapp/whatsapp-signature.guard.ts`).

---

## 6. Testing Structure & Placement

- **Unit Tests (`*.spec.ts`):**
  - MUST be **co-located side-by-side** with the file being tested (e.g. `whatsapp.rules.spec.ts` right next to `whatsapp.rules.ts`).
  - **DO NOT create internal `tests/` folders inside modules.** Co-location ensures tests are never orphaned during refactors.
- **End-to-End Tests (`*.e2e-spec.ts`):**
  - Sit in the root `test/` directory. They test full cross-module workflows against the real test database.

---

## 7. AI SDK & State Machine Placements

1. **Vercel AI SDK (`ai`):**
   - Base provider setup & history utilities: `src/integrations/ai/` (vendor integration).
   - Domain-specific AI agents:
     - Customer booking bot: `src/modules/bot/`
     - Staff assistant: `src/modules/assistant/`
2. **State Machines:**
   - Conversation funnel rules: Pure functions in `src/modules/conversations/conversation-state.rules.ts`.
   - Generic state machine transition engine (future): `src/common/state-machine/`.

---

## 8. Verification & Safety Workflow

Every refactor step MUST be verified using the project's token-efficient scripts:
1. **Analyze:** Run `node scripts/audit-modules.mjs` to check module sizes, micro-modules, and circular dependencies.
2. **Refactor:** Work on ONE module at a time.
3. **Verify:** Run `node scripts/verify.mjs` (runs TypeScript typecheck, all unit tests, and openapi check).
4. **Contract Safety:** Never break the API contract; `pnpm openapi:check` must pass so the Kotlin client remains functional.
