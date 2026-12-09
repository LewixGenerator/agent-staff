const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { makeMaps, parse, resolveImport, areas } = require('../src/code-map');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mapa-'));
const putter = (dir) => (rel, text) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), text); };

test('parse: resumo do topo, peças com linha e o que cada arquivo usa', () => {
  const r = parse([
    '// Envia avisos. Segunda frase.',
    "const fs = require('node:fs');",
    "import { x } from './x';",
    '// manda um aviso',
    'export async function avisar(a) {',
    '  const formatar = (t) => t.trim();',
    '}',
    'export const LIMITE = 3;',
    'class Fila {}',
    "ipcMain.handle('aviso:enviar', f);",
    '// function comentada() {}',
  ].join('\n'), '.js');
  assert.equal(r.summary, 'Envia avisos.');
  assert.deepEqual(r.symbols.map((s) => [s.kind, s.name, s.line]), [
    ['função', 'avisar', 5], ['função', 'formatar', 6], ['valor', 'LIMITE', 8], ['tipo', 'Fila', 9], ['evento', 'aviso:enviar', 10],
  ]);
  assert.equal(r.symbols[0].about, 'manda um aviso');
  assert.deepEqual(r.imports, ['node:fs', './x']);
  assert.deepEqual(parse('"""Lê dados."""\nfrom .b import c\ndef ler():\n  pass\n', '.py').symbols.map((s) => s.name), ['ler']);
});

test('ligações: relativo, atalho @/, Python e o que é de fora', () => {
  const known = new Set(['src/a.ts', 'src/lib/index.ts', 'web/src/ui/b.tsx', 'web/app/p.tsx', 'pkg/b.py', 'ui/app.js']);
  assert.equal(resolveImport('src/c.ts', './a.js', known), 'src/a.ts');
  assert.equal(resolveImport('src/c.ts', './lib', known), 'src/lib/index.ts');
  assert.equal(resolveImport('web/app/p.tsx', '@/ui/b', known), 'web/src/ui/b.tsx');
  assert.equal(resolveImport('pkg/a.py', '.b', known), 'pkg/b.py');
  assert.equal(resolveImport('ui/index.html', './app.js', known), 'ui/app.js');
  assert.equal(resolveImport('src/c.ts', 'react', known), null);
});

test('áreas: pasta de cima, dividindo a que concentra quase tudo', () => {
  assert.deepEqual(areas(['a.js', 'ui/b.js', 'src/c.js']), ['início', 'ui', 'src']);
  assert.deepEqual(areas(['src/x/a.js', 'src/y/b.js', 'src/c.js']), ['src/x', 'src/y', 'src']);
});

test('mapa: grava fora do projeto, atualiza o que mudou, respeita pastas liberadas e apaga', () => {
  const root = tmp();
  const data = tmp();
  const put = putter(root);
  put('src/main.js', "const b = require('./b');\nfunction abrir() {}\n");
  put('src/b.js', 'function fechar() {}\n');
  put('node_modules/x/i.js', 'function fora() {}\n');
  put('.env', 'SEGREDO=1\n');
  put('dados.json', '{"segredo":1}');
  fs.symlinkSync(data, path.join(root, 'atalho'));
  const maps = makeMaps({ cacheDir: path.join(data, 'cache'), outDir: path.join(data, 'mapas') });
  assert.equal(maps.get(root), null);
  assert.equal(maps.note([root]), '');
  const before = fs.readdirSync(root).sort();

  const v = maps.build(root);
  assert.deepEqual(v.files.map((f) => f.path), ['src/b.js', 'src/main.js']);
  assert.deepEqual(v.edges, [[1, 0]]);
  assert.equal(v.totals.pieces, 2);
  const text = () => fs.readFileSync(maps.indexFile(root), 'utf8');
  assert.match(text(), /src\/main\.js:2 função abrir/);
  assert.match(text(), /usa: src\/b\.js/);
  assert.doesNotMatch(text(), /fora|SEGREDO|segredo/);
  assert.deepEqual(fs.readdirSync(root).sort(), before); // nada gravado no projeto

  assert.equal(maps.build(root).builtAt, v.builtAt); // nada mudou: não refaz
  put('src/b.js', 'function fechar() {}\nfunction novaPeca() {}\n');
  assert.match(maps.note([path.dirname(root)]), new RegExp(path.basename(root)));
  assert.match(text(), /src\/b\.js:2 função novaPeca/);
  assert.equal(maps.note([data]), ''); // projeto fora das pastas liberadas não entra
  assert.deepEqual(maps.roots(), [root]);

  maps.remove(root);
  assert.deepEqual(maps.roots(), []);
  assert.equal(fs.existsSync(maps.indexFile(root)), false);
});
