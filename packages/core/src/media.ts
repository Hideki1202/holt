import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rm, stat } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { HoltError } from './errors.js';
import { isNodeError, isRecord, writeFileAtomic } from './storage/fs-utils.js';

/**
 * An image attached to a project (its cover) or to the profile (the avatar):
 * a file copied into Holt's own folder, or a web address kept as is.
 */
export type ImageRef =
  | {
      kind: 'file';
      /** Relative to the folder that owns it (`.holt/` or `~/.holt/`), with `/`. */
      file: string;
      mime: string;
      /** SHA-256 of the bytes; changes whenever the image does. */
      hash: string;
    }
  | { kind: 'url'; url: string };

export interface ImageData {
  mime: string;
  data: Buffer;
}

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

const MIME_BY_EXTENSION: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

/** Checks the file really is the image its extension claims. */
function matchesSignature(mime: string, data: Buffer): boolean {
  const starts = (...bytes: number[]) => bytes.every((byte, index) => data[index] === byte);
  switch (mime) {
    case 'image/png':
      return starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
    case 'image/jpeg':
      return starts(0xff, 0xd8, 0xff);
    case 'image/gif':
      return data.subarray(0, 6).toString('ascii').startsWith('GIF8');
    case 'image/webp':
      return (
        data.subarray(0, 4).toString('ascii') === 'RIFF' &&
        data.subarray(8, 12).toString('ascii') === 'WEBP'
      );
    default:
      return false;
  }
}

/** Accepts `http(s)://` addresses only, so nothing else can be loaded by the app. */
export function parseWebUrl(value: string, what = 'The address'): string {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new HoltError('INVALID_ARGUMENT', `${what} is not a valid URL.`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new HoltError('INVALID_ARGUMENT', `${what} must start with http:// or https://.`);
  }
  return url.toString();
}

const isWebAddress = (value: string) => /^https?:\/\//i.test(value.trim());

/**
 * Imports an image from a local path (copied into `folder/media/`, named by
 * its hash) or keeps an `http(s)` URL. Previous copies with the same `name`
 * are removed, so a folder only ever holds the current image.
 */
export async function importImage(
  source: string,
  options: { cwd: string; folder: string; name: string },
): Promise<ImageRef> {
  const value = source.trim();
  if (value === '') throw new HoltError('INVALID_ARGUMENT', 'Give an image path or URL.');
  if (isWebAddress(value)) return { kind: 'url', url: parseWebUrl(value, 'The image URL') };

  const path = resolve(options.cwd, value);
  const extension = extname(path).toLowerCase();
  const mime = MIME_BY_EXTENSION[extension];
  if (!mime) {
    throw new HoltError(
      'INVALID_ARGUMENT',
      `${extension || 'This file'} is not a supported image.`,
      {
        hint: 'Use a PNG, JPEG, WebP or GIF file.',
      },
    );
  }
  let info: Awaited<ReturnType<typeof stat>>;
  try {
    info = await stat(path);
  } catch (error) {
    if (isNodeError(error, 'ENOENT'))
      throw new HoltError('INVALID_ARGUMENT', `${path} does not exist.`);
    throw error;
  }
  if (!info.isFile()) throw new HoltError('INVALID_ARGUMENT', `${path} is not a file.`);
  if (info.size > MAX_IMAGE_BYTES) {
    throw new HoltError('INVALID_ARGUMENT', 'The image is larger than 10 MB.');
  }
  const data = await readFile(path);
  if (!matchesSignature(mime, data)) {
    throw new HoltError('INVALID_ARGUMENT', `${path} is not a valid ${extension.slice(1)} image.`);
  }

  const hash = createHash('sha256').update(data).digest('hex');
  const mediaDir = join(options.folder, 'media');
  const fileName = `${options.name}-${hash.slice(0, 16)}${extension === '.jpeg' ? '.jpg' : extension}`;
  await mkdir(mediaDir, { recursive: true });
  await writeFileAtomic(join(mediaDir, fileName), data);
  await removeOtherCopies(mediaDir, options.name, fileName);
  return { kind: 'file', file: `media/${fileName}`, mime, hash };
}

/** Deletes the copies of an image (`name-*`) except `keep`. */
export async function removeOtherCopies(mediaDir: string, name: string, keep?: string) {
  let entries: string[];
  try {
    entries = await readdir(mediaDir);
  } catch (error) {
    if (isNodeError(error, 'ENOENT')) return;
    throw error;
  }
  await Promise.all(
    entries
      .filter((entry) => entry.startsWith(`${name}-`) && entry !== keep)
      .map((entry) => rm(join(mediaDir, entry), { force: true })),
  );
}

/** Reads a stored image file; `null` when it went missing. */
export async function readImageFile(folder: string, ref: ImageRef): Promise<ImageData | null> {
  if (ref.kind !== 'file') return null;
  const path = resolve(folder, ...ref.file.split('/'));
  if (!path.startsWith(resolve(folder))) return null;
  try {
    return { mime: ref.mime, data: await readFile(path) };
  } catch (error) {
    if (isNodeError(error, 'ENOENT')) return null;
    throw error;
  }
}

/** Validates an image reference read back from a JSON file. */
export function parseImageRef(value: unknown): ImageRef | undefined {
  if (!isRecord(value)) return undefined;
  if (value.kind === 'url' && typeof value.url === 'string') return { kind: 'url', url: value.url };
  if (
    value.kind === 'file' &&
    typeof value.file === 'string' &&
    /^media\/[\w.-]+$/.test(value.file) &&
    typeof value.mime === 'string' &&
    Object.values(MIME_BY_EXTENSION).includes(value.mime) &&
    typeof value.hash === 'string'
  ) {
    return { kind: 'file', file: value.file, mime: value.mime, hash: value.hash };
  }
  return undefined;
}

// ── Text fields shared by the profile and projects ──

export function normalizeText(value: string, what: string, max: number): string {
  const text = value.trim();
  if (text.length > max) {
    throw new HoltError('INVALID_ARGUMENT', `${what} must be at most ${max} characters.`);
  }
  return text;
}

/** `"web, cli , web"` or `["web","cli"]` → `["web", "cli"]`: trimmed, unique, at most 10. */
export function normalizeTags(value: string | readonly string[]): string[] {
  const list = typeof value === 'string' ? value.split(',') : [...value];
  const tags: string[] = [];
  for (const raw of list) {
    const tag = raw.trim();
    if (tag === '') continue;
    if (tag.length > 30)
      throw new HoltError('INVALID_ARGUMENT', `Tag "${tag}" is longer than 30 characters.`);
    if (!tags.some((existing) => existing.toLowerCase() === tag.toLowerCase())) tags.push(tag);
  }
  if (tags.length > 10) throw new HoltError('INVALID_ARGUMENT', 'Use at most 10 tags.');
  return tags;
}
