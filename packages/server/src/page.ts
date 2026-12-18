/**
 * A minimal page that lists the registered projects. It stands in for the
 * desktop app (milestone 9) in the browser and shows how a client authenticates: the token
 * arrives in the URL fragment, which browsers never send to the server or
 * in a Referer header.
 */
export function renderPage(nonce: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Holt</title>
<style nonce="${nonce}">
  :root { color-scheme: dark; --bg: #0d1117; --panel: #161b22; --line: #30363d; --text: #e6edf3; --muted: #8b949e; --accent: #2dd4bf; }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--text); font: 15px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; }
  header { display: flex; align-items: center; gap: 12px; padding: 20px 32px; border-bottom: 1px solid var(--line); }
  header h1 { margin: 0; font-size: 20px; letter-spacing: .02em; }
  header span { color: var(--muted); font-size: 13px; }
  .logo { width: 28px; height: 28px; }
  main { max-width: 1100px; margin: 0 auto; padding: 32px; }
  .grid { display: grid; gap: 16px; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); }
  .card { background: var(--panel); border: 1px solid var(--line); border-radius: 10px; padding: 18px 20px; }
  .card h2 { margin: 0 0 4px; font-size: 17px; }
  .path { color: var(--muted); font: 12px ui-monospace, SFMono-Regular, Consolas, monospace; word-break: break-all; }
  .row { display: flex; justify-content: space-between; margin-top: 10px; font-size: 13px; color: var(--muted); }
  .row b { color: var(--text); font-weight: 500; }
  .row b.version { color: var(--accent); font-weight: 600; }
  .missing { opacity: .6; }
  .note { margin-top: 32px; color: var(--muted); font-size: 13px; }
  .error { color: #f85149; }
</style>
</head>
<body>
<header>
  <svg class="logo" viewBox="0 0 32 32" aria-hidden="true"><path fill="none" stroke="#2dd4bf" stroke-width="2.4" stroke-linecap="round" d="M16 16a2 2 0 1 1 2 2a5 5 0 0 1-5-5a8 8 0 0 1 8-8a11 11 0 0 1 11 11"/><circle cx="25" cy="9" r="1.4" fill="#2dd4bf"/></svg>
  <h1>Holt</h1><span>your code's den</span>
</header>
<main>
  <div id="projects" class="grid"></div>
  <p class="note">Task board, release notes and diff viewer arrive with the Holt desktop app.</p>
</main>
<script nonce="${nonce}">
  const fromHash = new URLSearchParams(location.hash.slice(1)).get('token');
  if (fromHash) { sessionStorage.setItem('holt-token', fromHash); history.replaceState(null, '', location.pathname); }
  const token = sessionStorage.getItem('holt-token');
  const root = document.getElementById('projects');
  const element = (tag, className, text) => { const node = document.createElement(tag); if (className) node.className = className; if (text !== undefined) node.textContent = text; return node; };
  const row = (label, value, valueClass) => { const node = element('div', 'row'); node.append(element('span', '', label)); node.append(element('b', valueClass || '', value)); return node; };
  async function load() {
    if (!token) { root.append(element('p', 'error', 'Missing access token. Open the link printed by "holt ui".')); return; }
    const response = await fetch('/api/projects', { headers: { Authorization: 'Bearer ' + token } });
    if (!response.ok) { root.append(element('p', 'error', 'Could not load projects (' + response.status + ').')); return; }
    const { projects } = await response.json();
    if (projects.length === 0) { root.append(element('p', '', 'No projects yet. Run "holt init" in a folder.')); return; }
    for (const project of projects) {
      const card = element('article', project.available ? 'card' : 'card missing');
      card.append(element('h2', '', project.name));
      card.append(element('div', 'path', project.path));
      if (!project.available) { card.append(element('p', 'error', project.error)); root.append(card); continue; }
      const s = project.summary;
      card.append(row('Version', s.latestRelease || 'unreleased', 'version'));
      card.append(row('Branch', s.branch));
      card.append(row('Active task', s.activeTask ? '#' + s.activeTask.id + ' ' + s.activeTask.title : '—'));
      card.append(row('Tasks', s.tasks.todo + ' to do · ' + s.tasks.doing + ' doing · ' + s.tasks.done + ' done'));
      card.append(row('Last activity', new Date(project.lastActivityAt).toLocaleString()));
      root.append(card);
    }
  }
  load().catch((error) => root.append(element('p', 'error', String(error))));
</script>
</body>
</html>
`;
}
