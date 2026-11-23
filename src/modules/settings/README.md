# settings

The studio's configuration: one `Settings` row (singleton, created on first read with neutral defaults) exposed as four areas. Any signed-in member reads; only admins write. All updates are `PATCH` (fields left out stay as they are; `null` clears where a value is optional).

| Route                      | Holds                                                                                                                                                                                                           |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/settings/studio`         | studio name, address line (`locationText`) and piercing contact (`piercingReferral`), timezone and currency (read only), logo (`PUT`/`DELETE /settings/studio/logo`, PNG/JPEG/WebP up to 5 MB), onboarding flag |
| `/settings/ai`             | bot on/off, temperature, token limit, extra instructions. Switching the bot notifies the team once per real change                                                                                              |
| `/settings/policy`         | payment instructions, deposit (required + amount), cancellation cutoff hours (0 = free), review link, health-declaration form and validity                                                                      |
| `/settings/project-policy` | how projects run: touch-ups, deposit per session, healing period, follow-up and lost-lead windows, feedback style. `null` = not decided yet                                                                     |

- **No fallbacks:** every column has its default in `prisma/schema/studio.prisma` (or `SETTINGS_DEFAULTS` for name, timezone, currency), so consumers read values directly. The only resolution step is `ProjectPolicyService.resolved()` / `resolveProjectPolicy()`, which turns "not decided yet" into the documented defaults for lifecycle jobs and the bot.
- **Invariants:** a required deposit has an amount above 0 (checked in `PolicyService` and by the DB CHECK `settings_deposit_has_amount`); a free touch-up window needs its length.
- **Settings are owned by the database.** The old app re-applied `studio.config.ts` over the settings row on every deploy; this server never overwrites settings at startup.
- **Used by other modules:** `SettingsService.get()`, `ProjectPolicyService.resolved()`, `PolicyService.get()`.
- **Calls out to:** `ObjectStorage` (logo), `NotificationsService` (bot switch).
- **Later (P4):** model name (fixed by the AI integration), "active agent policies" summary, AI connection test, WhatsApp diagnostics and error log.

- **Studio wording:** `studio-copy.ts` holds the facts and fixed texts several messages share (address line, piercing referral rule, health declaration wording, validity phrases); the address and the referral come from the settings row.
