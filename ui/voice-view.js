// Conversa por voz. Ciclo: ouço (microfone + detector de fala) → transcrevo (reconhecimento do Mac, grátis; src/stt-mac.js)
// → mando pela MESMA conversa do chat (send, app.js: fica no histórico) → leio a resposta em voz alta
// frase por frase, enquanto ela chega → volto a ouvir. Falar por cima (ou tocar no círculo) interrompe.
// Detector de fala: Silero VAD (rede neural, ui/vendor/vad); se não carregar, cai no detector por volume.
// Voz da resposta: uma voz do Mac (grátis, na hora), do Piper (grátis, neural, offline) ou do ElevenLabs (gasta créditos).

const V = {
  on: false,
  state: 'idle', // listening | hearing | transcribing | thinking | speaking | paused
  stream: null, ctx: null, raf: 0,
  level: 0, noise: 0.004, // volume do microfone agora e o do ambiente (para o detector se ajustar)
  pre: [], rec: null, loudMs: 0, quietMs: 0, recMs: 0, // pedaços de áudio: antes da fala e durante
  micOff: false,
  vad: null, echo: false, // Silero VAD; echo: a "fala" que ele ouviu era a minha própria voz voltando
  mine: false, // a resposta que está chegando é de uma pergunta falada
  said: '', cut: 0, discard: false, // texto da resposta, até onde já foi para a fila, e se parei de ouvir ela
  queue: [], playing: null, paused: false,
  firstPending: false, // a próxima frase é a primeira da resposta (fastStart)
  badKey: false, // o ElevenLabs recusou a chave
};

// Detector de fala: alto o bastante por START ms começa; END ms de silêncio termina.
// Enquanto eu falo, pede mais (a minha própria voz sai na caixa de som e volta pelo microfone).
// Reserva para quando o Silero não carrega. O limite de volume também filtra o eco da minha voz no Silero.
const START_MS = 200;
const START_MS_TALKING = 400;
const END_MS = 900;
const MAX_MS = 30000;
const MIN_SPEECH_MS = 350;
const PRE_MS = 400;
const threshold = () => Math.max(0.012, V.noise * 3) * (V.playing ? 3 : 1);

// ptt: "apertar para falar" (segura espaço ou o círculo); senão, conversa contínua com o detector de fala.
// stt: quem entende a fala ('auto': Apple com internet, whisper sem); sttModel: modelo do whisper.
// fastStart: com Piper/ElevenLabs, a 1ª frase de cada resposta sai na voz do Mac (instantânea) enquanto a outra carrega.
const prefs = { voice: '', rate: 1, volume: 1, muted: false, ptt: false, stt: 'auto', sttModel: 'base', fastStart: true, ...(() => { try { return JSON.parse(store.get('voice:prefs') || '{}'); } catch { return {}; } })() };
const savePrefs = () => store.set('voice:prefs', JSON.stringify(prefs));
const usesEleven = () => prefs.voice.startsWith('el:');
const usesPiper = () => prefs.voice.startsWith('piper:');

const STATES = {
  listening: ['Estou ouvindo…', 'Pode falar.'],
  hearing: ['Ouvindo você…', ''],
  transcribing: ['Entendendo…', ''],
  thinking: ['Pensando…', 'Toque no círculo para interromper.'],
  speaking: ['Falando…', 'Fale por cima ou toque no círculo para me interromper.'],
  paused: ['Microfone pausado', 'Toque no círculo para voltar a ouvir.'],
};

const PTT_STATES = {
  listening: ['Pronto para ouvir', 'Segure a barra de espaço ou o círculo enquanto fala.'],
  hearing: ['Ouvindo você…', 'Solte para enviar.'],
};
// Atalho global em formato do Electron ("Alt+Shift+K") → como o Mac mostra (⌥⇧K).
const MAC_KEYS = { Command: '⌘', Control: '⌃', Alt: '⌥', Shift: '⇧', Space: 'Espaço' };
const prettyKey = (k) => k.split('+').map((p) => MAC_KEYS[p] ?? p).join('');
const pttHint = () => (state.voice?.pttKey ? ` Em qualquer app: ${prettyKey(state.voice.pttKey)} para começar e de novo para enviar.` : '');

function setVoiceState(s, hint) {
  V.state = s;
  $('#voice').dataset.state = s;
  const [title, sub] = (prefs.ptt && PTT_STATES[s]) || STATES[s];
  $('#voice-state').textContent = title;
  $('#voice-hint').textContent = hint ?? (s === 'listening' ? sub + pttHint() : sub);
  $('#voice-orb').setAttribute('aria-label', s === 'paused' ? 'Voltar a ouvir' : s === 'speaking' || s === 'thinking' ? 'Interromper' : 'Estou ouvindo');
}

// Depois de qualquer passo: decide o estado de descanso certo.
function settle(hint) {
  if (!V.on || V.rec || V.state === 'transcribing') return;
  if (V.playing || V.queue.length) return setVoiceState('speaking');
  setVoiceState(V.mine ? 'thinking' : V.micOff ? 'paused' : 'listening', hint);
}

// ---------------- abrir e fechar ----------------

async function openVoice() {
  if (V.on) return;
  try {
    V.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  } catch {
    return openSheet('Conversa por voz',
      empty('micOff', 'Não consegui usar o microfone', 'Libere o microfone para o Agent Staff em Ajustes do Sistema › Privacidade e Segurança › Microfone, e tente de novo.'));
  }
  showTab('home'); // a conversa falada aparece no chat quando a tela de voz fecha
  api.invoke('voice:warm', { model: prefs.sttModel, voiceId: usesPiper() ? prefs.voice.slice(6) : undefined }).catch(() => {});
  V.ctx = new AudioContext();
  const src = V.ctx.createMediaStreamSource(V.stream);
  // shortcut: ScriptProcessor é antigo mas basta para 1 canal; trocar por AudioWorklet se o Chromium remover.
  const proc = V.ctx.createScriptProcessor(2048, 1, 1);
  const silent = V.ctx.createGain();
  silent.gain.value = 0; // o processador só roda ligado à saída; mudo para não ecoar o microfone
  src.connect(proc).connect(silent).connect(V.ctx.destination);
  proc.onaudioprocess = (e) => onChunk(new Float32Array(e.inputBuffer.getChannelData(0)), (2048 / V.ctx.sampleRate) * 1000);
  V.vad = await startVad(V.stream);
  if (prefs.ptt) V.vad?.pause();
  Object.assign(V, { on: true, micOff: false, pre: [], rec: null, loudMs: 0, mine: false, queue: [], playing: null, badKey: false });
  document.body.classList.add('voice-on'); // o chat vira o painel da voz: a conversa fica no feed de sempre
  showTab('home');
  paintControls();
  $('#voice').hidden = false;
  setVoiceState('listening', prefs.ptt ? undefined : 'Pode falar. Com fones de ouvido, dá para me interromper falando.');
  animate();
  $('#voice-end').focus();
}

function closeVoice() {
  if (!V.on) return;
  V.on = false;
  stopSpeaking();
  V.mine = false; // a resposta em andamento continua chegando no chat, só não é mais lida
  V.vad?.destroy();
  V.vad = null;
  V.stream?.getTracks().forEach((t) => t.stop());
  V.ctx?.close();
  cancelAnimationFrame(V.raf);
  $('#voice').hidden = true;
  document.body.classList.remove('voice-on');
  $('#voice-dictation').hidden = true;
  $('#voice').dataset.state = 'idle';
  $('#msg').focus();
}

// O círculo acompanha o volume do microfone (ouvindo) com --lvl de 0 a 1.
function animate() {
  let shown = 0;
  const tick = () => {
    const target = V.state === 'listening' || V.state === 'hearing' ? Math.min(1, V.level * 14) : 0;
    shown += (target - shown) * 0.25;
    $('#voice').style.setProperty('--lvl', shown.toFixed(3));
    V.raf = requestAnimationFrame(tick);
  };
  tick();
}

// ---------------- ouvir ----------------

function onChunk(buf, ms) {
  if (!V.on) return;
  let sum = 0;
  for (const x of buf) sum += x * x;
  const rms = Math.sqrt(sum / buf.length);
  V.level = V.micOff ? 0 : rms;
  if (!V.playing && !V.rec && rms < threshold()) V.noise = V.noise * 0.95 + rms * 0.05;
  if (prefs.ptt) {
    if (!V.rec || V.micOff) return;
    V.rec.push(buf);
    V.recMs += ms;
    if (V.recMs >= MAX_MS) pttUp();
    return;
  }
  if (V.vad || V.micOff || V.state === 'transcribing') return;
  const loud = rms > threshold();
  if (!V.rec) {
    V.pre.push(buf);
    while (V.pre.length * ms > PRE_MS) V.pre.shift();
    if (!loud) {
      V.loudMs = 0;
      return;
    }
    V.loudMs += ms;
    if (V.loudMs < (V.playing ? START_MS_TALKING : START_MS)) return;
    pauseSpeech(); // falou por cima: eu espero; se foi só barulho, continuo de onde parei
    Object.assign(V, { rec: V.pre, pre: [], quietMs: 0, recMs: V.loudMs });
    setVoiceState('hearing');
    return;
  }
  V.rec.push(buf);
  V.recMs += ms;
  V.quietMs = loud ? 0 : V.quietMs + ms;
  if (V.quietMs >= END_MS || V.recMs >= MAX_MS) endUtterance();
}

function endUtterance() {
  const chunks = V.rec;
  const speechMs = V.recMs - V.quietMs;
  V.rec = null;
  if (speechMs < MIN_SPEECH_MS) return goOn(); // tosse, batida na mesa…
  transcribe(toWav(chunks, V.ctx.sampleRate));
}

// Apertar para falar: segurou, eu paro de falar e gravo; soltou, eu transcrevo.
function pttDown() {
  if (!V.on || !prefs.ptt || V.rec || V.state === 'transcribing') return;
  if (V.micOff) return settle('O microfone está pausado. Toque no botão do microfone para ligar.');
  bargeIn();
  Object.assign(V, { rec: [], recMs: 0, quietMs: 0 });
  setVoiceState('hearing');
}

function pttUp() {
  if (!V.rec || !prefs.ptt) return;
  const chunks = V.rec;
  const ms = V.recMs;
  V.rec = null;
  if (ms < MIN_SPEECH_MS) return goOn('Foi rapidinho. Segure enquanto fala e solte no fim.');
  transcribe(toWav(chunks, V.ctx.sampleRate));
}

// Trocou o modo com a voz aberta: liga ou desliga o detector de fala na hora.
function applyListenMode() {
  if (!V.on) return;
  V.rec = null;
  if (prefs.ptt) V.vad?.pause(); else if (!V.micOff) V.vad?.start();
  settle();
}

function goOn(hint) { V.state = 'listening'; resumeSpeech(); settle(hint); }

// Silero VAD no mesmo microfone. Fala detectada: pauso a minha voz; fim da fala: transcrevo (já em 16 kHz).
async function startVad(stream) {
  if (!window.vad) return null;
  try {
    const m = await vad.MicVAD.new({
      stream,
      baseAssetPath: 'vendor/vad/',
      onnxWASMBasePath: 'vendor/vad/',
      positiveSpeechThreshold: 0.6,
      negativeSpeechThreshold: 0.4,
      redemptionFrames: 10, // ~1 s de silêncio encerra a frase
      minSpeechFrames: 4,
      preSpeechPadFrames: 2,
      onSpeechStart: () => {
        if (!V.on || V.micOff || prefs.ptt || V.state === 'transcribing') return;
        // tocando a resposta e o som é baixo: é a minha voz voltando pela caixa de som
        V.echo = !!V.playing && V.level < threshold();
        if (V.echo) return;
        pauseSpeech();
        setVoiceState('hearing');
      },
      onVADMisfire: () => { if (!V.echo && V.on && !prefs.ptt) goOn(); V.echo = false; },
      onSpeechEnd: (audio) => {
        const echo = V.echo;
        V.echo = false;
        if (!V.on || V.micOff || echo || prefs.ptt || V.state === 'transcribing') return;
        transcribe(toWav([audio], 16000));
      },
    });
    m.start();
    return m;
  } catch (e) {
    console.warn('Silero VAD não carregou, usando o detector por volume:', e);
    return null;
  }
}

async function transcribe(wav) {
  setVoiceState('transcribing');
  let text = '';
  try {
    text = await api.invoke('voice:listen', wav, { engine: prefs.stt, model: prefs.sttModel });
  } catch (e) {
    const msg = errText(e).split('\n')[0];
    if (!V.on) return;
    if (/Ditado/.test(msg)) {
      $('#voice-dictation').hidden = false;
      return goOn('O Ditado do Mac está desligado. Toque no botão, ligue o Ditado e depois é só falar de novo.');
    }
    return goOn(`Não consegui entender agora: ${msg}`);
  }
  $('#voice-dictation').hidden = true; // entendeu: o Ditado está ligado
  if (!V.on) return;
  if (text.replace(/[^\p{L}\p{N}]/gu, '').length < 2) return goOn();
  V.state = 'listening';
  bargeIn(); // falou de verdade: a fala nova vence a resposta antiga
  if (!(await idle())) return settle('Ainda estou terminando a resposta anterior. Fala de novo daqui a pouco?');
  Object.assign(V, { said: '', cut: 0, discard: false, mine: true, firstPending: true });
  if (modePref === 'auto') await setChatMode(guessMode(text, chatMode).mode); // na voz não dá para perguntar: vai no palpite
  if (!send(text, { voice: true })) {
    V.mine = false;
    return settle('Não consegui mandar agora. Tenta de novo?');
  }
  settle();
}

// Espera a resposta anterior terminar (ex.: logo depois de interromper). false: não terminou a tempo.
async function idle(ms = 6000) {
  for (let t = 0; busy && t < ms; t += 100) await new Promise((r) => setTimeout(r, 100));
  return !busy;
}

// Áudio do microfone → WAV mono 16 kHz, 16 bits (o tamanho que o reconhecimento de fala usa).
function toWav(chunks, rate) {
  const all = new Float32Array(chunks.reduce((n, c) => n + c.length, 0));
  let o = 0;
  for (const c of chunks) { all.set(c, o); o += c.length; }
  const step = rate / 16000;
  const n = Math.floor(all.length / step);
  const out = new DataView(new ArrayBuffer(44 + n * 2));
  const str = (at, s) => [...s].forEach((ch, i) => out.setUint8(at + i, ch.charCodeAt(0)));
  str(0, 'RIFF'); out.setUint32(4, 36 + n * 2, true); str(8, 'WAVEfmt ');
  out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true);
  out.setUint32(24, 16000, true); out.setUint32(28, 32000, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true);
  str(36, 'data'); out.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) {
    // média do trecho (evita chiado de só pular amostras)
    const a = Math.floor(i * step);
    const b = Math.max(a + 1, Math.floor((i + 1) * step));
    let s = 0;
    for (let j = a; j < b; j++) s += all[j];
    const v = Math.max(-1, Math.min(1, s / (b - a)));
    out.setInt16(44 + i * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true);
  }
  return new Uint8Array(out.buffer);
}

// ---------------- responder ----------------

api.on('chat:event', (e) => {
  if (!V.on || !V.mine) return;
  if (e.type === 'delta') {
    V.said += e.text;
    if (!V.discard) queueSentences(false);
  } else if (e.type === 'tool') {
    V.said += '\n';
    settle(`${e.label}…`);
  }
});

// Fim da resposta (com ou sem erro), avisado pelo chat (finish, app.js): fala o resto ou o aviso.
window.addEventListener('turn-end', ({ detail: { error, limit } }) => {
  if (!V.on || !V.mine) return;
  V.mine = false;
  if (V.discard) return settle();
  if (limit) enqueue(limit.tooBig ? 'Esse pedido ficou grande demais para esta conta.' : 'Chegamos ao limite de uso por agora. Volto a responder quando a cota renovar.');
  else if (error) enqueue('Hmm, não consegui terminar isso agora. Pode tentar de novo?');
  else queueSentences(true);
  settle();
});

// Manda para a fila só frases completas (ou o resto, no fim), já sem marcação.
function queueSentences(final) {
  const rest = V.said.slice(V.cut);
  const end = final ? rest.length : sentenceEnd(rest);
  if (!end) return;
  V.cut += end;
  const text = speakable(rest.slice(0, end));
  if (text) enqueue(text);
}

// Voz do ElevenLabs: o áudio é pedido já ao entrar na fila, então a próxima frase fica pronta enquanto a atual toca.
function enqueue(text) {
  if (prefs.muted) return;
  const item = { text };
  const quick = V.firstPending && prefs.fastStart; // 1ª frase na voz do Mac: começa a falar na hora
  V.firstPending = false;
  if (quick) { V.queue.push(item); if (!V.playing) playNext(); return; }
  if (usesEleven() && !V.badKey) item.audio = api.invoke('voice:speak', prefs.voice.slice(3), text).catch((e) => {
    // chave recusada não se resolve na próxima frase: avisa uma vez e para de pedir até reabrir a voz
    if (!V.badKey && errText(e).includes('não aceitou a chave')) {
      V.badKey = true;
      toast('O ElevenLabs recusou a chave. Estou falando com a voz do Mac; troque a chave em Configurações.');
    }
    return null;
  });
  if (usesPiper()) item.audio = api.invoke('voice:piper-speak', prefs.voice.slice(6), text).catch(() => null);
  V.queue.push(item);
  if (!V.playing) playNext();
}

async function playNext() {
  const item = V.queue.shift();
  V.playing = item || null;
  if (!item) return settle();
  setVoiceState('speaking');
  const next = () => { if (V.playing === item) playNext(); };
  const bytes = item.audio && await item.audio;
  if (V.playing !== item) return; // interrompido enquanto o áudio chegava
  if (bytes) {
    const url = URL.createObjectURL(new Blob([bytes], { type: usesPiper() ? 'audio/wav' : 'audio/mpeg' }));
    const a = new Audio(url);
    a.volume = prefs.volume;
    a.playbackRate = prefs.rate;
    item.el = a;
    item.stop = () => a.pause();
    a.onended = a.onerror = () => { URL.revokeObjectURL(url); next(); };
    if (!V.paused) a.play().catch(a.onended);
    return;
  }
  // voz do Mac (ou a do ElevenLabs falhou nesta frase: fala com a do Mac para não ficar mudo)
  const u = new SpeechSynthesisUtterance(item.text);
  u.lang = 'pt-BR';
  u.voice = macVoice();
  u.rate = prefs.rate;
  u.volume = prefs.volume;
  u.onend = u.onerror = next;
  item.stop = () => speechSynthesis.cancel();
  speechSynthesis.speak(u);
  if (V.paused) speechSynthesis.pause();
}

function stopSpeaking() {
  const p = V.playing;
  V.queue = [];
  V.playing = null;
  V.paused = false;
  p?.stop?.();
}

function pauseSpeech() {
  if (!V.playing || V.paused) return;
  V.paused = true;
  if (V.playing.el) V.playing.el.pause(); else speechSynthesis.pause();
}

function resumeSpeech() {
  if (!V.paused) return;
  V.paused = false;
  if (V.playing?.el) V.playing.el.play().catch(V.playing.el.onended); else speechSynthesis.resume();
}

// Interromper: paro de falar e, se a resposta ainda está chegando, peço para o Claude parar também.
function bargeIn() {
  stopSpeaking();
  if (V.mine && !V.discard) {
    V.discard = true;
    api.invoke('chat:stop').catch(() => {});
  }
}

function macVoices() {
  const all = speechSynthesis.getVoices();
  const pt = all.filter((v) => /^pt/i.test(v.lang));
  return (pt.length ? pt : all).sort((a, b) => (b.lang === 'pt-BR') - (a.lang === 'pt-BR'));
}
const macVoice = () => {
  const list = macVoices();
  return list.find((v) => `mac:${v.voiceURI}` === prefs.voice) || list.find((v) => /luciana/i.test(v.name)) || list[0] || null;
};

// ---------------- tela ----------------

function paintControls() {
  const mic = $('#voice-mic');
  mic.innerHTML = icon(V.micOff ? 'micOff' : 'mic');
  mic.setAttribute('aria-pressed', String(V.micOff));
  mic.title = V.micOff ? 'Voltar a ouvir' : 'Pausar o microfone';
  mic.setAttribute('aria-label', mic.title);
  const snd = $('#voice-sound');
  snd.innerHTML = icon(prefs.muted ? 'speakerOff' : 'speaker');
  snd.setAttribute('aria-pressed', String(prefs.muted));
  snd.title = prefs.muted ? 'Voltar a falar' : 'Silenciar minha voz (só texto)';
  snd.setAttribute('aria-label', snd.title);
  $('#voice-volume').value = prefs.volume;
}

function toggleMic() {
  V.micOff = !V.micOff;
  V.stream?.getAudioTracks().forEach((t) => { t.enabled = !V.micOff; });
  if (V.micOff) V.rec = null;
  if (V.vad && !prefs.ptt) V.micOff ? V.vad.pause() : V.vad.start();
  paintControls();
  settle();
}

$('#voice-start').innerHTML = icon('wave');
$('#voice-start').onclick = openVoice;
$('#voice-end').innerHTML = icon('x');
$('#voice-end').onclick = closeVoice;
$('#voice-dictation').onclick = () => api.invoke('voice:dictation');
$('#voice-prefs').innerHTML = icon('gear');
$('#voice-prefs').onclick = voicePrefsSheet;
$('#voice-mic').onclick = toggleMic;
$('#voice-sound').onclick = () => {
  prefs.muted = !prefs.muted;
  savePrefs();
  if (prefs.muted) stopSpeaking();
  paintControls();
  settle();
};
$('#voice-volume').oninput = (e) => {
  prefs.volume = Number(e.target.value);
  savePrefs();
  if (V.playing?.el) V.playing.el.volume = prefs.volume; // a voz do Mac só muda na próxima frase
};
$('#voice-orb').onclick = () => {
  if (prefs.ptt) return; // no "apertar para falar" o círculo é segurado (pointerdown/up abaixo)
  if (V.state === 'speaking' || V.state === 'thinking') { bargeIn(); settle(); } else if (V.micOff) toggleMic();
};
$('#voice-orb').onpointerdown = (e) => { if (prefs.ptt) { e.currentTarget.setPointerCapture(e.pointerId); pttDown(); } };
$('#voice-orb').onpointerup = $('#voice-orb').onpointercancel = () => pttUp();
// Esc fecha a voz antes de esconder a janela (o Esc geral está em app.js).
// Espaço: na conversa contínua pausa o microfone; no "apertar para falar", segurar fala e soltar envia.
const typing = (t) => /^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName);
window.addEventListener('keydown', (e) => {
  if (!V.on || !$('#sheet').hidden) return;
  if (e.key === 'Escape') { e.stopPropagation(); closeVoice(); }
  if (e.key !== ' ' || typing(e.target)) return;
  if (prefs.ptt) { e.preventDefault(); if (!e.repeat) pttDown(); } else if (e.target === document.body) { e.preventDefault(); toggleMic(); }
}, true);
// no "apertar para falar", soltar o espaço não pode "clicar" no botão em foco (ex.: o de encerrar)
window.addEventListener('keyup', (e) => {
  if (!V.on || !prefs.ptt || e.key !== ' ' || typing(e.target)) return;
  e.preventDefault();
  pttUp();
}, true);

// Atalho global (src/main.js, registerPtt): chega mesmo com a janela sem foco.
// Apertar para falar: 1º toque começa a gravar, 2º envia. Conversa contínua: abre a voz ou pausa/volta o microfone.
api.on('voice:ptt', async () => {
  if (!V.on) {
    await openVoice();
    if (!V.on || !prefs.ptt) return;
  } else if (!prefs.ptt) return toggleMic();
  if (V.rec) pttUp(); else pttDown();
});

// Grava a combinação de teclas e registra como atalho global. Precisa de um modificador (ou F1–F24).
function pttKeyField() {
  const show = el('kbd', { class: 'ptt-key', text: state.voice?.pttKey ? prettyKey(state.voice.pttKey) : 'Nenhuma' });
  const msg = el('small', { class: 'hint', role: 'status' });
  const save = async (key) => {
    try {
      const k = await api.invoke('voice:ptt-key', key);
      state.voice = { ...state.voice, pttKey: k };
      show.textContent = k ? prettyKey(k) : 'Nenhuma';
      msg.textContent = k ? 'Pronto. Funciona mesmo com outro app na frente.' : 'Atalho desligado.';
    } catch (e) { msg.textContent = errText(e).split('\n')[0]; }
  };
  const rec = el('button', { type: 'button', class: 'ghost-btn', text: 'Escolher tecla', onclick: () => {
    rec.textContent = 'Aperte a combinação… (Esc cancela)';
    const onKey = (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (/^(Meta|Control|Alt|Shift)$/.test(e.key)) return; // espera a tecla de verdade
      window.removeEventListener('keydown', onKey, true);
      rec.textContent = 'Escolher tecla';
      if (e.key === 'Escape') return;
      const key = accelFrom(e);
      if (!key) return (msg.textContent = 'Use junto com ⌘, ⌃, ⌥ ou ⇧ (ou uma tecla F1–F24), para não atrapalhar o que você digita.');
      save(key);
    };
    window.addEventListener('keydown', onKey, true);
  } });
  const clear = el('button', { type: 'button', class: 'link', text: 'Desligar', onclick: () => save('') });
  return pickerField('Atalho de voz em qualquer app', el('div', { class: 'ptt-row' }, show, rec, clear, msg),
    'Funciona com o Agent Staff em segundo plano (ex.: navegando com a janela flutuante do lado). No "apertar para falar", aperte uma vez para começar e outra para enviar.');
}

// KeyboardEvent → atalho do Electron. e.code dá a tecla física (com ⌥, e.key vira "ß", "∂"…).
function accelFrom(e) {
  const mods = [e.metaKey && 'Command', e.ctrlKey && 'Control', e.altKey && 'Alt', e.shiftKey && 'Shift'].filter(Boolean);
  const c = e.code;
  const key = /^Key[A-Z]$/.test(c) ? c.slice(3) : /^Digit\d$/.test(c) ? c.slice(5) : /^F([1-9]|1\d|2[0-4])$/.test(c) ? c
    : { Space: 'Space', Backquote: '`', Minus: '-', Equal: '=', Comma: ',', Period: '.', Slash: '/', Semicolon: ';', Quote: "'", BracketLeft: '[', BracketRight: ']', Backslash: '\\',
      ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right' }[c];
  if (!key || (!mods.length && !/^F\d/.test(key))) return null;
  return [...mods, key].join('+');
}

// Escolha da voz das respostas em dois passos: de onde (Mac ou ElevenLabs) e qual.
// O ElevenLabs só é consultado quando é o escolhido. key: chave colada e ainda não salva;
// canEleven: false quando ainda não há chave (o botão avisa o que falta).
function voicePicker(current, onPick, { key, canEleven = true } = {}) {
  let engine = current.startsWith('el:') && canEleven ? 'el' : current.startsWith('piper:') ? 'piper' : 'mac';
  let value = current;
  const pick = (v) => { value = v; onPick(v); };
  const box = el('div', { class: 'voice-picker' });
  let round = 0; // trocou de origem enquanto a lista carregava: a resposta antiga é ignorada
  const paint = async () => {
    const my = ++round;
    const seg = segmented([['mac', 'Mac'], ['piper', 'Piper (grátis)'], ['el', 'ElevenLabs']], () => engine, (v) => {
      if (v === 'el' && !canEleven) return toast('Para usar as vozes do ElevenLabs, cole a chave dele primeiro.');
      if (v !== engine) { engine = v; paint(); }
    });
    seg.setAttribute('aria-label', 'De onde vem a minha voz');
    const select = el('select', { 'aria-label': 'Voz' });
    select.onchange = () => pick(select.value);
    const status = el('small', { class: 'hint' });
    box.replaceChildren(seg, select, status);
    if (engine === 'mac') {
      if (!speechSynthesis.getVoices().length) { // a lista do Mac chega depois da primeira consulta
        await new Promise((r) => { speechSynthesis.onvoiceschanged = r; setTimeout(r, 1000); });
      }
      if (my !== round) return;
      select.append(...macVoices().map((v) => el('option', { value: `mac:${v.voiceURI}`, text: `${v.name} (${v.lang})` })));
      select.value = value.startsWith('mac:') && select.querySelector(`option[value="${CSS.escape(value)}"]`) ? value : `mac:${macVoice()?.voiceURI}`;
      status.textContent = 'Grátis e na hora, sem internet. Dica: baixe a "Luciana (Melhorada)" em Ajustes › Acessibilidade › Conteúdo Falado.';
    } else if (engine === 'piper') {
      const list = await api.invoke('voice:piper-voices').catch(() => []);
      if (my !== round) return;
      if (!list.length) {
        select.disabled = true;
        status.textContent = 'O Piper ainda não está instalado neste Mac. Enquanto isso, eu falo com a voz do Mac.';
        return;
      }
      select.append(...list.map((v) => el('option', { value: `piper:${v.id}`, text: v.name })));
      select.value = value.startsWith('piper:') && list.some((v) => `piper:${v.id}` === value) ? value : `piper:${list[0].id}`;
      status.textContent = 'Voz neural grátis e sem internet. Se falhar numa frase, eu falo com a voz do Mac.';
    } else {
      select.disabled = true;
      status.textContent = 'Carregando as vozes do ElevenLabs…';
      try {
        const list = await api.invoke('voice:voices', key);
        if (my !== round) return;
        select.append(...list.map((v) => el('option', { value: `el:${v.id}`, text: v.name })));
        select.value = value.startsWith('el:') && list.some((v) => `el:${v.id}` === value) ? value : `el:${list[0]?.id}`;
        select.disabled = false;
        status.textContent = 'Mais natural; gasta créditos a cada frase. Se o ElevenLabs falhar, eu falo com a voz do Mac.';
      } catch (e) {
        if (my !== round) return;
        status.textContent = `Não consegui carregar as vozes do ElevenLabs: ${errText(e).split('\n')[0]}`;
        return; // mantém a escolha anterior
      }
    }
    if (select.value !== value) pick(select.value); // trocou de origem: já vale a voz que aparece
  };
  paint();
  return box;
}

// Créditos do ElevenLabs do mês, no mesmo formato do consumo do cérebro (meter, app.js).
function voiceUsage(key) {
  const box = el('div', { class: 'voice-usage' }, el('small', { class: 'hint', text: 'Consultando seus créditos do ElevenLabs…' }));
  api.invoke('voice:usage', key).then((u) => {
    const m = meter('Créditos do ElevenLabs no mês', { pct: u.pct });
    const when = u.resetsAt ? ` · renova em ${new Date(u.resetsAt * 1000).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' })}` : '';
    m.querySelector('small').textContent = `${u.used.toLocaleString('pt-BR')} de ${u.limit.toLocaleString('pt-BR')} créditos${when}`;
    box.replaceChildren(m);
  }, (e) => box.replaceChildren(el('small', { class: 'hint', text: `Não consegui ver os créditos: ${errText(e).split('\n')[0]}. Se a chave não tem a permissão "User", o resto funciona do mesmo jeito.` })));
  return box;
}

// Seção "Conversar por voz" das configurações (e do primeiro acesso).
// Sem chave: passo a passo para criar a conta e colar a chave. Com chave: créditos e escolha da voz.
async function renderVoiceSettings() {
  const box = $('#voice-config');
  const sw = $('#voiceOn');
  sw.onchange = renderVoiceSettings;
  box.hidden = !sw.checked;
  if (box.hidden) return;
  const d = draft.voice;
  const hasKey = d.key || (state.voice?.hasKey && !d.editing);
  if (!hasKey) {
    const input = el('input', { type: 'password', class: 'big-input', placeholder: 'Cole a chave aqui', autocomplete: 'off', 'aria-label': 'Chave do ElevenLabs' });
    const msg = el('small', { class: 'hint', role: 'status' });
    const check = el('button', { type: 'button', class: 'ghost-btn', text: 'Conferir a chave', onclick: async () => {
      if (!input.value.trim()) return input.focus(); // vazio cairia na chave já salva
      msg.textContent = 'Conferindo…';
      check.disabled = true;
      try {
        await api.invoke('voice:voices', input.value); // prova que a chave funciona
        Object.assign(d, { key: input.value.trim(), editing: false });
        renderVoiceSettings();
      } catch (e) { msg.textContent = errText(e).split('\n')[0]; check.disabled = false; }
    } });
    return box.replaceChildren(
      el('p', { class: 'hint', text: 'Eu entendo a sua voz e respondo com a voz do Mac, de graça. Opcional: com uma conta do ElevenLabs, posso responder com uma voz mais natural, mas ela gasta créditos.' }),
      el('ol', { class: 'voice-steps' },
        el('li', {}, 'Crie uma conta grátis no ', el('a', { href: 'https://elevenlabs.io/app/sign-up', text: 'site do ElevenLabs' }), '.'),
        el('li', {}, 'Lá, abra ', el('a', { href: 'https://elevenlabs.io/app/settings/api-keys', text: 'Chaves de API' }), ' e crie uma chave. Deixe ligadas as permissões de fala (Text to Speech e Speech to Text), Voices e User.'),
        el('li', { text: 'Copie a chave e cole aqui embaixo.' })),
      input, check, msg,
      listenField(() => d.ptt ?? prefs.ptt, (v) => { d.ptt = v; }),
      pickerField('Com que voz eu respondo', voicePicker(d.pick || prefs.voice, (v) => { d.pick = v; }, { canEleven: false })));
  }
  box.replaceChildren(
    el('div', { class: 'voice-key' },
      el('span', { class: 'pill-ok', text: 'ElevenLabs ligado' }),
      el('small', { class: 'muted', text: d.key ? 'Chave nova: vale quando você salvar.' : state.voice.ownKey ? 'Pela chave que você colou aqui.' : 'Pela sua conexão do ElevenLabs no Claude.' }),
      el('button', { type: 'button', class: 'link', text: 'Trocar a chave', onclick: () => { Object.assign(d, { key: undefined, editing: true }); renderVoiceSettings(); } })),
    voiceUsage(d.key),
    listenField(() => d.ptt ?? prefs.ptt, (v) => { d.ptt = v; }),
    pickerField('Com que voz eu respondo', voicePicker(d.pick || prefs.voice, (v) => { d.pick = v; }, { key: d.key }), 'Entender a sua fala é sempre de graça: pelo whisper (offline) quando instalado, senão pelo Mac.'));
}

// "Como eu te ouço": conversa contínua ou apertar para falar.
const listenField = (get, set) => {
  const seg = segmented([['auto', 'Conversa contínua'], ['ptt', 'Apertar para falar']], () => (get() ? 'ptt' : 'auto'), (v) => set(v === 'ptt'));
  return pickerField('Como eu te ouço', seg, 'Contínua: eu percebo sozinho quando você fala. Apertar para falar: segure a barra de espaço ou o círculo enquanto fala e solte para enviar. Bom em lugar barulhento.');
};

// Quem entende a sua fala e com que modelo do whisper. O status diz o que está instalado.
function sttField() {
  const box = el('div');
  const paint = (st) => {
    const engine = segmented([['auto', 'Automático'], ['whisper', 'Whisper'], ['mac', 'Apple']], () => prefs.stt, (v) => { prefs.stt = v; savePrefs(); paint(st); });
    const model = segmented([['base', 'Rápido'], ['small', 'Mais preciso']], () => prefs.sttModel, (v) => {
      if (!st.whisperModels?.includes(v)) return toast('Esse modelo não está instalado. Rode scripts/setup-voice.sh.');
      prefs.sttModel = v; savePrefs();
      api.invoke('voice:warm', { model: v }).catch(() => {});
      paint(st);
    });
    box.replaceChildren(
      pickerField('Quem entende a sua fala', engine, st.whisper
        ? 'Automático: o da Apple quando há internet (mais rápido), o Whisper sem internet. Se um falhar, uso o outro.'
        : 'O Whisper (offline) não está instalado neste Mac: uso o reconhecimento da Apple. Para instalar, rode scripts/setup-voice.sh.'),
      st.whisper && prefs.stt !== 'mac' && pickerField('Modelo do Whisper', model, 'Rápido: ~3 s por frase. Mais preciso: ~9 s neste Mac.'));
  };
  api.invoke('voice:status').then(paint, () => paint({}));
  return box;
}

// Como field() (app.js), mas sem <label>: com botões dentro, clicar no título acionaria o primeiro deles.
const pickerField = (label, control, hint) => el('div', { class: 'field', role: 'group', 'aria-label': label },
  el('span', { text: label }), control, hint && el('small', { text: hint }));

function voicePrefsSheet() {
  const rate = el('input', { type: 'range', min: '0.8', max: '1.4', step: '0.05', value: String(prefs.rate), 'aria-label': 'Velocidade' });
  rate.oninput = () => { prefs.rate = Number(rate.value); savePrefs(); };
  // Duas abas: como eu te ouço e como eu falo.
  const speak = el('div', { class: 'voice-config' },
    pickerField('Com que voz eu falo', voicePicker(prefs.voice, (v) => { prefs.voice = v; savePrefs(); })),
    usesEleven() && voiceUsage(),
    field('Velocidade', rate, 'Mais para a direita, eu falo mais rápido.'),
    el('div', { class: 'sheet-actions' },
      el('button', { type: 'button', class: 'ghost-btn', html: `${icon('speaker')} Ouvir um exemplo`, onclick: () => {
        stopSpeaking();
        enqueue(`Olá, ${state.config.userName}! É assim que eu vou falar com você.`);
      } })));
  const fast = el('input', { type: 'checkbox', role: 'switch', checked: prefs.fastStart });
  fast.onchange = () => { prefs.fastStart = fast.checked; savePrefs(); };
  speak.append(field('Começar a falar na hora', fast, 'Com Piper ou ElevenLabs: a primeira frase de cada resposta sai na voz do Mac, enquanto a outra voz prepara o resto.'));
  const listen = el('div', { class: 'voice-config', hidden: true },
    listenField(() => prefs.ptt, (v) => { prefs.ptt = v; savePrefs(); applyListenMode(); }),
    pttKeyField(),
    sttField());
  let part = 'falar';
  const tabs = segmented([['falar', 'Minha voz'], ['ouvir', 'Como eu te ouço']], () => part, (v) => { part = v; speak.hidden = v !== 'falar'; listen.hidden = v !== 'ouvir'; });
  tabs.setAttribute('aria-label', 'Partes das configurações de voz');
  openSheet('Configurações da voz', tabs, speak, listen);
}
