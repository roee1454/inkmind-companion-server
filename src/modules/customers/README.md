# customers

Customers (`/customers`): contact details, VIP flag, source, and the health declaration kept on the customer. Owns table `customers`.

- **Phone:** any format in, stored as E.164 (`052-811-4746` becomes `+972528114746`, `common/phone`). The number is unique; the same number in another format is a 409 `phone_taken`. A customer's WhatsApp conversation is found by this number.
- **Who sees whom:** admins see every customer. An artist sees the customers they talk to (assigned conversation) or have an appointment with, on the list and on `GET /customers/:id` (404 otherwise), and cannot edit others.
- **Listing:** `GET /customers` pages by keyset when ordered by recent updates (a safe cursor even when many rows share a timestamp). With `q` (name, email or phone in any format, same rules as the old app) or `sort=name` it filters and sorts the visible set in memory and pages by offset; a studio's customer list is small. `updatedSince` supports syncing a local copy.
- **Lifecycle** (`lead`, `prospect`, `client`, `returning`, `dormant`) is derived from the customer's projects and completed sessions on every read, never stored (`customer-lifecycle.rules.ts` is the old rule, copied). The dormancy window comes from the project policy. It reads its input through `ProjectReadService.forLifecycle`.
- **Editing is partial** (`PATCH`); empty text clears a field. Changes emit `customer.updated`.
- **Overview:** `GET /customers/:id/overview` is the customer card: the customer's projects (the same rows the leads board shows, with the same artist-visibility rule, so an artist never sees what a colleague's piece cost), their payments newest first with the piece each paid for, and totals (paid, due, credit, receipts awaiting verification). `customer-overview.rules.ts` is copied from the old app.
- **Deleting** a customer goes through `POST /database/delete` (impact preview and blockers in the `database` module).
- **Health declaration validity** (`health-declaration-validity.ts`): how long a signed declaration holds (`-1` never expires, `0` every appointment); the bot, the quote and the appointment summary ask it, the webhook only records declarations.
