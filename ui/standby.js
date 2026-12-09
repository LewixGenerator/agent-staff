// Tela de descanso: depois de um tempo sem uso (ou pelo botão da lua) fica só o rosto do assistente, a hora e uma
// frase. Qualquer toque ou tecla volta. Não é bloqueio de segurança: não pede senha.
// Globais de app.js: `$`, `state`, `busy`, `hello`, `summaryLine`.
const REST_AFTER = 5 * 60 * 1000; // shortcut: tempo fixo; virar opção nas Configurações se pedirem
const PHRASES = [
  'À sua disposição. É só chamar.',
  'Pode ir com calma. Eu guardo o seu lugar.',
  'Um respiro também faz parte do trabalho.',
  'Quando a ideia chegar, estarei aqui.',
  'Silêncio por aqui, atenção em você.',
  'Que tal um copo de água antes de voltarmos?',
];

// Quando pode descansar sozinho: nunca no meio de uma resposta, da conversa por voz, da abertura ou da configuração.
function shouldRest({ idle, ready, busy, voice, intro }) {
  return idle >= REST_AFTER && ready && !busy && !voice && !intro;
}

function startStandby() {
  const box = $('#standby');
  let lastUse = Date.now();
  let phrase = Math.floor(Math.random() * PHRASES.length);
  let ticks = 0;

  const paint = () => {
    const now = new Date();
    $('#sb-time').textContent = now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    $('#sb-date').textContent = now.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
    $('#sb-hello').textContent = `${hello()}, ${state.config.userName}.`;
    $('#sb-summary').textContent = summaryLine(); // só as contagens: nada do conteúdo das tarefas fica exposto
  };
  const nextPhrase = () => { $('#sb-phrase').textContent = PHRASES[phrase++ % PHRASES.length]; };
  const rest = () => {
    if (!box.hidden) return;
    ticks = 0;
    paint();
    nextPhrase();
    box.hidden = false;
    box.focus();
  };
  const wake = () => {
    lastUse = Date.now();
    if (box.hidden) return;
    box.hidden = true;
    $('#msg').focus(); // não faz nada se a caixa de mensagem não estiver na tela
  };

  $('#rest').innerHTML = icon('moon');
  $('#rest').onclick = rest;
  box.onclick = wake;
  // na captura: a tecla que acorda não envia mensagem nem esconde a janela
  window.addEventListener('keydown', (e) => {
    if (box.hidden) { lastUse = Date.now(); return; }
    e.preventDefault();
    e.stopPropagation();
    wake();
  }, true);
  for (const type of ['pointerdown', 'pointermove', 'wheel', 'input']) {
    window.addEventListener(type, () => { if (box.hidden) lastUse = Date.now(); }, { capture: true, passive: true });
  }
  // pedidos vindos de fora (menu do ícone, atalho de voz, aviso clicado) acordam a tela
  for (const channel of ['nav', 'ui:setup', 'dir:changed', 'chat:show', 'voice:ptt']) api.on(channel, wake);

  setInterval(() => {
    const voice = !$('#voice').hidden;
    if (!box.hidden) {
      if (busy || voice) return wake(); // algo começou a acontecer: mostra
      paint();
      if (++ticks % 4 === 0) nextPhrase(); // a cada 20 s
      return;
    }
    if (busy || voice) lastUse = Date.now(); // o tempo só conta depois que termina
    const ready = !!state?.config && $('#onboarding').hidden;
    if (shouldRest({ idle: Date.now() - lastUse, ready, busy, voice, intro: !!document.querySelector('.intro') })) rest();
  }, 5000);
}

if (typeof module === 'object') module.exports = { shouldRest, REST_AFTER };
else startStandby();
