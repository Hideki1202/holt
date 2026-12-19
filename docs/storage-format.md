# Storage format

This document is the contract for everything Holt writes to disk. Another implementation that
follows it can read and write Holt projects. Changes to it bump `SCHEMA_VERSION` (JSON files,
currently 1) or `SAVE_SCHEMA_VERSION` (save objects, currently 2).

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
  "user": {
    "name": "hideki",
    "bio": "I build developer tools.",
    "link": "https://example.com/",
    "avatar": {
      "kind": "file",
      "file": "media/avatar-1f2e3d4c5b6a7980.png",
      "mime": "image/png",
      "hash": "<sha-256>"
    }
  },
  "ui": { "port": 4747, "theme": "dark", "backdrop": "color" }
}
```

`theme` is `dark`, `light` or `system`; `backdrop` (behind the app's glass) is `color` or
`neutral`. `bio` and `link` are empty strings when unset; `avatar` is optional.

An **image reference** (`avatar` here, a project's `image` below) is either
`{ "kind": "url", "url": "https://…" }` or a file Holt copied into the owner's `media/` folder
(`~/.holt/media/` for the avatar, `.holt/media/` for a cover):
`{ "kind": "file", "file": "media/<name>-<first 16 hex of sha-256>.<ext>", "mime", "hash" }`.
Files are PNG, JPEG, WebP or GIF (checked by signature), at most 10 MB; replacing an image deletes
the previous copy.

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
    MERGE_HEAD        hash of the main save being merged, only while `task sync` waits on conflicts
    media/            the cover image, when one was set from a file
    holt.lock         present only while a process mutates the project
```

`.holt/config.json`

```json
{
  "schemaVersion": 1,
  "id": "2f0c6f0e-…",
  "name": "My project",
  "defaultBranch": "main",
  "createdAt": "2026-12-17T20:00:00.000Z",
  "description": "Landing page and docs",
  "link": "https://github.com/you/site",
  "tags": ["web", "typescript"],
  "image": { "kind": "url", "url": "https://example.com/cover.png" }
}
```

`name` doubles as the project's title. `description` (≤ 1000 characters), `link` (`http(s)`),
`tags` (≤ 10, each ≤ 30 characters) and `image` are optional and absent when unset.

### Branch names

`[A-Za-z0-9][A-Za-z0-9._-]{0,99}`, not `HEAD`, not ending in `.` or `.tmp`. The branch of task
`<id>` is `task-<id>`. It is created from `main` when the task starts, and is kept after the task
is done, so its history stays viewable.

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

Shown formatted here for reading; on disk it is a single line:

```json
{
  "author": "hideki",
  "branch": "main",
  "files": { "README.md": "<blob hash>", "src/index.ts": "<blob hash>" },
  "message": "first save",
  "parents": [],
  "schemaVersion": 2,
  "taskId": null,
  "timestamp": "2026-12-17T20:00:00.000Z"
}
```

| Field           | Type             | Meaning                                  |
| --------------- | ---------------- | ---------------------------------------- |
| `schemaVersion` | number           | `2`                                      |
| `parents`       | array of hashes  | previous saves (see below)               |
| `taskId`        | string or `null` | task active on the branch when saving    |
| `branch`        | string           | branch the save was made on              |
| `message`       | string           | trimmed, non-empty                       |
| `author`        | string           | `user.name` from the global config       |
| `timestamp`     | string           | ISO 8601, UTC                            |
| `files`         | object           | path → blob hash, for every tracked file |

Paths in `files` are relative to the project root, use `/` as separator, and never include
`.holt/` or anything `.holtignore` excludes. Empty directories are not recorded.

`parents` is empty for a branch's first save, holds one hash for a normal save, and two for a
merge. The first parent is always the branch's own previous save, so following first parents
gives the branch's history. A merge into `main` lists `[main, task]`; a `task sync` lists
`[task, main]`.

**Schema 1 saves** have `"parent": <hash or null>` instead of `parents`. They are never rewritten
(objects are immutable); readers convert them to `parents: []` or `[parent]`.

### Merging

`holt task done` merges file by file against the nearest common ancestor ("base"): a side that
left a file as it was in the base gives way to the side that changed it. When both sides changed
a file differently (including one deleting it), that file is a conflict and nothing is written.

`holt task sync` merges `main` into the task. Without conflicts it writes the merge save at once.
With conflicts it writes the merged files, puts each conflicting text file between markers

```
<<<<<<< task-<id>
(task version)
=======
(main version)
>>>>>>> main
```

keeps the task's version of conflicting binary files, and writes `.holt/MERGE_HEAD`. The next
`holt save` uses it as the second parent and deletes it.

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
