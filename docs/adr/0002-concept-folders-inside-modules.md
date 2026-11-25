# Large modules group their files into concept folders, capped at 10 per folder

Status: accepted. Refines [0001](0001-flat-layered-modules.md).

A module is still one `*.module.ts` owning its tables and nothing nests as a module. Inside it, files are grouped into sub-folders named after one concept (`conversations/state/`, `customers/intake/`, `flows/bot/prompts/`), and at most 10 files sit directly in any folder under `domain/`, `flows/`, `platform/` or `integrations/` (over 10 warns, over 20 fails, specs not counted). The root of a module keeps the `*.module.ts` and the module's own service, controller, DTO and rules.

**Why.** 0001 kept modules flat because a tree forces one parent on a graph. That holds for modules, but flat files do not: `bot` had 25 files at its root, `assistant` 21 and `conversations` 19, so finding the file for one concept meant reading a listing. A folder of one concept costs nothing at the import level, because the layer and tier checks look at the module, not at its sub-folders, and a schema change moves no module.

**Why by concept, never by role.** A `services/` or `rules/` folder splits a feature across the module and groups unrelated things; the file suffix already carries the role (rulebook 12). A concept folder keeps what changes together together, and a file drops the folder name from its own (`state/state.service.ts`).

**Consequence.** A new file goes into the folder of its concept; a folder that passes 10 files gets split by a concept that already exists in its files. If no honest concept name comes, the module is probably two modules. Rulebook 4 and 22 state the rule; `scripts/check-structure.mjs` enforces the size.
