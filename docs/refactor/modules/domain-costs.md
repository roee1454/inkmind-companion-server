# costs (domain, T4)

> What the system costs each month: the bot's language models (Google), WhatsApp and Groq, against the studio's budgets (BC-074, BC-196).

**Owns:** `CostSnapshot`, `ModelUsage`, `SimulationRun`  
**Writes through others:** the five cost settings, through `SettingsService.update`.  
**Reads:** `Message` (voice notes Groq transcribed), the WhatsApp credentials (`WhatsAppConfig`).

## Layout

```
domain/costs/
  costs.module.ts
  costs.controller.ts     GET /costs/monthly, POST /costs/refresh, PUT /costs/settings (owners and admins)
  costs.dto.ts            the page, ready to draw
  costs.service.ts        assembles a month; refreshes stale figures
  costs.rules.ts          calendar, staleness, provider reports to lines, conversion, budget and forecast
  cards/cards.rules.ts    one card per provider (the bot's models, WhatsApp, Groq)
  model-usage/            adds every model call to its day in model_usage (BC-196)
  simulation-runs/        the budget and the stop of live tests (BC-091): who pays for a simulated customer's model calls
  sync/sync.service.ts    fetches Meta, keeps the last figures in cost_snapshots
```

The vendor call is `integrations/whatsapp/pricing-analytics.client.ts`. The bot's calls are told by `ModelMeter` (`integrations/anthropic/model-meter.client.ts`) and priced by `pricing.rules.ts` beside it: a model the bot moves to needs its price there; Groq's limits and price are `integrations/audio/groq-plan.rules.ts`; the dollar rate of the day is `integrations/fx/usd-rate.client.ts` (Bank of Israel, else ECB through Frankfurter).

## Done

- Built with BC-074. The spec's hourly job became a refresh on read (see the BC).
- The dollar rate is taken from the Bank of Israel by default (Roee, 2026-12-17); the saved rate is the fallback.
- `SimulationRuns.pay(phone, work)` (BC-091) wraps every place the engine calls the model (`EngineTurnRunner`, `CustomerTeller`). A new place that calls it must be wrapped too: a call with no payer is logged as a warning and is not limited. The payer travels with the work (`integrations/anthropic/model-payer.client.ts`).
