---
name: pragmatic-refactor
description: Simplifies codebase by merging fragmented micro-modules, eliminating circular dependencies and fake generality, while preventing bloated files. Token-efficient and strictly verified.
---

# Pragmatic Refactoring & Consolidation Playbook

Use this skill to simplify and untangle the codebase. Focus on removing unnecessary fragmentation, eliminating circular dependencies, and making code direct and readable.

## 1. Core Principles (The Sweet Spot)

1. **No Over-Fragmentation (Collapse Micro-Modules):**
   - 31 modules is an anti-pattern for this project. Group features by real-world domain into 5-6 core modules:
     - `whatsapp`: WhatsApp webhook, messaging, bot AI turns, templates.
     - `calendar`: appointments, scheduling rules, time blocks, closures, google sync.
     - `crm`: customers and leads.
     - `studio`: settings, staff, auth, onboarding, faq.
     - `finance`: payments and project finances.
   - Any module under 150 lines is a micro-module candidate for consolidation into its parent domain.

2. **No Over-Consolidation (No God Files):**
   - Files MUST stay between **100 and 250 lines** (max 300).
   - If a file exceeds 300 lines, extract a focused domain service or pure functions in `*.rules.ts` **inside the same folder**. Never create an extra micro-module for it.

3. **No Fake Generality:**
   - Call things by their real name: this is a tattoo studio API communicating via WhatsApp.
   - Do NOT name it `chat` if it is `whatsapp`. Do NOT create abstract `Provider` interfaces if only one implementation exists.
   - Every file in a module must use the module name as its prefix (e.g. `whatsapp.service.ts`, `whatsapp-bot.service.ts`).

4. **Direct & Linear Code:**
   - Controllers handle HTTP routing and validate inputs via Zod DTOs.
   - Services implement business logic and query Prisma directly.
   - Do NOT create pass-through Repositories or Mappers unless doing non-trivial transformations.
   - Pure math/business calculations live in `*.rules.ts` without framework or database imports.

5. **Token-Efficient Tooling:**
   - Run `node scripts/audit-modules.mjs` to view module sizes, bloated files, and circular dependencies in ~20 lines.
   - Run `node scripts/verify.mjs` to run typecheck, unit tests, and openapi check in one compact step.

## 2. Refactoring Workflow (One Cluster at a Time)

Never touch the entire codebase at once. Follow this exact 4-step loop:

1. **Analyze:** Run `node scripts/audit-modules.mjs` to identify micro-modules and circular dependencies in the target cluster.
2. **Consolidate:**
   - Move related micro-modules into the target domain folder.
   - Delete pass-through glue code, redundant forwardRef/event hops.
   - Standardize file names to use the domain prefix.
   - Keep individual files under 250 lines.
3. **Verify:** Run `node scripts/verify.mjs`.
   - If any step fails, fix it immediately before touching anything else.
4. **Commit:** Create one clean atomic commit explaining the consolidation.
