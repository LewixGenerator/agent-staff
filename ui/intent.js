// Modo Automático: pelo texto do pedido, escolho entre conversar, planejar e implementar.
// guessMode(texto, modoAtual) → { mode, sure }. sure=false: na dúvida, a janela pergunta antes de mandar.
// shortcut: palavras-chave em português, sem IA; se errar muito, trocar por uma pergunta curta ao cérebro.
const PLAN_WORDS = /\b(planej\w*|plano|roteiro|estrategia|proponh\w*|propor|proposta)\b/;
const BUILD_WORDS = /\b(implement\w*|execut\w*|crie|criar|faca|fazer|faz (isso|pra|para|ai|um|uma|o|a|os|as)|ajust\w*|corrij\w*|corrig\w*|consert\w*|arrum\w*|instal\w*|atualiz\w*|mude|mudar|troque|trocar|adicion\w*|coloqu\w*|colocar|remov\w*|apag\w*|exclu\w*|renome\w*|mova|mover|organiz\w*|edit\w*|compil\w*|rode|rodar|refator\w*|otimiz\w*|comprim\w*|configur\w*|integr\w*|desenvolv\w*|construa|construir|publiq\w*|publicar)\b/;
const ASK_START = /^(o que|oque|oq|qual|quais|quando|onde|quem|por ?que|como|quanto|quantos|quantas|sera|voce sabe|vc sabe|me (explica|conta|fala|diz|mostra)|explique|resuma|resume|liste|mostre|mostra|tem como)\b/;
const POLITE = /^((voce|vc|tu) )?(pode|poderia|consegue|conseguiria)\b/;
const YES = /^(sim|pode|ok|isso|beleza|blz|manda|vai|bora|claro|confirmo|segue|perfeito|show)\b/;

function guessMode(text, current = 'chat') {
  const n = String(text).toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').trim();
  const plan = PLAN_WORDS.test(n);
  const build = BUILD_WORDS.test(n);
  const asked = ASK_START.test(n);
  if (plan) return { mode: 'plan', sure: !build || /planej|plano/.test(n) };
  if (build) {
    if (POLITE.test(n) || !/\?\s*$/.test(n)) return { mode: 'build', sure: true }; // "pode ajustar o menu?", "ajusta o menu"
    if (asked) return { mode: 'chat', sure: true }; // "o que tenho para fazer hoje?"
    return { mode: 'build', sure: false }; // "ajusta o menu?"
  }
  if (current === 'plan' && YES.test(n) && n.length < 40) return { mode: 'build', sure: false }; // "sim" logo depois de um plano
  // pergunta no meio de um trabalho fica no Implementar: sair dele reinicia o processo
  if (asked || /\?\s*$/.test(n)) return { mode: current === 'build' ? 'build' : 'chat', sure: true };
  return { mode: current, sure: true }; // "obrigado", "continua": segue no modo de agora
}

if (typeof module === 'object') module.exports = { guessMode };
