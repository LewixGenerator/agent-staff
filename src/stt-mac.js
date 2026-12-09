// Ouvir de graça: o reconhecimento de fala do próprio macOS (native/Transcrever.swift).
// Na primeira vez, compila um mini-app (precisa do swiftc das ferramentas de linha de comando da Apple).
// Abre pelo `open` para o macOS pedir a permissão em nome dele, e não derrubar o app.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');
const run = promisify(execFile);

// No app empacotado, o swiftc não lê de dentro do app.asar: o .swift vai desempacotado (asarUnpack).
const SRC = path.join(__dirname, '..', 'native', 'Transcrever.swift').replace('app.asar', 'app.asar.unpacked');
const MAX_AUDIO = 10 * 1024 * 1024;

const PLIST = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>dev.lewix.agent-staff.transcrever</string>
<key>CFBundleName</key><string>Agent Staff Voz</string>
<key>CFBundleExecutable</key><string>Transcrever</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>LSUIElement</key><true/>
<key>NSSpeechRecognitionUsageDescription</key><string>Para o Agent Staff entender o que você fala.</string>
</dict></plist>`;

let building = null;
// Compila de novo só se o .swift mudou depois do último build.
function ensureApp(dir) {
  const app = path.join(dir, 'Transcrever.app');
  const bin = path.join(app, 'Contents', 'MacOS', 'Transcrever');
  const fresh = fs.existsSync(bin) && fs.statSync(bin).mtimeMs >= fs.statSync(SRC).mtimeMs;
  if (fresh) return Promise.resolve(app);
  building ||= (async () => {
    fs.mkdirSync(path.dirname(bin), { recursive: true });
    fs.writeFileSync(path.join(app, 'Contents', 'Info.plist'), PLIST);
    try {
      await run('swiftc', ['-O', SRC, '-o', bin], { timeout: 180000 });
      await run('codesign', ['--force', '--sign', '-', app]); // assinatura local: o macOS lembra a permissão
    } catch (e) {
      throw new Error(`Não consegui preparar o reconhecimento de voz do Mac.\n\n${e.stderr || e.message}`);
    }
    return app;
  })().finally(() => { building = null; });
  return building;
}

// audio: WAV (Uint8Array) → texto em português. words: nomes e termos que ajudam a acertar.
async function transcribe(dir, audio, words = []) {
  if (!(audio instanceof Uint8Array) || !audio.length || audio.length > MAX_AUDIO) throw new Error('Áudio inválido.');
  const app = await ensureApp(dir);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-staff-fala-'));
  const wav = path.join(tmp, 'fala.wav');
  const txt = path.join(tmp, 'fala.txt');
  try {
    const vocab = path.join(tmp, 'palavras.txt');
    fs.writeFileSync(wav, audio);
    fs.writeFileSync(vocab, words.join('\n'));
    // -W espera terminar; -n uma cópia por fala; -g sem roubar o foco
    await run('open', ['-W', '-n', '-g', '-a', app, '--args', wav, txt, vocab], { timeout: 70000 });
    const text = fs.existsSync(txt) ? fs.readFileSync(txt, 'utf8').trim() : 'ERRO: o reconhecimento do Mac não respondeu';
    if (text.startsWith('ERRO: ')) throw new Error(text.slice(6));
    return text;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

module.exports = { transcribe };
