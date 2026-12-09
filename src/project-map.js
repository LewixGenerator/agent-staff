// Mapa de um projeto: o que ele é (descrição, tecnologias) e os recursos de IA que ele tem
// (instruções, regras, habilidades, agentes, comandos, conectores, automações e documentos). Só lê.
const fs = require('node:fs');
const path = require('node:path');

const MAX_READ = 200 * 1024;
const read = (dir, rel, max = MAX_READ) => {
  try {
    const p = path.join(dir, rel);
    return fs.statSync(p).size > max ? fs.readFileSync(p, 'utf8').slice(0, max) : fs.readFileSync(p, 'utf8');
  } catch { return null; }
};
const json = (dir, rel) => { try { return JSON.parse(read(dir, rel) ?? 'x'); } catch { return null; } };
const ls = (dir, rel) => { try { return fs.readdirSync(path.join(dir, rel)).sort(); } catch { return []; } };
const exists = (dir, rel) => fs.existsSync(path.join(dir, rel));

// Nome e resumo de um .md: frontmatter (name/description) ou "# Título" + primeira linha de texto.
function describe(text, fallback) {
  const fm = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  const get = (k) => fm?.[1].match(new RegExp(`^${k}:\\s*(.+)$`, 'm'))?.[1].trim().replace(/^["']|["']$/g, '');
  const body = fm ? text.slice(fm[0].length) : text;
  let title = '';
  let first = '';
  let fenced = false;
  for (const line of body.split('\n')) {
    if (line.startsWith('```')) { fenced = !fenced; continue; }
    if (fenced || !line.trim()) continue;
    if (!title && /^#\s/.test(line)) { title = line.replace(/^#\s+/, '').trim(); continue; }
    if (!first && !/^[#<!|>-]/.test(line.trim())) first = line.trim();
    if (title && first) break;
  }
  return { name: get('name') || title || fallback, summary: (get('description') || first).replace(/[*_`]/g, '').slice(0, 160) };
}

const mdItem = (dir, rel, fallback) => {
  const text = read(dir, rel, 20000);
  return text == null ? null : { file: rel, ...describe(text, fallback) };
};

// Documentos em docs/ (até 2 níveis), sem passar de 40.
function docs(dir) {
  const out = [];
  const walk = (rel, depth) => {
    for (const f of ls(dir, rel)) {
      if (out.length >= 40 || f.startsWith('.')) continue;
      const r = path.join(rel, f);
      if (/\.mdx?$/i.test(f)) out.push(r);
      else if (depth < 2 && fs.statSync(path.join(dir, r), { throwIfNoEntry: false })?.isDirectory()) walk(r, depth + 1);
    }
  };
  walk('docs', 0);
  return out;
}

const STACK_FILES = [['package.json', 'Node.js'], ['tsconfig.json', 'TypeScript'], ['pyproject.toml', 'Python'], ['requirements.txt', 'Python'],
  ['go.mod', 'Go'], ['Cargo.toml', 'Rust'], ['Gemfile', 'Ruby'], ['composer.json', 'PHP'], ['pubspec.yaml', 'Flutter'],
  ['Dockerfile', 'Docker'], ['supabase', 'Supabase'], ['prisma/schema.prisma', 'Prisma'], ['vercel.json', 'Vercel']];
const STACK_DEPS = { next: 'Next.js', react: 'React', 'react-native': 'React Native', expo: 'Expo', vue: 'Vue', nuxt: 'Nuxt', svelte: 'Svelte',
  '@angular/core': 'Angular', electron: 'Electron', express: 'Express', '@nestjs/core': 'NestJS', fastify: 'Fastify', tailwindcss: 'Tailwind',
  '@prisma/client': 'Prisma', 'drizzle-orm': 'Drizzle', '@supabase/supabase-js': 'Supabase', firebase: 'Firebase', stripe: 'Stripe',
  '@neondatabase/serverless': 'Neon', vite: 'Vite', typescript: 'TypeScript', '@anthropic-ai/sdk': 'Claude API', openai: 'OpenAI' };

const readmeOf = (dir) => ['README.md', 'readme.md', 'Readme.md'].find((f) => exists(dir, f));

// Uma frase sobre o projeto: a descrição do package.json ou a 1ª linha de texto do README.
function describeProject(dir, pkg = json(dir, 'package.json'), readme = readmeOf(dir)) {
  return (typeof pkg?.description === 'string' && pkg.description.trim()) || (readme && describe(read(dir, readme, 20000) || '', '').summary) || '';
}

function mapProject(dir) {
  const pkg = json(dir, 'package.json');
  const deps = { ...pkg?.dependencies, ...pkg?.devDependencies };
  const stack = [...new Set([...STACK_FILES.filter(([f]) => exists(dir, f)).map(([, n]) => n),
    ...Object.keys(STACK_DEPS).filter((d) => deps[d]).map((d) => STACK_DEPS[d])])];
  const readme = readmeOf(dir);
  const description = describeProject(dir, pkg, readme);

  const mdList = (rel, filter = (f) => f.endsWith('.md')) => ls(dir, rel).filter(filter).map((f) => mdItem(dir, path.join(rel, f), f.replace(/\.mdc?$/, '')));
  const mcp = json(dir, '.mcp.json')?.mcpServers || {};
  const settings = ['.claude/settings.json', '.claude/settings.local.json'].map((f) => [f, json(dir, f)]).filter(([, s]) => s);
  const automations = settings.flatMap(([f, s]) => [
    ...Object.entries(s.hooks || {}).map(([event, list]) => ({ file: f, name: `Automação: ${event}`, summary: `${[].concat(list).length} regra(s) que rodam sozinhas nesse momento` })),
    ...(s.permissions ? [{ file: f, name: 'Permissões', summary: `${s.permissions.allow?.length || 0} liberadas, ${s.permissions.deny?.length || 0} negadas` }] : []),
  ]);

  const groups = [
    ['instructions', 'Instruções para a IA', 'book', ['CLAUDE.md', '.claude/CLAUDE.md', 'CLAUDE.local.md', 'AGENTS.md', 'GEMINI.md', '.cursorrules', '.windsurfrules', '.github/copilot-instructions.md']
      .map((f) => mdItem(dir, f, f))],
    ['rules', 'Regras', 'book', [...mdList('.claude/rules'), ...mdList('.cursor/rules', (f) => /\.mdc?$/.test(f))]],
    ['skills', 'Habilidades', 'sparkles', ls(dir, '.claude/skills').map((id) => mdItem(dir, path.join('.claude/skills', id, 'SKILL.md'), id))],
    ['agents', 'Agentes', 'users', mdList('.claude/agents')],
    ['commands', 'Comandos', 'flag', mdList('.claude/commands')],
    ['connectors', 'Conectores', 'plug', Object.entries(mcp).map(([name, c]) => ({ file: '.mcp.json', name, summary: c?.url || [c?.command, ...(c?.args || [])].join(' ') }))],
    ['automations', 'Automações e permissões', 'gear', automations],
    ['docs', 'Documentos', 'file', [readme, 'SPEC.md', 'CONSTRAINTS.md', 'CONTRIBUTING.md', 'CHANGELOG.md', ...docs(dir)].filter(Boolean).map((f) => mdItem(dir, f, path.basename(f)))],
  ].map(([key, title, icon, items]) => ({ key, title, icon, items: items.filter(Boolean) }));

  return { path: dir, description, stack, groups };
}

// Só arquivos que aparecem no mapa podem ser abertos (a janela não escolhe caminhos livres).
function readMapped(dir, rel) {
  const map = mapProject(dir);
  if (!map.groups.some((g) => g.items.some((i) => i.file === rel))) throw new Error('Esse arquivo não faz parte do mapa do projeto.');
  return read(dir, rel) ?? '';
}

module.exports = { mapProject, readMapped, describe, describeProject };
