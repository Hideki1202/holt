# Holt roadmap

Ordered by dependency: each milestone ships something usable and builds on the previous ones.
Check items off as they land.

## 0. Housekeeping

- [ ] Confirm CI is green on GitHub Actions
- [ ] Set the repository description and topics on GitHub
- [x] `holt config` to read and change global settings (`user.name`, `ui.port`, `ui.theme`)
- [ ] (Optional) Protect `main` on GitHub: require CI before merging

## 1. `holt status`

- [x] Core: hash the worktree without storing anything and compare it with the last save
- [x] Show branch, active task, last save, and added / modified / deleted files
- [x] Expose a "clean worktree" check for the commands that move files

## 2. `holt log` and `holt undo`

- [x] `log`: follow the chain of saves (first parent) with hash, date, task and message
- [x] `undo`: move the branch back to the previous save and keep files on disk
- [x] Undoing the first save leaves the branch empty again

## 3. Restore files from a save

- [x] Write the target save's files to disk from their blobs
- [x] Delete tracked files the target does not have, and prune emptied folders
- [x] Never touch ignored files or `.holt/`
- [x] Refuse with unsaved changes, unless `--force`

## 4. Tasks

- [x] `holt task new "Title" [--type feat|fix|chore|refactor|doc] [--todo]`
- [x] `holt task list`, grouped by to do / doing / done
- [x] `holt task switch <id|main>`
- [x] `holt task done [id]`
- [x] A task needs at least one save on `main`, so branches are never created empty

## 5. Merge into `main`

- [x] Saves record `parents` (schema 2); schema 1 saves are still read
- [x] Fast-forward when `main` did not move
- [x] File-level three-way merge with the common ancestor
- [x] Conflict when both sides changed the same file: report the files
- [x] `holt task sync` brings `main` into the task, writes conflict markers, and the next save
      records both parents; `holt task sync --abort` cancels

## 6. Line diff

- [x] Myers diff in the core, with unified hunks and 3 lines of context
- [x] Binary files reported as "binary file changed"
- [x] `holt diff` (unsaved changes), `holt diff <save>`, `holt diff --task <id>`

## 7. Releases

- [x] `holt release patch|minor|major|vX.Y.Z`
- [x] Changelog in Markdown, grouped by task type, from tasks finished since the last release
- [x] `holt release list`, `holt release show <version>`

## 8. `@holt/server` and `holt ui`

- [x] Local HTTP API over the core (projects, status, tasks, log, diff, releases)
- [x] Core error codes mapped to HTTP statuses
- [x] Security: listen on 127.0.0.1 only, random token per run, Host header check, no CORS
- [x] `holt ui` starts the server and opens the browser
- [x] Minimal page listing the registered projects (placeholder for milestone 9)

## 9. `@holt/desktop` (Electron app)

The visual platform is a desktop app, not a web page. Electron runs Node, so the app's main
process calls `@holt/core` directly: no local port, no token.

### 9.1 Shared actions layer

- [x] Extract the server's route handlers into a transport-agnostic actions module
      (`listProjects`, `projectSummary`, `status`, `log`, `diff`, `listTasks`, `createTask`,
      `switchTask`, `completeTask`, `syncTask`, `listReleases`, `createRelease`…)
- [x] `@holt/server` becomes a thin HTTP adapter over the actions (kept for integrations)
- [x] Typed contract shared by the main process and the UI (inputs, outputs, error codes)

### 9.2 App shell

- [x] `packages/desktop` with `electron-vite`: main, preload and renderer (React + TypeScript)
- [x] Security: `contextIsolation`, `sandbox`, `nodeIntegration: false`, strict CSP, no remote
      content, navigation and new windows blocked
- [x] Preload exposes only the actions, through `contextBridge` + IPC
- [x] Core errors cross IPC with their `code`, `message`, `hint` and `details`
- [x] Single instance; remembers window size and position
- [x] `holt ui` opens the installed app, and falls back to `@holt/server` + browser if it is
      not installed

### 9.3 Screens

- [x] Dashboard: one card per registered project (status, last activity, current version)
- [x] Project view: Kanban of tasks (to do / doing / done), create, start and finish tasks
- [x] Timeline: saves and merges per branch
- [x] Releases: release notes, stats, "copy Markdown"
- [x] Diff viewer with syntax highlighting, by save or by task
- [x] Conflict flow: list conflicted files after `task done`, run `task sync` from the UI
- [x] Refresh when the project changes on disk (CLI used in parallel)
- [x] Visual identity: `#0D1117` background, `#2DD4BF` accent, otter logo, light theme option

### 9.4 Packaging

- [x] Installers with `electron-builder`: Windows (`.exe`), macOS (`.dmg`), Linux (AppImage, `.deb`)
- [x] CI job that builds the installers on each release tag
- [x] App icon (otter) in every required size
- [x] Ship unsigned at first, with a README note about the SmartScreen / Gatekeeper warnings

### 9.5 Portfolio

- [x] The app opens on a profile page: picture, bio, link, stats and every project as a card
- [x] Cover image, description, link and tags per project (stored in `.holt/config.json`)
- [x] Images from local files (copied into `media/`, signature-checked) or `http(s)` URLs
- [x] `holt config project -t -d -i -l --tags` and `holt config profile -n -b -a -l`
- [x] Edit dialogs in the app, with a native image picker
- [x] Liquid Glass surfaces (vendored, AGPL-3.0) with neutral and colorful backdrops
- [x] Liquid Glass across the whole app: wallpaper stage, glass sidebar and panels, sliding
      switchers, glass select menus, glass dialogs, state-layer buttons and fields

## 10. Performance

- [ ] Stat cache (size + mtime → hash) so unchanged files are not re-read
- [ ] `tree` objects so unchanged folders are shared between saves
- [ ] zlib compression of objects
- [ ] `holt gc` to delete objects no save references

## 11. Distribution and community

- [ ] Pick a free npm name and publish the CLI (the desktop app ships as installers, not on npm)
- [ ] Code signing: Windows certificate, Apple Developer ID + notarization
- [ ] Auto-update for the desktop app
- [ ] Changesets for Holt's own versioning and changelog
- [ ] `CODE_OF_CONDUCT.md`, `SECURITY.md`, issue and PR templates, `good first issue` labels
- [ ] Terminal GIF in the README: `init` → `task new` → `save` → `done` → `release`
