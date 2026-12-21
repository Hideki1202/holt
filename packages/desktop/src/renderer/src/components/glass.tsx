import {
  type CSSProperties,
  createContext,
  type HTMLAttributes,
  type ReactNode,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createGlassScene } from '../vendor/liquid-glass/liquid-glass.js';

type Scene = ReturnType<typeof createGlassScene>;

/** The approved recipe of the Liquid Glass material; do not tune per component. */
const MATERIAL = { strength: 1, edgeWidth: 1.2, edgeProfile: 'extended' } as const;

const SceneContext = createContext<Scene | null>(null);

/**
 * A region with a backdrop and glass surfaces above it. `backdrop` is the
 * presentational content behind the glass (images, washes, decoration): the
 * material refracts a synchronized copy of it. Real, interactive content goes
 * in the surfaces (`children`), never in the backdrop.
 */
export function GlassStage({
  backdrop,
  children,
  backdropKey,
  colorful,
  className = '',
  style,
}: {
  backdrop: ReactNode;
  /** Changes whenever the backdrop content changes (e.g. the image URLs). */
  backdropKey: string;
  children: ReactNode;
  /** Colorful wash behind the glass, or the neutral variant. */
  colorful: boolean;
  className?: string;
  style?: CSSProperties;
}) {
  const stageRef = useRef<HTMLDivElement>(null);
  const sourceRef = useRef<HTMLDivElement>(null);
  const [scene, setScene] = useState<Scene | null>(null);

  useEffect(() => {
    const stage = stageRef.current;
    const source = sourceRef.current;
    if (!stage || !source) return;
    const created = createGlassScene({
      stage,
      source,
      themeRoot: document.documentElement,
      adaptToPhotos: true,
    });
    setScene(created);
    // Photos decode after mount: refresh the copy behind the glass when they do.
    const refresh = () => created.refresh(true);
    const images = [...source.querySelectorAll('img')];
    for (const image of images) image.addEventListener('load', refresh);
    return () => {
      for (const image of images) image.removeEventListener('load', refresh);
      setScene(null);
      created.destroy();
    };
  }, []);

  // New images (a cover was just set) also need a fresh copy once loaded.
  // biome-ignore lint/correctness/useExhaustiveDependencies: backdropKey stands for the backdrop
  useEffect(() => {
    if (!scene || !sourceRef.current) return;
    const refresh = () => scene.refresh(true);
    const images = [...sourceRef.current.querySelectorAll('img')];
    for (const image of images) {
      if (image.complete) continue;
      image.addEventListener('load', refresh, { once: true });
    }
    scene.refresh(true);
  }, [scene, backdropKey]);

  return (
    <div
      ref={stageRef}
      className={`glass-scene ${className}`}
      data-glass-backdrop={colorful ? 'aurora' : 'none'}
      style={style}
    >
      <div ref={sourceRef} className="glass-source">
        {backdrop}
      </div>
      <SceneContext.Provider value={scene}>{children}</SceneContext.Provider>
    </div>
  );
}

type SurfaceProps = {
  /** Corner radius in px; 999 makes a capsule or a circle. */
  radius: number;
  className?: string;
  contentClassName?: string;
  children: ReactNode;
} & (
  | ({ as?: 'div' } & HTMLAttributes<HTMLDivElement>)
  | ({ as: 'button' } & React.ButtonHTMLAttributes<HTMLButtonElement>)
);

/** One glass surface: optical material, sharp content above it, and the rim. */
export function GlassSurface({
  radius,
  className = '',
  contentClassName = '',
  children,
  style,
  as = 'div',
  ...props
}: SurfaceProps) {
  const scene = useContext(SceneContext);
  const materialRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!scene || !materialRef.current) return;
    const surface = scene.add(materialRef.current, MATERIAL);
    return () => surface.destroy();
  }, [scene]);

  const shared = {
    className: `liquid-glass ${className}`,
    style: { ...style, '--glass-radius': `${radius}px` } as CSSProperties,
  };
  // Buttons may only hold phrasing content; other hosts get a block container.
  const Content = as === 'button' ? 'span' : 'div';
  const layers = (
    <>
      <span ref={materialRef} className="glass-material" aria-hidden="true" />
      <Content className={`glass-content ${contentClassName}`}>{children}</Content>
      <span className="glass-rim" aria-hidden="true" />
    </>
  );
  if (as === 'button') {
    return (
      <button
        type="button"
        {...(props as React.ButtonHTMLAttributes<HTMLButtonElement>)}
        {...shared}
      >
        {layers}
      </button>
    );
  }
  return (
    <div {...(props as HTMLAttributes<HTMLDivElement>)} {...shared}>
      {layers}
    </div>
  );
}

/**
 * A pressable state layer on top of a glass surface (e.g. a button inside a
 * glass card): translucent fill and its own rim, without filtering the
 * backdrop again.
 */
export function GlassChip({
  children,
  className = '',
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" className={`glass-chip ${className}`} {...props}>
      <span className="glass-chip-label">{children}</span>
      <span className="glass-rim" aria-hidden="true" />
    </button>
  );
}

/** The scene of the nearest `GlassStage`, e.g. to `refresh()` after scrolling. */
export function useGlassScene(): Scene | null {
  return useContext(SceneContext);
}

// ── Switcher: tabs or a segmented choice, with a sliding glass indicator ──

export interface SwitcherItem<T extends string> {
  value: T;
  label: ReactNode;
}

export function GlassSwitcher<T extends string>({
  items,
  value,
  onChange,
  label,
  role = 'tablist',
  className = '',
}: {
  items: readonly SwitcherItem<T>[];
  value: T;
  onChange(value: T): void;
  label: string;
  /** `tablist` for navigation, `radiogroup` for a choice of value. */
  role?: 'tablist' | 'radiogroup';
  className?: string;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const [indicator, setIndicator] = useState<{ left: number; width: number } | null>(null);
  const itemRole = role === 'tablist' ? 'tab' : 'radio';

  // Re-measure whenever the active item or the items change.
  // biome-ignore lint/correctness/useExhaustiveDependencies: value and items drive the measurement
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const measure = () => {
      const active = list.querySelector<HTMLElement>('[data-active="true"]');
      setIndicator(active ? { left: active.offsetLeft, width: active.offsetWidth } : null);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    return () => observer.disconnect();
  }, [value, items]);

  function onKeyDown(event: React.KeyboardEvent) {
    const index = items.findIndex((item) => item.value === value);
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = items[(index + step + items.length) % items.length];
    if (!next) return;
    onChange(next.value);
    requestAnimationFrame(() =>
      listRef.current?.querySelector<HTMLElement>('[data-active="true"]')?.focus(),
    );
  }

  return (
    <GlassSurface radius={999} className={`glass-switcher ${className}`}>
      {/* The role is tablist or radiogroup (both interactive, both take a label); the linter
          cannot see through the variable. Arrow keys are handled for the whole group. */}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: role is tablist or radiogroup */}
      {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: role is tablist or radiogroup */}
      <div
        ref={listRef}
        role={role}
        aria-label={label}
        className="glass-switcher-list"
        onKeyDown={onKeyDown}
      >
        {indicator && (
          <span
            className="glass-switcher-indicator"
            style={{ left: indicator.left, width: indicator.width }}
            aria-hidden="true"
          >
            <span className="glass-rim" />
          </span>
        )}
        {items.map((item) => {
          const active = item.value === value;
          return (
            // biome-ignore lint/a11y/useAriaPropsSupportedByRole: role is tab (aria-selected) or radio (aria-checked)
            <button
              key={item.value}
              type="button"
              role={itemRole}
              aria-selected={itemRole === 'tab' ? active : undefined}
              aria-checked={itemRole === 'radio' ? active : undefined}
              tabIndex={active ? 0 : -1}
              data-active={active}
              className="glass-switcher-item"
              onClick={() => onChange(item.value)}
            >
              {item.label}
            </button>
          );
        })}
      </div>
    </GlassSurface>
  );
}

// ── Select: a glass trigger and a glass listbox (a native <select> cannot be glass) ──

export interface SelectOption<T extends string> {
  value: T;
  label: string;
}

export function GlassSelect<T extends string>({
  value,
  options,
  onChange,
  label,
  className = '',
  disabled = false,
}: {
  value: T;
  options: readonly SelectOption<T>[];
  onChange(value: T): void;
  /** Accessible name of the control. */
  label: string;
  className?: string;
  disabled?: boolean;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [above, setAbove] = useState(false);
  const selectedIndex = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  );
  const [active, setActive] = useState(selectedIndex);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const selected = options[selectedIndex];

  useEffect(() => {
    if (!open) return;
    // Lift the glass panel holding the trigger, so the menu paints above its neighbors.
    const host = wrapperRef.current?.parentElement?.closest<HTMLElement>('.liquid-glass');
    host?.classList.add('glass-raised');
    const onPointerDown = (event: PointerEvent) => {
      if (!wrapperRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    listRef.current?.focus();
    return () => {
      host?.classList.remove('glass-raised');
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [open]);

  function openMenu() {
    if (disabled) return;
    const box = triggerRef.current?.getBoundingClientRect();
    const needed = options.length * 36 + 24;
    setAbove(Boolean(box && window.innerHeight - box.bottom < needed && box.top > needed));
    setActive(selectedIndex);
    setOpen(true);
  }

  function choose(index: number) {
    const option = options[index];
    if (option) onChange(option.value);
    setOpen(false);
    triggerRef.current?.focus();
  }

  function onTriggerKeyDown(event: React.KeyboardEvent) {
    if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) {
      event.preventDefault();
      openMenu();
    }
  }

  function onListKeyDown(event: React.KeyboardEvent) {
    const last = options.length - 1;
    const moves: Record<string, number> = {
      ArrowDown: Math.min(last, active + 1),
      ArrowUp: Math.max(0, active - 1),
      Home: 0,
      End: last,
    };
    if (event.key in moves) {
      event.preventDefault();
      setActive(moves[event.key] as number);
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      choose(active);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
    } else if (event.key === 'Tab') {
      setOpen(false);
    }
  }

  return (
    <div ref={wrapperRef} className={`glass-select ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        className="glass-select-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-label={`${label}: ${selected?.label ?? ''}`}
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : openMenu())}
        onKeyDown={onTriggerKeyDown}
      >
        <span className="glass-select-value">{selected?.label}</span>
        <span className="glass-select-chevron" aria-hidden="true">
          ▾
        </span>
        <span className="glass-rim" aria-hidden="true" />
      </button>
      {open && (
        <GlassSurface radius={16} className={`glass-select-popup${above ? ' above' : ''}`}>
          <div
            ref={listRef}
            id={id}
            role="listbox"
            aria-label={label}
            tabIndex={-1}
            aria-activedescendant={`${id}-${active}`}
            className="glass-select-list"
            onKeyDown={onListKeyDown}
          >
            {options.map((option, index) => (
              // Options are not focusable on purpose: the listbox keeps focus and points at the
              // active option with aria-activedescendant, which also handles the keys.
              // biome-ignore lint/a11y/useKeyWithClickEvents: keys are handled by the listbox
              // biome-ignore lint/a11y/useFocusableInteractive: aria-activedescendant pattern
              <div
                key={option.value}
                id={`${id}-${index}`}
                role="option"
                aria-selected={option.value === value}
                className={`glass-option${index === active ? ' active' : ''}`}
                onMouseEnter={() => setActive(index)}
                onClick={() => choose(index)}
              >
                <span className="glass-option-check" aria-hidden="true">
                  {option.value === value ? '✓' : ''}
                </span>
                {option.label}
                <span className="glass-rim" aria-hidden="true" />
              </div>
            ))}
          </div>
        </GlassSurface>
      )}
    </div>
  );
}

/**
 * Soft glows in Holt's turquoise, blue and violet (grays in the neutral
 * variant): what the glass refracts. Presentational only.
 */
export function Glows({ className }: { className: string }) {
  return (
    <div className={className}>
      <span className="glow glow-a" />
      <span className="glow glow-b" />
      <span className="glow glow-c" />
    </div>
  );
}

/** The app-wide backdrop behind every glass panel. */
export function Wallpaper() {
  return <Glows className="wallpaper" />;
}
