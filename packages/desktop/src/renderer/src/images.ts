import type { ImageRef } from '@holt/core';
import { useEffect, useState } from 'react';
import { call } from './api';

/** Stored images by owner and content hash, so each one is fetched once. */
const cache = new Map<string, Promise<string | null>>();

/**
 * The `src` for a project cover (`projectId`) or the profile avatar: web
 * addresses are used directly, stored files are fetched once as data URLs.
 */
export function useImageSrc(ref: ImageRef | null | undefined, projectId?: string): string | null {
  const key = ref?.kind === 'file' ? `${projectId ?? 'avatar'}:${ref.hash}` : null;
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    if (!key) {
      setSrc(null);
      return;
    }
    let cached = cache.get(key);
    if (!cached) {
      cached = call('getImage', projectId ? { projectId } : {}).then(
        (payload) => payload?.src ?? null,
        () => null,
      );
      cache.set(key, cached);
    }
    let active = true;
    void cached.then((value) => {
      if (active) setSrc(value);
    });
    return () => {
      active = false;
    };
  }, [key, projectId]);

  if (ref?.kind === 'url') return ref.url;
  return key ? src : null;
}

/** A stable gradient (0, 1 or 2) from Holt's palette, for covers without an image. */
export function toneFor(id: string): number {
  let hash = 0;
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return hash % 3;
}
