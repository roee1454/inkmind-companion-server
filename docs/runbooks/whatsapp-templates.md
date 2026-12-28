# WhatsApp message templates

Outside WhatsApp's 24-hour window only a template that Meta approved reaches the customer. The new bot engine sends its timer messages that way (BC-039). The parameters each template takes are listed in `src/flows/booking-engine/reply/template.rules.ts` (`ENGINE_TEMPLATES`). What each template is called, when it goes out, its step of the customer's journey and its parameter labels are written once, in `TEMPLATE_CATALOG` (`src/domain/whatsapp/templates/catalog.rules.ts`), with the variables each one is sent with. `GET /v1/whatsapp/templates` returns it with what Meta approved, and both the chat's template picker and the bot settings in the app read that one answer. A new template goes into `ENGINE_TEMPLATES`, the catalog and this file together; a test fails when one is missing from the catalog.

`whatsapp-templates.json` holds every template the server sends, in the body format of the Graph API: `POST https://graph.facebook.com/v25.0/{WABA_ID}/message_templates`, one call per entry, with the account's system-user token. Each account (dev, production) needs its own submission, and approval takes from minutes to a day or two. The token and the WABA id are in the Dokploy environment of each project (`WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_BUSINESS_ACCOUNT_ID`); never write them here.

| Template | Sent when | Parameters | Status (dev WABA, checked 2026-12-16) |
|---|---|---|---|
| `tattoo_estimate` | the artist's estimate, after the 24-hour window (BC-193) | name, artist, price range, session length | text approved by the owner and submitted (he and en) 2026-12-27; APPROVED 2026-12-28. On an account without it an estimate sent from a project after the 24 hours is refused before anything is saved |
| `consultation_followup` | a few days after a consultation with nothing booked and no estimate sent, after the 24-hour window; in the language of the conversation (BC-201) | name | text approved by the owner and submitted (he and en) 2026-12-28; waiting for Meta |
| `appointment_booked` | the bot or staff booked an appointment, after the 24-hour window (BC-192) | name, day and date, time, artist | text approved by the owner and submitted (he and en) 2026-12-27; APPROVED 2026-12-28 |
| `appointment_moved` | staff moved an appointment to another time, after the 24-hour window (BC-199) | name, day and date, time, artist | text approved by the owner and submitted 2026-12-28, PENDING (he 1151225724346581, en 1724594675729665) |
| `appointment_artist_changed` | staff gave an appointment to another artist, after the 24-hour window; asks whether it is OK (BC-199) | name, new artist, previous artist, day and date, time | text approved by the owner and submitted 2026-12-28, PENDING (he 1899934704340339, en 1193208586624709) |
| `appointment_reminder_3d` | 3 days before a confirmed appointment | name, day and date, time, artist | submitted 2026-12-14, APPROVED (id 1878100026538696); text written for dev, not copied from production |
| `appointment_reminder_1d` | 1 day before | name, time, artist | submitted 2026-12-14, APPROVED (id 2307708166797135); text written for dev, not copied from production |
| `hold_reminder` | a held slot still misses the form or the deposit | name, day and date, time, hours left | submitted 2026-12-14, APPROVED (id 1198613499532443) |
| `booking_nudge` | a customer went quiet in the middle of booking | name | submitted 2026-12-14, APPROVED (id 1682064777293539) |
| `hold_released` | a held slot was released | name, day and date | replaces `hold_expired`; submitted 2026-12-16 as UTILITY, PENDING (he 1497126355942229, en 1488632880048699) |
| `waitlist_slot_held` | a freed slot offered from the waitlist (B-34) | name, day and date, time | replaces `waitlist_offer`; submitted 2026-12-16 as UTILITY, PENDING (he 1712215907191040, en 1648733937286953) |
| `waitlist_request_closed` | two offers lapsed with no answer | name | replaces `waitlist_removed`; submitted 2026-12-16 as UTILITY, PENDING (he 1697315268697606, en 1148811411380104) |
| `waitlist_request_ended` | the wait ended with no slot | name | replaces `waitlist_expired`; submitted 2026-12-16 as UTILITY, PENDING (he 2080880525960139, en 2684649295281200) |
| `review_request` | the end of a project, with the Google review link | name, review link | submitted 2026-12-14, APPROVED (id 1194494200196104); text written for dev, not copied from production |
| `healing_check_next_session` | the end of the healing period in a multi-session project | name | submitted 2026-12-14, APPROVED (id 1934164464628797); text written for dev, not copied from production |
| `staff_answer_ready` | staff picked it in the chat: the answer to a parked question is ready after the 24-hour window (BC-087) | name | drafted 2026-12-20 as UTILITY (he and en); not submitted yet |

The dev account (WABA 3586407461540128) had only Meta's sample templates. On 2026-12-14 the first seven templates of this table were submitted to it, and all seven were approved by 2026-12-16. The three waitlist templates were submitted on 2026-12-16 and are pending.

The four older templates (the two reminders, the review request and the next-session check) already exist in the production account with their own approved text, which is not stored in this repo. The texts in `whatsapp-templates.json` for those four were written fresh for the dev account from their parameters; they follow the same parameter order the code sends (`ENGINE_TEMPLATES`). Until the three waitlist templates are approved, an offer that cannot reach the customer outside the 24 hours lapses at once and passes to the next in line (it does not hold the slot), and staff are told.

Before submitting this file to production, keep production's existing approved text for those four (do not resubmit them), and submit only the three new ones.

**Utility only (Roee, 2026-12-16).** Every template must be a service (UTILITY) message. Meta filed `hold_expired`, `waitlist_offer`, `waitlist_removed` and `waitlist_expired` as MARKETING (a name keeps its category in every language), so they were reworded as plain updates on the customer's own request, with no invitation to book, and submitted under the four new names above in Hebrew and English. The four old names are no longer sent; they stay on the dev account unused.

**English versions (B-58, BC-062).** A conversation has a language (`Conversation.language`, Hebrew or English). The server sends a template under the same name in that language (`language: "en"` in the send call), so each template above also has an English version in `whatsapp-templates.json` (the entries with `"language": "en"`), with the same parameters. The day parameter is an English weekday for an English conversation ("Wednesday 23.12"). Status: the six other English versions were submitted to the dev account on 2026-12-16 (PENDING): hold_reminder 1355469190010551, booking_nudge 2408556902884345, appointment_reminder_3d 1883783169461985, appointment_reminder_1d 1176793271722254, review_request 4738823729733477, healing_check_next_session 2584002292090550. Until an English version is approved, a timer message to an English conversation outside the 24 hours fails, and staff are told.

**Style.** Every template opens with "היי {{1}} ✨" ("Hi {{1}} ✨") and ends with 🖤. 📍 is used only on the address line ("שוהם מרקט, קומה מינוס אחת") of the two appointment reminders. No other emoji.

Change a text here first, then submit it again: Meta does not allow editing an approved template's text in place in every case, and production must get the same text.

## Wordings sent from the app (BC-101)

An owner or an admin can write a new wording of any template in the app (Settings, customer bot, messages and templates, the template's page) and send it to Meta from there. The server sends it as a template of its own named `<template>_w<8 hex>`, always UTILITY, in the account of that deployment, and uses it in place of the original once Meta approves it. The texts in `whatsapp-templates.json` stay the originals: a wording lives in that deployment's database (`template_wordings`) and on its WhatsApp account only.

- A wording approved on dev is not on production. It has to be written again in production's app, which sends it to production's account.
- The same rules hold as for the originals: a service message about the customer's own booking, the style above, no offers and no invitation to book. Meta approves what it reads as marketing under MARKETING instead of refusing it (since April 2025); the server never sends such a wording and tells staff to reword it.
- Deleting a wording in the app deletes its template on Meta. Deleting a `_w` template on Meta by hand is also safe: the server notices on the next look and goes back to the original.
- Never delete an original on Meta while a wording replaces it: the original is what goes out when the wording is paused, removed, or missing a value.
- The account needs `WHATSAPP_BUSINESS_ACCOUNT_ID` and a token with `whatsapp_business_management`, and the Meta app must subscribe to `message_template_status_update` and `template_category_update` (without the webhooks the answer is still read, when the page is opened and every 15 minutes while a wording waits).

