# Modules are flat and layered, not nested by entity ownership

Status: accepted, applied with the refactor in `docs/refactor/`. Refined by [0002](0002-concept-folders-inside-modules.md): "flat" means no nested modules; a large module groups its files into concept folders.

The server is organised as three layers (`platform`, `domain`, `flows`) with `integrations` beside them, dependencies pointing down, and every domain module a flat folder owning at least one table. We considered nesting modules by entity ownership, the way an Instagram `Post` would contain `Like`, `Comment` and `Repost`, and decided against it.

**Why not the tree.** The data is a graph, not a tree: an `Appointment` belongs to a customer and a project, a `Message` references a conversation and an appointment, a `Payment` references a project and an appointment. A folder path forces one parent, so the path misleads wherever that choice is arbitrary, and a schema change later means moving folders and rewriting imports. A tree also makes a child import its parent while the parent derives values from its children through plain reads, which hides the coupling from any import check. This is a single-studio system of about 30k lines, where a 25-node tree adds more structure than the system needs, and an agent told "nest it where it belongs" will keep finding a parent to nest things under.

**What the layers do instead.** The problems measured in the code (cycles worked around with a relay, two ports, a core module and a one-provider module; 85 writes into tables the writer does not own; AI tools holding queries) all come from dependency direction and ownership, which layers and a table-owner check fix directly, and which survive a schema change.

**Consequence.** A table gets its own module only when it has its own controller and rules; a child table that is only storage lives as files in its owner. If a module later passes about 1000 lines with a clearly separate sub-area, nesting can be reconsidered for that module alone.
