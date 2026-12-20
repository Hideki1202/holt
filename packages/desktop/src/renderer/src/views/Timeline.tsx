import { useState } from 'react';
import { call } from '../api';
import { GlassSelect, GlassSurface } from '../components/glass';
import { Button, Empty, ErrorBox, formatDate, Modal, short } from '../components/ui';
import { useMutation, useQuery } from '../state';

export function Timeline({
  projectId,
  currentBranch,
  onShowSave,
}: {
  projectId: string;
  currentBranch: string | undefined;
  onShowSave(hash: string): void;
}) {
  const [branch, setBranch] = useState<string | undefined>(undefined);
  const selected = branch ?? currentBranch;
  const branches = useQuery('listBranches', { projectId });
  const log = useQuery('getLog', selected ? { projectId, branch: selected, limit: 200 } : null);
  const { run } = useMutation();
  const [confirmUndo, setConfirmUndo] = useState(false);
  const canUndo = selected === currentBranch && (log.data?.length ?? 0) > 0;

  return (
    <div>
      <div className="toolbar">
        <div className="inline-field">
          <span className="muted">Branch</span>
          <GlassSelect
            label="Branch"
            value={selected ?? ''}
            onChange={setBranch}
            options={(branches.data ?? []).map((name) => ({
              value: name,
              label: name === currentBranch ? `${name} (current)` : name,
            }))}
          />
        </div>
        {canUndo && (
          <Button small kind="ghost" onClick={() => setConfirmUndo(true)}>
            Undo last save
          </Button>
        )}
      </div>

      {log.error && <ErrorBox error={log.error} />}
      {log.data?.length === 0 && <Empty title="No saves on this branch yet" />}
      <GlassSurface radius={20} className="panel" contentClassName="panel-content">
        <ol className="timeline">
          {log.data?.map(({ hash, save }) => {
            const merge = save.parents.length > 1;
            return (
              <li key={hash} className={`timeline-item${merge ? ' merge' : ''}`}>
                <span className="timeline-dot" />
                <button type="button" className="timeline-body" onClick={() => onShowSave(hash)}>
                  <div className="timeline-top">
                    <span className="hash">{short(hash)}</span>
                    {merge && <span className="badge tone-accent">merge</span>}
                    {save.taskId && <span className="badge">#{save.taskId}</span>}
                    <span className="timeline-message">{save.message}</span>
                  </div>
                  <div className="muted small">
                    {save.author} · {formatDate(save.timestamp)} · {Object.keys(save.files).length}{' '}
                    files
                  </div>
                </button>
              </li>
            );
          })}
        </ol>
      </GlassSurface>

      {confirmUndo && log.data?.[0] && (
        <Modal
          title="Undo the last save?"
          onClose={() => setConfirmUndo(false)}
          actions={
            <>
              <Button onClick={() => setConfirmUndo(false)}>Cancel</Button>
              <Button
                kind="danger"
                onClick={async () => {
                  setConfirmUndo(false);
                  await run(() => call('undo', { projectId }), { success: 'Save undone' });
                }}
              >
                Undo
              </Button>
            </>
          }
        >
          <p>
            “{log.data[0].save.message}” leaves the history of {selected}. Your files stay as they
            are, and the changes show up as unsaved.
          </p>
        </Modal>
      )}
    </div>
  );
}
