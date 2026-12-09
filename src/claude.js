// Adaptador do Claude Code CLI: é o "corpo" do assistente (ferramentas, pastas, sandbox), qualquer que seja o cérebro.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { run, loginEnv } = require('./shell');

async function status() {
  const env = await loginEnv();
  try {
    const { stdout } = await run('claude', ['auth', 'status', '--json'], { env });
    return { installed: true, loggedIn: JSON.parse(stdout).loggedIn === true, provider: 'claude' };
  } catch (e) {
    return { installed: e.code !== 'ENOENT', loggedIn: false, provider: 'claude' };
  }
}

// Um processo `claude` fica vivo durante a sessão (evita alguns segundos de partida a cada mensagem).
// dirs: [{ path, mode: 'read' | 'edit' }]. Toda pasta entra com --add-dir; nas "só olhar"
// a escrita é negada por regra (deny vence o acceptEdits; testado). Com sandbox ligado (settings),
// essas mesmas regras viram denyWrite para os comandos de terminal.
// resume: id de uma conversa anterior, para reiniciar o processo sem perder o contexto.
// env: variáveis extras, ex.: as que apontam o modelo para o OmniRoute (omniroute.env).
// compactWindow: tamanho (tokens) a partir do qual o Claude resume a conversa sozinho; sem ele, só perto do máximo do modelo.
async function startSession({ cwd, persona, allowedTools, deniedTools = [], dirs = [], permissionMode = 'acceptEdits', settings, resume, model, effort, env: extra, compactWindow, onEvent }) {
  const readOnly = dirs.filter((d) => d.mode !== 'edit').map((d) => d.path);
  const denied = [...readOnly.flatMap((p) => ['Edit', 'Write', 'NotebookEdit'].map((t) => `${t}(/${p}/**)`)), ...deniedTools];
  const args = [
    ...(resume && sessionExists(resume) ? ['--resume', resume] : []),
    ...(model ? ['--model', model] : []),
    ...(effort ? ['--effort', effort] : []),
    ...(settings ? ['--settings', JSON.stringify(sandboxed(settings, readOnly))] : []),
    ...dirs.flatMap((d) => ['--add-dir', d.path]),
    ...(denied.length ? ['--disallowedTools', ...denied] : []),
    '-p', '--verbose',
    '--input-format', 'stream-json',
    '--output-format', 'stream-json',
    '--include-partial-messages',
    '--append-system-prompt', persona,
    '--permission-mode', permissionMode, // acceptEdits: edita só nas pastas liberadas; plan: só lê
    '--allowedTools', allowedTools.join(','),
    '--permission-prompt-tool', 'stdio', // o que não está liberado vira pergunta para a pessoa (evento 'ask'), não recusa na hora
  ];
  const env = { ...(await loginEnv()), ...extra };
  if (extra) delete env.ANTHROPIC_API_KEY; // uma chave da Anthropic no ambiente passaria na frente do OmniRoute
  if (compactWindow) env.CLAUDE_CODE_AUTO_COMPACT_WINDOW = String(compactWindow);
  const proc = spawn('claude', args, { cwd, env });
  let stderr = '';
  let sessionId = null;
  proc.stdout.setEncoding('utf8');
  const write = (obj) => proc.stdin.write(`${JSON.stringify(obj)}\n`);
  const asks = new Map(); // request_id → input original (volta igual quando a pessoa permite)
  const reply = (id, response) => write({ type: 'control_response', response: { subtype: 'success', request_id: id, response } });
  proc.stdout.on('data', ndjson((msg) => {
    if (msg.session_id) sessionId = msg.session_id;
    if (msg.type === 'control_request' && msg.request?.subtype === 'can_use_tool') {
      const { tool_name: name, input = {} } = msg.request;
      // sair do plano e perguntar com opções têm botões próprios no app: seguem recusados, como antes
      if (NEVER_ASK.has(name)) return reply(msg.request_id, { behavior: 'deny', message: 'Use os botões do app para isso.' });
      asks.set(msg.request_id, input);
      return onEvent({ type: 'ask', id: msg.request_id, ...askText(name, input) });
    }
    const ev = toUi(msg);
    if (ev) onEvent(ev);
    const ctx = contextSize(msg);
    // o resumo automático aparece na linha do tempo, como uma ação
    if (ctx?.compacted) onEvent({ type: 'tool', label: 'Resumi a conversa para gastar menos', icon: 'sparkles' });
    if (ctx?.tokens) onEvent(ctx);
  }));
  proc.stderr.on('data', (d) => { stderr = (stderr + d).slice(-2000); });
  proc.on('error', (err) => onEvent({ type: 'error', text: err.message }));
  proc.on('exit', (code) => onEvent({ type: 'exit', code, text: stderr.trim(), ...limited(stderr) }));
  let reqId = 0;
  return {
    send: (text) => write({ type: 'user', message: { role: 'user', content: text } }),
    // resposta da pessoa a um 'ask': permitido segue a resposta de onde estava; negado vira recusa explicada
    answer: (id, allow) => {
      if (!asks.has(id)) return false;
      const input = asks.get(id);
      asks.delete(id);
      reply(id, allow ? { behavior: 'allow', updatedInput: input }
        : { behavior: 'deny', message: 'A pessoa não permitiu. Siga sem isso e diga, em uma frase, o que ficou faltando.' });
      return true;
    },
    // troca o modo sem reiniciar a conversa (testado no CLI 2.1: responde control_response success)
    setMode: (mode) => write({ type: 'control_request', request_id: `m${++reqId}`, request: { subtype: 'set_permission_mode', mode } }),
    // para a resposta em andamento sem fechar o processo (a conversa continua)
    interrupt: () => write({ type: 'control_request', request_id: `i${++reqId}`, request: { subtype: 'interrupt' } }),
    id: () => sessionId,
    kill: () => proc.kill(),
  };
}

// O Claude grava cada conversa em ~/.claude/projects/<pasta>/<id>.jsonl. Se não gravou (ex.: a 1ª resposta veio
// vazia), --resume falha em toda mensagem ("requires a valid session ID"; testado): aí começa uma sessão nova.
function sessionExists(id) {
  const root = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects');
  try {
    return fs.readdirSync(root).some((d) => fs.existsSync(path.join(root, d, `${id}.jsonl`)));
  } catch {
    return false;
  }
}

// Pastas --add-dir são graváveis no sandbox, e as regras de Edit negado NÃO viram bloqueio para os comandos
// (testado: `touch` gravou na pasta "só olhar"). Por isso as "só olhar" entram explícitas em denyWrite.
function sandboxed(settings, readOnly) {
  if (!settings.sandbox || !readOnly.length) return settings;
  const fsCfg = settings.sandbox.filesystem || {};
  return {
    ...settings,
    sandbox: { ...settings.sandbox, filesystem: { ...fsCfg, denyWrite: [...(fsCfg.denyWrite || []), ...readOnly] } },
  };
}

// stdout chega em pedaços arbitrários; cada linha completa é um JSON.
function ndjson(onObj) {
  let buf = '';
  return (chunk) => {
    buf += chunk;
    const lines = buf.split('\n');
    buf = lines.pop();
    for (const line of lines) {
      if (!line.trim()) continue;
      try { onObj(JSON.parse(line)); } catch { /* linha que não é JSON (aviso do CLI): ignora */ }
    }
  };
}

// Traduz o protocolo do Claude Code para os 3 eventos que a janela entende.
function toUi(m) {
  if (m.type === 'rate_limit_event') return usage(m.rate_limit_info);
  if (m.parent_tool_use_id) return null; // texto de subagentes não vai para a conversa
  // erro da API (limite, cobrança…) chega como mensagem pronta, sem streaming
  if (m.type === 'assistant' && m.error) {
    const text = m.message?.content?.find((b) => b.type === 'text')?.text || String(m.error);
    return { type: 'done', error: text, ...limited(`${m.error} ${text}`) };
  }
  if (m.type === 'stream_event' && m.event?.delta?.type === 'text_delta') {
    return { type: 'delta', text: m.event.delta.text };
  }
  if (m.type === 'assistant') {
    const tool = m.message?.content?.find((b) => b.type === 'tool_use');
    if (tool) return { type: 'tool', ...toolLabel(tool.name, tool.input) };
  }
  if (m.type === 'result') {
    // erro antes de chamar o modelo (ex.: --resume inválido) vem em errors[], sem result
    const error = m.is_error ? String(m.result || m.errors?.join('\n') || m.subtype || 'erro') : null;
    return { type: 'done', error, ...(error && limited(error)) };
  }
  return null;
}

// Tamanho da conversa: o que o modelo leu nesta etapa (novo + gravado no cache + lido do cache).
// Depois de um resumo automático, o tamanho novo vem no próprio aviso (compact_boundary).
function contextSize(m) {
  if (m.type === 'system' && m.subtype === 'compact_boundary') {
    const after = m.compact_metadata?.post_tokens;
    return { type: 'ctx', compacted: true, tokens: after > 0 ? after : null };
  }
  const u = m.type === 'assistant' && !m.parent_tool_use_id && m.message?.usage;
  const tokens = u ? (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0) : 0;
  return tokens > 0 ? { type: 'ctx', tokens } : null;
}

// Quanto do plano já foi usado: janela de 5h ("sessão") e de 7 dias ("semana"), em % e com o horário de renovação.
// Formato do CLI 2.1: rate_limit_info { rateLimitType, utilization (0–1), resetsAt (s), unifiedWindows: { five_hour, seven_day } }.
function usage(info = {}) {
  const win = (w) => (Number.isFinite(w?.utilization) ? { pct: Math.round(w.utilization * 100), resetsAt: w.resetsAt ?? null } : null);
  const all = info.unifiedWindows || {};
  const session = win(all.five_hour) || (info.rateLimitType === 'five_hour' ? win(info) : null);
  const week = win(all.seven_day) || (info.rateLimitType === 'seven_day' ? win(info) : null);
  return session || week ? { type: 'usage', session, week } : null;
}

// Limite de uso do Claude → { limit: { resets: '15h' | null } }, para a janela mostrar um aviso amigável.
// Formatos vistos: "You've hit your limit · resets 3pm (America/Sao_Paulo)",
// "Claude AI usage limit reached|1764000000", "429 {...rate_limit_error...}", `error: "rate_limit"`.
function limited(text) {
  const t = String(text ?? '');
  // o pedido não cabe no provedor (ex.: teto por pedido do Groq): esperar não resolve, então vem antes do limite de uso
  if (/request too large|prompt is too long|context.?length.?exceeded|maximum context length/i.test(t)) return { limit: { tooBig: true } };
  // os três últimos vêm do OmniRoute: "reached the limit" (Kiro), "quota_exhausted", "cooling down"
  if (!/rate.?limit|usage limit|hit your limit|\b429\b|reached the limit|quota.?exhausted|cooling down/i.test(t)) return {};
  const epoch = t.match(/\|(\d{10})\b/);
  if (epoch) {
    const d = new Date(Number(epoch[1]) * 1000);
    return { limit: { resets: `${d.getHours()}h${d.getMinutes() ? String(d.getMinutes()).padStart(2, '0') : ''}` } };
  }
  const ampm = t.match(/resets?\s+(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)/i);
  if (!ampm) return { limit: { resets: null } };
  const h = (Number(ampm[1]) % 12) + (/pm/i.test(ampm[3]) ? 12 : 0);
  return { limit: { resets: `${h}h${ampm[2] && ampm[2] !== '00' ? ampm[2] : ''}` } };
}

// O que o assistente está fazendo, em linguagem de gente (nada de "Bash" ou "MCP").
// `source` é o nome curto que aparece no cartão da resposta ("Consultei: GitHub · E-mails").
const LABELS = {
  Read: ['Lendo seus arquivos', 'file', 'Arquivos'],
  Glob: ['Procurando arquivos', 'search', 'Arquivos'],
  Grep: ['Procurando nos seus arquivos', 'search', 'Arquivos'],
  Edit: ['Atualizando suas anotações', 'pencil', 'Anotações'],
  Write: ['Escrevendo para você', 'pencil', 'Anotações'],
  WebSearch: ['Pesquisando na internet', 'globe', 'Internet'],
  WebFetch: ['Lendo uma página da internet', 'globe', 'Internet'],
  TodoWrite: ['Organizando as ideias', 'list', 'Plano'],
  Skill: ['Usando uma habilidade', 'sparkles', 'Habilidades'],
};

// Quem dá a ficha (nome e avatar) do ajudante chamado; o app liga isso ao iniciar (main.js).
let personaFor = null;
const setPersonaSource = (fn) => { personaFor = fn; };

function toolLabel(name, input = {}) {
  const pick = ([label, icon, source]) => ({ label, icon, source });
  if (name === 'Bash') {
    const cmd = String(input.command ?? '').trim();
    if (/^gh\b/.test(cmd)) return pick(['Consultando o GitHub', 'github', 'GitHub']);
    if (/^git\b/.test(cmd)) return pick(['Olhando seus projetos', 'folder', 'Projetos']);
    return pick(['Verificando umas coisas', 'search', 'Verificações']);
  }
  if (name === 'Agent' || name === 'Task') { // ajudante do modo automático: diz o peso que ele escolheu
    const kind = { haiku: ' rápido', sonnet: ' equilibrado', opus: ' caprichado', fable: ' dos mais capazes' }[input.model] || '';
    const who = personaFor?.(input.subagent_type || 'general-purpose'); // sem tipo, o Claude usa o faz-tudo
    if (who) return { ...pick([`${who.name} entrou em ação${kind && ` (${kind.trim()})`}`, who.avatar, 'Ajudantes']), color: who.color, agent: who.key, name: who.name };
    return pick([`Chamando um ajudante${kind}`, 'sparkles', 'Ajudantes']);
  }
  if (name === 'TodoWrite' && Array.isArray(input.todos) && input.todos.length) { // lista de passos: dá a % estimada
    return { ...pick(LABELS.TodoWrite), progress: { done: input.todos.filter((t) => t?.status === 'completed').length, total: input.todos.length } };
  }
  if (/gmail/i.test(name)) return pick(['Olhando seus e-mails', 'mail', 'E-mails']);
  if (/drive/i.test(name)) return pick(['Procurando no seu Drive', 'folder', 'Drive']);
  if (/memory/i.test(name)) return pick(['Lembrando do que já conversamos', 'star', 'Memória']);
  return pick(LABELS[name] || ['Trabalhando nisso', 'sparkles', '']);
}

const NEVER_ASK = new Set(['ExitPlanMode', 'AskUserQuestion']);

// Pergunta de permissão em linguagem de gente; `detail` mostra exatamente o quê (arquivo, comando ou página).
function askText(name, input = {}) {
  const { icon } = toolLabel(name, input);
  const cut = (s) => String(s ?? '').trim().slice(0, 300);
  if (name === 'Bash') return { label: 'Posso rodar um comando no seu computador?', icon, detail: cut(input.command) };
  if (/^(Edit|Write|NotebookEdit|MultiEdit)$/.test(name)) return { label: 'Posso mexer neste arquivo?', icon, detail: cut(input.file_path || input.notebook_path) };
  if (name === 'WebFetch') return { label: 'Posso abrir esta página da internet?', icon, detail: cut(input.url) };
  return { label: 'Posso usar esta ferramenta?', icon, detail: toolLabel(name, input).label };
}

module.exports = { sessionExists, status, startSession, ndjson, toUi, contextSize, limited, sandboxed, usage, toolLabel, setPersonaSource, askText };
