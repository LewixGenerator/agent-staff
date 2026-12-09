const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { makeExpo, appDir, ARGS } = require('../src/expo-build');

function projeto() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'expo-'));
  fs.mkdirSync(path.join(dir, 'mobile'));
  fs.writeFileSync(path.join(dir, 'mobile', 'eas.json'), '{}');
  fs.writeFileSync(path.join(dir, 'mobile', 'package.json'), '{"name":"meu-app"}');
  return dir;
}

test('acha o app Expo na pasta mobile e ignora projeto sem eas.json', () => {
  const dir = projeto();
  assert.equal(appDir(dir), path.join(dir, 'mobile'));
  assert.equal(appDir(fs.mkdtempSync(path.join(os.tmpdir(), 'sem-'))), null);
});

test('só gera a versão depois da confirmação, e avisa o resultado', async () => {
  const dir = projeto();
  const chamadas = [];
  const avisos = [];
  let resposta = false;
  const expo = makeExpo({
    run: async (cmd, args, o) => { chamadas.push({ cmd, args, cwd: o.cwd }); },
    env: async () => ({}),
    confirm: async () => resposta,
    notify: (t, b) => avisos.push([t, b]),
  });

  assert.equal(await expo.build(dir), false);
  assert.equal(chamadas.length, 0);

  resposta = true;
  assert.equal(await expo.build(dir), true);
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(chamadas, [{ cmd: 'npx', args: ARGS, cwd: path.join(dir, 'mobile') }]);
  assert.equal(avisos[0][0], 'Versão enviada');
});

test('falha de login da Expo vira aviso simples', async () => {
  const dir = projeto();
  const avisos = [];
  const expo = makeExpo({
    run: async () => { throw Object.assign(new Error('x'), { stderr: 'An Expo user account is required: not logged in (login)' }); },
    env: async () => ({}),
    confirm: async () => true,
    notify: (t, b) => avisos.push([t, b]),
  });
  await expo.build(dir);
  await new Promise((r) => setImmediate(r));
  assert.match(avisos[0][1], /conta da Expo/);
  await assert.rejects(expo.build(fs.mkdtempSync(path.join(os.tmpdir(), 'sem-'))), /eas\.json/);
});
