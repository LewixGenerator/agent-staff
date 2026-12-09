const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const personas = require('../src/personas');
const { makeLibrary } = require('../src/library');
const { toolLabel, setPersonaSource } = require('../src/claude');

test('ficha: conhecido vem pronto (com ou sem prefixo do pacote); desconhecido ganha cor e avatar estáveis', () => {
  assert.equal(personas.resolve('agent-skills:code-reviewer').name, 'Rafa');
  assert.equal(personas.resolve('Explore').name, 'Sherlock');
  const a = personas.resolve('meu-revisor', {}, 'Revisor de textos');
  assert.equal(a.name, 'Revisor de textos');
  assert.deepEqual(a, personas.resolve('meu-revisor', {}, 'Revisor de textos'));
  assert.ok(personas.COLORS.includes(a.color) && personas.AVATARS.includes(a.avatar));
});

test('ficha: mudanças da pessoa valem, lixo é descartado e vazio volta ao original', () => {
  const mine = { 'code-reviewer': { name: ' Zé ', color: 'red', avatar: 'p9', phrase: 'Oi' } };
  const p = personas.resolve('code-reviewer', mine);
  assert.deepEqual([p.name, p.phrase, p.avatar, p.custom, p.key], ['Zé', 'Oi', 'p9', true, 'code-reviewer']);
  assert.equal(personas.resolve('code-reviewer', { 'code-reviewer': { avatar: 'star' } }).avatar, 'p1'); // ícone antigo volta ao rosto padrão
  assert.equal(p.color, personas.resolve('code-reviewer').color); // cor fora da lista é ignorada
  assert.equal(personas.resolve('code-reviewer', { 'code-reviewer': {} }).custom, false);
});

test('rostos: cada um é um SVG que fecha, e id antigo (ícone) também vira rosto', () => {
  const { faceSvg } = require('../ui/avatars');
  for (const id of [...personas.AVATARS, 'search', undefined]) {
    const s = faceSvg(id, '#3b82f6');
    assert.match(s, /^<svg [^>]*>.*<\/svg><\/svg>$/s, String(id));
    assert.ok(!s.includes('undefined'), String(id));
  }
});

test('pacotes: agentes instalados aparecem só para ver, com a origem', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pers-'));
  const pack = path.join(root, 'cache', 'p');
  fs.mkdirSync(path.join(pack, 'agents'), { recursive: true });
  fs.writeFileSync(path.join(pack, 'agents', 'code-reviewer.md'), '---\nname: code-reviewer\ndescription: Reviews code\n---\n\n# Senior Reviewer\n\nBody.\n');
  fs.mkdirSync(path.join(root, 'plugins'), { recursive: true });
  fs.writeFileSync(path.join(root, 'plugins', 'installed_plugins.json'), JSON.stringify({ plugins: { 'agent-skills@x': [{ installPath: pack }] } }));
  const [a] = makeLibrary(root, async () => {}).list('agents');
  assert.deepEqual([a.key, a.readOnly, a.source, a.title], ['code-reviewer', true, 'pacote agent-skills', 'Senior Reviewer']);
  assert.ok(personas.builtinItems().every((i) => i.readOnly && i.source === 'o Claude'));
});

test('conversa: o aviso do ajudante usa o nome da ficha', () => {
  setPersonaSource((k) => personas.resolve(k));
  assert.equal(toolLabel('Agent', { subagent_type: 'agent-skills:test-engineer', model: 'sonnet' }).label, 'Teca entrou em ação (equilibrado)');
  assert.equal(toolLabel('Agent', {}).label, 'Gael entrou em ação');
  assert.deepEqual([toolLabel('Agent', {}).agent, toolLabel('Agent', {}).name], ['general-purpose', 'Gael']); // a janela acha a foto pela chave
  setPersonaSource(null);
  assert.equal(toolLabel('Agent', { model: 'haiku' }).label, 'Chamando um ajudante rápido');
});
