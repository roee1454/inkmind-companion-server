# closures (domain, T0)

> Days the studio is closed, including Jewish holidays through Hebcal.

**Owns:** `StudioClosure`  
**Built from:** `modules/closures`

## Today

- Files / lines / spec files: **5 / 384 / 1** (non-spec code)
- Files over 300 lines: none
- Files without a role suffix: none
- Writes into tables it does not own: none
- Reads of other modules' tables: 0
- Entry points using Prisma directly: none

No import breaks the order once the moves below are done.

## Proposed

- unchanged: `closures.module`, `.controller`, `.service`, `.dto`, `.rules`

## Moves and deletions

| Item | Type |
|---|---|
| Delete `README.md`; strip narration comments while the files are open | preserving |

## Behavior changes

None.

## Done, and what differs from the plan above

- Moved; its README is deleted. The narration comments were not stripped in this step (the move commit changes comments only where a check required it).

- BC-024 (proposed): `holidays.rules.ts` added (a holiday's closing days, the year-free list); closing a holiday by its Hebcal id is `POST`/`DELETE /closures/holidays/:key`.
