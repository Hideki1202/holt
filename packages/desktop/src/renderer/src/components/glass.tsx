import {
  type CSSProperties,
  createContext,
  type HTMLAttributes,
  type ReactNode,
  useContext,
  useEffect,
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
  const layers = (
    <>
      <span ref={materialRef} className="glass-material" aria-hidden="true" />
      <span className={`glass-content ${contentClassName}`}>{children}</span>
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
