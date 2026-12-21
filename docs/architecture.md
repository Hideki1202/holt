# Architecture

## Goals

- **Local and single-user.** No network, no server to run beyond the optional local UI.
- **Own engine.** Content-addressed storage with SHA-256; Git is not used anywhere.
- **Tasks first.** A task owns a branch; finishing it merges into `main`; releases group finished tasks.
- **One engine, many front ends.** The CLI and the visual platform share every rule.

## Packages

```
                                   ┌─────────────────────────────────┐
            ┌──────────┐           │ @holt/desktop (Electron)        │
 terminal ─▶│ @holt/cli│           │  window (React) ─IPC─▶ main     │
            └────┬─────┘           └──────────────────────┬──────────┘
                 │      ┌────────────┐                    │
                 │      │@holt/server│◀─ HTTP (integrations, fallback)
                 │      └─────┬──────┘                    │
                 │            ▼                           ▼
                 │      ┌─────────────────────────────────────┐
                 │      │         @holt/actions               │  one contract for every UI
                 │      └──────────────────┬──────────────────┘
                 ▼                         ▼
            ┌─────────────────────────────────────┐
            │              @holt/core             │  the only code that reads or writes
            └──────────────────┬──────────────────┘
                               ▼
              .holt/ in each project   ~/.holt/ (registry, config)
```

| Package         | Responsibility                                                              | Depends on              |
| --------------- | --------------------------------------------------------------------------- | ----------------------- |
| `@holt/core`    | Storage, saves, branches, tasks, releases, diffs. Pure Node, no UI.         | `ignore`                |
| `@holt/cli`     | Parses arguments, calls the core, formats output. No business rules.        | core, server            |
| `@holt/server`  | Local HTTP API over the core: integrations and the browser fallback.        | core                    |
| `@holt/actions` | Typed actions over the core, shared by the desktop app and the server.      | core                    |
| `@holt/desktop` | The visual platform as an Electron app: dashboard, Kanban, releases, diffs. | actions, core (bundled) |

### Why a desktop app

The visual platform is an Electron app rather than a web page. Electron runs Node, so the app's
main process imports `@holt/core` directly and the window talks to it over IPC. That removes the
local port and the access token a browser UI needs, and the app can live in the taskbar like any
other tool. The cost is in distribution (installers per OS, code signing), not in the code: the
interface is React + TypeScript either way. Tauri was considered and rejected for now: its
backend is Rust, so the Node core would have to run as a separate process or be rewritten.

The **actions** layer (`@holt/actions`) is the contract between the engine and every visual front
end: plain functions with typed inputs and outputs, and errors serialized with their code, hint
and details. The desktop app calls them over IPC, the server over HTTP
(`POST /api/actions/:name`), so the two can never drift apart. Inputs are validated, since they
come from another process.

## Inside `@holt/desktop`

```
src/
  main/        Electron main process: window, IPC, folder picker, file watching
    index.ts   security setup, single instance, `--project=<id>`, smoke-test hook
    watcher.ts debounced fs.watch on ~/.holt and the open project
    window-state.ts
  preload/     exposes `window.holt` (invoke, pickFolder, watch, events) via contextBridge
  shared/      the bridge's type and channel names
  renderer/    React app: Dashboard, Board, Timeline, Releases, Changes, Settings
resources/     icon.png (1024 px, transparent; electron-builder derives .ico/.icns from it)
electron-builder.yml
```

**How a click becomes a save.** A button calls `call('save', input)` in the renderer, which goes
through `window.holt.invoke` (preload) to `ipcMain.handle('holt:invoke')` in the main process,
which runs `runAction(actions, 'save', input)` from `@holt/actions` against `@holt/core`. The
result comes back as `{ ok, value }` or `{ ok: false, error }`.

**Security.** The window runs with `contextIsolation`, `sandbox` and no Node integration, under a
strict CSP, and only sees the bridge. The main process answers IPC only from the app's own page,
whitelists action names, blocks navigation, new windows and webviews, and grants no permission
except writing to the clipboard. Links open in the system browser.

**Liquid Glass.** The whole interface uses the Liquid Glass material by Heitor Minuzzo, vendored
unchanged in `src/renderer/src/vendor/liquid-glass/` (AGPL-3.0-only, so the distributed desktop
app is AGPL-3.0; the other packages stay MIT). `components/glass.tsx` integrates it with the
approved recipe (`strength 1`, `edgeProfile 'extended'`, `edgeWidth 1.2`, photo adaptation on):

- `GlassStage` creates a scene. The app root is one: its presentational **wallpaper** (the
  neutral or colorful wash plus soft turquoise, blue and violet glows, gray in the neutral variant)
  sits behind everything, and every panel (sidebar,
  project header, status bar, board columns, timeline, releases, diff, settings, portfolio cards)
  is a `GlassSurface` refracting it. The profile hero and each card cover are nested stages with
  their own backdrop (glows, the cover photo).
- Panels scroll while the wallpaper stays put, so `Content` re-aligns the lenses on scroll and on
  layout changes (`scene.refresh()` per animation frame).
- Controls on glass are **state layers**, not new lenses: buttons, fields, task cards, the
  selected nav item and list options use a translucent fill with their own rim.
- `GlassSwitcher` (tabs and segmented choices) slides a glass indicator between items; arrow
  keys move it, and reduced motion removes the animation.
- `GlassSelect` replaces native `<select>`s, whose popups cannot be glass: a listbox with
  `aria-activedescendant`, arrow keys, Home/End, Enter, Escape (focus back to the trigger) and
  outside clicks. The open menu lifts its panel above neighbors.
- Dialogs render in a portal: a full-window stage of the same wallpaper with the dialog as a
  glass surface on it, so the lens refracts what is really behind it. Focus moves in and returns
  to the opener.
- Toasts stay solid: they float over arbitrary content that is not part of any backdrop.
- Reduced transparency, higher contrast and forced colors fall back to solid surfaces (the
  vendored CSS).

**Browser mode.** `holt ui --browser` serves the same built renderer from `@holt/server`. When
`window.holt` is missing, the renderer talks HTTP to `/api/actions/:name` with the token from the
URL, and polls for changes instead of watching files.

**Build.** `electron-vite` compiles main, preload and renderer; the workspace packages are bundled
into the main process, so the packaged app has no `node_modules`. `electron-builder` turns `out/`
into installers. `HOLT_SMOKE_SCREENSHOT=file.png` makes the app render once, save a screenshot
and quit, which CI uses as a smoke test.

Dependencies only point down the diagram. A front end that needs something the core cannot do
gets it added to the core, so the CLI and the UI can never disagree.

## Inside `@holt/core`

```
src/
  index.ts            public API; anything not exported here is internal
  errors.ts           HoltError + stable error codes
  context.ts          HoltContext: global store + clock, injected everywhere
  repository.ts       Repository: the facade front ends use (init, status, save, undo,
                      log, tasks, merge, sync, diff, releases)
  objects/
    format.ts         object header, hashing, encode/decode
    object-store.ts   ObjectStore interface + FsObjectStore
  storage/
    global-store.ts   ~/.holt: registry.json, config.json (+ holt config keys)
    repo-layout.ts    every path inside .holt/
    refs.ts           HEAD and branches
    task-store.ts     tasks.json
    release-store.ts  releases.json
    lock.ts           exclusive lock files
    fs-utils.ts       atomic writes, JSON helpers
  worktree.ts         walks the project, hashes (and optionally stores) files
  checkout.ts         writes a snapshot back to disk (switch, done, sync)
  ignore.ts           .holtignore matching
  snapshot.ts         Save objects (schema 2: `parents`; reads schema 1)
  history.ts          ancestors, isAncestor, mergeBase over the save graph
  merge.ts            file-level three-way merge, conflict markers
  diff.ts             file-level diff between two snapshots
  line-diff.ts        Myers line diff and unified hunks
  file-diff.ts        per-file line diffs for a set of changes
  release.ts          SemVer and changelog rendering
  canonical-json.ts   deterministic JSON for hashing
  concurrency.ts      bounded parallel map
```

## Inside `@holt/server`

```
src/
  index.ts    startServer(): Host check, token check, routing, error mapping
  routes.ts   one entry per endpoint, each a thin call into the core
  http.ts     JSON helpers, security headers, core error code → HTTP status
  page.ts     minimal page listing projects, when no built interface is available
```

| Endpoint                                    | Purpose                                  |
| ------------------------------------------- | ---------------------------------------- |
| `GET /api/projects`                         | Registered projects with a summary each  |
| `GET /api/projects/:id`                     | One project's summary                    |
| `GET /api/projects/:id/status`              | Branch, active task, unsaved changes     |
| `GET /api/projects/:id/log?branch=&limit=`  | Saves, newest first                      |
| `GET /api/projects/:id/saves/:hash`         | One save (hash or prefix)                |
| `GET /api/projects/:id/diff?save=\|task=`   | Line diffs                               |
| `GET /api/projects/:id/tasks`               | Tasks                                    |
| `POST /api/projects/:id/tasks`              | Create a task (`{ title, type, start }`) |
| `POST /api/projects/:id/tasks/:task/switch` | Switch to a task (`{ force }`)           |
| `POST /api/projects/:id/tasks/:task/done`   | Finish a task                            |
| `GET /api/projects/:id/releases`            | Releases and changelogs                  |
| `GET /api/config`, `GET /api/health`        | Preferences, liveness                    |

**Security model.** The server listens on `127.0.0.1` only. `holt ui` generates a random token
per run and opens `http://127.0.0.1:<port>/#token=…`; the fragment never leaves the browser.
Every `/api/*` call must send `Authorization: Bearer <token>`, and the `Host` header must name
the server, which defeats DNS rebinding. No CORS headers are sent, and writes require
`Content-Type: application/json`, so other web pages can neither read responses nor send
"simple" cross-site requests. The page itself runs under a strict, nonce-based CSP.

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
- **Branch moves are guarded.** Switching, finishing and syncing refuse to run with unsaved
  changes (`UNSAVED_CHANGES`) unless forced, and only ever touch tracked paths. When both
  branches sit on the same save, switching moves no file and unsaved work comes along.
- **The branch pointer moves last.** A save or merge writes its objects first and updates the
  branch file at the end, so a crash leaves the previous state intact.

### Known limits (deliberate for v0.1)

| Limit                                         | Why it is fine now                                         | Planned answer                                               |
| --------------------------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------ |
| A save stores a flat `files` map              | Simple, matches the spec, fast enough for typical projects | `tree` objects so unchanged folders are shared between saves |
| Every save re-reads every file                | Correct and simple                                         | A stat cache (size + mtime → hash), like Git's index         |
| Files are read whole into memory              | Fine below hundreds of MB                                  | Streaming hash and store for large files                     |
| Objects are stored uncompressed               | Easy to inspect while the format settles                   | zlib compression, signaled in the header                     |
| Only the root `.holtignore` is read           | Covers most projects                                       | Nested `.holtignore` files                                   |
| Symbolic links and file modes are not tracked | Rare in the target use                                     | A `mode` per entry once `tree` objects exist                 |
| Merges are file-level                         | Matches the spec; conflicts are explicit                   | Line-level three-way merge (diff3) on top of the Myers diff  |
| History walks read every save                 | Histories are short for a single user                      | A commit-graph cache                                         |
| Versions are `X.Y.Z` only                     | Covers releases of personal projects                       | Pre-release and build tags                                   |

## Roadmap

See [tasks.md](../tasks.md).
