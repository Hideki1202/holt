import type { FileDiff } from '@holt/core';
import { useEffect, useMemo, useState } from 'react';
import { GlassSelect, GlassSurface, GlassSwitcher } from '../components/glass';
import { Empty, ErrorBox, short } from '../components/ui';
import { highlightLine, languageFor } from '../highlight';
import { useQuery } from '../state';

export type DiffSource =
  { kind: 'unsaved' } | { kind: 'save'; hash: string } | { kind: 'task'; id: string };

export function Changes({
  projectId,
  source,
  onSource,
}: {
  projectId: string;
  source: DiffSource;
  onSource(source: DiffSource): void;
}) {
  const input =
    source.kind === 'save'
      ? { projectId, save: source.hash }
      : source.kind === 'task'
        ? { projectId, task: source.id }
        : { projectId };
  const diff = useQuery('getDiff', input);
  const tasks = useQuery('listTasks', { projectId });
  const [selected, setSelected] = useState<string | null>(null);

  const files = diff.data ?? [];
  useEffect(() => {
    if (!files.some((file) => file.path === selected)) setSelected(files[0]?.path ?? null);
  }, [files, selected]);
  const file = files.find((entry) => entry.path === selected);

  return (
    <div className="changes">
      <div className="toolbar">
        <GlassSwitcher
          role="radiogroup"
          label="Changes to show"
          value={source.kind === 'save' ? 'save' : source.kind === 'task' ? 'task' : 'unsaved'}
          onChange={(value) => value === 'unsaved' && onSource({ kind: 'unsaved' })}
          items={[
            { value: 'unsaved', label: 'Unsaved' },
            ...(source.kind === 'save'
              ? [{ value: 'save', label: `Save ${short(source.hash)}` }]
              : []),
            ...(source.kind === 'task' ? [{ value: 'task', label: `Task #${source.id}` }] : []),
          ]}
        />
        <div className="inline-field">
          <span className="muted">Task</span>
          <GlassSelect
            label="Task"
            value={source.kind === 'task' ? source.id : ''}
            onChange={(value) =>
              value ? onSource({ kind: 'task', id: value }) : onSource({ kind: 'unsaved' })
            }
            options={[
              { value: '', label: '—' },
              ...(tasks.data ?? [])
                .filter((task) => task.status !== 'todo')
                .map((task) => ({ value: task.id, label: `#${task.id} ${task.title}` })),
            ]}
          />
        </div>
        {files.length > 0 && (
          <span className="muted small">
            {files.length} file{files.length === 1 ? '' : 's'} ·{' '}
            <span className="plus">+{files.reduce((sum, f) => sum + f.additions, 0)}</span>{' '}
            <span className="minus">−{files.reduce((sum, f) => sum + f.deletions, 0)}</span>
          </span>
        )}
      </div>

      {diff.error && <ErrorBox error={diff.error} />}
      {files.length === 0 && !diff.loading && !diff.error && (
        <Empty title={source.kind === 'unsaved' ? 'No unsaved changes' : 'No changes'} />
      )}

      {files.length > 0 && (
        <div className="diff-layout">
          <GlassSurface radius={18} className="file-panel" contentClassName="file-panel-content">
            <ul className="file-list">
              {files.map((entry) => (
                <li key={entry.path}>
                  <button
                    type="button"
                    className={entry.path === selected ? 'active' : ''}
                    onClick={() => setSelected(entry.path)}
                    title={entry.path}
                  >
                    <span className={`status-letter ${entry.status}`}>
                      {entry.status === 'added' ? 'A' : entry.status === 'deleted' ? 'D' : 'M'}
                    </span>
                    <span className="file-name">{entry.path}</span>
                    {!entry.binary && (
                      <span className="file-counts">
                        <span className="plus">+{entry.additions}</span>
                        <span className="minus">−{entry.deletions}</span>
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          </GlassSurface>
          {file && <DiffView file={file} />}
        </div>
      )}
    </div>
  );
}

function DiffView({ file }: { file: FileDiff }) {
  const language = languageFor(file.path);
  const rows = useMemo(
    () =>
      file.hunks.map((hunk) => ({
        header: `@@ -${hunk.oldStart},${hunk.oldLines} +${hunk.newStart},${hunk.newLines} @@`,
        lines: hunk.lines.map((line) => ({ ...line, html: highlightLine(line.text, language) })),
      })),
    [file, language],
  );

  return (
    <GlassSurface radius={18} className="diff" contentClassName="diff-content">
      <div className="diff-file">{file.path}</div>
      {file.binary ? (
        <div className="muted diff-binary">Binary file changed</div>
      ) : (
        <table className="diff-table">
          <colgroup>
            <col className="col-number" />
            <col className="col-number" />
            <col className="col-sign" />
            <col />
          </colgroup>
          <tbody>
            {rows.map((hunk) => (
              <HunkRows key={hunk.header} header={hunk.header} lines={hunk.lines} />
            ))}
          </tbody>
        </table>
      )}
    </GlassSurface>
  );
}

function HunkRows({
  header,
  lines,
}: {
  header: string;
  lines: { type: string; oldNumber?: number; newNumber?: number; html: string }[];
}) {
  return (
    <>
      <tr className="hunk-header">
        <td colSpan={4}>{header}</td>
      </tr>
      {lines.map((line, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: lines have no identity of their own
        <tr key={index} className={`line ${line.type}`}>
          <td className="number">{line.oldNumber ?? ''}</td>
          <td className="number">{line.newNumber ?? ''}</td>
          <td className="sign">{line.type === 'add' ? '+' : line.type === 'remove' ? '−' : ''}</td>
          {/* highlight.js escapes the text before adding its markup. */}
          {/* biome-ignore lint/security/noDangerouslySetInnerHtml: escaped by highlight.js */}
          <td className="code hljs" dangerouslySetInnerHTML={{ __html: line.html }} />
        </tr>
      ))}
    </>
  );
}
