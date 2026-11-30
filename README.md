# Product spec (interactive)

Open `index.html` in a browser (it needs no server and no network). Hebrew, right to left, in the Companion app's design system (tokens from `../../../companion/lib/theme`); the text is set in Assistant for reading, the app's Playpen Sans Hebrew appears only on the design page (fonts are in `fonts/`, both OFL). Two views: **לקוח** (what the system does) and **מפתח** (adds code pointers, routes, tables, the technical assessment).

| File | What it holds | Edited by |
|---|---|---|
| `spec-data.js` | goals, actors, the proposal line by line, the requirement catalogue (status of server and app) | hand |
| `spec-data-flow.js` | customer journey, states, bot rules, scheduled jobs, app screens, integrations | hand |
| `spec-data-assess.js` | quality, success metrics, rollout, technical debt, stack matrix, open decisions | hand |
| `spec-data-env.js` | every environment variable: what it does, required or not, default (`pnpm spec:build` fails when it, the schema or `.env.example` disagree) | hand |
| `generated.js` | tables, enums, routes, conversation moves, bot tools per state, error codes, env, sizes | `pnpm spec:build` (never by hand) |
| `spec.js`, `spec.css`, `index.html` | the renderer | hand |

Rules:
- The code is the truth about what exists. When a status here and the code disagree, fix the status.
- After a schema, route or state-move change run `pnpm spec:build`.
- A requirement id (`AGT-16`) is stable. Add new ones at the end of their area; never reuse an id.
- Readers' choices (scope per requirement, answers to the open questions, the stack matrix) live in the browser's localStorage. "ייצוא החלטות" writes them to a JSON file; hand that file to the next working session.
- The data is plain JavaScript on `window.SPEC` and `window.SPEC_GEN`, so an agent can read the files directly.
