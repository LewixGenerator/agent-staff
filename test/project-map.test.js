const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { mapProject, readMapped, describe } = require('../src/project-map');

test('mapa do projeto: descrição, tecnologias e recursos de IA', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'proj-'));
  const put = (rel, text) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), text); };
  put('package.json', JSON.stringify({ description: 'App de teste', dependencies: { next: '1', react: '1' } }));
  put('README.md', '# Meu app\n\nFaz coisas.\n');
  put('CLAUDE.md', '# Instruções\n\nUse pt-BR.\n');
  put('.claude/agents/revisor.md', '---\nname: revisor\ndescription: Revisa textos\n---\n\nSeja gentil.\n');
  put('.claude/skills/deploy/SKILL.md', '---\nname: deploy\ndescription: "Publica o app"\n---\n# Deploy\n');
  put('.claude/settings.json', JSON.stringify({ hooks: { PreToolUse: [{}] }, permissions: { allow: ['Read'] } }));
  put('.mcp.json', JSON.stringify({ mcpServers: { neon: { url: 'https://mcp.neon.tech/mcp' } } }));
  put('docs/guia/uso.md', 'Como usar.\n');

  const m = mapProject(dir);
  assert.equal(m.description, 'App de teste');
  assert.deepEqual(m.stack, ['Node.js', 'Next.js', 'React']);
  const g = Object.fromEntries(m.groups.map((x) => [x.key, x.items]));
  assert.deepEqual(g.instructions.map((i) => [i.file, i.name]), [['CLAUDE.md', 'Instruções']]);
  assert.deepEqual(g.agents.map((i) => [i.name, i.summary]), [['revisor', 'Revisa textos']]);
  assert.deepEqual(g.skills.map((i) => i.summary), ['Publica o app']);
  assert.deepEqual(g.connectors.map((i) => [i.name, i.summary]), [['neon', 'https://mcp.neon.tech/mcp']]);
  assert.equal(g.automations.length, 2);
  assert.deepEqual(g.docs.map((i) => i.file), ['README.md', path.join('docs', 'guia', 'uso.md')]);
  assert.equal(g.rules.length, 0);

  assert.match(readMapped(dir, 'CLAUDE.md'), /pt-BR/);
  assert.throws(() => readMapped(dir, '../../etc/passwd'), /mapa/);
  assert.throws(() => readMapped(dir, 'package.json'), /mapa/);
});

test('describe: título, frontmatter e primeira linha', () => {
  assert.deepEqual(describe('# Oi\n\n```\ncódigo\n```\nTexto **forte**.', 'x'), { name: 'Oi', summary: 'Texto forte.' });
  assert.deepEqual(describe('sem título', 'arquivo'), { name: 'arquivo', summary: 'sem título' });
});
