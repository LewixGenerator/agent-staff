const test = require('node:test');
const assert = require('node:assert/strict');
const { findKey, cleanKey, transcribe, speak, usage } = require('../src/voice');

test('acha a chave do ElevenLabs nos conectores do usuário ou de um projeto', () => {
  assert.equal(findKey({ mcpServers: { elevenlabs: { env: { ELEVENLABS_API_KEY: ' k1 ' } } } }), 'k1');
  assert.equal(findKey({ mcpServers: { x: {} }, projects: { '/p': { mcpServers: { voz: { env: { ELEVENLABS_API_KEY: 'k2' } } } } } }), 'k2');
  assert.equal(findKey({ mcpServers: { x: { env: { ELEVENLABS_API_KEY: '' } } } }), null);
  assert.equal(findKey(null), null);
});

test('recusa áudio e voz inválidos antes de chamar a internet', async () => {
  await assert.rejects(transcribe('k', 'texto'), /Áudio inválido/);
  await assert.rejects(transcribe('k', new Uint8Array()), /Áudio inválido/);
  await assert.rejects(speak('k', '../../v1/user', 'oi'), /Voz inválida/);
});

test('aceita só chave com cara de chave', () => {
  assert.equal(cleanKey('  sk_0123456789abcdef0123  '), 'sk_0123456789abcdef0123');
  assert.throws(() => cleanKey('curta'), /não parece certa/);
  assert.throws(() => cleanKey('sk_0123456789abcdef0123/../x'), /não parece certa/);
});

test('sem conexão: mensagem amigável, com o motivo nos detalhes', async () => {
  const real = global.fetch;
  global.fetch = async () => { throw new TypeError('fetch failed', { cause: Object.assign(new Error('x'), { code: 'ENOTFOUND' }) }); };
  try {
    await assert.rejects(usage('k'), /Não consegui falar com o ElevenLabs[\s\S]*ENOTFOUND/);
  } finally { global.fetch = real; }
});

test('créditos do mês viram porcentagem', async () => {
  const real = global.fetch;
  global.fetch = async () => new Response(JSON.stringify({ character_count: 2500, character_limit: 10000, next_character_count_reset_unix: 1767225600, tier: 'free' }));
  try {
    assert.deepEqual(await usage('k'), { used: 2500, limit: 10000, pct: 25, resetsAt: 1767225600, tier: 'free' });
  } finally { global.fetch = real; }
});
