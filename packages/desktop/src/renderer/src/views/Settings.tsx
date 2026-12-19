import type { GlobalConfig } from '@holt/core';
import { useEffect, useState } from 'react';
import { call } from '../api';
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
        <div className="card settings">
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
          <label className="field">
            <span>Theme</span>
            <select
              value={config.ui.theme}
              onChange={(event) =>
                run(() => call('setConfig', { key: 'ui.theme', value: event.target.value }))
              }
            >
              <option value="dark">Dark</option>
              <option value="light">Light</option>
              <option value="system">Follow the system</option>
            </select>
          </label>
          <label className="field">
            <span>Behind the glass</span>
            <small className="muted">The wash under the profile's glass surfaces.</small>
            <select
              value={config.ui.backdrop}
              onChange={(event) =>
                run(() => call('setConfig', { key: 'ui.backdrop', value: event.target.value }))
              }
            >
              <option value="color">Colorful</option>
              <option value="neutral">Neutral</option>
            </select>
          </label>
          <div className="field">
            <span>Browser fallback port</span>
            <small className="muted">
              Used by <code>holt ui --browser</code>: {config.ui.port}. Change it with{' '}
              <code>holt config ui.port 5000</code>.
            </small>
          </div>
        </div>
      )}
    </div>
  );
}
