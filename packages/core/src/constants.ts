/** Name of the per-project data directory. */
export const HOLT_DIR = '.holt';

/** Name of the ignore file at the project root. */
export const IGNORE_FILE = '.holtignore';

/** Branch created by `holt init`; tasks are merged back into it. */
export const DEFAULT_BRANCH = 'main';

/**
 * Version of every JSON document Holt writes (repo config, registry, tasks,
 * releases, saves). Bump it only together with a migration.
 */
export const SCHEMA_VERSION = 1;

/** Default port of the local UI server (`holt ui`). */
export const DEFAULT_UI_PORT = 4747;

/** Environment variable that relocates the global directory (default `~/.holt`). */
export const HOLT_HOME_ENV = 'HOLT_HOME';

/** Written by `holt init` when the project has no `.holtignore` yet. */
export const DEFAULT_IGNORE_TEMPLATE = `# Files and folders Holt should not track (same syntax as .gitignore).
.git/
node_modules/
dist/
build/
coverage/
*.log
.DS_Store
Thumbs.db
`;
