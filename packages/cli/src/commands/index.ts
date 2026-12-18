import type { Command } from '../command.js';
import { initCommand } from './init.js';
import { saveCommand } from './save.js';

/** Every command, in the order `holt --help` lists them. */
export const commands: readonly Command[] = [initCommand, saveCommand];

export function findCommand(name: string): Command | undefined {
  return commands.find((command) => command.name === name || command.aliases?.includes(name));
}
