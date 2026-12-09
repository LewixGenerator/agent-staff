// Conversas anteriores: um JSON por conversa em <userData>/chats. O processo principal grava enquanto
// os eventos chegam, então a conversa fica salva mesmo se a janela fechar no meio.
// { id, title, workdir, sessionId, created, updated, auto?, ctx?: tokens, model?: modelo da última mensagem, turns: [{ q, a, sources: [[nome, ícone]], steps?: [{ text } | { tool, icon, n }], error, limit, mode?, end?, at?, stopped?, dismissed?, files?: [nome], voice? }] }
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ID = /^[a-f0-9-]{36}$/;

function create(q, workdir, extra = {}) {
  const now = new Date().toISOString();
  return { id: crypto.randomUUID(), title: String(q).trim().replace(/\s+/g, ' ').slice(0, 80), workdir, sessionId: null, created: now, updated: now, turns: [], ...extra };
}

// Linha do tempo da resposta: trechos de texto e ações, na ordem. Ações iguais seguidas viram uma, com contagem.
// Igual a addStep em ui/app.js.
function addStep(steps, e) {
  const last = steps.at(-1);
  if (e.type === 'delta') {
    if (last && 'text' in last) last.text += e.text; else steps.push({ text: e.text });
  } else if (last?.tool === e.label) last.n += 1;
  else steps.push({ tool: e.label, icon: e.icon, n: 1, ...(e.color && { color: e.color }), ...(e.agent && { agent: e.agent, name: e.name }) });
}

// Mesmo texto que a janela monta durante o streaming (ui/app.js, evento chat:event).
function apply(chat, e) {
  const t = chat.turns.at(-1);
  if (!t || t.end) return; // turno já terminou: um 'exit' depois do 'done' não vira erro
  if (e.type === 'delta' || e.type === 'tool') addStep(t.steps ??= [], e);
  if (e.type === 'delta') t.a += e.text;
  else if (e.type === 'tool') {
    if (e.source && !t.sources.some(([s]) => s === e.source)) t.sources.push([e.source, e.icon]);
    if (t.a) t.a += '\n\n';
  } else {
    const error = e.error || (e.type !== 'done' ? e.text || 'O cérebro parou de responder.' : null);
    t.end = true;
    t.at = new Date().toISOString();
    if (e.stopped) t.stopped = true;
    if (error) Object.assign(t, { error, limit: e.limit || null });
  }
  chat.updated = new Date().toISOString();
}

// Por que a conversa ficou pela metade (para oferecer "continuar"): 'interrupted' (app fechado no meio),
// 'limit', 'error' ou null (terminou, a pessoa parou ou dispensou).
function resumable(chat) {
  const t = chat.turns?.at(-1);
  if (!t || t.stopped || t.dismissed || t.limit?.tooBig) return null;
  if (t.limit) return 'limit';
  if (t.error) return 'error';
  return t.end ? null : 'interrupted';
}

function dismiss(dir, id) {
  const c = load(dir, id);
  const t = c.turns.at(-1);
  if (t) t.dismissed = true;
  save(dir, c);
}

const file = (dir, id) => {
  if (!ID.test(String(id))) throw new Error('Conversa inválida.');
  return path.join(dir, `${id}.json`);
};

function save(dir, chat) {
  fs.mkdirSync(dir, { recursive: true });
  const f = file(dir, chat.id);
  fs.writeFileSync(`${f}.tmp`, JSON.stringify(chat));
  fs.renameSync(`${f}.tmp`, f); // troca atômica
}

const load = (dir, id) => JSON.parse(fs.readFileSync(file(dir, id), 'utf8'));

// Todas, da mais recente para a mais antiga (a janela mostra aos poucos e busca em todas).
// last: começo da última pergunta, para o cartão lembrar onde a conversa parou.
// shortcut: lê todos os arquivos a cada abertura; guardar um índice se passar de algumas centenas.
function list(dir) {
  let names;
  try { names = fs.readdirSync(dir).filter((n) => n.endsWith('.json')); } catch { return []; }
  return names.flatMap((n) => {
    try {
      const c = JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8'));
      const last = c.turns.length > 1 ? String(c.turns.at(-1).q || '').replace(/\s+/g, ' ').slice(0, 140) : '';
      return [{ id: c.id, title: c.title, workdir: c.workdir, updated: c.updated, turns: c.turns.length, auto: !!c.auto, closed: !!c.closed, last, resume: resumable(c) }];
    } catch { return []; } // arquivo estragado não derruba a lista
  }).sort((a, b) => b.updated.localeCompare(a.updated));
}

const remove = (dir, id) => fs.rmSync(file(dir, id), { force: true });

// ---------------- tamanho da conversa ----------------
// A cada etapa o modelo relê a conversa inteira (ctx, em tokens). Com o Claude, reler sai com desconto (cache)
// por 1 hora depois da última resposta e só no mesmo modelo; fora disso, tudo é relido pelo preço cheio.
// Tamanho escolhido = a partir de quanto o Claude resume a conversa sozinho (CLAUDE_CODE_AUTO_COMPACT_WINDOW,
// que não aceita menos de 100 mil). off: sem resumo do app e sem aviso. Igual a SIZES em ui/app.js.
const SIZES = { short: 100000, medium: 200000, long: 400000, off: null };
const COLD_MIN = 55; // um pouco antes de a hora acabar
const ASK_FROM = 60000; // conversa curta: reler sai barato, nem pergunta

// Antes de mandar: devolve { why: 'model' | 'cold', minutes? } quando continuar aqui vai reler tudo sem desconto.
// O OmniRoute não tem desconto nenhum (testado: zero cache), então lá a hora e o modelo não mudam nada.
function costlyResume(c, { model, size = 'medium', omni = false, now = Date.now() } = {}) {
  if (!c?.ctx || c.ctx < ASK_FROM || size === 'off' || omni) return null;
  if (c.model && model && c.model !== model) return { why: 'model' };
  const minutes = Math.floor((now - Date.parse(c.turns?.at(-1)?.at || c.updated)) / 60000);
  return minutes >= COLD_MIN ? { why: 'cold', minutes } : null;
}

// Resumo que leva o fio de uma conversa para outra nova, montado aqui (não gasta nada): os pedidos e o fim da última resposta.
// shortcut: pega só o texto, sem o que foi lido nas ferramentas; um resumo feito pelo modelo seria mais fiel, mas custa.
function recap(c) {
  const asks = c.turns.map((t) => String(t.q || '').replace(/\s+/g, ' ').trim().slice(0, 240)).filter(Boolean).slice(-10);
  const last = c.turns.findLast((t) => t.a)?.a.trim();
  return [
    `[Contexto] Esta mensagem continua outra conversa ("${c.title}"). O que foi pedido lá, do mais antigo ao mais recente:`,
    ...asks.map((q) => `- ${q}`),
    last && `Fim da última resposta:\n${last.length > 2500 ? `…${last.slice(-2500)}` : last}`,
    'Use só como contexto; se precisar de algum detalhe, confira nos arquivos em vez de supor.',
  ].filter(Boolean).join('\n');
}

module.exports = { create, apply, addStep, save, load, list, remove, resumable, dismiss, SIZES, costlyResume, recap };
