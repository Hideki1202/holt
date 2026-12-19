import { mkdir } from 'node:fs/promises';
import { homedir, userInfo } from 'node:os';
import { join, resolve } from 'node:path';
import { DEFAULT_UI_PORT, HOLT_HOME_ENV, SCHEMA_VERSION } from '../constants.js';
import { HoltError } from '../errors.js';
import {
  type ImageData,
  type ImageRef,
  importImage,
  normalizeText,
  parseImageRef,
  parseWebUrl,
  readImageFile,
  removeOtherCopies,
} from '../media.js';
import { isRecord, readJsonIfExists, writeJsonAtomic } from './fs-utils.js';

const MAX_BIO = 280;

import { withLock } from './lock.js';

/** A project the user ran `holt init` in, as listed by the dashboard. */
export interface RegisteredProject {
  id: string;
  name: string;
  /** Absolute path of the project root. */
  path: string;
  createdAt: string;
  lastActivityAt: string;
}

export interface Registry {
  schemaVersion: number;
  projects: RegisteredProject[];
}

export const THEMES = ['dark', 'light', 'system'] as const;
export type Theme = (typeof THEMES)[number];

/** Settings `holt config` can read and change. */
export const BACKDROPS = ['neutral', 'color'] as const;
/** What sits behind the app's glass surfaces: a neutral or a colorful wash. */
export type Backdrop = (typeof BACKDROPS)[number];

export const CONFIG_KEYS = [
  'user.name',
  'user.bio',
  'user.link',
  'ui.port',
  'ui.theme',
  'ui.backdrop',
] as const;
export type ConfigKey = (typeof CONFIG_KEYS)[number];

export function isConfigKey(key: string): key is ConfigKey {
  return (CONFIG_KEYS as readonly string[]).includes(key);
}

function assertConfigKey(key: string): asserts key is ConfigKey {
  if (!isConfigKey(key)) {
    throw new HoltError('INVALID_ARGUMENT', `Unknown setting "${key}".`, {
      hint: `Settings: ${CONFIG_KEYS.join(', ')}.`,
    });
  }
}

export function getConfigValue(config: GlobalConfig, key: string): string {
  assertConfigKey(key);
  switch (key) {
    case 'user.name':
      return config.user.name;
    case 'user.bio':
      return config.user.bio;
    case 'user.link':
      return config.user.link;
    case 'ui.backdrop':
      return config.ui.backdrop;
    case 'ui.port':
      return String(config.ui.port);
    case 'ui.theme':
      return config.ui.theme;
  }
}

function isPort(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 65535;
}

export interface GlobalConfig {
  schemaVersion: number;
  user: UserProfile;
  ui: { port: number; theme: Theme; backdrop: Backdrop };
}

/** The person behind the portfolio page. */
export interface UserProfile {
  name: string;
  /** A short presentation; empty when unset. */
  bio: string;
  /** A personal site or profile; empty when unset. */
  link: string;
  avatar?: ImageRef;
}

export interface ProfileUpdate {
  name?: string;
  bio?: string;
  link?: string;
}

/** Resolves the global directory: `$HOLT_HOME`, else `~/.holt`. */
export function resolveHoltHome(env: NodeJS.ProcessEnv = process.env): string {
  const override = env[HOLT_HOME_ENV];
  return override ? resolve(override) : join(homedir(), '.holt');
}

function defaultUserName(): string {
  try {
    return userInfo().username || 'unknown';
  } catch {
    return 'unknown';
  }
}

export function defaultGlobalConfig(): GlobalConfig {
  return {
    schemaVersion: SCHEMA_VERSION,
    user: { name: defaultUserName(), bio: '', link: '' },
    ui: { port: DEFAULT_UI_PORT, theme: 'dark', backdrop: 'color' },
  };
}

/** Paths are compared case-insensitively where the file system is. */
function samePath(a: string, b: string): boolean {
  const ignoreCase = process.platform === 'win32' || process.platform === 'darwin';
  return ignoreCase ? a.toLowerCase() === b.toLowerCase() : a === b;
}

function checkSchema(value: Record<string, unknown>, file: string): void {
  const version = value.schemaVersion;
  if (typeof version !== 'number') {
    throw new HoltError('CORRUPT_DATA', `${file} has no schemaVersion.`);
  }
  if (version > SCHEMA_VERSION) {
    throw new HoltError('UNSUPPORTED_SCHEMA', `${file} was written by a newer version of Holt.`, {
      hint: 'Update Holt to read it.',
    });
  }
}

function parseProject(value: unknown, file: string): RegisteredProject {
  if (
    !isRecord(value) ||
    typeof value.id !== 'string' ||
    typeof value.name !== 'string' ||
    typeof value.path !== 'string' ||
    typeof value.createdAt !== 'string' ||
    typeof value.lastActivityAt !== 'string'
  ) {
    throw new HoltError('CORRUPT_DATA', `${file} has an invalid project entry.`);
  }
  return {
    id: value.id,
    name: value.name,
    path: value.path,
    createdAt: value.createdAt,
    lastActivityAt: value.lastActivityAt,
  };
}

/**
 * The global, per-user directory (`~/.holt`): the registry of every local
 * project and the user's preferences. Writes go through a lock, because
 * several projects may update the registry at the same time.
 */
export class GlobalStore {
  readonly home: string;

  constructor(home: string) {
    this.home = resolve(home);
  }

  static fromEnv(env: NodeJS.ProcessEnv = process.env): GlobalStore {
    return new GlobalStore(resolveHoltHome(env));
  }

  get registryPath(): string {
    return join(this.home, 'registry.json');
  }

  get configPath(): string {
    return join(this.home, 'config.json');
  }

  private get lockPath(): string {
    return join(this.home, 'global.lock');
  }

  async readRegistry(): Promise<Registry> {
    const value = await readJsonIfExists(this.registryPath);
    if (value === undefined) return { schemaVersion: SCHEMA_VERSION, projects: [] };
    if (!isRecord(value) || !Array.isArray(value.projects)) {
      throw new HoltError('CORRUPT_DATA', `${this.registryPath} is not a valid registry.`);
    }
    checkSchema(value, this.registryPath);
    return {
      schemaVersion: SCHEMA_VERSION,
      projects: value.projects.map((project) => parseProject(project, this.registryPath)),
    };
  }

  /** Reads the preferences, filling anything missing with defaults. */
  async readConfig(): Promise<GlobalConfig> {
    const defaults = defaultGlobalConfig();
    const value = await readJsonIfExists(this.configPath);
    if (value === undefined) return defaults;
    if (!isRecord(value)) {
      throw new HoltError('CORRUPT_DATA', `${this.configPath} is not a valid config.`);
    }
    checkSchema(value, this.configPath);
    const user = isRecord(value.user) ? value.user : {};
    const ui = isRecord(value.ui) ? value.ui : {};
    const theme = ui.theme === 'light' || ui.theme === 'system' ? ui.theme : defaults.ui.theme;
    const avatar = parseImageRef(user.avatar);
    return {
      schemaVersion: SCHEMA_VERSION,
      user: {
        name: typeof user.name === 'string' && user.name ? user.name : defaults.user.name,
        bio: typeof user.bio === 'string' ? user.bio : '',
        link: typeof user.link === 'string' ? user.link : '',
        ...(avatar ? { avatar } : {}),
      },
      ui: {
        port: isPort(ui.port) ? ui.port : defaults.ui.port,
        theme,
        backdrop: ui.backdrop === 'neutral' ? 'neutral' : defaults.ui.backdrop,
      },
    };
  }

  async writeConfig(config: GlobalConfig): Promise<void> {
    await this.mutate(async () => {
      await writeJsonAtomic(this.configPath, { ...config, schemaVersion: SCHEMA_VERSION });
    });
  }

  /** Validates and stores one setting, e.g. `setConfigValue('user.name', 'Ada')`. */
  async setConfigValue(key: string, value: string): Promise<GlobalConfig> {
    assertConfigKey(key);
    return this.mutate(async () => {
      const config = await this.readConfig();
      const text = value.trim();
      switch (key) {
        case 'user.name':
          if (text === '' || text.length > 100) {
            throw new HoltError('INVALID_ARGUMENT', 'user.name must be 1 to 100 characters.');
          }
          config.user.name = text;
          break;
        case 'user.bio':
          config.user.bio = normalizeText(text, 'user.bio', MAX_BIO);
          break;
        case 'user.link':
          config.user.link = text === '' ? '' : parseWebUrl(text, 'user.link');
          break;
        case 'ui.backdrop':
          if (!BACKDROPS.includes(text as Backdrop)) {
            throw new HoltError(
              'INVALID_ARGUMENT',
              `ui.backdrop must be one of: ${BACKDROPS.join(', ')}.`,
            );
          }
          config.ui.backdrop = text as Backdrop;
          break;
        case 'ui.port': {
          const port = Number(text);
          if (!isPort(port)) {
            throw new HoltError(
              'INVALID_ARGUMENT',
              'ui.port must be a whole number from 1 to 65535.',
            );
          }
          config.ui.port = port;
          break;
        }
        case 'ui.theme':
          if (!THEMES.includes(text as Theme)) {
            throw new HoltError(
              'INVALID_ARGUMENT',
              `ui.theme must be one of: ${THEMES.join(', ')}.`,
            );
          }
          config.ui.theme = text as Theme;
          break;
      }
      await writeJsonAtomic(this.configPath, config);
      return config;
    });
  }

  /** Changes the profile fields given; an empty bio or link clears it. */
  async updateProfile(update: ProfileUpdate): Promise<GlobalConfig> {
    return this.mutate(async () => {
      const config = await this.readConfig();
      if (update.name !== undefined) {
        const name = update.name.trim();
        if (name === '' || name.length > 100) {
          throw new HoltError('INVALID_ARGUMENT', 'The name must be 1 to 100 characters.');
        }
        config.user.name = name;
      }
      if (update.bio !== undefined) config.user.bio = normalizeText(update.bio, 'The bio', MAX_BIO);
      if (update.link !== undefined) {
        config.user.link = update.link.trim() === '' ? '' : parseWebUrl(update.link, 'The link');
      }
      await writeJsonAtomic(this.configPath, config);
      return config;
    });
  }

  /** Sets the avatar from a local image (copied into `~/.holt/media/`) or a URL. */
  async setAvatar(source: string, cwd: string): Promise<GlobalConfig> {
    return this.mutate(async () => {
      const avatar = await importImage(source, { cwd, folder: this.home, name: 'avatar' });
      const config = await this.readConfig();
      config.user.avatar = avatar;
      if (avatar.kind === 'url') await removeOtherCopies(join(this.home, 'media'), 'avatar');
      await writeJsonAtomic(this.configPath, config);
      return config;
    });
  }

  async clearAvatar(): Promise<GlobalConfig> {
    return this.mutate(async () => {
      const config = await this.readConfig();
      delete config.user.avatar;
      await removeOtherCopies(join(this.home, 'media'), 'avatar');
      await writeJsonAtomic(this.configPath, config);
      return config;
    });
  }

  /** The avatar's bytes when it is a stored file; `null` for a URL or no avatar. */
  async readAvatar(): Promise<ImageData | null> {
    const { avatar } = (await this.readConfig()).user;
    return avatar ? readImageFile(this.home, avatar) : null;
  }

  /**
   * Adds a project to the registry, or refreshes it when its id or path is
   * already listed. Keeps the original `createdAt`.
   */
  async upsertProject(project: RegisteredProject): Promise<RegisteredProject> {
    return this.mutate(async () => {
      const registry = await this.readRegistry();
      const index = registry.projects.findIndex(
        (entry) => entry.id === project.id || samePath(entry.path, project.path),
      );
      const existing = index === -1 ? undefined : registry.projects[index];
      const next = { ...project, createdAt: existing?.createdAt ?? project.createdAt };
      if (index === -1) registry.projects.push(next);
      else registry.projects[index] = next;
      await writeJsonAtomic(this.registryPath, registry);
      return next;
    });
  }

  async findProject(id: string): Promise<RegisteredProject | undefined> {
    return (await this.readRegistry()).projects.find((entry) => entry.id === id);
  }

  async removeProject(id: string): Promise<boolean> {
    return this.mutate(async () => {
      const registry = await this.readRegistry();
      const projects = registry.projects.filter((entry) => entry.id !== id);
      if (projects.length === registry.projects.length) return false;
      await writeJsonAtomic(this.registryPath, { ...registry, projects });
      return true;
    });
  }

  private async mutate<T>(fn: () => Promise<T>): Promise<T> {
    await mkdir(this.home, { recursive: true });
    return withLock(this.lockPath, fn);
  }
}
