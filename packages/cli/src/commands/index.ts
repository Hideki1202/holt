import type { Command } from '../command.js';
import { configCommand } from './config.js';
import { diffCommand } from './diff.js';
import { initCommand } from './init.js';
import { logCommand } from './log.js';
import { releaseCommand } from './release.js';
import { saveCommand } from './save.js';
import { statusCommand } from './status.js';
import { taskCommand } from './task.js';
import { uiCommand } from './ui.js';
import { undoCommand } from './undo.js';

/** Every command, in the order `holt --help` lists them. */
export const commands: readonly Command[] = [
  initCommand,
  statusCommand,
  saveCommand,
  undoCommand,
  logCommand,
  diffCommand,
  taskCommand,
  releaseCommand,
  uiCommand,
  configCommand,
];

export function findCommand(name: string): Command | undefined {
  return commands.find((command) => command.name === name || command.aliases?.includes(name));
}
