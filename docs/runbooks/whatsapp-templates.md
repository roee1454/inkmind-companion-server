# WhatsApp message templates

Outside WhatsApp's 24-hour window only a template that Meta approved reaches the customer. The new bot engine sends its timer messages that way (BC-039). The parameters each template takes are listed in `src/flows/booking-engine/reply/template.rules.ts` (`ENGINE_TEMPLATES`).

`whatsapp-templates.json` holds every template the server sends, in the body format of the Graph API: `POST https://graph.facebook.com/v21.0/{WABA_ID}/message_templates`, one call per entry, with the account's system-user token. Each account (dev, production) needs its own submission, and approval takes from minutes to a day or two. The token and the WABA id are in the Dokploy environment of each project (`WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_BUSINESS_ACCOUNT_ID`); never write them here.

| Template | Sent when | Status (dev) |
|---|---|---|
| `appointment_reminder_3d` | 3 days before a confirmed appointment | in use by the lifecycle reminders |
| `appointment_reminder_1d` | 1 day before | in use by the lifecycle reminders |
| `hold_reminder` | a held slot still misses the form or the deposit | new |
| `hold_expired` | a held slot was released | new |
| `booking_nudge` | a customer went quiet in the middle of booking | new |

Change a text here first, then submit it again: Meta does not allow editing an approved template's text in place in every case, and production must get the same text.
