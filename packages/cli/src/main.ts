import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { createContext, type HoltContext, isHoltError } from '@holt/core';
import { type Command, type ParsedArgs, UsageError } from './command.js';
import { commands, findCommand } from './commands/index.js';
import { Output, type TextSink } from './output.js';

export interface CliEnvironment {
  stdout: TextSink;
  stderr: TextSink;
  cwd: string;
  env: NodeJS.ProcessEnv;
  /** Injected by tests; built from `env` otherwise. */
  holt?: HoltContext;
}

export const EXIT_OK = 0;
export const EXIT_ERROR = 1;
export const EXIT_USAGE = 2;

function version(): string {
  const url = new URL('../package.json', import.meta.url);
  return (JSON.parse(readFileSync(url, 'utf8')) as { version: string }).version;
}

function printHelp(out: Output): void {
  const { color } = out;
  out.line(
    `${color.accent(color.bold('holt'))} ${color.dim('(alias ht)')}: local version control built around tasks`,
  );
  out.line();
  out.line(color.bold('Usage'));
  out.line('  holt <command> [options]');
  out.line();
  out.line(color.bold('Commands'));
  const width = Math.max(...commands.map((command) => command.name.length)) + 2;
  for (const command of commands) {
    out.line(`  ${color.accent(command.name.padEnd(width))}${command.summary}`);
  }
  out.line();
  out.line(color.dim('Run "holt <command> --help" for details.'));
}

function printCommandHelp(out: Output, command: Command): void {
  out.line(command.summary);
  out.line();
  out.line(out.color.bold('Usage'));
  out.line(`  ${command.usage}`);
}

function parse(command: Command, args: string[]): ParsedArgs {
  try {
    const { values, positionals } = parseArgs({
      args,
      options: command.options ?? {},
      allowPositionals: true,
      strict: true,
    });
    return { values, positionals };
  } catch (error) {
    throw new UsageError(error instanceof Error ? error.message : String(error));
  }
}

/** Runs the CLI and returns the process exit code. Never calls `process.exit`. */
export async function run(argv: string[], environment: CliEnvironment): Promise<number> {
  const out = new Output(environment.stdout, environment.stderr, environment.env);
  const [name, ...rest] = argv;

  if (name === undefined || name === '-h' || name === '--help' || name === 'help') {
    const target = name === 'help' && rest[0] ? findCommand(rest[0]) : undefined;
    if (target) printCommandHelp(out, target);
    else printHelp(out);
    return EXIT_OK;
  }
  if (name === '-v' || name === '--version') {
    out.line(version());
    return EXIT_OK;
  }

  const command = findCommand(name);
  if (!command) {
    out.error(`Unknown command "${name}".`, 'Run "holt --help" to see the commands.');
    return EXIT_USAGE;
  }
  if (rest.includes('-h') || rest.includes('--help')) {
    printCommandHelp(out, command);
    return EXIT_OK;
  }

  try {
    const holt = environment.holt ?? createContext({ env: environment.env });
    const code = await command.run(parse(command, rest), { cwd: environment.cwd, out, holt });
    return code ?? EXIT_OK;
  } catch (error) {
    if (error instanceof UsageError) {
      out.error(error.message, `Usage: ${command.usage}`);
      return EXIT_USAGE;
    }
    if (isHoltError(error)) {
      out.error(error.message, error.hint, error.details?.paths);
      return EXIT_ERROR;
    }
    out.error(error instanceof Error ? (error.stack ?? error.message) : String(error));
    out.error('This is a bug in Holt. Please report it with the output above.');
    return EXIT_ERROR;
  }
}
