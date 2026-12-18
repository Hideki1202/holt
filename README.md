# Holt

> 🦦 Your code's den.

**Holt** (an otter's den) is a local version control system for one person, built from scratch.
Branches are tied to **tasks**, and finished tasks become **releases** with readable changelogs.
A local web platform shows every project, a task board, release notes and diffs.

Holt does not use Git. It has its own content-addressed storage engine (SHA-256).

> **Status:** early development (v0.1). The storage engine, `holt init` and `holt save` work.
> See the [roadmap](docs/architecture.md#roadmap).

## Quick start

Holt needs Node.js 20.12 or newer.

```sh
git clone <this repository> holt && cd holt
npm install
npm run build
npm link -w @holt/cli      # puts `holt` and `ht` on your PATH
```

Then, in any project folder:

```sh
holt init "My project"     # creates .holt/ and a starter .holtignore
holt save "first save"     # snapshots every tracked file
```

## Commands

| Command                                      | What it does                                          | Status  |
| -------------------------------------------- | ----------------------------------------------------- | ------- |
| `holt init [name]`                           | Start a project in the current folder and register it | ✅      |
| `holt save "message"`                        | Snapshot your changes on the current task             | ✅      |
| `holt status`                                | Active task, branch and changed files                 | planned |
| `holt task new/list/switch/done`             | Tasks, each with its own branch                       | planned |
| `holt undo`, `holt log`                      | Undo the last save, show history                      | planned |
| `holt release <major\|minor\|patch\|vX.Y.Z>` | Cut a release with a changelog                        | planned |
| `holt ui`                                    | Open the local visual platform                        | planned |

`ht` is a short alias for `holt`.

## Repository layout

```
packages/
  core/    @holt/core: the engine; the only code that reads or writes Holt data
  cli/     @holt/cli: the holt / ht commands
  server/  (planned) local HTTP API for the UI
  web/     (planned) dashboard, task board, releases, diff viewer
docs/
  architecture.md     how the pieces fit, and why
  storage-format.md   the on-disk format, precisely
```

## Documentation

- [Architecture](docs/architecture.md)
- [Storage format](docs/storage-format.md)
- [Contributing](CONTRIBUTING.md)

## License

[MIT](LICENSE)
