const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('os');
const { clean, speak, transcribe } = require('../src/local-voice');

test('limpa marcações e alucinações do whisper em silêncio', () => {
  assert.equal(clean(' Oi, tudo bem?\n [Música] (risos) '), 'Oi, tudo bem?');
  assert.equal(clean('Legendas pela comunidade Amara.org'), '');
  assert.equal(clean('Obrigado por assistir!'), '');
});

test('recusa áudio e voz inválidos sem chamar programa nenhum', async () => {
  await assert.rejects(transcribe(os.tmpdir(), new Uint8Array()), /Áudio inválido/);
  await assert.rejects(speak(os.tmpdir(), '../../etc/passwd', 'oi'), /Voz inválida/);
});
