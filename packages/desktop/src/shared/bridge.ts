/**
 * What the preload script exposes to the window as `window.holt`. The
 * window never gets Node or Electron: only these functions.
 */
export interface HoltBridge {
  /** Runs one action of `@holt/actions` in the main process. Resolves to an `ActionResult`. */
  invoke(name: string, input?: unknown): Promise<unknown>;
  /** Native folder picker; `null` when cancelled. */
  pickFolder(): Promise<string | null>;
  /** Native image picker (PNG, JPEG, WebP, GIF); `null` when cancelled. */
  pickImage(): Promise<string | null>;
  /** Watches one project folder (or none) for changes made outside the app. */
  watch(projectId: string | null): Promise<void>;
  /** The project requested on the command line (`holt ui` inside a project), once. */
  initialProject(): Promise<string | null>;
  /** Called when projects or the watched project change on disk. Returns an unsubscribe function. */
  onChanged(callback: (scope: 'projects' | 'project') => void): () => void;
  /** Called when another `holt ui` asks this window to show a project. */
  onOpenProject(callback: (projectId: string) => void): () => void;
  platform: string;
}

export const CHANNELS = {
  invoke: 'holt:invoke',
  pickFolder: 'holt:pick-folder',
  pickImage: 'holt:pick-image',
  watch: 'holt:watch',
  initialProject: 'holt:initial-project',
  changed: 'holt:changed',
  openProject: 'holt:open-project',
} as const;
