import { useState } from 'react';
import { call } from '../api';
import { Button, Empty, ErrorBox, formatDate, Markdown, short } from '../components/ui';
import { useMutation, useQuery, useToasts } from '../state';

export function Releases({ projectId }: { projectId: string }) {
  const releases = useQuery('listReleases', { projectId });
  const tasks = useQuery('listTasks', { projectId });
  const { run, busy } = useMutation();
  const { notify } = useToasts();
  const [bump, setBump] = useState('minor');

  const list = [...(releases.data ?? [])].reverse();
  const released = new Set(list.flatMap((release) => release.taskIds));
  const pending = (tasks.data ?? []).filter(
    (task) => task.status === 'done' && !released.has(task.id),
  );
  const shipped = released.size;

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      notify({ kind: 'success', title: 'Changelog copied as Markdown' });
    } catch {
      notify({ kind: 'error', title: 'Could not copy to the clipboard' });
    }
  }

  return (
    <div>
      <div className="stats">
        <div className="stat">
          <span className="stat-value accent">{list[0]?.version ?? '—'}</span>
          <span className="muted">latest</span>
        </div>
        <div className="stat">
          <span className="stat-value">{list.length}</span>
          <span className="muted">releases</span>
        </div>
        <div className="stat">
          <span className="stat-value">{shipped}</span>
          <span className="muted">tasks shipped</span>
        </div>
        <div className="stat">
          <span className="stat-value">{pending.length}</span>
          <span className="muted">ready to release</span>
        </div>
      </div>

      <div className="card release-new">
        <div>
          <strong>New release</strong>
          <div className="muted small">
            {pending.length === 0
              ? 'Finish a task first: releases group the tasks done since the last one.'
              : pending.map((task) => `#${task.id} ${task.title}`).join(' · ')}
          </div>
        </div>
        <div className="row">
          <select value={bump} onChange={(event) => setBump(event.target.value)}>
            <option value="patch">patch</option>
            <option value="minor">minor</option>
            <option value="major">major</option>
          </select>
          <Button
            kind="primary"
            disabled={busy || pending.length === 0}
            onClick={() =>
              run(() => call('createRelease', { projectId, spec: bump }), {
                success: 'Release created',
              })
            }
          >
            Release
          </Button>
        </div>
      </div>

      {releases.error && <ErrorBox error={releases.error} />}
      {list.length === 0 && !releases.loading && <Empty title="No releases yet" />}
      {list.map((release) => (
        <article key={release.version} className="card release">
          <header className="release-header">
            <div>
              <span className="release-version">{release.version}</span>
              <span className="muted small">
                {formatDate(release.createdAt)} · {release.taskIds.length} task
                {release.taskIds.length === 1 ? '' : 's'} · {short(release.save)}
              </span>
            </div>
            <Button small onClick={() => copy(release.changelog)}>
              Copy Markdown
            </Button>
          </header>
          <Markdown text={release.changelog.split('\n').slice(1).join('\n')} />
        </article>
      ))}
    </div>
  );
}
