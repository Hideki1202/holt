import type { ProjectListItem } from '@holt/actions';
import { call } from '../api';
import { Badge, Button, Empty, ErrorBox, timeAgo } from '../components/ui';
import { type Query, useMutation } from '../state';

export function Dashboard({
  query,
  onOpen,
  onAdd,
}: {
  query: Query<ProjectListItem[]>;
  onOpen(id: string): void;
  onAdd(): void;
}) {
  const { run } = useMutation();

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>Projects</h1>
          <p className="muted">Every folder where you ran holt init.</p>
        </div>
        <Button kind="primary" onClick={onAdd}>
          + Add project
        </Button>
      </header>

      {query.error && <ErrorBox error={query.error} />}
      {query.data?.length === 0 && (
        <Empty title="No projects yet">
          Add a folder here, or run <code>holt init</code> in a terminal.
        </Empty>
      )}

      <div className="card-grid">
        {query.data?.map((project) =>
          project.available && project.summary ? (
            <button
              type="button"
              key={project.id}
              className="card project-card"
              onClick={() => onOpen(project.id)}
            >
              <div className="card-top">
                <h2>{project.name}</h2>
                <Badge tone={project.summary.latestRelease ? 'accent' : 'neutral'}>
                  {project.summary.latestRelease ?? 'unreleased'}
                </Badge>
              </div>
              <div className="path">{project.path}</div>
              <dl className="facts">
                <dt>Branch</dt>
                <dd>{project.summary.branch}</dd>
                <dt>Active task</dt>
                <dd>
                  {project.summary.activeTask
                    ? `#${project.summary.activeTask.id} ${project.summary.activeTask.title}`
                    : '—'}
                </dd>
                <dt>Tasks</dt>
                <dd>
                  <span className="count todo">{project.summary.tasks.todo} to do</span>
                  <span className="count doing">{project.summary.tasks.doing} doing</span>
                  <span className="count done">{project.summary.tasks.done} done</span>
                </dd>
                <dt>Last save</dt>
                <dd className="ellipsis">{project.summary.lastSave?.message ?? '—'}</dd>
              </dl>
              <div className="card-footer muted">Active {timeAgo(project.lastActivityAt)}</div>
            </button>
          ) : (
            <div key={project.id} className="card project-card unavailable">
              <div className="card-top">
                <h2>{project.name}</h2>
                <Badge tone="danger">unavailable</Badge>
              </div>
              <div className="path">{project.path}</div>
              <p className="muted">{project.error}</p>
              <Button
                small
                onClick={() =>
                  run(() => call('removeProject', { projectId: project.id }), {
                    success: `${project.name} removed from the list`,
                  })
                }
              >
                Remove from list
              </Button>
            </div>
          ),
        )}
      </div>
    </div>
  );
}
