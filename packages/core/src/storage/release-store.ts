import { SCHEMA_VERSION } from '../constants.js';
import { HoltError } from '../errors.js';
import { isRecord, readJsonIfExists, writeJsonAtomic } from './fs-utils.js';

export interface Release {
  /** SemVer with a leading "v", e.g. `v1.2.0`. */
  version: string;
  createdAt: string;
  /** The `main` save the release points to. */
  save: string;
  taskIds: string[];
  /** The generated changelog, in Markdown. */
  changelog: string;
}

export interface ReleaseFile {
  schemaVersion: number;
  releases: Release[];
}

export function emptyReleaseFile(): ReleaseFile {
  return { schemaVersion: SCHEMA_VERSION, releases: [] };
}

/** `.holt/releases.json`. Release creation arrives in a later milestone. */
export class ReleaseStore {
  constructor(private readonly path: string) {}

  async read(): Promise<ReleaseFile> {
    const value = await readJsonIfExists(this.path);
    if (value === undefined) return emptyReleaseFile();
    if (!isRecord(value) || !Array.isArray(value.releases)) {
      throw new HoltError('CORRUPT_DATA', `${this.path} is not a valid release file.`);
    }
    if (typeof value.schemaVersion !== 'number' || value.schemaVersion > SCHEMA_VERSION) {
      throw new HoltError('UNSUPPORTED_SCHEMA', `${this.path} has an unsupported schemaVersion.`);
    }
    return { schemaVersion: SCHEMA_VERSION, releases: value.releases as Release[] };
  }

  async write(file: ReleaseFile): Promise<void> {
    await writeJsonAtomic(this.path, { ...file, schemaVersion: SCHEMA_VERSION });
  }
}
