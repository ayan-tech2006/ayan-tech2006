import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const config = JSON.parse(await fs.readFile(path.join(__dirname, 'config.json'), 'utf8'));
const PORT = Number(process.env.PORT || 4173);

function sectionHtml(theme) {
  const projects = (config.projects || []).slice(0, 4);
  const links = (config.links || []).slice(0, 4);
  const img = (name, alt, width) =>
    `<img src="/profile/cards/${name}-${theme}.svg" alt="${alt}" style="width:${width};display:block;">`;

  return `
  <section class="frame ${theme}">
    <div class="bar">
      <span class="dot"></span>
      <span>${config.username} / <strong>README.md</strong></span>
      <span class="pill">${theme === 'dark' ? 'Dark mode' : 'Light mode'}</span>
    </div>
    <div class="canvas">
      ${img('header', 'Header', '100%')}
      ${img('about', 'About', '100%')}
      ${img('stack', 'Stack', '100%')}
      <div class="row2">
        ${img('stats', 'Stats', '49.2%')}
        ${img('languages', 'Languages', '49.2%')}
      </div>
      ${img('streak', 'Streak', '100%')}
      ${img('projects-heading', 'Projects', '100%')}
      <div class="row2">
        <a href="${projects[0]?.url}" target="_blank" rel="noreferrer" style="width:49.2%">${img('project-1', projects[0]?.name, '100%')}</a>
        <a href="${projects[1]?.url}" target="_blank" rel="noreferrer" style="width:49.2%">${img('project-2', projects[1]?.name, '100%')}</a>
      </div>
      <div class="row2">
        <a href="${projects[2]?.url}" target="_blank" rel="noreferrer" style="width:49.2%">${img('project-3', projects[2]?.name, '100%')}</a>
        <a href="${projects[3]?.url}" target="_blank" rel="noreferrer" style="width:49.2%">${img('project-4', projects[3]?.name, '100%')}</a>
      </div>
      <div class="row4">
        ${links.map((l, i) => `<a href="${l.url}" target="_blank" rel="noreferrer" style="width:23.8%">${img(`link-${i + 1}`, l.label, '100%')}</a>`).join('')}
      </div>
      ${img('footer', 'Footer', '100%')}
    </div>
  </section>`;
}

const pageHtml = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${config.username} — Profile README Preview</title>
<style>
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 28px 20px 60px;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    background: #1f2328;
    color: #e6edf3;
  }
  .top {
    max-width: 960px;
    margin: 0 auto 22px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }
  .top h1 { margin: 0; font-size: 18px; font-weight: 600; }
  .toggle { display: flex; gap: 8px; }
  button {
    border: 1px solid #444c56;
    background: #2d333b;
    color: #e6edf3;
    border-radius: 8px;
    padding: 7px 14px;
    cursor: pointer;
    font-size: 13px;
  }
  button.active { background: #e1141a; border-color: #e1141a; color: #fff; }
  .frame {
    max-width: 928px;
    margin: 0 auto 36px;
    border-radius: 12px;
    overflow: hidden;
    border: 1px solid #30363d;
  }
  .frame.dark { background: #0d1117; color: #e6edf3; border-color: #30363d; }
  .frame.light { background: #ffffff; color: #1f2328; border-color: #d0d7de; }
  .bar {
    padding: 12px 20px;
    font-size: 13px;
    display: flex;
    align-items: center;
    gap: 10px;
    border-bottom: 1px solid rgba(127,127,127,0.22);
  }
  .bar .dot { width: 8px; height: 8px; border-radius: 50%; background: #e1141a; }
  .bar .pill {
    margin-left: auto;
    font-size: 11.5px;
    padding: 3px 9px;
    border-radius: 999px;
    border: 1px solid rgba(127,127,127,0.3);
    opacity: 0.85;
  }
  .canvas {
    padding: 20px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .row2, .row4 {
    display: flex;
    justify-content: space-between;
    align-items: stretch;
  }
  .row2 a, .row4 a { display: block; text-decoration: none; }
</style>
</head>
<body>
  <div class="top">
    <h1>${config.username} — GitHub README Preview (896px GitHub width)</h1>
    <div class="toggle">
      <button id="b-both" class="active" onclick="mode('both')">Both</button>
      <button id="b-dark" onclick="mode('dark')">Dark</button>
      <button id="b-light" onclick="mode('light')">Light</button>
    </div>
  </div>
  ${sectionHtml('dark')}
  ${sectionHtml('light')}
  <script>
    function mode(m) {
      document.querySelectorAll('button').forEach(b => b.classList.remove('active'));
      document.getElementById('b-' + m).classList.add('active');
      document.querySelector('.frame.dark').style.display = (m === 'light') ? 'none' : 'block';
      document.querySelector('.frame.light').style.display = (m === 'dark') ? 'none' : 'block';
    }
  </script>
</body>
</html>`;

const server = http.createServer(async (req, res) => {
  const urlPath = (req.url || '/').split('?')[0];
  if (urlPath === '/' || urlPath === '/index.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(pageHtml);
    return;
  }
  if (urlPath.startsWith('/profile/cards/') && urlPath.endsWith('.svg')) {
    const safeName = path.basename(urlPath);
    try {
      const data = await fs.readFile(path.join(__dirname, 'cards', safeName));
      res.writeHead(200, { 'Content-Type': 'image/svg+xml; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(data);
      return;
    } catch {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
  }
  res.writeHead(404);
  res.end('Not found');
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Preview server running at http://127.0.0.1:${PORT}`);
});
