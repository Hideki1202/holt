<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/holt-logo.png">
    <img src="docs/assets/holt-logo-tile.png" alt="Holt: an otter curled into a spiral" width="160">
  </picture>
</p>

<h1 align="center">Holt</h1>

<p align="center"><em>Your code's den.</em></p>

**Holt** (an otter's den) is a local version control system for one person, built from scratch.
Branches are tied to **tasks**, and finished tasks become **releases** with readable changelogs.
A desktop app shows every project, a task board, release notes and diffs.

Holt does not use Git. It has its own content-addressed storage engine (SHA-256).

> **Status:** early development (v0.1). The command line covers the whole cycle, from `init` to
> `release`, and the desktop app shows it all: projects, a task board, the timeline, releases and
> diffs. See the [roadmap](tasks.md).

## Quick start

Building from source needs Node.js 20.19 or newer (22 LTS recommended).

```sh
git clone https://github.com/Hideki1202/holt.git && cd holt
npm install
npm run build
npm link -w @holt/cli               # puts `holt` and `ht` on your PATH
npm run build -w @holt/desktop      # builds the desktop app, which `holt ui` opens
```

Then, in any project folder:

```sh
holt config user.name "Your Name"
holt init "My project"              # creates .holt/ and a starter .holtignore
holt save "first save"              # snapshots every tracked file

holt task new "Login page"          # a task with its own branch, and switch to it
# ...edit files...
holt status                         # what changed since the last save
holt diff                           # line by line
holt save "login form"
holt task done                      # merge into main and switch back to it

holt release minor                  # v0.1.0, with a changelog of finished tasks
holt ui                             # open the desktop app on this project
```

## Desktop app

`holt ui` opens the Holt desktop app (Electron), on the current project when run inside one. It
starts on your **profile**: a portfolio with your picture, bio and every project as a card with its
cover image, description and tags. The whole app is drawn in Liquid Glass: panels, tabs, menus and
dialogs refract one wallpaper behind them. Each project has a **task
board** (create, start, switch and finish tasks), the **timeline** of saves and merges,
**releases** with "copy Markdown", and a **diff viewer** with syntax highlighting. It refreshes by
itself when you use the CLI next to it.

Fill in the portfolio from the app ("Edit profile", the ✎ on each card) or from the terminal:

```sh
holt config profile -n "Your Name" -b "What you build" -a me.png -l https://your.site
holt config project -t "Holt site" -d "Landing page and docs" -i cover.png \
  -l https://github.com/you/site --tags "web, typescript"
```

Images can be PNG, JPEG, WebP or GIF files (copied into `.holt/media/` or `~/.holt/media/`, up
to 10 MB) or `http(s)` URLs. `holt config ui.backdrop neutral` switches the colorful wash behind
the glass to the neutral one.

- `holt ui --browser` serves the same interface in your browser instead.
- `npm run desktop` runs the app in development mode with hot reload.
- `npm run dist -w @holt/desktop` builds installers (`.exe`, `.dmg`, AppImage, `.deb`) in
  `packages/desktop/release/`. The GitHub workflow `desktop.yml` builds them for every OS.

The installers are **not code-signed yet**. Windows shows a SmartScreen warning ("More info" →
"Run anyway"), and macOS asks you to open the app from Finder with right-click → Open the first
time.

## Commands

| Command                                      | What it does                                                |
| -------------------------------------------- | ----------------------------------------------------------- |
| `holt init [name]`                           | Start a project in the current folder and register it       |
| `holt status`                                | Branch, active task and unsaved changes                     |
| `holt save "message"`                        | Snapshot your changes on the current branch                 |
| `holt undo`                                  | Undo the last save; your files stay as they are             |
| `holt log [-n N] [--branch B]`               | Saves of a branch, newest first                             |
| `holt diff [save] [--task id] [--stat]`      | Line changes: unsaved, of a save, or of a whole task        |
| `holt task new "Title" [--type T] [--todo]`  | Create a task (`feat`, `fix`, `chore`, `refactor`, `doc`)   |
| `holt task list`                             | Tasks grouped by to do, doing and done                      |
| `holt task switch <id\|main> [--force]`      | Move to a task's branch, or back to `main`                  |
| `holt task done [id]`                        | Merge the task into `main` and mark it done                 |
| `holt task sync [--abort]`                   | Bring `main` into the current task, to resolve conflicts    |
| `holt release <major\|minor\|patch\|vX.Y.Z>` | Cut a release with a changelog                              |
| `holt release list` / `show <version>`       | List releases, or print one changelog                       |
| `holt ui [--browser] [--port N] [--no-open]` | Open the desktop app, or the same interface in a browser    |
| `holt config [key] [value]`                  | Read or change settings (`user.*`, `ui.*`)                  |
| `holt config project [-t -d -i -l --tags]`   | Title, description, cover image, link and tags of a project |
| `holt config profile [-n -b -a -l]`          | Your name, bio, picture and link on the portfolio           |

`ht` is a short alias for `holt`. Add `--help` to any command for details.

### Conflicts

`holt task done` merges file by file. When `main` and the task changed the same file, it stops and
lists the files. Run `holt task sync` on the task: Holt brings `main` in and writes both versions
between `<<<<<<<` / `=======` / `>>>>>>>` markers. Edit the files, `holt save`, then
`holt task done` again. `holt task sync --abort` cancels.

## Repository layout

```
packages/
  core/    @holt/core: the engine; the only code that reads or writes Holt data
  cli/     @holt/cli: the holt / ht commands
  actions/ @holt/actions: the actions every visual front end calls (typed contract)
  server/  @holt/server: local HTTP API over the actions (browser mode, integrations)
  desktop/ @holt/desktop: the Electron app (dashboard, task board, releases, diffs)
docs/
  architecture.md     how the pieces fit, and why
  storage-format.md   the on-disk format, precisely
tasks.md              roadmap
```

## Documentation

- [Architecture](docs/architecture.md)
- [Storage format](docs/storage-format.md)
- [Roadmap](tasks.md)
- [Contributing](CONTRIBUTING.md)

## License

[MIT](LICENSE), except the Liquid Glass material by Heitor Minuzzo in
`packages/desktop/src/renderer/src/vendor/liquid-glass/`, which is
[AGPL-3.0-only](packages/desktop/src/renderer/src/vendor/liquid-glass/LICENSE). The desktop app
bundles it, so **the distributed desktop app is AGPL-3.0**; the core, CLI, server and actions
packages stay MIT.
