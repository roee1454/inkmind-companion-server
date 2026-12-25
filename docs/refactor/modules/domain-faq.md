# faq (domain, T0)

> Questions and answers the bot may quote.

**Owns:** `Faq`  
**Built from:** `modules/faq`

## Today

- Files / lines / spec files: **4 / 127 / 0** (non-spec code)
- Files over 300 lines: none
- Files without a role suffix: none
- Writes into tables it does not own: none
- Reads of other modules' tables: 0
- Entry points using Prisma directly: none

No import breaks the order once the moves below are done.

## Proposed

- unchanged

## Moves and deletions

| Item | Type |
|---|---|
| Delete `README.md` | preserving |

## Behavior changes

None.

## Done, and what differs from the plan above

- Moved; its README is deleted.
- BC-171 (2026-12-25): an installation starts with 12 aftercare entries from the studio's sheet, seeded by a migration; the four drafts of 2026-12-13 are removed.
- BC-172 (2026-12-25): the studio's address is a default entry too.
- BC-178 (2026-12-25): `Faq.location`, read and written through `faqLocationSchema`: the pin the bot sends after the answer. The default address entry has one.
