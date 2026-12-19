import type {
  ActionInput,
  ActionName,
  ActionOutput,
  ActionResult,
  SerializedError,
} from '@holt/actions';
import type { HoltBridge } from '../../shared/bridge';

declare global {
  interface Window {
    holt?: HoltBridge;
  }
}

/** A failed action, with the core's error code so screens can react to it. */
export class ApiError extends Error {
  readonly code: string;
  readonly hint: string | undefined;
  readonly paths: string[];

  constructor(error: SerializedError) {
    super(error.message);
    this.code = error.code;
    this.hint = error.hint;
    this.paths = error.details?.paths ?? [];
  }
}

/**
 * The same interface also runs in a browser (`holt ui --browser`), served
 * by `@holt/server`. There, actions go over HTTP with the token from the URL.
 */
function browserBridge(): HoltBridge {
  const fromHash = new URLSearchParams(location.hash.slice(1)).get('token');
  if (fromHash) {
    sessionStorage.setItem('holt-token', fromHash);
    history.replaceState(null, '', location.pathname);
  }
  const token = sessionStorage.getItem('holt-token') ?? '';
  const listeners = new Set<(scope: 'projects' | 'project') => void>();
  setInterval(() => {
    for (const listener of listeners) listener('project');
  }, 4000);

  return {
    async invoke(name, input) {
      const response = await fetch(`/api/actions/${name}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(input ?? {}),
      });
      const body = (await response.json()) as { value?: unknown; error?: SerializedError };
      return body.error ? { ok: false, error: body.error } : { ok: true, value: body.value };
    },
    async pickFolder() {
      return window.prompt('Full path of the project folder:')?.trim() || null;
    },
    async pickImage() {
      return window.prompt('Full path of the image file:')?.trim() || null;
    },
    async watch() {},
    async initialProject() {
      return null;
    },
    onChanged(callback) {
      listeners.add(callback);
      return () => listeners.delete(callback);
    },
    onOpenProject() {
      return () => undefined;
    },
    platform: 'browser',
  };
}

export const bridge: HoltBridge = window.holt ?? browserBridge();

export async function call<Name extends ActionName>(
  name: Name,
  input: ActionInput<Name>,
): Promise<ActionOutput<Name>> {
  const result = (await bridge.invoke(name, input)) as ActionResult<ActionOutput<Name>>;
  if (!result.ok) throw new ApiError(result.error);
  return result.value;
}
