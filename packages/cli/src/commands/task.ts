import { Repository, TASK_TYPES, type Task, type TaskStatus, type TaskType } from '@holt/core';
import { type Command, type CommandContext, type ParsedArgs, UsageError } from '../command.js';
import { countChanges, shortHash } from '../output.js';

const USAGE = `holt task new "Title" [--type ${TASK_TYPES.join('|')}] [--todo]
  holt task list
  holt task switch <id|main> [--force]
  holt task done [id]
  holt task sync [--abort]`;

type Handler = (args: ParsedArgs, context: CommandContext, repository: Repository) => Promise<void>;

const GROUPS: readonly { status: TaskStatus; title: string }[] = [
  { status: 'doing', title: 'Doing' },
  { status: 'todo', title: 'To do' },
  { status: 'done', title: 'Done' },
];

function describe(task: Task): string {
  return `#${task.id} ${task.title}`;
}

const handlers: Record<string, Handler> = {
  async new({ positionals, values }, { out }, repository) {
    const title = positionals.join(' ').trim();
    if (title === '') throw new UsageError('A task needs a title: holt task new "Login page"');
    const type = (values.type as string | undefined) ?? 'feat';
    if (!TASK_TYPES.includes(type as TaskType)) {
      throw new UsageError(`--type must be one of: ${TASK_TYPES.join(', ')}.`);
    }
    const { task, switched } = await repository.createTask({
      title,
      type: type as TaskType,
      start: values.todo !== true,
      force: values.force === true,
    });
    const { color } = out;
    out.success(`Created task ${color.accent(describe(task))} ${color.dim(`(${task.type})`)}`);
    if (switched) out.detail('branch', `switched to ${color.bold(task.branch)}`);
    else out.detail('status', 'added to the to-do list');
  },

  async list(_args, { out }, repository) {
    const tasks = await repository.listTasks();
    const { color } = out;
    if (tasks.length === 0) {
      out.line(color.dim('No tasks yet. Create one with: holt task new "Title"'));
      return;
    }
    const { branch } = await repository.head();
    for (const group of GROUPS) {
      const items = tasks.filter((task) => task.status === group.status);
      if (items.length === 0) continue;
      out.line(color.bold(group.title));
      for (const task of items) {
        const current =
          task.branch === branch && task.status !== 'done' ? color.accent('  ← current') : '';
        out.line(
          `  ${color.accent(`#${task.id}`.padEnd(5))} ${color.dim(task.type.padEnd(8))} ${task.title}${current}`,
        );
      }
      out.line();
    }
  },

  async switch({ positionals, values }, { out }, repository) {
    const [id] = positionals;
    if (!id) throw new UsageError('Which task? holt task switch <id|main>');
    const result = await repository.switchTask(id, { force: values.force === true });
    const target = result.task ? describe(result.task) : result.branch;
    out.success(`Switched to ${out.color.accent(target)} ${out.color.dim(`(${result.branch})`)}`);
    out.detail('files', countChanges(out, result.changes));
  },

  async done({ positionals }, { out }, repository) {
    const result = await repository.completeTask(positionals[0]);
    const { color } = out;
    out.success(`Finished task ${color.accent(describe(result.task))}`);
    const how = {
      none: 'nothing to merge',
      'fast-forward': 'fast-forward',
      merge: 'merged with a new save',
    }[result.merge];
    out.detail('main', `${how}${result.head ? ` · now at ${shortHash(result.head)}` : ''}`);
    out.line(color.dim(`You are on ${repository.mainBranch} now.`));
  },

  async sync({ values }, { out }, repository) {
    if (values.abort === true) {
      await repository.abortSync();
      out.success('Sync cancelled; your files are back to the last save.');
      return;
    }
    const result = await repository.syncTask();
    const { color } = out;
    switch (result.outcome) {
      case 'up-to-date':
        out.success(`Already up to date with ${repository.mainBranch}.`);
        break;
      case 'fast-forward':
        out.success(`Moved forward to ${repository.mainBranch}.`);
        break;
      case 'merged':
        out.success(`Brought ${repository.mainBranch} in and saved the merge.`);
        break;
      case 'conflicts':
        out.line(color.yellow(`${result.conflicts.length} file(s) changed on both sides:`));
        for (const path of result.conflicts) out.line(`  ${color.red(path)}`);
        out.line();
        out.line('Fix the <<<<<<< / ======= / >>>>>>> markers, then run "holt save".');
        out.line(color.dim('Or cancel with "holt task sync --abort".'));
        break;
    }
  },
};

export const taskCommand: Command = {
  name: 'task',
  summary: 'Create, list, switch and finish tasks',
  usage: USAGE,
  options: {
    type: { type: 'string', short: 't' },
    todo: { type: 'boolean' },
    force: { type: 'boolean', short: 'f' },
    abort: { type: 'boolean' },
  },
  async run({ positionals, values }, context) {
    const [action = 'list', ...rest] = positionals;
    const handler = handlers[action];
    if (!handler) throw new UsageError(`Unknown task action "${action}".`);
    const repository = await Repository.open(context.cwd, context.holt);
    await handler({ positionals: rest, values }, context, repository);
    return 0;
  },
};
