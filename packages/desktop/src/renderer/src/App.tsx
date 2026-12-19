import type { ProjectListItem } from '@holt/actions';
import type { Theme } from '@holt/core';
import { useEffect, useState } from 'react';
import { bridge, call } from './api';
import { Logo, Toasts } from './components/ui';
import { useMutation, useQuery, useToasts } from './state';
import { Profile } from './views/Profile';
import { ProjectView } from './views/ProjectView';
import { Settings } from './views/Settings';

export type Route = { page: 'profile' } | { page: 'settings' } | { page: 'project'; id: string };

function applyTheme(theme: Theme | undefined) {
  const prefersLight = window.matchMedia('(prefers-color-scheme: light)').matches;
  const resolved = theme === 'system' ? (prefersLight ? 'light' : 'dark') : (theme ?? 'dark');
  document.documentElement.dataset.theme = resolved;
}

export function App() {
  const [route, setRoute] = useState<Route>({ page: 'profile' });
  const projects = useQuery('listProjects', {});
  const config = useQuery('getConfig', {});
  const { run } = useMutation();
  const { notify } = useToasts();

  useEffect(() => applyTheme(config.data?.ui.theme), [config.data?.ui.theme]);

  // A project asked for on the command line, now or later (`holt ui` in a project).
  useEffect(() => {
    void bridge.initialProject().then((id) => id && setRoute({ page: 'project', id }));
    return bridge.onOpenProject((id) => setRoute({ page: 'project', id }));
  }, []);

  const projectId = route.page === 'project' ? route.id : null;
  useEffect(() => {
    void bridge.watch(projectId);
  }, [projectId]);

  async function addProject() {
    const path = await bridge.pickFolder();
    if (!path) return;
    const project = await run(() => call('addProject', { path }));
    if (project) {
      notify({ kind: 'success', title: `${project.name} added` });
      setRoute({ page: 'project', id: project.id });
    }
  }

  const list: ProjectListItem[] = projects.data ?? [];

  return (
    <div className="app">
      <aside className="sidebar">
        <button
          type="button"
          className="brand"
          onClick={() => setRoute({ page: 'profile' })}
          title="Your profile"
        >
          <Logo />
          <span>Holt</span>
        </button>
        <nav>
          <button
            type="button"
            className={`nav-item${route.page === 'profile' ? ' active' : ''}`}
            onClick={() => setRoute({ page: 'profile' })}
          >
            Profile
          </button>
          <div className="nav-heading">Projects</div>
          {list.map((project) => (
            <button
              key={project.id}
              type="button"
              className={`nav-item project${projectId === project.id ? ' active' : ''}${project.available ? '' : ' unavailable'}`}
              onClick={() => setRoute({ page: 'project', id: project.id })}
              title={project.path}
            >
              <span className="nav-name">{project.name}</span>
              {project.summary?.latestRelease && (
                <span className="nav-version">{project.summary.latestRelease}</span>
              )}
            </button>
          ))}
          <button type="button" className="nav-item add" onClick={addProject}>
            + Add project
          </button>
        </nav>
        <div className="sidebar-footer">
          <button
            type="button"
            className={`nav-item${route.page === 'settings' ? ' active' : ''}`}
            onClick={() => setRoute({ page: 'settings' })}
          >
            Settings
          </button>
        </div>
      </aside>

      <main className="content">
        {route.page === 'profile' && (
          <Profile
            projects={projects}
            config={config}
            onOpen={(id) => setRoute({ page: 'project', id })}
            onAdd={addProject}
          />
        )}
        {route.page === 'settings' && <Settings query={config} />}
        {route.page === 'project' && (
          <ProjectView
            key={route.id}
            projectId={route.id}
            onClosed={() => setRoute({ page: 'profile' })}
          />
        )}
      </main>
      <Toasts />
    </div>
  );
}
