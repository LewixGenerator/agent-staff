// Projetos encontrados nas pastas liberadas: nome e ícone para agrupar os lembretes.
// Só lê; nunca escreve dentro dos projetos.
const fs = require('node:fs');
const path = require('node:path');
const { describeProject } = require('./project-map');

const ICON_DIRS = ['', 'public', 'app', 'src/app', 'static', 'assets', 'src/assets', 'public/icons', 'web/public', 'web/app', 'build', 'mobile/assets'];
const ICON_NAMES = ['icon.svg', 'favicon.svg', 'apple-touch-icon.png', 'icon.png', 'favicon.png', 'favicon-32.png', 'favicon.ico', 'logo.svg', 'logo.png'];
const MIME = { '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };
const MAX_ICON = 256 * 1024;
const SKIP = new Set(['node_modules', 'dist', 'build', 'out', 'vendor']);

const isFile = (p) => fs.statSync(p, { throwIfNoEntry: false })?.isFile();
const isProject = (dir) => ['.git', 'package.json'].some((f) => fs.existsSync(path.join(dir, f)));

function subdirs(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && !d.name.startsWith('.') && !SKIP.has(d.name))
      .map((d) => path.join(dir, d.name));
  } catch { return []; }
}

// Primeiro "# Título" fora de blocos de código, sem subtítulo nem emoji.
function readmeTitle(dir) {
  let text;
  try { text = fs.readFileSync(path.join(dir, 'README.md'), 'utf8').slice(0, 20000); } catch { return ''; }
  let fenced = false;
  for (const line of text.split('\n')) {
    if (line.startsWith('```')) fenced = !fenced;
    else if (!fenced && line.startsWith('# ')) {
      return line.slice(2).split(/\s[—–-]\s|[:(|]/)[0].replace(/[^\p{L}\p{N} .'&-]/gu, '').trim().slice(0, 40);
    }
  }
  return '';
}

function projectName(dir) {
  let pkg = null;
  try { pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')); } catch { /* sem package.json */ }
  return (typeof pkg?.productName === 'string' && pkg.productName.trim().slice(0, 40)) || readmeTitle(dir) || path.basename(dir);
}

function projectIcon(dir) {
  for (const name of ICON_NAMES) {
    for (const sub of ICON_DIRS) {
      const p = path.join(dir, sub, name);
      if (!isFile(p) || fs.statSync(p).size > MAX_ICON) continue;
      return `data:${MIME[path.extname(p)]};base64,${fs.readFileSync(p, 'base64')}`;
    }
  }
  return null;
}

// Procura até 2 níveis abaixo de cada pasta (ex.: github/<conta>/<repo>); não entra dentro de um projeto.
function findProjects(roots) {
  const found = new Map();
  const visit = (dir, depth) => {
    if (found.has(dir)) return;
    if (isProject(dir)) {
      found.set(dir, { key: path.basename(dir), name: projectName(dir), description: describeProject(dir), icon: projectIcon(dir), path: dir });
    } else if (depth < 2) for (const d of subdirs(dir)) visit(d, depth + 1);
  };
  for (const r of roots) visit(r, 0);
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name, 'pt'));
}

module.exports = { findProjects, readmeTitle };
