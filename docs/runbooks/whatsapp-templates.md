# WhatsApp message templates

Outside WhatsApp's 24-hour window only a template that Meta approved reaches the customer. The new bot engine sends its timer messages that way (BC-039). The parameters each template takes are listed in `src/flows/booking-engine/reply/template.rules.ts` (`ENGINE_TEMPLATES`).

`whatsapp-templates.json` holds every template the server sends, in the body format of the Graph API: `POST https://graph.facebook.com/v21.0/{WABA_ID}/message_templates`, one call per entry, with the account's system-user token. Each account (dev, production) needs its own submission, and approval takes from minutes to a day or two. The token and the WABA id are in the Dokploy environment of each project (`WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_BUSINESS_ACCOUNT_ID`); never write them here.

| Template | Sent when | Parameters | Status (dev WABA, checked 2026-12-14) |
|---|---|---|---|
| `appointment_reminder_3d` | 3 days before a confirmed appointment | name, day and date, time, artist | not in the dev account; exists in production, body not in this repo |
| `appointment_reminder_1d` | 1 day before | name, time, artist | not in the dev account; exists in production, body not in this repo |
| `hold_reminder` | a held slot still misses the form or the deposit | name, day and date, time, hours left | submitted 2026-12-14, PENDING (id 1198613499532443) |
| `hold_expired` | a held slot was released | name, day and date | submitted 2026-12-14, PENDING (id 1175533974968757) |
| `booking_nudge` | a customer went quiet in the middle of booking | name | submitted 2026-12-14, PENDING (id 1682064777293539) |
| `review_request` | the end of a project, with the Google review link | name, review link | not in the dev account; exists in production, body not in this repo |
| `healing_check_next_session` | the end of the healing period in a multi-session project | name | not in the dev account; exists in production, body not in this repo |

The dev account (WABA 3586407461540128) holds only Meta's sample templates plus the three new ones above. The four older templates (reminders, review, next session) live in the production account, and their approved text is not stored in this repo, so it is not in the JSON: copy each from production WhatsApp Manager (Message templates) into `whatsapp-templates.json` before submitting it to any other account. Their parameters and the code that sends them are in `ENGINE_TEMPLATES`.

Change a text here first, then submit it again: Meta does not allow editing an approved template's text in place in every case, and production must get the same text.
