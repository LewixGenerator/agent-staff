const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { findProjects, readmeTitle } = require('../src/projects');

test('acha projetos até 2 níveis, com nome e ícone', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'proj-'));
  const mk = (rel, file, body) => { fs.mkdirSync(path.join(root, rel), { recursive: true }); fs.writeFileSync(path.join(root, rel, file), body); };
  mk('conta/app-a', 'package.json', JSON.stringify({ productName: 'App A', description: 'Faz a coisa A' }));
  mk('conta/app-a/public', 'favicon.png', 'png');
  mk('conta/site-b', 'README.md', '```sh\n# or\n```\n# Site B 🚀 — landing\n');
  mk('conta/site-b/.git', 'HEAD', '');
  mk('conta/app-a/node_modules/dep', 'package.json', '{}'); // dentro de projeto: ignorado
  mk('a/b/c/fundo', 'package.json', '{}'); // 3 níveis: fora do alcance
  const list = findProjects([root]);
  assert.deepEqual(list.map((p) => [p.key, p.name]), [['app-a', 'App A'], ['site-b', 'Site B']]);
  assert.equal(list[0].icon, `data:image/png;base64,${Buffer.from('png').toString('base64')}`);
  assert.equal(list[1].icon, null);
  assert.deepEqual(list.map((p) => p.description), ['Faz a coisa A', '']);
});

test('título do README: ignora código, subtítulo e emoji', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'readme-'));
  fs.writeFileSync(path.join(dir, 'README.md'), '# Agent Staff (nome provisório)\n');
  assert.equal(readmeTitle(dir), 'Agent Staff');
  assert.equal(readmeTitle(path.join(dir, 'nao-existe')), '');
});
