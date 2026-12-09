// Nível de esforço 1–10 → modelo + effort. A janela recebe a régua ativa (state.brain).
// Com o Claude a régua é fixa (abaixo). Com o OmniRoute ela é montada na hora (ladder): os modelos
// do provedor escolhido, ordenados do mais leve ao mais potente, espalhados pelos mesmos 10 níveis.

const MODELS = { haiku: 'Haiku · ágil e econômico', sonnet: 'Sonnet · equilibrado', opus: 'Opus · avançado', fable: 'Fable · o mais capaz' };
const EFFORTS = { low: 'Rápido', medium: 'Equilibrado', high: 'Caprichado', xhigh: 'Muito caprichado', max: 'O máximo' };

// cost: 1–5, o quanto gasta do plano (para a pessoa comparar níveis). Nunca diminui de um nível para o próximo.
const LEVELS = [
  { emoji: '🪶', name: 'Levinho', use: 'Traduções, textos curtos e correções rápidas.', model: 'haiku', effort: 'low', cost: 1 },
  { emoji: '✏️', name: 'Simples', use: 'Resumos, respostas diretas e reescrever um texto.', model: 'haiku', effort: 'medium', cost: 1 },
  { emoji: '📋', name: 'Organizado', use: 'Lembretes, listas e e-mails do dia a dia.', model: 'haiku', effort: 'high', cost: 2 },
  { emoji: '💬', name: 'Conversa', use: 'Bate-papo, ideias e dúvidas comuns.', model: 'sonnet', effort: 'low', cost: 2 },
  { emoji: '⚖️', name: 'Equilíbrio', use: 'A maioria das tarefas: bom resultado sem exagerar no gasto.', model: 'sonnet', effort: 'medium', cost: 3 },
  { emoji: '🔍', name: 'Investigar', use: 'Pesquisas, comparações e análises com várias fontes.', model: 'sonnet', effort: 'high', cost: 3 },
  { emoji: '🛠️', name: 'Construir', use: 'Mexer nos seus projetos e arquivos com cuidado.', model: 'opus', effort: 'medium', cost: 4 },
  { emoji: '🧠', name: 'Pensar fundo', use: 'Problemas difíceis e planos detalhados.', model: 'opus', effort: 'high', cost: 4 },
  { emoji: '🚀', name: 'Projeto grande', use: 'Tarefas longas, com muitas etapas.', model: 'opus', effort: 'xhigh', cost: 5 },
  { emoji: '💎', name: 'O máximo', use: 'Só quando precisa do melhor possível: gasta bem mais.', model: 'fable', effort: 'xhigh', cost: 5 },
];

const DEFAULT_LEVEL = 5;
const CLAUDE = { source: 'claude', levels: LEVELS, models: MODELS, efforts: EFFORTS };

// order: [{ id, name }] do mais leve ao mais potente. Com menos de 10 modelos, um modelo cobre vários
// níveis seguidos; com mais, ficam os 10 espalhados de ponta a ponta. O esforço vem do próprio modelo
// (ex.: gemini-…-low / -high), então nenhum --effort é enviado.
function ladder(order) {
  const last = order.length - 1;
  return {
    source: 'omniroute',
    levels: LEVELS.map((l, i) => {
      const m = order[Math.round((i * last) / 9)];
      return { ...l, model: m.id, label: m.name, effort: null };
    }),
    models: Object.fromEntries(order.map((m) => [m.id, m.name])),
    efforts: {},
  };
}

// config.brain: { level }; no automático, { level, auto: true } (level vira o teto);
// na configuração avançada, { level, custom: true, model, effort? }.
// A janela é a fronteira de confiança: só valores da régua ativa passam.
function clean(b, t = CLAUDE) {
  const level = Number.isInteger(b?.level) && b.level >= 1 && b.level <= t.levels.length ? b.level : DEFAULT_LEVEL;
  if (b?.auto === true) return { level, auto: true };
  if (b?.custom && Object.hasOwn(t.models, b.model)) {
    if (!Object.keys(t.efforts).length) return { level, custom: true, model: b.model };
    if (Object.hasOwn(t.efforts, b.effort)) return { level, custom: true, model: b.model, effort: b.effort };
  }
  return { level };
}

function pick(b, t = CLAUDE) {
  const c = clean(b, t);
  if (c.custom) return { model: c.model, effort: c.effort ?? null };
  const l = t.levels[(c.auto ? Math.min(c.level, AUTO_MAIN) : c.level) - 1];
  return { model: l.model, effort: l.effort };
}

// Automático: a conversa roda no nível AUTO_MAIN (ou no teto, se for menor) e coordena; cada parte do pedido vai
// para um ajudante (subagente) com o modelo + esforço daquela parte, escolhido entre os níveis até o teto.
// No OmniRoute o ajudante só aceita haiku/sonnet/opus: cada um aponta (por env) para o modelo de um nível da régua,
// nunca acima do teto, então o teto vale de verdade. No Claude o teto vale pela instrução.
const AUTO_MAIN = 5;
const TIERS = { haiku: 2, sonnet: 5, opus: 8 };

function auto(b, t = CLAUDE) {
  const c = clean(b, t);
  if (!c.auto) return null;
  const at = (n) => t.levels[Math.min(n, c.level) - 1];
  const omni = t.source === 'omniroute';
  const options = omni
    ? Object.entries(TIERS).filter(([m, n]) => n <= c.level || m === 'haiku').map(([m, n]) => `- model "${m}" (sem effort): ${at(n).use}`)
    : t.levels.slice(0, c.level).map((l) => `- model "${l.model}", effort "${l.effort}": ${l.use}`);
  const note = [
    '',
    'MODO AUTOMÁTICO. Cada ajudante começa do zero e custa a mais. Por padrão, faça você mesmo, direto (Grep/Read), sem ajudante.',
    'Use a ferramenta Agent só se a parte for grande (muitos arquivos ou fontes) e der para entregar só a conclusão, ou se for bem mais leve que você.',
    'Nunca use ajudante para pergunta, conversa, tarefa pequena, ou parte que você mesmo faria em poucos passos. Dê a ele um pedido curto e completo, e peça resposta curta.',
    'Se usar, escolha model e effort só desta lista (nunca acima dela), o mais leve que der conta:',
    ...options,
    'Não comente essa escolha; junte os resultados numa resposta só.',
  ].join('\n');
  const env = omni ? Object.fromEntries(Object.entries(TIERS).map(([m, n]) => [`ANTHROPIC_DEFAULT_${m.toUpperCase()}_MODEL`, at(n).model])) : {};
  return { note, env };
}

module.exports = { MODELS, EFFORTS, LEVELS, DEFAULT_LEVEL, AUTO_MAIN, CLAUDE, ladder, clean, pick, auto };
