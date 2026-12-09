// Cérebro alternativo: os provedores conectados no OmniRoute deste computador.
// O "corpo" continua sendo o Claude Code (ferramentas, pastas, sandbox, conversas): o OmniRoute só troca
// o modelo que pensa, via ANTHROPIC_BASE_URL (testado: Gemini pelo OmniRoute leu e editou arquivos).
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { run, loginEnv } = require('./shell');

// shortcut: porta padrão do OmniRoute; outra porta só pela variável OMNIROUTE_URL.
const BASE = process.env.OMNIROUTE_URL || 'http://127.0.0.1:20128';
const DASHBOARD = `${BASE}/dashboard/providers`;
// Onde o próprio app instala o OmniRoute (src/setup.js), quando a pessoa ainda não tem um.
const APP_BIN = path.join(os.homedir(), '.local', 'share', 'agent-staff', 'omniroute', 'lib', 'node_modules', 'omniroute', 'bin');

const NAMES = {
  antigravity: 'Antigravity (Google)', agy: 'Antigravity CLI (Google)', 'gemini-cli': 'Gemini CLI (Google)',
  gemini: 'Gemini (Google)', kiro: 'Kiro (AWS)', claude: 'Claude (pelo OmniRoute)', codex: 'Codex (ChatGPT)',
  openai: 'OpenAI', openrouter: 'OpenRouter', github: 'GitHub Copilot', qwen: 'Qwen', groq: 'Groq',
};
const WINDOWS = {
  'session (5h)': 'Sessão (5h)', 'weekly (7d)': 'Semana', credit: 'Créditos do mês',
  gemini_weekly: 'Gemini · semana', claude_gpt_weekly: 'Claude e GPT · semana',
};
const NOT_CHAT = /image|imagen|embed|tts|audio|speech|whisper|transcri|rerank|moderation|veo|video|lyria|music|bge-|parakeet|chirp|deepgram|-asr-/i;
const BROKEN = /expired|invalid|unauthori[sz]ed|revoked|banned/i; // conexão que precisa ser refeita no OmniRoute

// As rotas de gestão pedem o token de máquina que o próprio CLI do OmniRoute usa com o servidor local.
// shortcut: lê o token pelo módulo do CLI instalado; se o OmniRoute mudar esse caminho, a lista para de carregar.
let tokenP = null;
function token() {
  tokenP ??= (async () => {
    const { stdout } = await run('/bin/sh', ['-c', 'command -v omniroute'], { env: await loginEnv() });
    // o atalho que o app instala é um script, não um link: aí o CLI fica na pasta do app
    const near = path.dirname(fs.realpathSync(stdout.trim()));
    const dir = fs.existsSync(path.join(near, 'cli', 'utils', 'cliToken.mjs')) ? near : APP_BIN;
    const mod = await import(pathToFileURL(path.join(dir, 'cli', 'utils', 'cliToken.mjs')).href);
    return { [mod.CLI_TOKEN_HEADER]: await mod.getCliToken() };
  })();
  tokenP.catch(() => { tokenP = null; });
  return tokenP;
}

// body: manda um POST com JSON (senão é um GET).
async function api(p, body) {
  let headers;
  try { headers = await token(); } catch { throw new Error('Não encontrei o OmniRoute instalado neste computador.'); }
  let r;
  try {
    r = await fetch(BASE + p, {
      method: body ? 'POST' : 'GET',
      headers: { ...headers, accept: 'application/json', ...(body && { 'content-type': 'application/json' }) },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(body ? 30000 : 8000),
    });
  } catch {
    throw new Error('O OmniRoute não está aberto. Abra o OmniRoute e tente de novo.');
  }
  if (!r.ok) throw new Error(body ? `O OmniRoute não conseguiu conectar a conta (erro ${r.status}).` : `O OmniRoute não deixou eu ver os provedores (erro ${r.status}).`);
  return r.json();
}

// O servidor do OmniRoute está respondendo? (qualquer resposta serve, até "sem permissão")
const alive = () => fetch(`${BASE}/v1/models`, { signal: AbortSignal.timeout(1500) }).then(() => true, () => false);

const PAGE = (msg) => `<!doctype html><meta charset="utf-8"><title>Agent Staff</title><body style="font:18px system-ui;display:grid;place-items:center;height:90vh;text-align:center"><p>${msg}</p>`;

// Conecta a conta Google (Antigravity) sem passar pelo painel do OmniRoute: o Google devolve a resposta
// para um endereço local deste app, que entrega o código ao OmniRoute. open(url) abre o navegador.
// shortcut: só o Antigravity aceita endereço local qualquer (testado); Kiro, Codex e outros ficam pelo painel.
async function connectGoogle(open) {
  const server = http.createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const redirectUri = `http://127.0.0.1:${server.address().port}/callback`;
  try {
    const start = await api(`/api/oauth/antigravity/authorize?redirect_uri=${encodeURIComponent(redirectUri)}`);
    const code = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('O tempo para entrar acabou. Tente de novo.')), 10 * 60 * 1000);
      server.on('request', (req, res) => {
        const u = new URL(req.url, redirectUri);
        if (u.pathname !== '/callback') return res.writeHead(404).end();
        const ok = u.searchParams.get('code') && u.searchParams.get('state') === start.state;
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
          .end(PAGE(ok ? 'Pronto! Sua conta foi conectada.<br>Pode voltar para o Agent Staff.' : 'A conta não foi conectada. Volte para o Agent Staff e tente de novo.'));
        clearTimeout(timer);
        if (ok) resolve(u.searchParams.get('code'));
        else reject(new Error('A conta não foi conectada. Tente de novo.'));
      });
    });
    await open(start.authUrl);
    await api('/api/oauth/antigravity/exchange', { code: await code, redirectUri, codeVerifier: start.codeVerifier, state: start.state });
  } finally {
    server.close();
    server.closeAllConnections();
  }
}

// % que sobra numa janela de cota; se o horário de renovar já passou, ela recomeçou cheia.
function left(q, now) {
  if (q.unlimited) return 100;
  if (q.resetAt && Date.parse(q.resetAt) <= now) return 100;
  if (Number.isFinite(q.remainingPercentage)) return q.remainingPercentage;
  return q.total > 0 ? (100 * (q.remaining ?? q.total - q.used)) / q.total : null;
}

// Saldo em dinheiro (DeepSeek: quotas credits_usd): o OmniRoute marca "ilimitado, 100%" até quando acabou,
// então vale o valor. null: não é saldo (ex.: "credit" do Kiro é cota normal).
function money(k, q) {
  const code = q.currency || /^credits_([a-z]{3})$/.exec(k)?.[1];
  const value = Number(q.remaining ?? NaN);
  if (!/^[a-z]{3}$/i.test(code || '') || !Number.isFinite(value)) return null;
  return { value, text: new Intl.NumberFormat('pt-BR', { style: 'currency', currency: code }).format(value) };
}

// Por que não há cota para mostrar.
const NO_QUOTA = {
  gemini: 'O Google não informa a cota de quem conecta com chave.',
  deepseek: 'Saldo não informado: confira a chave no painel do OmniRoute.',
};

const glob = (g) => new RegExp(`^${String(g).split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`, 'i');

// Uma conexão do OmniRoute → janelas de cota da conta e modelos de conversa, cada um com/sem cota agora.
// cache: a entrada de /api/usage/provider-limits. Cota por modelo (Antigravity) vale para aquele modelo;
// sem ela, o modelo depende das janelas da conta (sessão, semana, créditos).
function summarize(conn, models = [], cache = {}, now = Date.now()) {
  const empty = /insufficient balance/i.test(cache?.plan || ''); // DeepSeek: há valor, mas não dá para usar
  let rows = Object.entries(cache?.quotas || {}).map(([k, q]) => {
    const cash = money(k, q);
    return {
      k, balance: cash?.text, resetsAt: q.resetAt || null, group: !!q.quotaAggregate,
      raw: cash ? (cash.value > 0 && !empty ? 100 : 0) : left(q, now),
    };
  }).filter((r) => r.raw != null).map((r) => ({ ...r, left: Math.round(r.raw) }));
  // uma moeda zerada não trava a conta se outra tem saldo
  if (rows.some((r) => r.balance && r.raw > 0)) rows = rows.filter((r) => !r.balance || r.raw > 0);
  const own = new Map(rows.filter((r) => models.some((m) => m.id === r.k)).map((r) => [r.k, r]));
  const groups = rows.filter((r) => r.group);
  const shared = groups.length ? groups : rows.filter((r) => !own.has(r.k));
  const broken = BROKEN.test(conn.testStatus || '');
  const spent = !shared.length && /exhausted/i.test(conn.testStatus || '');
  const excluded = (conn.providerSpecificData?.excludedModels || []).map(glob);
  // A cota que vale para um modelo: a dele; senão a da família pelo nome (claude_gpt_weekly → claude-…, gpt-…);
  // senão a mais gasta da conta (sessão, semana, créditos). null: o OmniRoute não informa.
  const words = (k) => k.toLowerCase().split(/[_\s]+/).filter((w) => w.length > 2 && !/weekly|daily|monthly|session|\d/.test(w));
  const govern = (id) => {
    if (own.has(id)) return own.get(id);
    const pool = groups.length ? groups.filter((r) => words(r.k).some((w) => id.toLowerCase().includes(w))) : shared;
    return pool.length ? pool.reduce((a, b) => (b.raw < a.raw ? b : a)) : null;
  };
  return {
    provider: conn.provider,
    plan: cache?.plan || conn.providerSpecificData?.plan || null,
    broken,
    windows: shared.map((r) => ({
      label: r.balance ? 'Saldo' : WINDOWS[r.k] || r.k.replace(/_/g, ' '), left: r.left, resetsAt: r.resetsAt,
      ...(r.balance && { balance: r.balance }),
    })),
    models: models.filter((m) => !NOT_CHAT.test(m.id) && !excluded.some((r) => r.test(m.id))).map((m) => {
      const g = govern(m.id);
      return {
        id: `${conn.provider}/${m.id}`,
        name: m.name || m.id,
        left: !g || (g.balance && g.raw > 0) ? null : g.left, // saldo positivo não tem porcentagem
        resetsAt: g ? g.resetsAt : null,
        available: !broken && !spent && (!g || g.raw > 0),
      };
    }),
  };
}

// Conexões do mesmo provedor viram um item só (o OmniRoute reveza entre elas).
// shortcut: as janelas de cota de várias contas do mesmo provedor aparecem lado a lado, sem o nome da conta.
function group(items) {
  const by = new Map();
  for (const it of items) {
    if (!by.has(it.provider)) {
      const name = NAMES[it.provider] || it.provider.charAt(0).toUpperCase() + it.provider.slice(1);
      by.set(it.provider, { id: it.provider, name, plan: null, broken: true, windows: [], models: [] });
    }
    const p = by.get(it.provider);
    p.plan ||= it.plan;
    p.broken &&= it.broken;
    p.windows.push(...it.windows);
    for (const m of it.models) {
      const had = p.models.find((x) => x.id === m.id);
      if (had) had.available ||= m.available;
      else p.models.push({ ...m });
    }
  }
  return [...by.values()]
    .map((p) => ({
      ...p,
      available: p.models.some((m) => m.available),
      note: p.windows.length || p.models.some((m) => m.left != null) ? null : NO_QUOTA[p.id] || 'O OmniRoute não informou a cota deste provedor.',
    }))
    .sort((a, b) => b.available - a.available || a.name.localeCompare(b.name));
}

// Provedores conectados, com cota e modelos. Lança um erro em português se o OmniRoute não responder.
async function overview(now = Date.now()) {
  const [{ connections = [] }, { caches = {} }] = await Promise.all([api('/api/providers'), api('/api/usage/provider-limits')]);
  const items = await Promise.all(connections.filter((c) => c.isActive !== false).map(async (c) => {
    const { models = [] } = await api(`/api/providers/${encodeURIComponent(c.id)}/models`).catch(() => ({}));
    return summarize(c, models, caches[c.id], now);
  }));
  return group(items);
}

// Estimativa de potência pelo nome, para quando nenhum modelo puder ordenar (ou esquecer algum id).
const FAMILY = [[/fable|ultra/, 90], [/opus/, 80], [/lite|nano|tiny/, 20], [/haiku|(^|-)mini($|-)|luna|small/, 35], [/flash/, 40],
  [/pro|sol\b/, 70], [/sonnet|terra|gpt|coder|glm|qwen|deepseek|minimax|kimi/, 60]];
function power(id) {
  const s = id.toLowerCase().split('/').pop();
  const family = FAMILY.find(([r]) => r.test(s))?.[1] ?? 50;
  const effort = /(^|-)(xhigh|max)($|-)/.test(s) ? 6 : /high/.test(s) ? 4 : /low/.test(s) ? 0 : 2;
  const version = Math.min(10, Number((s.match(/\d+(?:[.-]\d)?/)?.[0] || '0').replace('-', '.')) || 0);
  return family + effort + (/thinking/.test(s) ? 3 : 0) + version;
}

// A ordem do modelo vale para os ids que existem; os que ele esqueceu entram pela estimativa do nome.
function mergeOrder(order, ids) {
  const out = [...new Set((Array.isArray(order) ? order : []).filter((id) => ids.includes(id)))];
  for (const id of ids.filter((x) => !out.includes(x)).sort((a, b) => power(a) - power(b))) {
    const i = out.findIndex((o) => power(o) > power(id));
    out.splice(i < 0 ? out.length : i, 0, id);
  }
  return out;
}

// Quem ordena: um modelo com cota, de preferência do próprio provedor, no primeiro terço da escala
// (esperto o bastante para ordenar, sem gastar a cota dos modelos grandes).
function judge(providers, id) {
  const ok = (list) => list.filter((m) => m.available).sort((a, b) => power(a.id) - power(b.id));
  const own = ok(providers.find((p) => p.id === id)?.models || []);
  const pool = own.length ? own : ok(providers.flatMap((p) => p.models));
  return pool[Math.floor((pool.length - 1) / 3)]?.id || null;
}

// Pede a um modelo para ordenar do mais leve ao mais potente. by = quem ordenou (null: estimativa pelo nome).
async function rank(models, via) {
  const ids = models.map((m) => m.id);
  let order = [];
  if (via) {
    try {
      const prompt = [
        'Você vai ordenar modelos de IA para uma régua de esforço de um assistente que conversa e usa ferramentas (ler e editar arquivos, rodar comandos).',
        'Ordene do mais leve (mais rápido e que gasta menos cota) ao mais potente (melhor raciocínio e que gasta mais).',
        'Considere a família, a geração, o tamanho e sufixos de esforço como low/medium/high/thinking.',
        'Use exatamente os ids abaixo, todos eles, sem inventar nenhum. Responda só com JSON: {"order":["id", ...]}',
        '', ...ids,
      ].join('\n');
      const r = await fetch(`${BASE}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model: via, messages: [{ role: 'user', content: prompt }], stream: false, max_tokens: 4000 }),
        signal: AbortSignal.timeout(60000),
      });
      const text = (await r.json()).choices?.[0]?.message?.content || '';
      order = JSON.parse(text.match(/\{[\s\S]*\}/)?.[0] || '{}').order;
    } catch { order = []; } // sem resposta: fica a estimativa pelo nome
  }
  const merged = mergeOrder(order, ids);
  return { order: merged, by: Array.isArray(order) && order.some((id) => ids.includes(id)) ? via : null };
}

// Variáveis que apontam o Claude Code para o OmniRoute. O token é um texto qualquer: o OmniRoute local
// não pede chave para conversar (testado). small: modelo das tarefas de fundo do Claude Code (títulos, resumos).
const env = (small) => ({ ANTHROPIC_BASE_URL: BASE, ANTHROPIC_AUTH_TOKEN: 'omniroute', ANTHROPIC_DEFAULT_HAIKU_MODEL: small });

// Entra no painel com a senha. Devolve o cookie da sessão (vale 30 dias) ou null se a senha não serve.
async function login(password) {
  let r;
  try {
    r = await fetch(`${BASE}/api/auth/login`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password }), signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw new Error('O OmniRoute não está aberto. Abra o OmniRoute e tente de novo.');
  }
  if (r.status === 401) return null;
  if (r.status === 429) throw new Error('Muitas tentativas de senha. Espere alguns minutos e tente de novo.');
  if (!r.ok) throw new Error(`O painel do OmniRoute não deixou entrar (erro ${r.status}).`);
  return r.headers.getSetCookie().map((c) => c.split(';')[0]).find((c) => c.startsWith('auth_token='))?.slice('auth_token='.length) || null;
}

// O painel pede senha? Sem senha configurada ele abre direto (redireciona para /login quando pede).
const needsLogin = async () => (await fetch(DASHBOARD, { redirect: 'manual', signal: AbortSignal.timeout(8000) })).status >= 300;

module.exports = { overview, rank, judge, env, alive, connectGoogle, login, needsLogin, BASE, DASHBOARD, APP_BIN, summarize, group, mergeOrder, power };
