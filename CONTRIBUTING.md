# Contributing to Holt

Thanks for helping. This guide covers setup, the rules the codebase relies on, and how changes land.

## Setup

Use Node.js 22 LTS (20.19 at least: the desktop tooling needs it).

```sh
npm install
npm run build     # tsc -b, all packages
npm test          # vitest, runs against the TypeScript sources
npm run lint      # biome: lint + format check
npm run format    # biome: fix what it can
npm run check     # everything CI runs
npm run desktop   # the desktop app in development mode, with hot reload
```

Try the CLI from a scratch folder outside this repository (otherwise you would turn the Holt
repository itself into a Holt project):

```sh
mkdir ../holt-playground && cd ../holt-playground
HOLT_HOME=../holt-playground-home node ../holt/packages/cli/dist/index.js init demo
```

Or put `holt` and `ht` on your PATH with `npm link -w @holt/cli`, run from the repository root.

Tests never touch your real `~/.holt`: they pass their own global directory to the engine.
When you run the CLI by hand, set `HOLT_HOME` to a scratch folder to do the same.

## Rules the architecture depends on

1. **Only `@holt/core` touches Holt data.** The CLI, the server and the desktop app never read or write
   `.holt/` or `~/.holt/` themselves. They call the core's public API (`packages/core/src/index.ts`).
2. **Front ends switch on error codes, not messages.** Throw `HoltError` with a code from
   `HoltErrorCode`; add a code when a new failure needs its own handling.
3. **The on-disk format is a contract.** Any change to it updates
   [docs/storage-format.md](docs/storage-format.md) and bumps `SCHEMA_VERSION` with a migration.
   Never change how existing objects are hashed.
4. **Inject the outside world.** Time, the global directory and environment come in through
   `HoltContext`, so every behavior can be tested deterministically.
5. **Every write is atomic, every mutation is locked.** Use `writeFileAtomic` / `writeJsonAtomic`
   and `Repository.withLock`.
6. **Works on Windows, macOS and Linux.** Stored paths always use `/`. CI runs all three.

## Adding a CLI command

1. Add the engine behavior to `@holt/core` (with tests).
2. Create `packages/cli/src/commands/<name>.ts` exporting a `Command`.
3. List it in `packages/cli/src/commands/index.ts`.
4. Add a test in `packages/cli/test/`.

## Commits and pull requests

- Use [Conventional Commits](https://www.conventionalcommits.org/): `feat(core): …`,
  `fix(cli): …`, `docs: …`, `test: …`, `chore: …`.
- Keep a pull request to one change, with tests, and make `npm run check` pass.
- Describe user-visible changes in the pull request; they feed the release notes.
