import type { Task, TaskStatus, TaskType } from '@holt/core';
import { useState } from 'react';
import { type ApiError, call } from '../api';
import { GlassSelect, GlassSurface } from '../components/glass';
import { Button, Empty, ErrorBox, Modal, TypeBadge, timeAgo } from '../components/ui';
import { useMutation, useQuery } from '../state';

const COLUMNS: { status: TaskStatus; title: string }[] = [
  { status: 'todo', title: 'To do' },
  { status: 'doing', title: 'Doing' },
  { status: 'done', title: 'Done' },
];

const TYPES: TaskType[] = ['feat', 'fix', 'chore', 'refactor', 'doc'];

type Dialog =
  | { kind: 'unsaved'; task: Task; paths: string[] }
  | { kind: 'conflict'; task: Task; paths: string[] }
  | { kind: 'markers'; task: Task; paths: string[] }
  | null;

export function Board({
  projectId,
  currentBranch,
  onShowTask,
}: {
  projectId: string;
  currentBranch: string | undefined;
  onShowTask(id: string): void;
}) {
  const tasks = useQuery('listTasks', { projectId });
  const { run, busy } = useMutation();
  const [dialog, setDialog] = useState<Dialog>(null);

  async function switchTo(task: Task, force = false) {
    await run(() => call('switchTask', { projectId, taskId: task.id, force }), {
      success: `Switched to #${task.id}`,
      onError: (error: ApiError) => {
        if (error.code !== 'UNSAVED_CHANGES') return false;
        setDialog({ kind: 'unsaved', task, paths: error.paths });
        return true;
      },
    });
  }

  async function finish(task: Task) {
    await run(() => call('completeTask', { projectId, taskId: task.id }), {
      success: `Finished #${task.id}, merged into main`,
      onError: (error: ApiError) => {
        if (error.code === 'MERGE_CONFLICT') {
          setDialog({ kind: 'conflict', task, paths: error.paths });
          return true;
        }
        return false;
      },
    });
  }

  async function sync(task: Task) {
    setDialog(null);
    if (task.branch !== currentBranch) {
      const switched = await run(() => call('switchTask', { projectId, taskId: task.id }));
      if (!switched) return;
    }
    const result = await run(() => call('syncTask', { projectId }));
    if (result?.outcome === 'conflicts') {
      setDialog({ kind: 'markers', task, paths: result.conflicts });
    } else if (result) {
      await finish(task);
    }
  }

  if (tasks.error) return <ErrorBox error={tasks.error} />;
  const list = tasks.data ?? [];

  return (
    <>
      <div className="board">
        {COLUMNS.map((column) => {
          const items = list.filter((task) => task.status === column.status);
          return (
            <GlassSurface
              key={column.status}
              radius={20}
              className={`column ${column.status}`}
              contentClassName="column-content"
            >
              <div className="column-header">
                <span>{column.title}</span>
                <span className="column-count">{items.length}</span>
              </div>
              {column.status === 'todo' && <NewTask projectId={projectId} />}
              {items.length === 0 && column.status !== 'todo' && (
                <div className="column-empty muted">Nothing here</div>
              )}
              {[...items].reverse().map((task) => {
                const current = task.branch === currentBranch && task.status !== 'done';
                return (
                  <article key={task.id} className={`task-card${current ? ' current' : ''}`}>
                    <div className="task-top">
                      <span className="task-id">#{task.id}</span>
                      <TypeBadge type={task.type} />
                      {current && <span className="current-label">current</span>}
                    </div>
                    <div className="task-title">{task.title}</div>
                    <div className="task-meta muted">
                      {task.status === 'done' && task.completedAt
                        ? `done ${timeAgo(task.completedAt)}`
                        : `updated ${timeAgo(task.updatedAt)}`}
                    </div>
                    <div className="task-actions">
                      {task.status === 'todo' && (
                        <Button small disabled={busy} onClick={() => switchTo(task)}>
                          Start
                        </Button>
                      )}
                      {task.status === 'doing' && !current && (
                        <Button small disabled={busy} onClick={() => switchTo(task)}>
                          Switch to
                        </Button>
                      )}
                      {task.status === 'doing' && (
                        <Button small kind="primary" disabled={busy} onClick={() => finish(task)}>
                          Finish
                        </Button>
                      )}
                      {task.status !== 'todo' && (
                        <Button small kind="ghost" onClick={() => onShowTask(task.id)}>
                          Changes
                        </Button>
                      )}
                    </div>
                    <span className="glass-rim" aria-hidden="true" />
                  </article>
                );
              })}
            </GlassSurface>
          );
        })}
      </div>
      {list.length === 0 && !tasks.loading && (
        <Empty title="No tasks yet">Add one in the To do column to start a branch.</Empty>
      )}

      {dialog?.kind === 'unsaved' && (
        <Modal
          title="You have unsaved changes"
          onClose={() => setDialog(null)}
          actions={
            <>
              <Button onClick={() => setDialog(null)}>Keep working</Button>
              <Button
                kind="danger"
                onClick={() => {
                  const { task } = dialog;
                  setDialog(null);
                  void switchTo(task, true);
                }}
              >
                Discard and switch
              </Button>
            </>
          }
        >
          <p>Switching to #{dialog.task.id} rewrites your files. Save first, or discard:</p>
          <ul className="path-list">
            {dialog.paths.map((path) => (
              <li key={path}>{path}</li>
            ))}
          </ul>
        </Modal>
      )}

      {dialog?.kind === 'markers' && (
        <Modal
          title="Fix the conflicts in your editor"
          onClose={() => setDialog(null)}
          actions={
            <Button kind="primary" onClick={() => setDialog(null)}>
              Got it
            </Button>
          }
        >
          <p>These files now hold both versions between conflict markers:</p>
          <ul className="path-list">
            {dialog.paths.map((path) => (
              <li key={path}>{path}</li>
            ))}
          </ul>
          <p className="muted">
            Keep what you want, delete the marker lines, then save from the bar at the top. After
            that, finish #{dialog.task.id} again.
          </p>
        </Modal>
      )}

      {dialog?.kind === 'conflict' && (
        <Modal
          title={`Task #${dialog.task.id} conflicts with main`}
          onClose={() => setDialog(null)}
          actions={
            <>
              <Button onClick={() => setDialog(null)}>Close</Button>
              <Button kind="primary" onClick={() => sync(dialog.task)}>
                Bring main into the task
              </Button>
            </>
          }
        >
          <p>Both sides changed these files:</p>
          <ul className="path-list">
            {dialog.paths.map((path) => (
              <li key={path}>{path}</li>
            ))}
          </ul>
          <p className="muted">
            Holt will write both versions between &lt;&lt;&lt;&lt;&lt;&lt;&lt; and
            &gt;&gt;&gt;&gt;&gt;&gt;&gt; markers. Fix them in your editor, save, then finish the
            task again.
          </p>
        </Modal>
      )}
    </>
  );
}

function NewTask({ projectId }: { projectId: string }) {
  const [title, setTitle] = useState('');
  const [type, setType] = useState<TaskType>('feat');
  const { run, busy } = useMutation();

  async function create(start: boolean) {
    const result = await run(() => call('createTask', { projectId, title, type, start }), {
      success: start ? 'Task created, switched to it' : 'Task added',
    });
    if (result) setTitle('');
  }

  return (
    <form
      className="new-task"
      onSubmit={(event) => {
        event.preventDefault();
        void create(false);
      }}
    >
      <input
        placeholder="New task title"
        value={title}
        onChange={(event) => setTitle(event.target.value)}
      />
      <div className="row">
        <GlassSelect<TaskType>
          label="Task type"
          value={type}
          onChange={setType}
          options={TYPES.map((value) => ({ value, label: value }))}
        />
        <Button small type="submit" disabled={busy || title.trim() === ''}>
          Add
        </Button>
        <Button
          small
          kind="primary"
          disabled={busy || title.trim() === ''}
          onClick={() => create(true)}
        >
          Add & start
        </Button>
      </div>
    </form>
  );
}
