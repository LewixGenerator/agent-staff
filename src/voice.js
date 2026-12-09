// Voz pela conta ElevenLabs que o usuário já ligou no Claude (conector com ELEVENLABS_API_KEY):
// ouvir (Scribe) e, se escolhida, falar com uma voz do ElevenLabs. A chave fica só no processo principal;
// a janela manda áudio e recebe texto (e vice-versa).
const API = 'https://api.elevenlabs.io';
const MAX_AUDIO = 10 * 1024 * 1024; // ~5 min de fala em WAV 16 kHz; mais que isso não é uma frase

// Procura a chave nos conectores do ~/.claude.json: os do usuário e os de cada projeto.
function findKey(cfg) {
  const groups = [cfg?.mcpServers, ...Object.values(cfg?.projects || {}).map((p) => p?.mcpServers)];
  for (const servers of groups) {
    for (const c of Object.values(servers || {})) {
      const k = c?.env?.ELEVENLABS_API_KEY;
      if (typeof k === 'string' && k.trim()) return k.trim();
    }
  }
  return null;
}

async function call(key, url, init = {}) {
  let r;
  try {
    r = await fetch(`${API}${url}`, { ...init, headers: { 'xi-api-key': key, ...init.headers }, signal: AbortSignal.timeout(30000) });
  } catch (e) {
    // ENOTFOUND/ECONNREFUSED/timeout: sem internet, ou o endereço bloqueado (VPN, bloqueador de anúncios, DNS)
    const why = e.cause?.code || e.name || e.message;
    throw new Error(`Não consegui falar com o ElevenLabs. Confira a internet (ou se uma VPN ou bloqueador está barrando o site).\n\n${why}`);
  }
  if (r.ok) return r;
  const why = (await r.text().catch(() => '')).slice(0, 300);
  if (r.status === 401) throw new Error(`O ElevenLabs não aceitou a chave.\n\n${why}`);
  if (r.status === 429) throw new Error(`O ElevenLabs pediu uma pausa (limite de uso).\n\n${why}`);
  throw new Error(`O ElevenLabs não respondeu agora (${r.status}).\n\n${why}`);
}

// audio: WAV (Uint8Array) gravado pela janela → texto em português.
async function transcribe(key, audio) {
  if (!(audio instanceof Uint8Array) || !audio.length || audio.length > MAX_AUDIO) throw new Error('Áudio inválido.');
  const form = new FormData();
  form.append('model_id', 'scribe_v2');
  form.append('language_code', 'por');
  form.append('tag_audio_events', 'false'); // sem "(risos)", "(ruído)" no texto
  form.append('file', new Blob([audio], { type: 'audio/wav' }), 'fala.wav');
  const { text } = await (await call(key, '/v1/speech-to-text', { method: 'POST', body: form })).json();
  return String(text ?? '').trim();
}

async function voices(key) {
  const { voices: list = [] } = await (await call(key, '/v1/voices')).json();
  return list.map((v) => ({ id: v.voice_id, name: v.name })).sort((a, b) => a.name.localeCompare(b.name, 'pt'));
}

// Uma frase → MP3. Flash v2.5: o modelo mais rápido, e aceita forçar o idioma.
async function speak(key, voiceId, text) {
  if (!/^[A-Za-z0-9]{8,40}$/.test(String(voiceId))) throw new Error('Voz inválida.');
  const body = JSON.stringify({ text: String(text ?? '').slice(0, 2000), model_id: 'eleven_flash_v2_5', language_code: 'pt' });
  const r = await call(key, `/v1/text-to-speech/${voiceId}?output_format=mp3_44100_64`, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
  return new Uint8Array(await r.arrayBuffer());
}

// Chave colada pela pessoa nas configurações: sem espaços, tamanho de chave de verdade.
function cleanKey(k) {
  const s = String(k ?? '').trim();
  if (!/^[\w-]{20,200}$/.test(s)) throw new Error('Essa chave não parece certa. Copie de novo a chave inteira do ElevenLabs.');
  return s;
}

// Créditos do mês (a chave precisa da permissão "User: leitura"). pct como o consumo do cérebro.
async function usage(key) {
  const s = await (await call(key, '/v1/user/subscription')).json();
  const used = Number(s.character_count) || 0;
  const limit = Number(s.character_limit) || 0;
  return { used, limit, pct: limit ? Math.min(100, Math.round((used / limit) * 100)) : null, resetsAt: s.next_character_count_reset_unix || null, tier: s.tier || '' };
}

module.exports = { findKey, cleanKey, transcribe, voices, speak, usage };
