# Storage format (schema version 1)

This document is the contract for everything Holt writes to disk. Another implementation that
follows it can read and write Holt projects. Changes to it bump `SCHEMA_VERSION`.

## Global directory

`~/.holt/` by default; the `HOLT_HOME` environment variable overrides it.

```
~/.holt/
  registry.json   every project the user initialized
  config.json     user preferences (optional; defaults apply when missing)
  global.lock     present only while a process writes the files above
```

`registry.json`

```json
{
  "schemaVersion": 1,
  "projects": [
    {
      "id": "2f0c6f0e-…",
      "name": "My project",
      "path": "D:\\code\\my-project",
      "createdAt": "2026-12-17T20:00:00.000Z",
      "lastActivityAt": "2026-12-17T21:30:00.000Z"
    }
  ]
}
```

`config.json`

```json
{
  "schemaVersion": 1,
  "user": { "name": "hideki" },
  "ui": { "port": 4747, "theme": "dark" }
}
```

`theme` is `dark`, `light` or `system`.

## Project directory

```
<project>/
  .holtignore         patterns to leave out (gitignore syntax), tracked like any file
  .holt/
    HEAD              name of the active branch, followed by a newline
    config.json       project identity
    branches/<name>   hash of the branch's latest save + newline, or empty before the first save
    objects/ab/cdef…  content-addressed objects
    tasks.json
    releases.json
    holt.lock         present only while a process mutates the project
```

`.holt/config.json`

```json
{
  "schemaVersion": 1,
  "id": "2f0c6f0e-…",
  "name": "My project",
  "defaultBranch": "main",
  "createdAt": "2026-12-17T20:00:00.000Z"
}
```

### Branch names

`[A-Za-z0-9][A-Za-z0-9._-]{0,99}`, not `HEAD`, not ending in `.` or `.tmp`.

## Objects

An object is stored as the bytes

```
<type> SP <size in decimal> NUL <body>
```

where `type` is `blob` or `save` and `size` is the body length in bytes. The object's **hash** is
the lowercase hex SHA-256 of those exact bytes. The file lives at
`objects/<hash[0..2]>/<hash[2..64]>`. Example: the content `hello` is stored as
`blob 5\0hello`.

Objects are immutable. Readers must re-hash the bytes and reject an object whose hash does not
match its file name.

### `blob`

The raw bytes of a file, unchanged (no line-ending conversion).

### `save`

A UTF-8 JSON body in canonical form:

- object keys sorted by Unicode code point (equivalently, by their UTF-8 bytes);
- no insignificant whitespace;
- strings and numbers as `JSON.stringify` writes them.

```json
{
  "author": "hideki",
  "branch": "main",
  "files": { "README.md": "<blob hash>", "src/index.ts": "<blob hash>" },
  "message": "first save",
  "parent": null,
  "schemaVersion": 1,
  "taskId": null,
  "timestamp": "2026-12-17T20:00:00.000Z"
}
```

| Field           | Type             | Meaning                                  |
| --------------- | ---------------- | ---------------------------------------- |
| `schemaVersion` | number           | `1`                                      |
| `parent`        | hash or `null`   | previous save on the branch              |
| `taskId`        | string or `null` | task active on the branch when saving    |
| `branch`        | string           | branch the save was made on              |
| `message`       | string           | trimmed, non-empty                       |
| `author`        | string           | `user.name` from the global config       |
| `timestamp`     | string           | ISO 8601, UTC                            |
| `files`         | object           | path → blob hash, for every tracked file |

Paths in `files` are relative to the project root, use `/` as separator, and never include
`.holt/` or anything `.holtignore` excludes. Empty directories are not recorded.

## `tasks.json`

```json
{
  "schemaVersion": 1,
  "nextId": 2,
  "tasks": [
    {
      "id": "1",
      "title": "Login page",
      "type": "feat",
      "status": "doing",
      "branch": "task-1",
      "createdAt": "…",
      "updatedAt": "…",
      "completedAt": "…"
    }
  ]
}
```

`type` is one of `feat`, `fix`, `chore`, `refactor`, `doc`; `status` is `todo`, `doing` or `done`.
`completedAt` is present only on finished tasks. Ids are never reused.

## `releases.json`

```json
{
  "schemaVersion": 1,
  "releases": [
    {
      "version": "v1.0.0",
      "createdAt": "…",
      "save": "<hash of the main save released>",
      "taskIds": ["1", "2"],
      "changelog": "## v1.0.0\n\n### Features\n- Login page\n"
    }
  ]
}
```

## Writes and locking

- Every file is written to a temporary sibling, then renamed over the target.
- A process mutating a project creates `.holt/holt.lock` with exclusive-create semantics and
  removes it when done; others wait briefly, then fail with `LOCKED`.
- `holt init` builds the `.holt` directory under a temporary name and renames it into place.
