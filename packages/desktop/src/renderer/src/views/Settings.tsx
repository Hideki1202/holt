import type { Backdrop, GlobalConfig, Theme } from '@holt/core';
import { useEffect, useState } from 'react';
import { call } from '../api';
import { GlassSurface, GlassSwitcher } from '../components/glass';
import { Button, ErrorBox } from '../components/ui';
import { type Query, useMutation } from '../state';

export function Settings({ query }: { query: Query<GlobalConfig> }) {
  const { run, busy } = useMutation();
  const [name, setName] = useState('');
  useEffect(() => {
    if (query.data) setName(query.data.user.name);
  }, [query.data]);

  const config = query.data;
  return (
    <div className="page narrow">
      <header className="page-header">
        <div>
          <h1>Settings</h1>
          <p className="muted">Shared with the CLI (holt config).</p>
        </div>
      </header>
      {query.error && <ErrorBox error={query.error} />}
      {config && (
        <GlassSurface radius={22} className="settings-panel" contentClassName="settings">
          <label className="field">
            <span>Your name</span>
            <small className="muted">Written as the author of every save.</small>
            <div className="row">
              <input value={name} onChange={(event) => setName(event.target.value)} />
              <Button
                kind="primary"
                disabled={busy || name.trim() === '' || name === config.user.name}
                onClick={() =>
                  run(() => call('setConfig', { key: 'user.name', value: name }), {
                    success: 'Name saved',
                  })
                }
              >
                Save
              </Button>
            </div>
          </label>
          <div className="field">
            <span>Theme</span>
            <GlassSwitcher<Theme>
              role="radiogroup"
              label="Theme"
              value={config.ui.theme}
              onChange={(value) => run(() => call('setConfig', { key: 'ui.theme', value }))}
              items={[
                { value: 'dark', label: 'Dark' },
                { value: 'light', label: 'Light' },
                { value: 'system', label: 'Follow the system' },
              ]}
            />
          </div>
          <div className="field">
            <span>Behind the glass</span>
            <small className="muted">The wash the app's glass surfaces refract.</small>
            <GlassSwitcher<Backdrop>
              role="radiogroup"
              label="Behind the glass"
              value={config.ui.backdrop}
              onChange={(value) => run(() => call('setConfig', { key: 'ui.backdrop', value }))}
              items={[
                { value: 'color', label: 'Colorful' },
                { value: 'neutral', label: 'Neutral' },
              ]}
            />
          </div>
          <div className="field">
            <span>Browser fallback port</span>
            <small className="muted">
              Used by <code>holt ui --browser</code>: {config.ui.port}. Change it with{' '}
              <code>holt config ui.port 5000</code>.
            </small>
          </div>
        </GlassSurface>
      )}
    </div>
  );
}
