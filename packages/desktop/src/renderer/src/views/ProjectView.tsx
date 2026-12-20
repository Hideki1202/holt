import type { ProjectSummary, StatusResult } from '@holt/core';
import { useState } from 'react';
import { call } from '../api';
import { GlassSurface, GlassSwitcher } from '../components/glass';
import { Badge, Button, ErrorBox } from '../components/ui';
import { useImageSrc } from '../images';
import { useMutation, useQuery } from '../state';
import { Board } from './Board';
import { Changes, type DiffSource } from './Changes';
import { EditProjectDialog } from './EditDialogs';
import { Releases } from './Releases';
import { Timeline } from './Timeline';

type Tab = 'board' | 'timeline' | 'releases' | 'changes';

const TABS: { id: Tab; label: string }[] = [
  { id: 'board', label: 'Board' },
  { id: 'timeline', label: 'Timeline' },
  { id: 'releases', label: 'Releases' },
  { id: 'changes', label: 'Changes' },
];

export function ProjectView({ projectId, onClosed }: { projectId: string; onClosed(): void }) {
  const project = useQuery('getProject', { projectId });
  const status = useQuery('getStatus', { projectId });
  const [tab, setTab] = useState<Tab>('board');
  const [editing, setEditing] = useState(false);
  const [source, setSource] = useState<DiffSource>({ kind: 'unsaved' });
  const { run } = useMutation();

  const showChanges = (next: DiffSource) => {
    setSource(next);
    setTab('changes');
  };

  if (project.error) {
    return (
      <div className="page">
        <ErrorBox error={project.error} />
        <Button
          onClick={async () => {
            await run(() => call('removeProject', { projectId }), {
              success: 'Removed from the list',
            });
            onClosed();
          }}
        >
          Remove from list
        </Button>
      </div>
    );
  }

  const summary = project.data;
  return (
    <div className="page project">
      <GlassSurface
        radius={22}
        className="project-header"
        contentClassName="project-header-content"
      >
        <div className="project-heading">
          {summary && <ProjectCover summary={summary} />}
          <div className="title">
            <h1>{summary?.name ?? ' '}</h1>
            {summary?.description && <p className="project-description">{summary.description}</p>}
            <div className="path">{summary?.root}</div>
          </div>
        </div>
        <div className="chips">
          {summary && (
            <Button small kind="ghost" onClick={() => setEditing(true)}>
              Edit details
            </Button>
          )}
          {summary && <Badge tone="branch">⎇ {summary.branch}</Badge>}
          {summary?.activeTask && (
            <Badge tone="accent">
              #{summary.activeTask.id} {summary.activeTask.title}
            </Badge>
          )}
          {summary?.latestRelease && <Badge>{summary.latestRelease}</Badge>}
        </div>
      </GlassSurface>

      {status.data && (
        <StatusBar
          projectId={projectId}
          status={status.data}
          onReview={() => showChanges({ kind: 'unsaved' })}
        />
      )}

      <GlassSwitcher<Tab>
        className="tabs"
        label="Project sections"
        value={tab}
        onChange={setTab}
        items={TABS.map((entry) => ({
          value: entry.id,
          label: (
            <>
              {entry.label}
              {entry.id === 'changes' && status.data && !status.data.clean && (
                <>
                  <span className="tab-dot" aria-hidden="true" />
                  <span className="sr-only">(unsaved changes)</span>
                </>
              )}
            </>
          ),
        }))}
      />

      {editing && summary && (
        <EditProjectDialog project={summary} onClose={() => setEditing(false)} />
      )}

      <section className="tab-panel">
        {tab === 'board' && (
          <Board
            projectId={projectId}
            currentBranch={summary?.branch}
            onShowTask={(id) => showChanges({ kind: 'task', id })}
          />
        )}
        {tab === 'timeline' && (
          <Timeline
            projectId={projectId}
            currentBranch={summary?.branch}
            onShowSave={(hash) => showChanges({ kind: 'save', hash })}
          />
        )}
        {tab === 'releases' && <Releases projectId={projectId} />}
        {tab === 'changes' && (
          <Changes projectId={projectId} source={source} onSource={setSource} />
        )}
      </section>
    </div>
  );
}

function StatusBar({
  projectId,
  status,
  onReview,
}: {
  projectId: string;
  status: StatusResult;
  onReview(): void;
}) {
  const [message, setMessage] = useState('');
  const { run, busy } = useMutation();
  const count =
    status.changes.added.length + status.changes.modified.length + status.changes.deleted.length;

  async function save() {
    const result = await run(() => call('save', { projectId, message }), {
      success: 'Saved',
    });
    if (result) setMessage('');
  }

  return (
    <>
      {status.merging && (
        <GlassSurface radius={16} className="banner warning" contentClassName="banner-content">
          <div>
            <strong>Sync in progress.</strong> Fix the conflict markers in your editor, then save
            here to record the merge.
          </div>
          <Button
            small
            kind="ghost"
            onClick={() =>
              run(() => call('abortSync', { projectId }), { success: 'Sync cancelled' })
            }
          >
            Cancel sync
          </Button>
        </GlassSurface>
      )}
      <GlassSurface
        radius={16}
        className={`status-bar${status.clean && !status.merging ? ' clean' : ''}`}
        contentClassName="status-content"
      >
        {status.clean && !status.merging ? (
          <span className="muted">✓ Everything is saved.</span>
        ) : (
          <>
            <button type="button" className="link" onClick={onReview}>
              {count} unsaved change{count === 1 ? '' : 's'}
            </button>
            <form
              className="save-form"
              onSubmit={(event) => {
                event.preventDefault();
                void save();
              }}
            >
              <input
                placeholder="Describe what changed"
                value={message}
                onChange={(event) => setMessage(event.target.value)}
              />
              <Button kind="primary" type="submit" disabled={busy || message.trim() === ''}>
                Save
              </Button>
            </form>
          </>
        )}
      </GlassSurface>
    </>
  );
}

function ProjectCover({ summary }: { summary: { id: string; image: ProjectSummary['image'] } }) {
  const src = useImageSrc(summary.image, summary.id);
  if (!src) return null;
  return <img className="project-cover" src={src} alt="" />;
}
