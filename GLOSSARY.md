# Inkmind

A single-studio tattoo back office. Customers talk to the studio on WhatsApp, an AI answers them, and staff stay in the loop and take over when needed.

## AI

**Bot**:
The customer-facing AI that answers customers on WhatsApp.
_Avoid_: Agent, AI agent

**Assistant**:
The staff-facing AI that helps staff and the owner work with the studio's data.
_Avoid_: Agent, AI agent

**AI engine**:
The machinery the bot and the assistant both run on: model access, prompts, history and tool plumbing.
_Avoid_: Agent

**Studio context** (מידע על הסטודיו):
What the studio wrote about itself for the bot, in its own words: how to get there, styles, house rules. Every model call of the bot reads it as information, never as instructions (BC-120). The FAQ holds exact answers sent as written; the studio context is what the bot answers from in its own words.
_Avoid_: System prompt, custom instructions, bot rules

**Parked question** (שאלה ממתינה):
A customer's question the bot had no answer for, passed to staff while the bot keeps the conversation and goes on with the booking. Staff answer it from the app without taking the conversation; it never expires (BC-087).
_Avoid_: Ticket, task, open query

## Inbox

**Archived conversation** (ארכיון):
A conversation staff put away, for the whole studio. It is not ended: a message of the customer or of staff brings it back (BC-197).
_Avoid_: Closed, deleted, resolved

**Past chat** (שיחה מלפני INKMIND):
A WhatsApp chat from before the studio worked here, brought in from a file. It is history, not a conversation: it has no customer, and nobody answers in it. It becomes part of a conversation when the person writes or staff write to them (BC-202).
_Avoid_: Old conversation, archived conversation

**Marked unread** (לא נקרא):
A conversation staff left for later though every message in it was seen, for the whole studio. The unread count is about messages; this is about the conversation.

**Pinned**, **muted** (מוצמדת, מושתקת):
How one staff member keeps a conversation: at the top of their own inbox, or without a push for the customer's messages. Nobody else's inbox changes.

**Reaction** (תגובה):
An emoji on one message, one for the customer and one for the studio. It is not a message and answers nothing (BC-198).

## People

**Lead**:
A customer who has not had a session yet, as shown on the leads board by where their conversation stands. It is a view of a customer, never a stored record.
_Avoid_: Prospect

**Blacklisted customer** (לקוח מושחר):
A customer the studio marked after a bad experience: did not show up, cursed, was unpleasant. They are still answered and booked; the mark is a warning staff see wherever the customer shows (BC-102).
_Avoid_: Blocked (a blocked customer is not answered), banned

**Inquiry**:
A customer in the period they first wrote in, as the analytics count them: where they came from and how far they got. Like a lead, a view of a customer, never a stored record.
_Avoid_: Conversion, funnel entry

## Booking

**Appointment**:
A calendar entry that has a customer, of one kind: consultation, session or touch-up. Studio time held without a customer is a time block, not an appointment.

**Consultation**:
An appointment to agree on the piece before any tattooing.

**Session**:
An appointment where tattooing happens. It is the kind that gets a final price and is closed out to complete.
_Avoid_: Tattoo appointment

**Touch-up**:
An appointment to correct or refresh a tattoo that was already done.

**Hold**:
A pending appointment the bot created while the customer is still deciding, before price, deposit or confirmation. A pending appointment created by staff is not a hold.
_Avoid_: Reservation

**Template**:
A WhatsApp message Meta approved in advance, the only message that reaches a customer after the 24-hour window. The studio's templates are listed once, in the template catalog.

**Wording**:
The studio's own text for one template in one language, written in the app and sent to Meta for approval. The wording in use is the one customers get; without one they get the original.
_Avoid_: Version, variant, custom template

**Simulation run**:
One round of live tests with simulated customers, with its own budget. The bot answers simulated customers only while a run is open.
_Avoid_: Test session
