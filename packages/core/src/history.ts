import type { Hash } from './objects/format.js';
import type { Save } from './snapshot.js';

/** Loads a save by hash; usually `repository.readSave`. */
export type SaveLoader = (hash: Hash) => Promise<Save>;

/** Every save reachable from `start` through any parent, `start` included. */
export async function ancestors(load: SaveLoader, start: Hash): Promise<Set<Hash>> {
  const seen = new Set<Hash>();
  const queue: Hash[] = [start];
  for (let hash = queue.shift(); hash !== undefined; hash = queue.shift()) {
    if (seen.has(hash)) continue;
    seen.add(hash);
    queue.push(...(await load(hash)).parents);
  }
  return seen;
}

/** True when `ancestor` is `descendant` or one of its ancestors. */
export async function isAncestor(
  load: SaveLoader,
  ancestor: Hash,
  descendant: Hash,
): Promise<boolean> {
  if (ancestor === descendant) return true;
  return (await ancestors(load, descendant)).has(ancestor);
}

/**
 * The nearest save both histories share (breadth-first from `b`), or `null`
 * when they have none. It is the "base" of a three-way merge.
 */
export async function mergeBase(load: SaveLoader, a: Hash, b: Hash): Promise<Hash | null> {
  const fromA = await ancestors(load, a);
  const seen = new Set<Hash>();
  const queue: Hash[] = [b];
  for (let hash = queue.shift(); hash !== undefined; hash = queue.shift()) {
    if (fromA.has(hash)) return hash;
    if (seen.has(hash)) continue;
    seen.add(hash);
    queue.push(...(await load(hash)).parents);
  }
  return null;
}
