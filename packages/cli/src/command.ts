import type { ParseArgsConfig } from 'node:util';
import type { HoltContext } from '@holt/core';
import type { Output } from './output.js';

export type OptionsConfig = NonNullable<ParseArgsConfig['options']>;

export interface ParsedArgs {
  values: Record<string, string | boolean | (string | boolean)[] | undefined>;
  positionals: string[];
}

export interface CommandContext {
  cwd: string;
  out: Output;
  holt: HoltContext;
}

/**
 * One CLI command. Adding a command means writing one of these and listing
 * it in `commands/index.ts`; parsing, help and error handling are shared.
 */
export interface Command {
  name: string;
  aliases?: string[];
  /** One line, shown in `holt --help`. */
  summary: string;
  /** Usage line(s), shown in `holt <command> --help`. */
  usage: string;
  options?: OptionsConfig;
  run(args: ParsedArgs, context: CommandContext): Promise<number | undefined>;
}

/** Wrong arguments: reported with the command's usage and exit code 2. */
export class UsageError extends Error {
  override readonly name = 'UsageError';
}
