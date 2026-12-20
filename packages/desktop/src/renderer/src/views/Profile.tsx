import type { ProjectListItem } from '@holt/actions';
import type { GlobalConfig, ProjectSummary } from '@holt/core';
import { type CSSProperties, useState } from 'react';
import { call } from '../api';
import logoUrl from '../assets/logo.png';
import { GlassChip, GlassStage, GlassSurface } from '../components/glass';
import { Button, Empty, ErrorBox, timeAgo } from '../components/ui';
import { hueFor, useImageSrc } from '../images';
import { type Query, useMutation } from '../state';
import { EditProfileDialog, EditProjectDialog } from './EditDialogs';

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase())
    .join('');
}

export function Profile({
  projects,
  config,
  onOpen,
  onAdd,
}: {
  projects: Query<ProjectListItem[]>;
  config: Query<GlobalConfig>;
  onOpen(id: string): void;
  onAdd(): void;
}) {
  const [editingProfile, setEditingProfile] = useState(false);
  // Keep only the id: the dialog then always sees the latest summary (e.g. a new cover).
  const [editingId, setEditingId] = useState<string | null>(null);
  const user = config.data?.user;
  const colorful = config.data?.ui.backdrop !== 'neutral';
  const avatar = useImageSrc(user?.avatar);

  const list = projects.data ?? [];
  const summaries = list.flatMap((project) => (project.summary ? [project.summary] : []));
  const editingProject = summaries.find((summary) => summary.id === editingId);
  const stats = [
    { label: 'projects', value: list.length },
    { label: 'releases', value: summaries.reduce((sum, s) => sum + s.releases, 0) },
    { label: 'tasks done', value: summaries.reduce((sum, s) => sum + s.tasks.done, 0) },
  ];

  return (
    <div className="page portfolio">
      {projects.error && <ErrorBox error={projects.error} />}

      <GlassStage
        className="hero"
        colorful={colorful}
        backdropKey="otter"
        backdrop={
          <div className="hero-backdrop">
            <img className="hero-otter" src={logoUrl} alt="" />
          </div>
        }
      >
        <GlassSurface radius={28} className="hero-card" contentClassName="hero-content">
          <div className="hero-identity">
            <div className="avatar">
              {avatar ? <img src={avatar} alt="" /> : <span>{initials(user?.name ?? '')}</span>}
            </div>
            <div className="hero-text">
              <h1>{user?.name ?? ' '}</h1>
              {user?.bio ? (
                <p className="hero-bio">{user.bio}</p>
              ) : (
                <p className="hero-bio muted">Add a short bio with “Edit profile”.</p>
              )}
              {user?.link && (
                <a className="hero-link" href={user.link} target="_blank" rel="noreferrer">
                  {user.link.replace(/^https?:\/\//, '').replace(/\/$/, '')}
                </a>
              )}
            </div>
          </div>
          <dl className="hero-stats">
            {stats.map((stat) => (
              <div key={stat.label}>
                <dt>{stat.label}</dt>
                <dd>{stat.value}</dd>
              </div>
            ))}
          </dl>
          <div className="hero-actions">
            <GlassChip onClick={() => setEditingProfile(true)} disabled={!user}>
              Edit profile
            </GlassChip>
            <GlassChip onClick={onAdd}>+ Add project</GlassChip>
          </div>
        </GlassSurface>
      </GlassStage>

      <header className="section-header">
        <h2>Projects</h2>
        <span className="muted">{list.length} in your den</span>
      </header>

      {list.length === 0 && !projects.loading && (
        <Empty title="No projects yet">
          Add a folder, or run <code>holt init</code> in a terminal.
          <div className="empty-action">
            <Button kind="primary" onClick={onAdd}>
              + Add project
            </Button>
          </div>
        </Empty>
      )}

      <div className="portfolio-grid">
        {list.map((project) =>
          project.available && project.summary ? (
            <ProjectCard
              key={project.id}
              project={project}
              summary={project.summary}
              colorful={colorful}
              onOpen={() => onOpen(project.id)}
              onEdit={() => setEditingId(project.id)}
            />
          ) : (
            <UnavailableCard key={project.id} project={project} />
          ),
        )}
      </div>

      {editingProfile && user && (
        <EditProfileDialog profile={user} onClose={() => setEditingProfile(false)} />
      )}
      {editingProject && (
        <EditProjectDialog project={editingProject} onClose={() => setEditingId(null)} />
      )}
    </div>
  );
}

function ProjectCard({
  project,
  summary,
  colorful,
  onOpen,
  onEdit,
}: {
  project: ProjectListItem;
  summary: ProjectSummary;
  colorful: boolean;
  onOpen(): void;
  onEdit(): void;
}) {
  const src = useImageSrc(summary.image, summary.id);
  const placeholder = { '--cover-hue': hueFor(summary.id) } as CSSProperties;

  return (
    <GlassSurface radius={20} className="portfolio-card" contentClassName="portfolio-card-content">
      <button
        type="button"
        className="card-hit"
        aria-label={`Open ${summary.name}`}
        onClick={onOpen}
      />
      <GlassStage
        className="card-media"
        colorful={colorful}
        backdropKey={src ?? `placeholder:${summary.id}`}
        backdrop={
          src ? (
            <img className="card-cover" src={src} alt="" />
          ) : (
            <div className="card-placeholder" style={placeholder}>
              <img src={logoUrl} alt="" />
            </div>
          )
        }
      >
        <GlassSurface radius={16} className="card-caption" contentClassName="card-caption-content">
          <span className="card-title">{summary.name}</span>
          <span className="card-version">{summary.latestRelease ?? 'unreleased'}</span>
        </GlassSurface>
        <GlassSurface
          as="button"
          radius={999}
          className="card-edit"
          aria-label={`Edit ${summary.name}`}
          title="Edit details"
          onClick={onEdit}
        >
          ✎
        </GlassSurface>
      </GlassStage>

      <div className="card-body">
        <p className={summary.description ? 'card-description' : 'card-description muted'}>
          {summary.description || 'No description yet.'}
        </p>
        {summary.tags.length > 0 && (
          <ul className="card-tags">
            {summary.tags.map((tag) => (
              <li key={tag}>{tag}</li>
            ))}
          </ul>
        )}
        <div className="card-meta">
          <span>
            {summary.tasks.done} done · {summary.tasks.doing} doing · {summary.tasks.todo} to do
          </span>
          <span>Active {timeAgo(project.lastActivityAt)}</span>
        </div>
        {summary.link && (
          <a className="card-link" href={summary.link} target="_blank" rel="noreferrer">
            {summary.link.replace(/^https?:\/\//, '').replace(/\/$/, '')}
          </a>
        )}
      </div>
    </GlassSurface>
  );
}

function UnavailableCard({ project }: { project: ProjectListItem }) {
  const { run } = useMutation();
  return (
    <GlassSurface
      radius={20}
      className="portfolio-card unavailable"
      contentClassName="portfolio-card-content"
    >
      <div className="card-body">
        <strong>{project.name}</strong>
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
    </GlassSurface>
  );
}
