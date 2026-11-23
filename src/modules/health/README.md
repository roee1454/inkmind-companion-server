# health

`GET /v1/health` (public): liveness plus a `SELECT 1` database check. Answers 200 with `database: "down"` instead of failing, so a load balancer can distinguish "process alive" from "database reachable". Owns no tables and emits no events. It is also the reference module for the layout in `docs/architecture.md`.
