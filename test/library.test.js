const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { makeLibrary, slug, fmSet, fmGet } = require('../src/library');

const setup = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-'));
  const trashed = [];
  return { root, trashed, lib: makeLibrary(root, async (p) => { trashed.push(p); fs.rmSync(p, { recursive: true }); }) };
};

test('slug e frontmatter', () => {
  assert.equal(slug('Responder E-mails de Clientes!'), 'responder-e-mails-de-clientes');
  assert.equal(slug('../../etc'), 'etc');
  const fm = 'name: x\ndescription: >\n  linha um\n  linha dois\nallowed-tools: Read';
  assert.equal(fmGet(fm, 'description'), 'linha um linha dois');
  assert.equal(fmSet(fm, 'description', 'nova: com dois pontos'), 'name: x\ndescription: "nova: com dois pontos"\nallowed-tools: Read');
});

test('habilidade: cria, lista, edita preservando frontmatter, exclui', async () => {
  const { root, lib, trashed } = setup();
  assert.throws(() => lib.save('skills', { title: 'Sem descrição' }), /quando/);
  const id = lib.save('skills', { title: 'Responder clientes', description: 'Quando eu pedir: responda clientes', body: 'Seja gentil.' });
  assert.equal(id, 'responder-clientes');
  assert.equal(lib.save('skills', { title: 'Responder clientes', description: 'outra' }), 'responder-clientes-2');
  const file = path.join(root, 'skills', id, 'SKILL.md');
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('---\n\n', 'allowed-tools: Read\n---\n\n'));
  lib.save('skills', { id, title: 'Responder clientes VIP', description: 'nova', body: 'Muito gentil.' });
  const text = fs.readFileSync(file, 'utf8');
  assert.match(text, /^---\nname: "responder-clientes"\ndescription: "nova"\nallowed-tools: Read\n---\n\n# Responder clientes VIP\n\nMuito gentil.\n$/);
  const [item] = lib.list('skills');
  assert.deepEqual([item.title, item.description, item.body, item.readOnly], ['Responder clientes VIP', 'nova', 'Muito gentil.', false]);
  await lib.remove('skills', id);
  assert.equal(trashed.length, 1);
  await assert.rejects(lib.remove('skills', '../fora'), /inválido/);
});

test('habilidade gerenciada e sincronizada são só leitura', () => {
  const { root, lib } = setup();
  fs.mkdirSync(path.join(root, 'skills', 'mem'), { recursive: true });
  fs.writeFileSync(path.join(root, 'skills', 'mem', 'SKILL.md'), '---\nname: mem\ndescription: "d"\n---\n<!-- ai-memory-managed: x -->\n# Mem\n');
  fs.mkdirSync(path.join(root, 'skills', 'synced', 'b', 'pdf'), { recursive: true });
  fs.writeFileSync(path.join(root, 'skills', 'synced', 'b', 'pdf', 'SKILL.md'), '---\nname: pdf\ndescription: PDFs\n---\nUse para PDFs.');
  const list = lib.list('skills');
  assert.deepEqual(list.map((s) => [s.id, s.readOnly, s.source]), [['mem', true, 'ai-memory'], ['synced:pdf', true, 'sua conta Claude']]);
  assert.throws(() => lib.save('skills', { id: 'mem', title: 'x', description: 'y' }), /outro app/);
});

test('regra: cria pasta, edita preservando paths, lista', async () => {
  const { root, lib } = setup();
  const id = lib.save('rules', { title: 'Sempre em português', body: 'Responda em pt-BR.' });
  assert.equal(fs.readFileSync(path.join(root, 'rules', `${id}.md`), 'utf8'), '# Sempre em português\n\nResponda em pt-BR.\n');
  fs.writeFileSync(path.join(root, 'rules', 'ts.md'), '---\npaths: "src/**/*.ts"\n---\n# TypeScript\n\nUse tipos.\n');
  lib.save('rules', { id: 'ts', title: 'TypeScript', body: 'Use tipos estritos.' });
  assert.match(fs.readFileSync(path.join(root, 'rules', 'ts.md'), 'utf8'), /^---\npaths: "src\/\*\*\/\*.ts"\n---/);
  assert.deepEqual(lib.list('rules').map((r) => [r.id, r.description]), [['sempre-em-portugues', ''], ['ts', 'Vale só para: src/**/*.ts']]);
});

test('agente: cria com modelo, lista, edita mantendo campos extras, exclui', async () => {
  const { root, lib, trashed } = setup();
  assert.throws(() => lib.save('agents', { title: 'Revisor' }), /chamar/);
  const id = lib.save('agents', { title: 'Revisor de textos', description: 'Quando eu pedir revisão', body: 'Corrija com carinho.', model: 'haiku' });
  assert.equal(id, 'revisor-de-textos');
  const file = path.join(root, 'agents', `${id}.md`);
  assert.match(fs.readFileSync(file, 'utf8'), /^---\nname: "revisor-de-textos"\ndescription: "Quando eu pedir revisão"\nmodel: "haiku"\n---/);
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('---\n\n', 'tools: Read, Grep\n---\n\n'));
  lib.save('agents', { id, title: 'Revisor', description: 'outra', body: 'x', model: 'qualquer' });
  const [a] = lib.list('agents');
  assert.deepEqual([a.title, a.description, a.model, a.body], ['Revisor', 'outra', 'inherit', 'x']);
  assert.match(fs.readFileSync(file, 'utf8'), /tools: Read, Grep/);
  await lib.remove('agents', id);
  assert.deepEqual(trashed, [file]);
  assert.equal(lib.list('agents').length, 0);
});

test('agente: mantém modelo completo e descrição em várias linhas; avisa em vez de cortar', async () => {
  const { root, lib } = setup();
  fs.mkdirSync(path.join(root, 'agents'), { recursive: true });
  const file = path.join(root, 'agents', 'rev.md');
  fs.writeFileSync(file, '---\nname: rev\ndescription: Quando o texto\n  for para clientes\nmodel: claude-opus-4-5\n---\n\n# Rev\n\nx\n');
  const [a] = lib.list('agents');
  assert.deepEqual([a.description, a.model], ['Quando o texto for para clientes', 'claude-opus-4-5']);
  lib.save('agents', { ...a, body: 'y' });
  assert.match(fs.readFileSync(file, 'utf8'), /description: "Quando o texto for para clientes"\nmodel: "claude-opus-4-5"/);
  assert.throws(() => lib.save('agents', { ...a, body: 'z'.repeat(50001) }), /50 mil/);
  assert.throws(() => lib.save('agents', { ...a, id: 'sumiu' }), /não existe mais/);
  await assert.rejects(lib.remove('agents', 'sumiu'), /não existe mais/);
});
