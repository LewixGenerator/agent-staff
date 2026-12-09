// Voz local, grátis e open source: ouvir com whisper.cpp e falar com o Piper. Tudo offline.
// Fica em <dados>/models (modelos), <dados>/whisper-src (whisper compilado) e <dados>/piper.
// Instalação: scripts/setup-voice.sh. Sem eles, o app usa o reconhecimento e as vozes do Mac.
// Os dois ficam abertos depois do primeiro uso: carregar o modelo é a parte lenta.
const fs = require('fs');
const os = require('os');
const net = require('net');
const path = require('path');
const { execFile, spawn } = require('child_process');
const { promisify } = require('util');
const run = promisify(execFile);

const MAX_AUDIO = 10 * 1024 * 1024;
// base: ~3 s por frase num i7 Intel sem GPU; small: ~9 s e acerta um pouco mais
const MODELS = { base: 'ggml-base-q5_1.bin', small: 'ggml-small-q5_1.bin' };
const THREADS = String(Math.max(1, Math.min(8, os.cpus().length - 1)));

// compilado em <dados>/whisper-src (o Homebrew não instala no macOS 12) ou pelo Homebrew
const whisperBin = (dir, name) => [path.join(dir, 'whisper-src', 'build', 'bin', name), `/opt/homebrew/bin/${name}`, `/usr/local/bin/${name}`]
  .find((b) => fs.existsSync(b)) || null;
const modelPath = (dir, model) => path.join(dir, 'models', MODELS[model] || MODELS.base);
const whisperModels = (dir) => Object.keys(MODELS).filter((m) => fs.existsSync(modelPath(dir, m)));
const hasWhisper = (dir, model = 'base') => !!whisperBin(dir, 'whisper-cli') && fs.existsSync(modelPath(dir, model));

// O prompt inicial do whisper puxa a grafia dos nomes e o estilo (pontuação, português do Brasil).
const prompt = (words) => `Conversa em português do Brasil.${words.length ? ` Nomes: ${words.join(', ')}.` : ''}`;

// ---------------- whisper: servidor local aberto ----------------

let server = null; // { model, port, proc, ready: Promise }

const freePort = () => new Promise((resolve, reject) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }).on('error', reject);
});

function startServer(dir, model) {
  if (server?.model === model) return server.ready;
  stopServer();
  const bin = whisperBin(dir, 'whisper-server');
  if (!bin) return Promise.reject(new Error('sem whisper-server'));
  const me = { model, proc: null };
  me.ready = (async () => {
    me.port = await freePort();
    me.proc = spawn(bin, ['-m', modelPath(dir, model), '-l', 'pt', '-t', THREADS, '--host', '127.0.0.1', '--port', String(me.port)], { stdio: 'ignore' });
    me.proc.on('exit', () => { if (server === me) server = null; });
    // espera o modelo carregar (até 30 s)
    for (let t = 0; t < 300; t++) {
      if (server !== me) throw new Error('whisper-server parado');
      try { if ((await fetch(`http://127.0.0.1:${me.port}/`, { signal: AbortSignal.timeout(500) })).ok) return me; } catch { /* ainda carregando */ }
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error('whisper-server não subiu');
  })();
  me.ready.catch(() => { if (server === me) stopServer(); });
  server = me;
  return me.ready;
}

function stopServer() {
  server?.proc?.kill();
  server = null;
}

async function viaServer(dir, model, audio, words) {
  const s = await startServer(dir, model);
  const form = new FormData();
  form.append('file', new Blob([audio], { type: 'audio/wav' }), 'fala.wav');
  form.append('language', 'pt');
  form.append('prompt', prompt(words));
  form.append('response_format', 'json');
  const r = await fetch(`http://127.0.0.1:${s.port}/inference`, { method: 'POST', body: form, signal: AbortSignal.timeout(60000) });
  if (!r.ok) throw new Error(`whisper-server ${r.status}`);
  return (await r.json()).text ?? '';
}

// Reserva: abre o whisper-cli só para esta fala (carrega o modelo de novo).
async function viaCli(dir, model, audio, words) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-staff-whisper-'));
  const wav = path.join(tmp, 'fala.wav');
  try {
    fs.writeFileSync(wav, audio);
    const { stdout } = await run(whisperBin(dir, 'whisper-cli'), ['-m', modelPath(dir, model), '-f', wav, '-l', 'pt', '-t', THREADS, '-nt', '-np', '--prompt', prompt(words)],
      { timeout: 60000, maxBuffer: 1024 * 1024 });
    return stdout;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

async function transcribe(dir, audio, words = [], model = 'base') {
  if (!(audio instanceof Uint8Array) || !audio.length || audio.length > MAX_AUDIO) throw new Error('Áudio inválido.');
  if (!MODELS[model] || !fs.existsSync(modelPath(dir, model))) model = 'base';
  try {
    return clean(await viaServer(dir, model, audio, words));
  } catch (e) {
    console.warn('whisper-server falhou, usando o whisper-cli:', e.message);
    return clean(await viaCli(dir, model, audio, words));
  }
}

// O whisper inventa frases em silêncio ("Legendas pela comunidade…", "[Música]"): descarta.
function clean(out) {
  const t = String(out).replace(/\[[^\]]*\]|\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  if (/legendas|amara\.org|inscreva-se|obrigad[oa] por assistir/i.test(t)) return '';
  return t;
}

// ---------------- Piper: um processo aberto por voz ----------------

const piperDir = (dir) => path.join(dir, 'piper');
const piperBin = (dir) => path.join(piperDir(dir), 'piper');
const piperVoices = (dir) => {
  try {
    return fs.readdirSync(path.join(dir, 'models')).filter((f) => f.endsWith('.onnx') && fs.existsSync(path.join(dir, 'models', `${f}.json`)))
      .map((f) => ({ id: f.slice(0, -5), name: f.slice(0, -5).replace(/^pt_BR-/, '').replace(/-/g, ' ') }));
  } catch { return []; }
};
const hasPiper = (dir) => fs.existsSync(piperBin(dir)) && piperVoices(dir).length > 0;

let piper = null; // { voiceId, proc, waiting: [{ wav, resolve, reject }] }

// --json-input: uma linha {"text","output_file"} por frase; o Piper responde com o caminho do arquivo pronto.
function openPiper(dir, voiceId) {
  if (piper?.voiceId === voiceId) return piper;
  stopPiper();
  const proc = spawn(piperBin(dir), ['-m', path.join(dir, 'models', `${voiceId}.onnx`), '--espeak_data', path.join(piperDir(dir), 'espeak-ng-data'), '--json-input'],
    { env: { ...process.env, DYLD_LIBRARY_PATH: path.join(piperDir(dir), 'lib') } });
  const me = { voiceId, proc, waiting: [], err: '' };
  let buf = '';
  proc.stdout.on('data', (b) => {
    buf += b;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      buf = buf.slice(i + 1);
      me.waiting.shift()?.done(); // as frases saem na ordem em que entraram
    }
  });
  proc.stderr.on('data', (b) => { me.err = (me.err + b).slice(-300); });
  const fail = () => {
    if (piper === me) piper = null;
    for (const w of me.waiting.splice(0)) w.fail(new Error(`O Piper parou. ${me.err}`));
  };
  proc.on('exit', fail);
  proc.on('error', fail);
  piper = me;
  return me;
}

function stopPiper() {
  piper?.proc.kill();
  piper = null;
}

// Uma frase → WAV.
function speak(dir, voiceId, text) {
  if (!piperVoices(dir).some((v) => v.id === voiceId)) return Promise.reject(new Error('Voz inválida.'));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-staff-piper-'));
  const wav = path.join(tmp, 'fala.wav');
  const p = openPiper(dir, voiceId);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { stopPiper(); reject(new Error('O Piper demorou demais.')); }, 30000);
    p.waiting.push({
      done: () => { clearTimeout(timer); try { resolve(new Uint8Array(fs.readFileSync(wav))); } catch (e) { reject(e); } },
      fail: (e) => { clearTimeout(timer); reject(e); },
    });
    p.proc.stdin.write(`${JSON.stringify({ text: String(text ?? '').slice(0, 2000).replace(/\s+/g, ' '), output_file: wav })}\n`);
  }).finally(() => fs.rmSync(tmp, { recursive: true, force: true }));
}

// Ao abrir a conversa por voz: já carrega os modelos, para a primeira frase não esperar.
function warm(dir, { model = 'base', voiceId } = {}) {
  if (hasWhisper(dir, model)) startServer(dir, model).catch(() => {});
  if (voiceId && hasPiper(dir) && piperVoices(dir).some((v) => v.id === voiceId)) openPiper(dir, voiceId);
}

const stopAll = () => { stopServer(); stopPiper(); };

module.exports = { warm, hasWhisper, whisperModels, transcribe, clean, hasPiper, piperVoices, speak, stopAll };
