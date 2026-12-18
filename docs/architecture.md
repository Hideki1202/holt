# Architecture

## Goals

- **Local and single-user.** No network, no server to run beyond the optional local UI.
- **Own engine.** Content-addressed storage with SHA-256; Git is not used anywhere.
- **Tasks first.** A task owns a branch; finishing it merges into `main`; releases group finished tasks.
- **One engine, many front ends.** The CLI and the visual platform share every rule.

## Packages

```
            ┌──────────┐    ┌──────────┐
 terminal ─▶│ @holt/cli│    │ @holt/web│◀─ browser
            └────┬─────┘    └────┬─────┘
                 │               │ HTTP (JSON)
                 │          ┌────▼───────┐
                 │          │@holt/server│
                 │          └────┬───────┘
                 ▼               ▼
            ┌──────────────────────────┐
            │        @holt/core        │  the only code that reads or writes
            └────────────┬─────────────┘
                         ▼
          .holt/ in each project   ~/.holt/ (registry, config)
```

| Package                    | Responsibility                                                       | Depends on         |
| -------------------------- | -------------------------------------------------------------------- | ------------------ |
| `@holt/core`               | Storage, saves, branches, tasks, releases, diffs. Pure Node, no UI.  | `ignore`           |
| `@holt/cli`                | Parses arguments, calls the core, formats output. No business rules. | core               |
| `@holt/server` _(planned)_ | Local HTTP API over the core for the web app.                        | core               |
| `@holt/web` _(planned)_    | Dashboard, Kanban, releases, diff viewer. Talks only to the server.  | server's API types |

Dependencies only point down the diagram. A front end that needs something the core cannot do
gets it added to the core, so the CLI and the UI can never disagree.

## Inside `@holt/core`

```
src/
  index.ts            public API; anything not exported here is internal
  errors.ts           HoltError + stable error codes
  context.ts          HoltContext: global store + clock, injected everywhere
  repository.ts       Repository: init, open, head, save (the facade front ends use)
  objects/
    format.ts         object header, hashing, encode/decode
    object-store.ts   ObjectStore interface + FsObjectStore
  storage/
    global-store.ts   ~/.holt: registry.json, config.json
    repo-layout.ts    every path inside .holt/
    refs.ts           HEAD and branches
    task-store.ts     tasks.json
    release-store.ts  releases.json
    lock.ts           exclusive lock files
    fs-utils.ts       atomic writes, JSON helpers
  worktree.ts         walks the project, hashes and stores files
  ignore.ts           .holtignore matching
  snapshot.ts         Save objects
  diff.ts             file-level diff between two snapshots
  canonical-json.ts   deterministic JSON for hashing
```

### Design decisions

- **Ports and adapters for storage.** The engine talks to `ObjectStore`, not the file system.
  A packed store, an in-memory store or a cache can be added behind the same interface.
- **Typed object headers.** Every object is `"<type> <size>\0" + body`, hashed as a whole, so new
  object types (such as `tree`) can be added later without ambiguity.
- **Canonical JSON for saves.** Sorted keys (by code point) and no whitespace: the same snapshot
  always produces the same hash, in any language that implements the spec.
- **Atomic writes and locks.** Every file is written to a temporary sibling and renamed into place;
  every repository mutation holds `.holt/holt.lock`; the registry has its own lock. The CLI and the
  UI server can run at the same time safely. `init` builds `.holt/` under a temporary name and
  renames it, so an interrupted init leaves nothing behind.
- **Verified reads.** Reading an object re-hashes it, so disk corruption is reported, never
  silently used.
- **Schema versions everywhere.** Every JSON document carries `schemaVersion`; a newer file is
  refused with `UNSUPPORTED_SCHEMA` instead of being misread.
- **Dependency injection.** `HoltContext` provides the clock and the global directory
  (`HOLT_HOME`), which keeps tests hermetic and parallel.
- **Bounded parallelism.** Files are hashed with a concurrency limit, so large projects do not run
  out of file handles.
- **Error codes as API.** Front ends map `HoltError.code` to exit codes or HTTP statuses.

### Known limits (deliberate for v0.1)

| Limit                                         | Why it is fine now                                         | Planned answer                                               |
| --------------------------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------ |
| A save stores a flat `files` map              | Simple, matches the spec, fast enough for typical projects | `tree` objects so unchanged folders are shared between saves |
| Every save re-reads every file                | Correct and simple                                         | A stat cache (size + mtime → hash), like Git's index         |
| Files are read whole into memory              | Fine below hundreds of MB                                  | Streaming hash and store for large files                     |
| Objects are stored uncompressed               | Easy to inspect while the format settles                   | zlib compression, signaled in the header                     |
| Only the root `.holtignore` is read           | Covers most projects                                       | Nested `.holtignore` files                                   |
| Symbolic links and file modes are not tracked | Rare in the target use                                     | A `mode` per entry once `tree` objects exist                 |

## Roadmap

1. **Core engine**: storage, `init`, `save` ✅
2. `status`, `log`, `undo`
3. Tasks: `task new/list/switch/done`, branch switching with a dirty-tree check
4. Line diff and three-way merge into `main`, with conflict reporting
5. Releases: SemVer bump, Markdown changelog from finished tasks
6. `@holt/server` + `holt ui`
7. `@holt/web`: dashboard, Kanban, releases, diff viewer
8. Performance: stat cache, `tree` objects, compression, garbage collection
