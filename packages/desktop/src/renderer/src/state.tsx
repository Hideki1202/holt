import type { ActionInput, ActionName, ActionOutput } from '@holt/actions';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { ApiError, bridge, call } from './api';

// ── Refresh: bumps when data may have changed (an action ran, or the disk changed) ──

interface RefreshValue {
  version: number;
  refresh(): void;
}

const RefreshContext = createContext<RefreshValue>({ version: 0, refresh: () => undefined });

export function RefreshProvider({ children }: { children: ReactNode }) {
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion((value) => value + 1), []);
  useEffect(() => bridge.onChanged(() => refresh()), [refresh]);
  const value = useMemo(() => ({ version, refresh }), [version, refresh]);
  return <RefreshContext.Provider value={value}>{children}</RefreshContext.Provider>;
}

export const useRefresh = () => useContext(RefreshContext);

export interface Query<T> {
  data: T | undefined;
  error: ApiError | undefined;
  loading: boolean;
}

/** Runs an action and re-runs it whenever its input changes or a refresh happens. */
export function useQuery<Name extends ActionName>(
  name: Name,
  input: ActionInput<Name> | null,
): Query<ActionOutput<Name>> {
  const { version } = useRefresh();
  const [state, setState] = useState<Query<ActionOutput<Name>>>({
    data: undefined,
    error: undefined,
    loading: true,
  });
  const key = JSON.stringify(input);
  const latest = useRef(0);

  // `key` stands for `input`; `version` re-runs the query after refreshes.
  // biome-ignore lint/correctness/useExhaustiveDependencies: deliberate dependency list
  useEffect(() => {
    if (input === null) return;
    const ticket = ++latest.current;
    setState((previous) => ({ ...previous, loading: true }));
    call(name, input).then(
      (data) => {
        if (ticket === latest.current) setState({ data, error: undefined, loading: false });
      },
      (error: unknown) => {
        if (ticket !== latest.current) return;
        const apiError =
          error instanceof ApiError
            ? error
            : new ApiError({ code: 'INTERNAL', message: String(error) });
        setState({ data: undefined, error: apiError, loading: false });
      },
    );
  }, [name, key, version]);

  return state;
}

// ── Toasts ──

export interface Toast {
  id: number;
  kind: 'success' | 'error' | 'info';
  title: string;
  detail?: string | undefined;
  paths?: string[] | undefined;
}

interface ToastValue {
  toasts: Toast[];
  notify(toast: Omit<Toast, 'id'>): void;
  dismiss(id: number): void;
}

const ToastContext = createContext<ToastValue>({
  toasts: [],
  notify: () => undefined,
  dismiss: () => undefined,
});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const next = useRef(1);
  const dismiss = useCallback((id: number) => {
    setToasts((list) => list.filter((toast) => toast.id !== id));
  }, []);
  const notify = useCallback(
    (toast: Omit<Toast, 'id'>) => {
      const id = next.current++;
      setToasts((list) => [...list.slice(-3), { ...toast, id }]);
      setTimeout(() => dismiss(id), toast.kind === 'error' ? 9000 : 4000);
    },
    [dismiss],
  );
  const value = useMemo(() => ({ toasts, notify, dismiss }), [toasts, notify, dismiss]);
  return <ToastContext.Provider value={value}>{children}</ToastContext.Provider>;
}

export const useToasts = () => useContext(ToastContext);

/**
 * Wraps a mutating action: tracks "busy", refreshes everything after it, and
 * reports errors as toasts unless `onError` handles them (return true).
 */
export function useMutation() {
  const { refresh } = useRefresh();
  const { notify } = useToasts();
  const [busy, setBusy] = useState(false);

  const run = useCallback(
    async <T,>(
      work: () => Promise<T>,
      options: { success?: string; onError?: (error: ApiError) => boolean } = {},
    ): Promise<T | undefined> => {
      setBusy(true);
      try {
        const result = await work();
        if (options.success) notify({ kind: 'success', title: options.success });
        return result;
      } catch (error) {
        const apiError =
          error instanceof ApiError
            ? error
            : new ApiError({ code: 'INTERNAL', message: String(error) });
        if (!options.onError?.(apiError)) {
          notify({
            kind: 'error',
            title: apiError.message,
            detail: apiError.hint,
            paths: apiError.paths,
          });
        }
        return undefined;
      } finally {
        setBusy(false);
        refresh();
      }
    },
    [notify, refresh],
  );

  return { run, busy };
}
