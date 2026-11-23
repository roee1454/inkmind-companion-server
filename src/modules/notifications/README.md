# notifications

In-app notifications for the whole team (`/notifications`). Owns table `notifications`. As before, a notification is read for everyone, not per person.

- **API:** `GET /notifications` (newest first, `kind` filter, keyset-paged; the old API returned every row), `GET /notifications/unread-count`, `POST /notifications/read` and `POST /notifications/delete` with exactly one selector (`{ids}`, `{kind}` or `{all: true}`, so an empty body can never touch everything), and `DELETE /notifications/:id`. They report how many rows they changed.
- **Creating** (from other modules): `NotificationsService.create()` for system notifications and `createWhatsAppMessage()` for a customer's message (the WhatsApp tab shows one thread per conversation). Each creates the row, emits `notification.created`, and pushes to every registered device. It never throws: a notification must not fail the action that raised it.
- **Links are app routes** (`/conversations/:id`, `/settings/ai`), not web URLs. The data migration rewrites the old `/dashboard/...` links.
- **Used by:** AI settings (bot switched), conversations (`markConversationMessagesRead`), later the state machine (rejected moves) and the bot.
