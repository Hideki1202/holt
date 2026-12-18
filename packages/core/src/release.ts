import { HoltError } from './errors.js';
import type { Task, TaskType } from './storage/task-store.js';

export const RELEASE_BUMPS = ['major', 'minor', 'patch'] as const;
export type ReleaseBump = (typeof RELEASE_BUMPS)[number];

export type Version = readonly [major: number, minor: number, patch: number];

const VERSION_PATTERN = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

/** Parses `v1.2.3` or `1.2.3`. Pre-release and build tags are not supported yet. */
export function parseVersion(text: string): Version | null {
  const match = VERSION_PATTERN.exec(text.trim());
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

export function formatVersion(version: Version): string {
  return `v${version.join('.')}`;
}

export function compareVersions(a: Version, b: Version): number {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

export function bumpVersion(version: Version, bump: ReleaseBump): Version {
  const [major, minor, patch] = version;
  if (bump === 'major') return [major + 1, 0, 0];
  if (bump === 'minor') return [major, minor + 1, 0];
  return [major, minor, patch + 1];
}

export function isReleaseBump(value: string): value is ReleaseBump {
  return (RELEASE_BUMPS as readonly string[]).includes(value);
}

/**
 * Works out the version of the next release from `bump` (`major`, `minor`,
 * `patch`) or an explicit version, which must be higher than `latest`.
 */
export function nextVersion(latest: Version | null, spec: string): Version {
  if (isReleaseBump(spec)) return bumpVersion(latest ?? [0, 0, 0], spec);
  const explicit = parseVersion(spec);
  if (!explicit) {
    throw new HoltError('INVALID_ARGUMENT', `"${spec}" is not a version.`, {
      hint: 'Use major, minor, patch or a version such as v1.2.0.',
    });
  }
  if (latest && compareVersions(explicit, latest) <= 0) {
    throw new HoltError(
      'INVALID_ARGUMENT',
      `${formatVersion(explicit)} is not higher than the latest release, ${formatVersion(latest)}.`,
    );
  }
  return explicit;
}

const SECTIONS: readonly { type: TaskType; title: string }[] = [
  { type: 'feat', title: 'Features' },
  { type: 'fix', title: 'Bug fixes' },
  { type: 'refactor', title: 'Refactoring' },
  { type: 'doc', title: 'Documentation' },
  { type: 'chore', title: 'Chores' },
];

/** `YYYY-MM-DD` in local time: the day the user actually cut the release. */
function localDate(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** The Markdown changelog of a release, grouped by task type. */
export function renderChangelog(version: string, date: Date, tasks: readonly Task[]): string {
  const lines = [`## ${version} (${localDate(date)})`];
  for (const section of SECTIONS) {
    const items = tasks.filter((task) => task.type === section.type);
    if (items.length === 0) continue;
    lines.push('', `### ${section.title}`, '');
    for (const task of items) lines.push(`- ${task.title} (#${task.id})`);
  }
  return `${lines.join('\n')}\n`;
}
