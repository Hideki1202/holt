/** Anything with a `write` method: `process.stdout`, or a buffer in tests. */
export interface TextSink {
  write(text: string): unknown;
  isTTY?: boolean;
}

type Style = (text: string) => string;

export interface Palette {
  accent: Style;
  bold: Style;
  dim: Style;
  green: Style;
  red: Style;
  yellow: Style;
}

function ansi(open: string, close: string): Style {
  return (text) => `\x1b[${open}m${text}\x1b[${close}m`;
}

const plain: Style = (text) => text;

/** Holt's accent turquoise, #2DD4BF, as a 24-bit color. */
const ACCENT = '38;2;45;212;191';

/** Colors honor NO_COLOR and FORCE_COLOR, and default to on only for terminals. */
export function useColor(sink: TextSink, env: NodeJS.ProcessEnv): boolean {
  if ('NO_COLOR' in env && env.NO_COLOR !== '') return false;
  if (env.FORCE_COLOR !== undefined && env.FORCE_COLOR !== '0') return true;
  return sink.isTTY === true && env.TERM !== 'dumb';
}

export function createPalette(enabled: boolean): Palette {
  if (!enabled) {
    return { accent: plain, bold: plain, dim: plain, green: plain, red: plain, yellow: plain };
  }
  return {
    accent: ansi(ACCENT, '39'),
    bold: ansi('1', '22'),
    dim: ansi('2', '22'),
    green: ansi('32', '39'),
    red: ansi('31', '39'),
    yellow: ansi('33', '39'),
  };
}

export class Output {
  readonly color: Palette;
  readonly errorColor: Palette;

  constructor(
    private readonly stdout: TextSink,
    private readonly stderr: TextSink,
    env: NodeJS.ProcessEnv,
  ) {
    this.color = createPalette(useColor(stdout, env));
    this.errorColor = createPalette(useColor(stderr, env));
  }

  line(text = ''): void {
    this.stdout.write(`${text}\n`);
  }

  success(text: string): void {
    this.line(`${this.color.green('✓')} ${text}`);
  }

  /** An indented `label  value` row under a heading. */
  detail(label: string, value: string, width = 8): void {
    this.line(`  ${this.color.dim(label.padEnd(width))} ${value}`);
  }

  warn(text: string): void {
    this.stderr.write(`${this.errorColor.yellow('warning:')} ${text}\n`);
  }

  error(text: string, hint?: string): void {
    this.stderr.write(`${this.errorColor.red('error:')} ${text}\n`);
    if (hint) this.stderr.write(`${this.errorColor.dim(`hint: ${hint}`)}\n`);
  }
}
