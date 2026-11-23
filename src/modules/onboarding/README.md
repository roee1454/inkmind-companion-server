# onboarding

The first-run wizard for the signed-in member and the dashboard's setup checklist.

- **Gaps** (`GET /onboarding/gaps`): what is missing before onboarding can finish, with the wizard step that fixes it: studio name (1), phone (2), portfolio link (3), at least one working window (4). `POST /onboarding/complete` answers 409 `onboarding_incomplete` until the list is empty, then sets `Settings.onboardingCompleted`.
- **Checklist:** items `whatsapp`, `google_calendar`, `deposit_method`, `team`, `closures`, `links_bio`, `faq` can be dismissed one by one, or the whole card for good. Stored as JSON on `Settings`; read through `parseChecklist`, which drops anything unknown, so damaged data reads as empty. Updates run under a row lock so simultaneous dismissals both survive.
- **Wizard writes go through the owning modules:** studio name via `/settings/studio`, phone, portfolio and hours via `/staff/:id`, payments via `/settings/policy`. The old unauthenticated "bootstrapping" branches are gone: bootstrap signs the owner in first.
- **Pure rules:** `onboarding.rules.ts`.
