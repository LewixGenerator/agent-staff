const { app, BrowserWindow, Tray, Menu, globalShortcut, ipcMain, nativeImage, screen, dialog, shell, Notification, safeStorage, net, session: sessions } = require('electron');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const claude = require('./claude');
const omniroute = require('./omniroute');
const { makeMaps } = require('./code-map');
const setup = require('./setup');
const todos = require('./todos');
const chats = require('./chats');
const runs = require('./runs');
const notices = require('./notices');
const brain = require('./brain');
const { findProjects } = require('./projects');
const { parseTasks } = require('./tasks');
const { makeLibrary } = require('./library');
const personas = require('./personas');
claude.setPersonaSource((key) => personas.resolve(key, config?.personas));
const { makeConnectors } = require('./connectors');
const projectMap = require('./project-map');
const voice = require('./voice');
const sttMac = require('./stt-mac');
const localVoice = require('./local-voice');
const { makeGithub, ghError } = require('./github');
const { makePulls } = require('./github-pr');
const { makeExpo } = require('./expo-build');
const { makeScripts } = require('./scripts');
const { makeAccounts, repoArg } = require('./github-accounts');
const { run, loginEnv, hasCommand, openInTerminal } = require('./shell');

if (!app.requestSingleInstanceLock()) app.exit(0);

const DATA = app.getPath('userData');
const CONFIG = path.join(DATA, 'config.json');
const AVATAR = path.join(DATA, 'avatar.png');
const AGENT_PICS = path.join(DATA, 'agentes'); // foto de cada ajudante: <chave>.png
const BG = path.join(DATA, 'fundo.txt'); // imagem/GIF de fundo como data URL (a janela só aceita imagens assim)
const { cleanTheme } = require('../ui/theme');
const CHATS = path.join(DATA, 'chats');
const USAGE = path.join(DATA, 'usage.json'); // último consumo do plano informado pelo Claude
const SCHEDULES = path.join(DATA, 'schedules.json'); // fora das pastas do Claude: só a janela agenda
const OMNI_RANKS = path.join(DATA, 'omniroute.json'); // ordem de potência dos modelos de cada provedor do OmniRoute
const OMNI_PASS = path.join(DATA, 'omniroute-senha'); // senha do painel do OmniRoute, cifrada pelo Keychain (safeStorage)
// As variáveis de ambiente existem para testar sem tocar nos arquivos reais.
const GLOBAL_DIR = process.env.AGENT_STAFF_HOME || path.join(os.homedir(), 'Agent Staff');
const TODOS = path.join(GLOBAL_DIR, 'todos.json');
// cache nos dados do app (o Claude não escreve); os índices que ele lê ficam na pasta global
const maps = makeMaps({ cacheDir: path.join(DATA, 'mapas'), outDir: path.join(GLOBAL_DIR, 'mapas') });
const MODES = ['floating', 'sidebar', 'window'];
const AI_MEMORY_INSTALL = 'curl -fsSL https://github.com/akitaonrails/ai-memory/releases/latest/download/install.sh | sh && ~/.local/bin/ai-memory setup';
const library = makeLibrary(process.env.AGENT_STAFF_CLAUDE_DIR || path.join(os.homedir(), '.claude'), (p) => shell.trashItem(p));
const CLAUDE_JSON = path.join(process.env.CLAUDE_CONFIG_DIR || os.homedir(), '.claude.json');
const connectors = makeConnectors({ claudeJson: CLAUDE_JSON, cwd: GLOBAL_DIR });

// shortcut: ainda não há tela de aprovar/negar; no modo -p o que não está aqui é negado.
// Próximo passo: hook PreToolUse → botões na janela (como o Clui CC faz).
const DEFAULT_TOOLS = [
  'Read', 'Glob', 'Grep', 'WebSearch', 'WebFetch', 'Skill', 'TodoWrite',
  'mcp__claude_ai_Gmail__search_threads', 'mcp__claude_ai_Gmail__get_thread',
  'mcp__claude_ai_Google_Drive__search_files', 'mcp__claude_ai_Google_Drive__read_file_content',
  'mcp__ai-memory',
  // GitHub e git só leitura: o que muda algo (push, merge, gh api) continua negado
  'Bash(gh auth status:*)', 'Bash(gh status:*)', 'Bash(gh repo list:*)', 'Bash(gh repo view:*)', 'Bash(gh search:*)',
  'Bash(gh issue list:*)', 'Bash(gh issue view:*)', 'Bash(gh pr list:*)', 'Bash(gh pr view:*)',
  'Bash(gh org list:*)', 'Bash(gh issue status:*)', 'Bash(gh pr status:*)', 'Bash(git status:*)', 'Bash(git log:*)', 'Bash(ls:*)',
];

let config = readJson(CONFIG);
let usage = readJson(USAGE); // { session: { pct, resetsAt }, week }
let workdir = dirArg(process.argv) || config?.workdir || GLOBAL_DIR;
let win;
let tray;
let session = null; // Promise da sessão do claude
let chatMode = 'chat'; // chave de CHAT_MODES, escolhida acima da caixa de mensagem
let chat = null; // conversa atual (chats.js); o processo que reinicia retoma chat.sessionId
let running = null; // { todo, chat } da tarefa agendada em execução (uma por vez)
let omniUsage = null; // provedor do OmniRoute em uso: { name, windows, models } (cota para o medidor)
let quitting = false;
let remindedDay = null;

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

// Um token só (`--dir=/pasta`): o Chromium reordena argumentos e separaria `--dir` do valor.
function dirArg(argv) {
  return argv.find((a) => a.startsWith('--dir='))?.slice(6) || null;
}

const mode = () => (MODES.includes(config?.windowMode) ? config.windowMode : 'floating');

// Modo da conversa: o permission-mode é imposto pelo CLI (plan não edita nada);
// a nota vai antes de cada mensagem para o Claude saber o que a pessoa espera.
const CHAT_MODES = {
  chat: { permission: 'acceptEdits', note: '' },
  plan: {
    permission: 'plan',
    note: '[Modo Planejar] Não altere nada agora. Investigue o que precisar e responda com um plano curto em passos (::: steps), dizendo o que mudaria e onde. No fim, diga que é só responder "pode implementar" para eu executar.',
  },
  build: {
    permission: 'acceptEdits',
    sandbox: true,
    note: '[Modo Implementar] Pode executar: crie e edite arquivos e use comandos de terminal (instalar, mover, criar pastas, rodar scripts), só na pasta de trabalho e nas pastas onde você pode organizar. Não peça confirmação a cada passo. Se o que foi pedido mexe numa pasta "só olhar", não tente: faça só o plano em passos e explique que essa pasta está como "só olhar" e que dá para mudar em Configurações. No fim, conte em linguagem simples o que mudou e onde.',
  },
};

// Implementar libera o terminal DENTRO do sandbox do Claude Code: ele só escreve na pasta de trabalho
// e nas pastas --add-dir, e as regras de "só olhar" (Edit negado) viram denyWrite também para comandos.
// allowUnsandboxedCommands:false impede o Claude de pedir para rodar fora; failIfUnavailable recusa
// tudo se o sandbox não subir. Rede só para registros de pacotes e GitHub.
const SANDBOX = {
  sandbox: {
    enabled: true,
    autoAllowBashIfSandboxed: true,
    allowUnsandboxedCommands: false,
    failIfUnavailable: true,
    // gh (Go) falha no TLS dentro do sandbox do macOS. Fora dele, continua preso às regras normais:
    // só os comandos de consulta de DEFAULT_TOOLS passam, o resto é negado (no -p não há pergunta).
    excludedCommands: ['gh *'],
    network: {
      strictAllowlist: true, // site fora da lista é negado na hora (sem isso o comando fica pendurado)
      allowedDomains: ['registry.npmjs.org', 'registry.yarnpkg.com', 'pypi.org', 'files.pythonhosted.org',
        'github.com', 'api.github.com', '*.githubusercontent.com'],
    },
  },
};
// Publicar ou apagar coisas fora do computador continua negado, mesmo em Implementar.
const BUILD_DENY = ['Bash(git push:*)', 'Bash(gh repo delete:*)', 'Bash(gh repo archive:*)', 'Bash(gh pr merge:*)',
  'Bash(gh release:*)', 'Bash(gh api:*)'];

const ICON_NAMES = 'calendar, check, alert, mail, github, folder, file, clock, star, rocket, lightbulb, chart, users, money, target, heart, flag, sparkles';

const persona = (c) => [
  `Você é ${c.assistantName}, assistente pessoal de ${c.userName}, no estilo de um mordomo digital: elegante, caloroso e prestativo.`,
  `Fale como numa conversa, em português do Brasil, com frases curtas. ${c.userName} não é da área técnica:`,
  'nada de jargão, nomes de ferramentas, comandos ou caminhos de arquivo, a menos que peçam. Conte o que fez em linguagem comum ("dei uma olhada nos seus projetos").',
  'Prefira parágrafos curtos e listas simples; evite tabelas e blocos de código.',
  '',
  `TAREFAS (lembretes). Hoje é ${todos.localDay()}. As tarefas de ${c.userName} ficam em ${TODOS}, um JSON:`,
  '{"sprints":[{"id","name","end":"AAAA-MM-DD"|null}],"todos":[{"id","title","due":"AAAA-MM-DD"|null,"status":"todo"|"doing"|"done","sprint":id|null,"project":"","type":"","notes":"","plan":"","created":"ISO","doneAt":"ISO"|null}]}',
  `Esse arquivo tem as tarefas abertas e só as concluídas mais recentes. As concluídas antigas ficam em ${todos.archiveFile(TODOS)}, no mesmo formato: consulte só se perguntarem sobre trabalhos passados, procurando o trecho (Grep) em vez de ler tudo.`,
  'Algumas tarefas têm "issue" ou "pr" (ligação com o GitHub): nunca altere nem apague esses campos.',
  '"plan" é o roteiro da tarefa (texto com passos); fica vazio quando é só uma ideia.',
  '"type": "feature" (novidade), "improvement" (melhoria), "bug" (correção), "chore" (manutenção), "research" (pesquisa) ou "".',
  'Ao concluir uma tarefa, ponha status "done" e "doneAt" com a data e hora de agora (ISO); é isso que entra no resumo de produtividade.',
  `REGISTRO DO QUE FOI FEITO. Quando você terminar um trabalho que ${c.userName} pediu direto na conversa (mudou arquivos, criou algo, resolveu algo), registre no arquivo de tarefas, sem perguntar:`,
  '- se veio de uma tarefa da lista, conclua essa mesma; senão, crie uma nova já concluída (status "done", created e doneAt de agora);',
  '- title curto do resultado, project e type certos, e em "notes" os tópicos do que foi feito (linhas com "- ", no máximo 6) e, se houver, uma linha "Próximo passo: …".',
  'Perguntas, conversas e planos sem mudança não entram. Conte numa frase curta que registrou.',
  `Use esse arquivo para responder sobre pendências e prazos. Se ${c.userName} pedir claramente para anotar, lembrar, concluir ou mudar um lembrete, edite o arquivo (JSON válido, id curto e novo).`,
  'Em "project" use o nome da pasta do projeto (ex.: "agent-staff"), ou "" se não for de nenhum projeto.',
  `Se ${c.userName} só mencionar uma atividade ou prazo, ou se você sugerir próximos passos, NÃO adicione sozinho: ofereça cada item com este bloco, que vira um botão "Adicionar às tarefas":`,
  '::: todo due=2026-11-28',
  'Entregar o PDF',
  ':::',
  '(due é opcional; use datas reais calculadas a partir de hoje.)',
  `Quando você montar ou mostrar o plano de uma tarefa ainda não concluída (e salvar em "plan"), termine a resposta com este bloco, que vira um botão "Implementar" (id = id da tarefa):`,
  '::: implement id=d954e12f',
  'Plano de leitura anual',
  ':::',
  '',
  'VISUAL. Suas respostas aparecem num app bonito, não num chat de texto. Quando ajudar, use (no máximo 2 blocos por resposta):',
  `- um ícone no começo de um item ou parágrafo: :calendar: (ícones: ${ICON_NAMES})`,
  '- destaque: ::: card icon=alert title="Atenção" (texto) :::  (cada ::: numa linha própria)',
  '- passo a passo: ::: steps (lista numerada) :::',
  '- números importantes: ::: stats (uma linha por número: "3 | tarefas atrasadas") :::',
  '',
  ...(c.dirs?.length ? ['Pastas extras que você pode acessar:', ...c.dirs.map((d) => `- ${d.path} (${d.mode === 'edit' ? 'pode organizar: ler e editar' : 'só olhar: nunca altere nada aqui'})`), ''] : []),
  'GITHUB. Use um comando gh simples por vez, sem |, &&, ; ou jq (filtre com --json e --jq do próprio gh): só assim ele é liberado.',
  'Para saber de quem são os projetos, rode "gh auth status" e "gh org list"; para pendências, "gh search issues --owner <conta> --state open" e "gh search prs --owner <conta> --state open".',
  'Ao falar de GitHub, traduza os termos: branch = linha de trabalho, commit = mudança salva, pull request = pedido para juntar, merge = juntar ao projeto, release = versão.',
  'Enviar, juntar e lançar versões é com os botões do app (tarefa e página do projeto), que pedem confirmação: indique o botão em vez de tentar fazer.',
  'Gerar a versão do app (Expo) e mandar para o TestFlight também é um botão da página do projeto ("Enviar ao TestFlight"), só para quem tem app Expo: indique-o.',
  'Uma mensagem pode começar com [Modo Planejar] ou [Modo Implementar]: é o botão que a pessoa escolheu no app; siga a instrução e não comente sobre ela.',
  `Quando você tentar algo que não está liberado, o app pergunta a ${c.userName} na hora (Permitir ou Não permitir) e espera: tente normalmente, sem desistir antes.`,
  'Se for permitido, siga até concluir. Se for negado, diga numa frase o que ficou faltando.',
  'Se um comando falhar por bloqueio de pasta (sem pergunta), peça para liberar a pasta em Configurações (ícone de engrenagem) e diga que retoma assim que liberar.',
  'Nunca sugira terminal, sessão interativa ou editar arquivos de configuração.',
].join('\n');

// Régua ativa: a do Claude, ou a do provedor escolhido no OmniRoute (ordem guardada em OMNI_RANKS).
// Sem a ordem salva (arquivo apagado), volta para o Claude em vez de quebrar.
function table() {
  const p = config?.provider === 'omniroute' && config.omniroute?.provider;
  const r = p && readJson(OMNI_RANKS)?.[p];
  return r?.order?.length ? { ...brain.ladder(r.order), provider: p, providerName: r.name } : brain.CLAUDE;
}

function state() {
  const avatar = fs.existsSync(AVATAR) ? `data:image/png;base64,${fs.readFileSync(AVATAR, 'base64')}` : null;
  const t = table();
  return {
    config, workdir, avatar, bgImage: fs.existsSync(BG) ? fs.readFileSync(BG, 'utf8') : null, mode: mode(), globalDir: GLOBAL_DIR, homeDir: os.homedir(),
    brain: { ...t, current: brain.clean(config?.brain, t) },
    usage,
    chatSize: chatSize(),
    omni: t.source === 'omniroute' ? omniUsage : null,
    // a chave nunca vai para a janela, só se existe e de onde vem
    voice: { on: config?.voice?.on !== false, hasKey: !!voiceKey(), ownKey: !!config?.voice?.key, pttKey: config?.voice?.pttKey || '' },
  };
}

// Cota do provedor do OmniRoute em uso (o OmniRoute consulta os provedores sozinho; aqui só lemos).
async function refreshOmni() {
  const t = table();
  if (t.source !== 'omniroute') return;
  try {
    omniUsage = (await omniroute.overview()).find((p) => p.id === t.provider) || null;
    win?.webContents.send('omni:usage', omniUsage);
  } catch { /* OmniRoute fechado: fica o último valor */ }
}

function saveConfig() {
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(CONFIG, JSON.stringify(config, null, 2));
}

// Só a pasta global recebe arquivos do app; nunca escrevemos dentro dos projetos.
function ensureGlobalDir() {
  if (!fs.existsSync(GLOBAL_DIR)) {
    fs.mkdirSync(GLOBAL_DIR, { recursive: true });
    fs.writeFileSync(path.join(GLOBAL_DIR, 'CLAUDE.md'), fs.readFileSync(path.join(__dirname, '..', 'templates', 'CLAUDE.md')));
  }
  const week = path.join(GLOBAL_DIR, 'semana.md');
  if (!fs.existsSync(TODOS) && fs.existsSync(week)) {
    todos.save(TODOS, todos.fromChecklist(parseTasks(fs.readFileSync(week, 'utf8'))));
  }
}

// ---------------- janela: flutuante, barra lateral ou janela comum ----------------

function windowOptions(m) {
  const area = screen.getPrimaryDisplay().workArea;
  const base = {
    show: false,
    title: config?.assistantName || 'Agent Staff',
    webPreferences: { preload: path.join(__dirname, 'preload.js') },
  };
  if (m === 'window') {
    return { ...base, width: 1000, height: 720, minWidth: 420, minHeight: 560, center: true, titleBarStyle: 'hiddenInset', backgroundColor: '#f3f1fd' };
  }
  const width = 400;
  const panel = {
    ...base,
    width,
    frame: false,
    transparent: true, // cantos arredondados e gradiente desenhados pelo CSS
    alwaysOnTop: true,
    resizable: false,
    fullscreenable: false,
    type: 'panel', // flutua inclusive sobre apps em tela cheia
  };
  if (m === 'sidebar') return { ...panel, x: area.x + area.width - width, y: area.y, height: area.height };
  return { ...panel, x: area.x + area.width - width - 16, y: area.y + 16, height: Math.min(700, area.height - 32) };
}

let introShown = false;
function createWindow() {
  const m = mode();
  win = new BrowserWindow(windowOptions(m));
  if (m === 'window') app.dock?.show();
  else {
    app.dock?.hide(); // flutuante/lateral vivem na barra de menu
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  }
  // a abertura (ui/intro.js) só passa quando o app abre, não quando a janela é recriada ao trocar o formato
  win.loadFile(path.join(__dirname, '..', 'ui', 'index.html'), { query: { mode: m, ...(!introShown && { intro: '1' }) } });
  introShown = true;
  // links abrem no navegador, nunca dentro da janela
  win.webContents.on('will-navigate', (e, url) => {
    e.preventDefault();
    if (url.startsWith('https://')) shell.openExternal(url);
  });
  // fechar (botão vermelho no modo janela) só esconde: o app continua na barra de menu
  win.on('close', (e) => {
    if (!quitting) { e.preventDefault(); win.hide(); }
  });
  win.once('ready-to-show', showWindow);
}

function setMode(m) {
  if (!MODES.includes(m) || m === mode()) return;
  config.windowMode = m;
  saveConfig();
  const old = win;
  createWindow();
  old.removeAllListeners('close');
  old.destroy();
  buildTrayMenu();
}

function showWindow() {
  win.show();
  win.focus();
}

// Atalho global de voz: o globalShortcut do Electron só avisa quando a tecla é apertada (não quando solta),
// então fora da janela é "aperta para começar, aperta de novo para enviar". Mostra a janela sem roubar o foco.
let pttKey = '';
function registerPtt(key) {
  if (pttKey) globalShortcut.unregister(pttKey);
  pttKey = '';
  if (!key) return true;
  let ok = false;
  try {
    ok = globalShortcut.register(key, () => {
      if (!win) return;
      if (!win.isVisible()) win.showInactive();
      win.webContents.send('voice:ptt');
    });
  } catch { ok = false; } // texto que não é atalho válido
  if (ok) pttKey = key;
  return ok;
}

const toggleWindow = () => (win.isVisible() && win.isFocused() ? win.hide() : showWindow());

function updateTray() {
  const img = fs.existsSync(AVATAR) ? nativeImage.createFromPath(AVATAR).resize({ width: 18, height: 18 }) : null;
  tray.setImage(img || nativeImage.createEmpty());
  tray.setTitle(img ? '' : '◉');
  tray.setToolTip(config?.assistantName || 'Agent Staff');
}

function buildTrayMenu() {
  const radio = (m, label) => ({ label, type: 'radio', checked: mode() === m, click: () => setMode(m) });
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Mostrar / esconder (⌥Espaço)', click: toggleWindow },
    { type: 'separator' },
    radio('floating', 'Flutuante'),
    radio('sidebar', 'Barra lateral'),
    radio('window', 'Janela'),
    { type: 'separator' },
    { label: 'Abrir pasta de projeto…', click: pickDir },
    { label: 'Voltar para a pasta global', click: () => switchDir(config?.workdir || GLOBAL_DIR) },
    { label: 'Configurações…', click: () => { showWindow(); win.webContents.send('ui:setup'); } },
    { type: 'separator' },
    { label: 'Sair', role: 'quit' },
  ]));
}

function createTray() {
  tray = new Tray(nativeImage.createEmpty());
  buildTrayMenu();
  updateTray();
}

async function pickDir() {
  const r = await dialog.showOpenDialog({ properties: ['openDirectory'] });
  if (!r.canceled) switchDir(r.filePaths[0]);
}

function switchDir(dir) {
  workdir = dir;
  resetSession();
  win?.webContents.send('dir:changed', workdir);
  showWindow();
}

// ---------------- avisos de lembretes ----------------

// Uma notificação por dia, quando há algo para hoje ou atrasado.
function remind() {
  const day = todos.localDay();
  if (!config || remindedDay === day || !Notification.isSupported()) return;
  let text;
  try { text = notices.reminder(todos.summary(todos.load(TODOS).todos, day), config.assistantName); } catch { return; }
  if (!text) return;
  remindedDay = day;
  const note = new Notification(text);
  note.on('click', () => { showWindow(); win.webContents.send('nav', 'todos'); });
  note.show();
}

// ---------------- sessão do claude ----------------

// Um processo do claude com as regras do app. mode: chave de CHAT_MODES.
// lookOnly: as pastas da pessoa entram só para leitura (trabalho numa cópia separada).
async function spawnClaude({ cwd, mode, resume, onEvent, lookOnly }) {
  try { todos.tidy(TODOS); } catch { /* arquivo ilegível: fica como está */ }
  // As tarefas ficam na pasta global: fora dela, ela entra como pasta extra editável.
  const mine = (config.dirs || []).map((d) => (lookOnly ? { ...d, mode: 'read' } : d));
  const dirs = [...mine, ...(cwd !== GLOBAL_DIR ? [{ path: GLOBAL_DIR, mode: 'edit' }] : [])];
  const { permission, sandbox } = CHAT_MODES[mode];
  // O cérebro (Claude ou OmniRoute) só muda o modelo: ferramentas, pastas, sandbox e conversas são as mesmas.
  const t = table();
  const omni = t.source === 'omniroute';
  if (omni) await startOmni().catch(() => {}); // desligado depois de reiniciar o computador: liga sozinho
  const auto = brain.auto(config.brain, t); // automático: instrução dos ajudantes (+ modelos deles no OmniRoute)
  // mapas de código dos projetos liberados; numa cópia de trabalho eles apontariam para o original, então ficam de fora
  let mapNote = '';
  if (!lookOnly) try { mapNote = maps.note([cwd, ...dirs.map((d) => d.path)]); } catch (e) { console.error('Mapas indisponíveis:', e); }
  return claude.startSession({
    cwd,
    persona: persona(config) + mapNote + (auto ? auto.note : ''),
    // config.allowedTools soma às padrão, assim configs antigas ganham as ferramentas novas
    // conectores que a pessoa adicionou em Conectores: liberados por inteiro (foi ela que escolheu)
    allowedTools: [...new Set([...DEFAULT_TOOLS, ...(config.allowedTools || []), ...connectors.allowRules(), ...(auto ? ['Agent'] : [])])],
    dirs,
    permissionMode: permission,
    settings: sandbox ? SANDBOX : undefined,
    deniedTools: sandbox ? BUILD_DENY : [],
    resume,
    compactWindow: chats.SIZES[chatSize()],
    ...brain.pick(config.brain, t),
    env: omni ? { ...omniroute.env(t.levels[0].model), ...auto?.env } : undefined,
    onEvent: !omni ? onEvent : (e) => {
      if (e.type === 'usage') return; // o consumo do plano do Claude não vale aqui; o do OmniRoute vem de refreshOmni
      if (e.type === 'done') refreshOmni();
      onEvent(e);
    },
  });
}

// Tamanho de conversa escolhido (chats.SIZES) e o modelo em que a conversa roda agora (o desconto vale por modelo).
const chatSize = () => (Object.hasOwn(chats.SIZES, config?.chatSize) ? config.chatSize : 'medium');
const chatModel = () => brain.pick(config.brain, table()).model;

// O consumo vale para o plano todo (conversa e tarefas agendadas): guarda o último e avisa a janela.
// Um evento pode trazer só uma das janelas: a outra continua com o valor anterior.
function saveUsage(e) {
  usage = { ...usage, ...(e.session && { session: e.session }), ...(e.week && { week: e.week }) };
  try { fs.writeFileSync(USAGE, JSON.stringify(usage)); } catch { /* só um cache: sem ele, o medidor espera a próxima resposta */ }
  win?.webContents.send('usage', usage);
}

const saveChat = (c) => {
  try { chats.save(CHATS, c); } catch (err) { console.error('Não consegui salvar a conversa:', err); }
};

// Grava o evento na conversa; no fim do turno guarda o id da sessão (para o --resume) e salva.
// ctx (tamanho da conversa) só atualiza o número: não é parte da resposta.
function record(c, e, s) {
  if (e.type === 'ctx') { c.ctx = e.tokens; return; }
  chats.apply(c, e);
  if (e.type !== 'done' && e.type !== 'exit') {
    // guarda o id da sessão já no meio do turno: se o app fechar agora, dá para continuar de onde parou
    s.then((x) => { if (x.id() && (e.type === 'tool' || x.id() !== c.sessionId)) { c.sessionId = x.id(); saveChat(c); } }, () => {});
    return;
  }
  s.then((x) => { c.sessionId = x.id() || c.sessionId; }, () => {}).finally(() => saveChat(c));
}

function startSession() {
  const c = chat;
  // --resume só na mesma pasta: o Claude guarda as sessões por pasta de trabalho
  const s = spawnClaude({
    cwd: workdir,
    mode: chatMode,
    resume: c?.workdir === workdir ? c.sessionId : null,
    onEvent: (e) => {
      if (e.type === 'usage') return saveUsage(e);
      if (e.type === 'ask') return onAsk(c, e, s);
      if (c && (e.type === 'done' || e.type === 'exit')) asking.delete(c.id);
      if (session !== s) { // conversa que segue em segundo plano (a pessoa abriu outra); senão, sessão antiga
        if (c && background.get(c.id)?.session === s) onBackground(c, e, s);
        return;
      }
      if (stopping && (e.type === 'done' || e.type === 'exit')) {
        clearTimeout(stopping);
        stopping = null;
        if (e.type === 'done') e = { type: 'done', error: null, stopped: true }; // parar a pedido não é erro
      }
      if (e.type === 'exit') session = null;
      if (c) record(c, e, s);
      win?.webContents.send('chat:event', e);
    },
  }).catch((err) => {
    if (session === s) session = null;
    throw err;
  });
  return s;
}

// Pedido de permissão: a resposta fica parada até a pessoa decidir (chat:answer). Não entra no histórico.
// Em segundo plano, avisa; ao reabrir a conversa (chat:open), o pedido volta para a tela.
const asking = new Map(); // id da conversa → último pedido sem resposta
function onAsk(c, e, s) {
  const live = session === s;
  if (!c || (!live && background.get(c.id)?.session !== s)) return s.then((x) => x.answer(e.id, false), () => {}); // sessão antiga
  asking.set(c.id, e);
  if (live) return win?.webContents.send('chat:event', e);
  notify(`${config.assistantName}: preciso da sua permissão`, `Na conversa "${c.title}". Toque para ver.`, c.id);
}

ipcMain.handle('chat:answer', async (_e, id, allow) => {
  const a = chat && asking.get(chat.id);
  if (!a || a.id !== id) return false;
  asking.delete(chat.id);
  return (await session)?.answer(id, allow === true) ?? false;
});

function resetSession() {
  clearTimeout(stopping);
  stopping = null;
  session?.then((x) => x.kill(), () => {});
  session = null;
}

// ---------------- várias conversas em andamento ----------------
// Trocar de conversa no meio de uma resposta não para nada: a que respondia segue em segundo plano
// (vira uma aba com "trabalhando") e avisa quando termina. Reabrir a aba volta a acompanhar ao vivo.
const background = new Map(); // id da conversa → { chat, session, mode }
const MAX_BACKGROUND = 3; // cada uma é um processo do Claude: acima disso, a mais antiga para
const answering = (c) => { const t = c?.turns.at(-1); return !!t && !t.end; };
const tabsChanged = () => win?.webContents.send('chats:tabs');

function detach() {
  if (session && answering(chat) && !stopping) {
    background.set(chat.id, { chat, session, mode: chatMode });
    session = null;
    while (background.size > MAX_BACKGROUND) stopBackground(background.keys().next().value);
    tabsChanged();
  } else resetSession();
  chat = null;
}

function onBackground(c, e, s) {
  record(c, e, s);
  if (e.type !== 'done' && e.type !== 'exit') return;
  background.delete(c.id);
  s.then((x) => x.kill(), () => {}); // a próxima mensagem retoma pelo --resume
  tabsChanged();
  if (e.type === 'done') notify(`${config.assistantName}: ${e.error ? 'não consegui terminar' : 'terminei'} "${c.title}"`, 'Toque para ver a conversa.', c.id);
}

function stopBackground(id) {
  const b = background.get(id);
  if (!b) return;
  background.delete(id);
  b.session.then((x) => { b.chat.sessionId = x.id() || b.chat.sessionId; x.kill(); }, () => {});
  record(b.chat, { type: 'done', error: null, stopped: true }, b.session);
}

// ---------------- IPC ----------------

ipcMain.handle('config:get', () => state());

// Busca de GIFs no Giphy com a chave do app (src/giphy-key.js); as miniaturas voltam prontas (a janela não acessa a internet).
const GIPHY = 'https://api.giphy.com/v1/gifs';
const giphyKey = () => { const k = require('./giphy-key'); if (!/^[\w-]{8,64}$/.test(k)) throw new Error('A busca de GIFs ainda não foi ativada neste app (falta a chave do Giphy).'); return k; };
const giphyJson = async (url) => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(r.status === 401 || r.status === 403 ? 'O Giphy não aceitou essa chave.' : 'Não consegui falar com o Giphy.');
  return (await r.json()).data;
};
const asDataUrl = async (url) => {
  const r = await fetch(url);
  const buf = Buffer.from(await r.arrayBuffer());
  if (!r.ok || buf.length > 8e6) throw new Error('Esse GIF é grande demais ou não abriu.');
  return `data:image/gif;base64,${buf.toString('base64')}`;
};
ipcMain.handle('theme:giphy', async (_e, q) => {
  const term = String(q ?? '').trim().slice(0, 60);
  const list = await giphyJson(`${GIPHY}/${term ? 'search' : 'trending'}?api_key=${giphyKey()}&limit=12&rating=g&q=${encodeURIComponent(term)}`);
  // uma miniatura que falha não derruba a lista toda
  const thumbs = await Promise.allSettled(list.map(async (g) => ({ id: g.id, thumb: await asDataUrl(g.images.fixed_width_small.url) })));
  return thumbs.filter((t) => t.status === 'fulfilled').map((t) => t.value);
});
ipcMain.handle('theme:giphy-pick', async (_e, id) => {
  if (!/^\w{5,40}$/.test(id)) throw new Error('GIF inválido.');
  const g = await giphyJson(`${GIPHY}/${id}?api_key=${giphyKey()}`);
  return asDataUrl((g.images.downsized_medium || g.images.original).url);
});
// ---------------- instalação guiada (src/setup.js) ----------------
// O Claude Code precisa estar instalado com qualquer cérebro: é ele que roda as ferramentas.
// Cada tarefa roda uma vez por vez: clicar de novo (ou reabrir a tela) espera a mesma.
const jobs = {};
const once = (k, fn) => (jobs[k] ??= fn().finally(() => { delete jobs[k]; }));
let lastUrl = null; // página de login aberta por último ("abrir de novo")
const progress = (step) => win?.webContents.send('setup:progress', step);
const openUrl = (url) => { lastUrl = url; return shell.openExternal(url); };

ipcMain.handle('setup:status', async () => ({ ...(await setup.status()), busy: Object.keys(jobs) }));
// what: 'claude' (só o Claude Code) ou 'omniroute' (Claude Code + Node.js + OmniRoute, e liga o OmniRoute).
ipcMain.handle('setup:install', (_e, what) => once(`install:${what === 'omniroute' ? 'omniroute' : 'claude'}`, async () => {
  const s = await setup.status();
  if (!s.claude.installed) { progress('claude'); await setup.installClaude(); }
  if (what === 'omniroute') {
    if (!s.omniroute.installed && !s.node) { progress('node'); await setup.installNode(); }
    if (!s.omniroute.installed) { progress('omniroute'); await setup.installOmni(); }
    progress('start');
    await startOmni();
  }
}));
ipcMain.handle('setup:login', () => once('login', () => setup.loginClaude((url) => { lastUrl = url; })));
ipcMain.handle('setup:reopen', () => lastUrl && shell.openExternal(lastUrl));
ipcMain.handle('omniroute:google', () => once('google', () => omniroute.connectGoogle(openUrl)));

// ---------------- senha e janela do painel do OmniRoute ----------------
function readPass() {
  try { return safeStorage.decryptString(fs.readFileSync(OMNI_PASS)); } catch { return null; }
}
function savePass(pw) {
  if (safeStorage.isEncryptionAvailable()) {
    fs.mkdirSync(DATA, { recursive: true });
    fs.writeFileSync(OMNI_PASS, safeStorage.encryptString(pw), { mode: 0o600 });
  }
  return pw;
}
const newPass = () => crypto.randomBytes(18).toString('base64url');
// Na primeira partida o app cria a senha do painel e guarda: assim o painel nunca pede senha para quem não criou uma.
const startOmni = () => setup.startOmni(setup.firstBoot() ? readPass() || savePass(newPass()) : null);

// O painel abre numa janela do app, já com a sessão (o navegador comum não recebe esse cookie).
let dash = null;
async function openDashboard(cookie) {
  const ses = sessions.fromPartition('persist:omniroute');
  if (cookie) {
    await ses.cookies.set({ url: omniroute.BASE, name: 'auth_token', value: cookie, httpOnly: true, sameSite: 'lax', expirationDate: Date.now() / 1000 + 30 * 24 * 3600 });
  }
  if (!dash || dash.isDestroyed()) {
    dash = new BrowserWindow({ width: 1200, height: 820, title: 'OmniRoute', webPreferences: { session: ses, sandbox: true } });
    // logins de provedores e links de fora abrem no navegador comum (o Google recusa login dentro de apps)
    const outside = (url) => { if (/^https?:\/\//.test(url)) shell.openExternal(url); };
    dash.webContents.setWindowOpenHandler(({ url }) => {
      if (url.startsWith(omniroute.BASE)) return { action: 'allow' };
      outside(url);
      return { action: 'deny' };
    });
    dash.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(omniroute.BASE)) { e.preventDefault(); outside(url); } });
  }
  await dash.loadURL(omniroute.DASHBOARD);
  dash.show();
  dash.focus();
}

// Abre o painel com a senha guardada ou a digitada (que passa a ser guardada). reset: "Não lembro a senha",
// o app cria uma nova. { needPassword } devolve para a janela perguntar (wrong: a digitada não serviu).
ipcMain.handle('omniroute:dashboard', async (_e, typed, reset) => {
  if (reset) {
    const pw = newPass();
    await setup.resetPassword(pw);
    savePass(pw);
    // o OmniRoute guarda as configurações 5 s em cache; tentar antes contaria como senha errada (testado)
    await new Promise((r) => setTimeout(r, 6000));
  }
  const pw = typeof typed === 'string' && typed ? typed : readPass();
  const cookie = pw ? await omniroute.login(pw) : null;
  if (cookie) {
    if (pw !== readPass()) savePass(pw);
    return openDashboard(cookie);
  }
  if (typed || await omniroute.needsLogin()) return { needPassword: true, wrong: !!typed };
  return openDashboard(null);
});
ipcMain.handle('memory:status', () => hasCommand('ai-memory'));
ipcMain.handle('memory:install', () => openInTerminal(AI_MEMORY_INSTALL));

// A janela é a fronteira de confiança: só pastas reais, absolutas e sem repetição.
function cleanDirs(dirs) {
  const seen = new Set([GLOBAL_DIR]);
  return (Array.isArray(dirs) ? dirs : []).flatMap((d) => {
    const p = typeof d?.path === 'string' ? path.resolve(d.path) : '';
    if (!path.isAbsolute(p) || seen.has(p) || !fs.statSync(p, { throwIfNoEntry: false })?.isDirectory()) return [];
    seen.add(p);
    return [{ path: p, mode: d.mode === 'edit' ? 'edit' : 'read' }];
  });
}

ipcMain.handle('setup:save', (_e, form, avatarDataUrl, bgDataUrl) => {
  const clean = (v) => String(v ?? '').trim().slice(0, 40);
  const nextMode = MODES.includes(form.windowMode) ? form.windowMode : mode();
  // OmniRoute só vale com a régua do provedor já montada (omniroute:ladder); senão fica o Claude.
  const omni = form.provider === 'omniroute' && typeof form.omniroute?.provider === 'string'
    && Object.hasOwn(readJson(OMNI_RANKS) || {}, form.omniroute.provider) ? form.omniroute.provider : null;
  config = {
    cli: 'claude',
    workdir: GLOBAL_DIR,
    allowedTools: [], // extras além das DEFAULT_TOOLS
    ...config,
    userName: clean(form.userName) || 'você',
    assistantName: clean(form.assistantName) || 'Agent Staff',
    openAtLogin: !!form.openAtLogin,
    showProgress: !!form.showProgress,
    dirs: cleanDirs(form.dirs),
    hue: Number.isInteger(form.hue) && form.hue >= 0 && form.hue < 360 ? form.hue : 260, // tom do tema (--h)
    theme: cleanTheme(form.theme),
    provider: omni ? 'omniroute' : 'claude',
    omniroute: omni ? { provider: omni } : config?.omniroute, // voltar para o Claude lembra o último provedor
    // voice.key: ausente = mantém a atual; '' = esquece; texto = chave nova
    voice: {
      on: form.voice?.on !== false,
      key: typeof form.voice?.key === 'string' ? (form.voice.key && voice.cleanKey(form.voice.key)) || undefined : config?.voice?.key,
      pttKey: config?.voice?.pttKey, // muda só pelo voice:ptt-key
    },
  };
  saveConfig();
  omniUsage = null;
  refreshOmni();
  if (typeof avatarDataUrl === 'string' && avatarDataUrl.startsWith('data:image/png;base64,')) {
    fs.writeFileSync(AVATAR, Buffer.from(avatarDataUrl.split(',')[1], 'base64'));
  }
  // bgDataUrl: ausente = mantém; null = tira; imagem (até 8 MB) = troca
  if (bgDataUrl === null) fs.rmSync(BG, { force: true });
  else if (typeof bgDataUrl === 'string' && /^data:image\/(png|jpe?g|gif|webp);base64,/.test(bgDataUrl.slice(0, 40)) && bgDataUrl.length < 11e6) fs.writeFileSync(BG, bgDataUrl);
  app.setLoginItemSettings({ openAtLogin: config.openAtLogin });
  ensureGlobalDir();
  updateTray();
  resetSession();
  setImmediate(() => setMode(nextMode)); // recria a janela depois de responder
  return state();
});

ipcMain.handle('ui:mode', (_e, m) => setImmediate(() => setMode(m)));

ipcMain.handle('dirs:pick', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openDirectory'], buttonLabel: 'Escolher pasta' });
  return r.canceled ? null : r.filePaths[0];
});

ipcMain.handle('chat:reset', () => detach());
// Anexos: a janela é a fronteira de confiança; só arquivos reais, com caminho absoluto.
// O Claude abre cada um com a ferramenta de leitura (lê texto, PDF e imagem).
const MAX_FILES = 10;
const cleanFiles = (files) => (Array.isArray(files) ? files : [])
  .filter((f) => typeof f === 'string' && path.isAbsolute(f) && fs.statSync(f, { throwIfNoEntry: false })?.isFile())
  .slice(0, MAX_FILES);

const VOICE_NOTE = '[Modo Voz] Esta mensagem foi falada e a sua resposta vai ser lida em voz alta. Responda como numa conversa falada: '
  + 'frases curtas e naturais, no máximo 3 ou 4, sem listas, tabelas, blocos visuais (:::), ícones, emojis, links ou markdown. '
  + 'Se o assunto pedir detalhes, dê o essencial e ofereça mostrar o resto na tela.';

let stopping = null; // espera da parada pedida (chat:stop)

ipcMain.handle('chat:send', async (_e, text, opts) => {
  if (!config) throw new Error('Termine a configuração primeiro.');
  const files = cleanFiles(opts?.files);
  const spoken = opts?.voice === true;
  // carry: id da conversa cujo resumo vai junto (continuar num chat novo sem reler a antiga inteira)
  let carry = null;
  if (opts?.carry) try { carry = chats.recap(chats.load(CHATS, opts.carry)); } catch { /* apagada: segue sem */ }
  chat ??= chats.create(text, workdir);
  chat.model = chatModel();
  chat.turns.push({ q: String(text), a: '', sources: [], error: null, limit: null, mode: chatMode,
    ...(files.length && { files: files.map((f) => path.basename(f)) }), ...(spoken && { voice: true }) });
  saveChat(chat); // a pergunta fica salva mesmo se o app fechar antes da resposta
  session ??= startSession();
  const notes = [CHAT_MODES[chatMode].note, spoken && VOICE_NOTE, carry,
    files.length && `Arquivos anexados (abra e leia antes de responder):\n${files.map((f) => `- ${f}`).join('\n')}`];
  (await session).send([...notes.filter(Boolean), String(text)].join('\n\n'));
});

// Conversa atual para a janela: tamanho (ctx) e, antes de mandar, se continuar nela vai sair caro (chats.costlyResume).
ipcMain.handle('chat:info', () => chat && {
  id: chat.id,
  title: chat.title,
  ctx: chat.ctx || 0,
  ask: chats.costlyResume(chat, { model: chatModel(), size: chatSize(), omni: table().source === 'omniroute' }),
});

// Tamanho de conversa (chats.SIZES): só vale na partida do processo, então reinicia e retoma a conversa.
ipcMain.handle('chat:size', async (_e, size) => {
  if (!config) throw new Error('Termine a configuração primeiro.');
  if (!Object.hasOwn(chats.SIZES, size)) return chatSize();
  config.chatSize = size;
  saveConfig();
  const live = await session?.catch(() => null);
  if (live) {
    if (chat) chat.sessionId = live.id() || chat.sessionId;
    resetSession();
  }
  return size;
});

// Para a resposta em andamento (botão Parar, Esc ou a pessoa interrompeu a voz). Se o CLI não confirmar em 4 s,
// fecha o processo e a próxima mensagem retoma a mesma conversa (--resume).
ipcMain.handle('chat:stop', async () => {
  const s = session;
  const c = chat;
  const live = await s?.catch(() => null);
  const t = c?.turns.at(-1);
  if (!live || !t || t.end || stopping) return;
  live.interrupt();
  stopping = setTimeout(() => {
    stopping = null;
    if (session !== s || t.end) return;
    c.sessionId = live.id() || c.sessionId;
    resetSession();
    const e = { type: 'done', error: null, stopped: true };
    record(c, e, s);
    win?.webContents.send('chat:event', e);
  }, 4000);
});

// ---------------- voz (src/voice.js) ----------------
// A chave colada nas configurações vale mais; senão, a do conector do ElevenLabs no Claude.
const voiceKey = () => config?.voice?.key || voice.findKey(readJson(CLAUDE_JSON));
const needKey = () => {
  const key = voiceKey();
  if (!key) throw new Error('Para eu te ouvir, preciso da sua conta do ElevenLabs (Configurações › Conversa por voz).');
  return key;
};
// typed: chave colada e ainda não salva (para conferir antes de salvar)
const keyOr = (typed) => (typed ? voice.cleanKey(typed) : needKey());
// Ouvir é sempre grátis: whisper.cpp (offline, mais preciso) quando instalado; se não, ou se falhar, o reconhecimento do Mac.
// Nomes que a pessoa usa ajudam os dois a acertar a grafia.
const vocab = () => [config?.userName, 'Claude', 'Agent Staff', 'Lewix', 'ElevenLabs', 'OmniRoute'].filter(Boolean);
ipcMain.handle('voice:status', () => ({ ready: true, whisper: localVoice.hasWhisper(DATA), whisperModels: localVoice.whisperModels(DATA), piper: localVoice.hasPiper(DATA) }));
// engine: 'auto' (Apple com internet, whisper sem), 'whisper' ou 'mac'. Se o escolhido falhar, tenta o outro.
ipcMain.handle('voice:listen', async (_e, audio, opts = {}) => {
  const model = opts.model === 'small' ? 'small' : 'base';
  const whisper = () => localVoice.transcribe(DATA, audio, vocab(), model);
  const mac = () => sttMac.transcribe(DATA, audio, vocab());
  const hasW = localVoice.hasWhisper(DATA);
  const first = !hasW || opts.engine === 'mac' || (opts.engine !== 'whisper' && net.isOnline()) ? mac : whisper;
  const second = first === mac ? (hasW ? whisper : null) : mac;
  try { return await first(); } catch (e) {
    if (!second) throw e;
    console.warn('reconhecimento falhou, tentando o outro:', e.message);
    return second();
  }
});
ipcMain.handle('voice:warm', (_e, opts = {}) => localVoice.warm(DATA, { model: opts.model === 'small' ? 'small' : 'base', voiceId: typeof opts.voiceId === 'string' ? opts.voiceId : undefined }));
// Tecla de "apertar para falar" que funciona com o app em segundo plano. '' desliga.
ipcMain.handle('voice:ptt-key', (_e, accel) => {
  const key = String(accel ?? '').slice(0, 60);
  const ok = registerPtt(key);
  if (!ok) { registerPtt(config?.voice?.pttKey || ''); throw new Error('Esse atalho não está livre (o Mac ou outro app já usa). Tente outra combinação.'); }
  config = { ...config, voice: { ...config?.voice, pttKey: key } };
  saveConfig();
  return key;
});
ipcMain.handle('voice:piper-voices', () => (localVoice.hasPiper(DATA) ? localVoice.piperVoices(DATA) : []));
ipcMain.handle('voice:piper-speak', (_e, id, text) => localVoice.speak(DATA, id, text));
// A Apple não deixa app ligar o Ditado: abrimos a tela certa e a pessoa liga.
ipcMain.handle('voice:dictation', () => shell.openExternal('x-apple.systempreferences:com.apple.preference.keyboard?Dictation'));
ipcMain.handle('voice:voices', (_e, typed) => voice.voices(keyOr(typed)));
ipcMain.handle('voice:usage', (_e, typed) => voice.usage(keyOr(typed)));
ipcMain.handle('voice:speak', (_e, id, text) => voice.speak(needKey(), id, text));
ipcMain.handle('chat:mode', async (_e, m) => {
  if (!Object.hasOwn(CHAT_MODES, m) || m === chatMode) return chatMode;
  const restart = !!CHAT_MODES[m].sandbox !== !!CHAT_MODES[chatMode].sandbox;
  chatMode = m;
  const live = await session?.catch(() => null);
  if (live && restart) {
    // sandbox só liga na partida: reinicia o processo e retoma a mesma conversa na próxima mensagem
    if (chat) chat.sessionId = live.id() || chat.sessionId;
    resetSession();
  } else live?.setMode(CHAT_MODES[m].permission); // troca na hora, sem reiniciar
  return chatMode;
});

// Nível de esforço (modelo + effort): só vale na partida do processo, então reinicia e retoma a conversa.
ipcMain.handle('brain:set', async (_e, b) => {
  if (!config) throw new Error('Termine a configuração primeiro.');
  config.brain = brain.clean(b, table());
  saveConfig();
  const live = await session?.catch(() => null);
  if (live) {
    if (chat) chat.sessionId = live.id() || chat.sessionId;
    resetSession();
  }
  return config.brain;
});

// ---------------- cérebro pelo OmniRoute ----------------

// Provedores conectados no OmniRoute, com a cota de cada um (tela de configuração).
ipcMain.handle('omniroute:overview', () => omniroute.overview());

// Monta a régua de um provedor: um modelo com cota ordena os modelos por potência (uma vez por lista
// de modelos; force refaz). Se nenhum responder, a ordem sai do nome dos modelos.
ipcMain.handle('omniroute:ladder', async (_e, id, force) => {
  const all = await omniroute.overview();
  const p = all.find((x) => x.id === id);
  if (!p) throw new Error('Esse provedor não está mais conectado no OmniRoute.');
  if (!p.models.length) throw new Error('Esse provedor não tem modelos para conversar.');
  const ranks = readJson(OMNI_RANKS) || {};
  const key = p.models.map((m) => m.id).sort().join('|');
  if (force || ranks[id]?.key !== key) {
    const { order, by } = await omniroute.rank(p.models, omniroute.judge(all, id));
    const names = Object.fromEntries(all.flatMap((x) => x.models).map((m) => [m.id, m.name]));
    ranks[id] = { key, name: p.name, by: by && names[by], order: order.map((m) => ({ id: m, name: names[m] })) };
    fs.mkdirSync(DATA, { recursive: true });
    fs.writeFileSync(OMNI_RANKS, JSON.stringify(ranks, null, 2));
  }
  return { ...brain.ladder(ranks[id].order), by: ranks[id].by };
});

// Lembretes: arquivo ilegível nunca é sobrescrito (o erro sobe para a janela).
const loadRuns = () => { try { return runs.load(SCHEDULES); } catch { return []; } };
const todosState = () => ({ ...todos.load(TODOS), today: todos.localDay(), runs: loadRuns(), works: pulls.works() });
function mutateTodos(fn) {
  const data = todos.load(TODOS);
  fn(data);
  todos.save(TODOS, data);
  return todosState();
}
ipcMain.handle('todos:get', () => todosState());
ipcMain.handle('todos:upsert', (_e, t) => mutateTodos((d) => todos.upsertTodo(d, t)));
ipcMain.handle('todos:remove', (_e, id) => mutateTodos((d) => todos.removeTodo(d, id)));
ipcMain.handle('sprints:upsert', (_e, s) => mutateTodos((d) => todos.upsertSprint(d, s)));
ipcMain.handle('sprints:remove', (_e, id) => mutateTodos((d) => todos.removeSprint(d, id)));

// ---------------- tarefas ligadas a issues do GitHub ----------------

const exec = async (cmd, args, extra, input) => {
  const job = run(cmd, args, { env: { ...(await loginEnv()), ...extra }, timeout: 30000, maxBuffer: 20 * 1024 * 1024 });
  if (input != null) job.child.stdin.end(input);
  return job;
};
const ghAccounts = makeAccounts({ exec });
// shortcut: o git (push/fetch) usa a chave SSH do apelido do projeto ou a senha salva no Mac, não a conta escolhida aqui.
const githubIo = {
  git: (args) => exec('git', args).then((r) => r.stdout, (e) => { throw new Error(`Não consegui mexer no projeto: ${String(e.stderr || e.message).trim().slice(0, 200)}`); }),
  gh: async (args) => {
    const token = await ghAccounts.tokenFor(repoArg(args)).catch(() => null); // conta dona do repositório
    return exec('gh', args, token && { GH_TOKEN: token }).then((r) => r.stdout, (e) => {
      if (e.code === 'ENOENT') throw new Error('O GitHub ainda não está conectado. Abra Projetos › GitHub.');
      throw new Error(ghError(String(e.stderr || e.message)));
    });
  },
  confirm: async ({ action, message, detail }) => (await dialog.showMessageBox(win, {
    type: 'question', buttons: ['Cancelar', action], defaultId: 0, cancelId: 0, message, detail,
  })).response === 1,
};
const github = makeGithub({ file: TODOS, ...githubIo });
ipcMain.handle('github:create', (_e, id, dir) => github.create(id, projectDir(dir)));
ipcMain.handle('github:mirror', (_e, id) => github.mirror(id));
ipcMain.handle('github:sync', async () => {
  const pulled = await github.pull();
  const reviewed = await pulls.pull();
  const imported = await github.importOpen(knownProjects);
  return { ...imported, changed: pulled.changed + reviewed.changed, failed: pulled.failed + reviewed.failed + imported.failed };
});

// Revisão de pull request: uma resposta sem ferramentas, conectores nem personalizações (o texto é de terceiros).
async function askPlain(prompt) {
  const t = table();
  const omni = t.source === 'omniroute';
  if (omni) await startOmni();
  const env = { ...(await loginEnv()), ...(omni && omniroute.env(t.levels[0].model)) };
  if (omni) delete env.ANTHROPIC_API_KEY;
  const { model } = brain.pick(config.brain, t);
  const job = run('claude', ['-p', '--safe-mode', '--tools', '', '--strict-mcp-config', '--no-session-persistence', ...(model ? ['--model', model] : [])],
    { env, cwd: DATA, timeout: 5 * 60 * 1000, maxBuffer: 5 * 1024 * 1024 });
  job.child.stdin.end(prompt);
  return (await job.catch(() => { throw new Error('Não consegui falar com a IA agora. Confira o limite de uso e tente de novo.'); })).stdout;
}
const pulls = makePulls({
  file: TODOS,
  copies: path.join(GLOBAL_DIR, 'copias'), // dentro da pasta global: o modo Implementar pode escrever ali
  works: path.join(DATA, 'github-works.json'),
  seen: path.join(DATA, 'github-seen.json'),
  flows: path.join(DATA, 'github-flows.json'),
  lines: path.join(DATA, 'github-lines.json'),
  autosave: path.join(DATA, 'github-autosave.json'),
  ...githubIo,
  ai: askPlain,
});
const allProjects = () => findProjects([...(config?.dirs || []).map((d) => d.path), ...(workdir !== GLOBAL_DIR ? [workdir] : [])]);

ipcMain.handle('github:status', () => setup.ghStatus());
ipcMain.handle('github:install', () => once('gh-install', async () => { if (!(await setup.ghStatus()).installed) await setup.installGh(); }));
// Conectar mais uma conta: depois a principal volta a ser a de antes.
ipcMain.handle('github:login', () => once('gh-login', async () => {
  const prev = await ghAccounts.active();
  await setup.loginGh((code) => {
    win?.webContents.send('github:code', code);
    shell.openExternal('https://github.com/login/device');
  });
  await ghAccounts.restore(prev);
}));
ipcMain.handle('github:accounts', () => ghAccounts.overview(allProjects()));
ipcMain.handle('github:reuse', (_e, login) => once('gh-login', () => ghAccounts.reuse(String(login))));
ipcMain.handle('github:work', async (_e, id, dir) => {
  if (running?.todo === id) throw new Error('Ainda estou fazendo essa tarefa.');
  const w = await pulls.start(id, projectDir(dir));
  if (!w) return;
  mutateTodos((d) => { const t = d.todos.find((x) => x.id === id); if (t) todos.upsertTodo(d, { ...t, status: 'doing' }); });
  mutateRuns((l) => runs.schedule(l, { todo: id, at: new Date().toISOString(), dir: w.dir, pr: true }));
  setTimeout(runDueTasks, 500);
});
ipcMain.handle('github:deliver', (_e, id) => {
  if (running?.todo === id) throw new Error('Ainda estou fazendo essa tarefa.');
  return pulls.deliver(id);
});
ipcMain.handle('github:prs', () => pulls.list(allProjects()));
ipcMain.handle('github:review', (_e, key) => pulls.review(String(key)));
ipcMain.handle('github:approve', (_e, key) => pulls.approve(String(key)));
ipcMain.handle('github:merge', (_e, key) => pulls.merge(String(key)));
ipcMain.handle('github:stats', (_e, from, to) => pulls.stats(allProjects(), from, to));
ipcMain.handle('github:project', (_e, dir) => pulls.project(projectDir(dir)));
// O que falta salvar e enviar: de um projeto ou de todos os da lista (só leitura, sem internet).
ipcMain.handle('projects:pending', async (_e, dir) => (dir ? pulls.pending(projectDir(dir))
  : Object.fromEntries(await Promise.all(knownProjects.map(async (p) => [p.path, await pulls.pending(p.path)])))));
ipcMain.handle('github:flow', (_e, dir, flow) => pulls.setFlow(projectDir(dir), flow));
ipcMain.handle('github:release', (_e, dir) => pulls.release(projectDir(dir)));
ipcMain.handle('github:publish', (_e, dir, o) => pulls.publish(projectDir(dir), { owner: o?.owner, name: o?.name, isPrivate: o?.isPrivate !== false }));
ipcMain.handle('github:line', (_e, id, dir) => pulls.newLine(String(id), projectDir(dir)));
ipcMain.handle('github:save', (_e, id, dir) => pulls.saveChanges(String(id), projectDir(dir)));
ipcMain.handle('github:auto', (_e, dir, on) => pulls.setAutosave(projectDir(dir), !!on));
ipcMain.handle('github:switch', (_e, dir, login) => ghAccounts.switchProject(projectDir(dir), String(login)));
// Salvar e enviar mexem no git do projeto: só nas pastas "pode organizar" (ou na pasta aberta com `agent-staff <pasta>`).
const canEdit = (p) => (config?.dirs || []).some((d) => d.mode === 'edit' && (p === d.path || p.startsWith(d.path + path.sep)));
const editableDir = (dir) => {
  if (projectDir(dir) !== workdir && !canEdit(dir)) throw new Error('Esse projeto está numa pasta "só olhar". Dá para mudar em Configurações › Pastas.');
  return dir;
};
ipcMain.handle('github:commit', (_e, dir, message) => pulls.commit(editableDir(dir), String(message ?? '')));
ipcMain.handle('github:push', (_e, dir) => pulls.push(editableDir(dir)));
// Gerar a versão do app na Expo e enviar ao TestFlight: confirma, roda em segundo plano e avisa por notificação.
const expo = makeExpo({ run, env: loginEnv, confirm: githubIo.confirm, notify });
ipcMain.handle('expo:build', (_e, dir) => expo.build(editableDir(dir)));
ipcMain.handle('expo:has', (_e, dir) => expo.appDir(projectDir(dir)));
// Comandos do projeto (package.json): ver vale em qualquer pasta; rodar e parar, só nas "pode organizar".
const scripts = makeScripts({ env: loginEnv, onChange: (dir) => win?.webContents.send('scripts:changed', dir) });
ipcMain.handle('scripts:list', (_e, dir) => scripts.state(projectDir(dir)));
ipcMain.handle('scripts:run', (_e, dir, name) => scripts.run(editableDir(dir), String(name)));
ipcMain.handle('scripts:stop', (_e, dir, name) => scripts.stop(editableDir(dir), String(name)));
// Só lê o projeto e pergunta à IA: vale também para pastas "só olhar".
ipcMain.handle('github:suggest', (_e, dir) => pulls.suggest(projectDir(dir)));
ipcMain.handle('github:repos', (_e, owner) => pulls.repos(String(owner), allProjects()));

// Baixa um repositório para uma pasta "pode organizar": a sugerida (ao lado dos projetos da mesma conta)
// ou a primeira liberada. Mostra onde vai ficar e pede confirmação. login: conta dona, para usar a chave dela no git.
ipcMain.handle('github:clone', (_e, repo, folder, login) => once(`clone:${repo}`, async () => {
  const m = String(repo).match(/^([\w.-]+)\/([\w.-]+)$/);
  if (!m || /^\.+$/.test(m[2])) throw new Error('Repositório inválido.');
  const first = (config?.dirs || []).find((d) => d.mode === 'edit')?.path;
  const parent = typeof folder === 'string' && path.isAbsolute(folder) && canEdit(path.resolve(folder)) ? path.resolve(folder) : first;
  if (!parent) throw new Error('Libere uma pasta como "pode organizar" em Configurações para eu baixar projetos nela.');
  const dest = path.join(parent, m[2]);
  if (fs.existsSync(dest)) throw new Error(`Já existe uma pasta ${m[2]} em ${parent.replace(os.homedir(), '~')}.`);
  const ok = await githubIo.confirm({ action: 'Baixar', message: `Baixar ${repo} para o computador?`, detail: `Vai ficar em ${dest.replace(os.homedir(), '~')}.` });
  if (!ok) return null;
  const token = await ghAccounts.tokenFor(repo).catch(() => null);
  // o gh empresta o acesso da conta certa só para este clone; nada de senha fica gravado no projeto
  await run('git', ['-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential', 'clone', '--quiet', `https://github.com/${repo}.git`, dest],
    { env: { ...(await loginEnv()), ...(token && { GH_TOKEN: token }), GIT_TERMINAL_PROMPT: '0' }, timeout: 10 * 60 * 1000, maxBuffer: 20 * 1024 * 1024 })
    .catch((e) => { throw new Error(`Não consegui baixar: ${String(e.stderr || e.message).trim().slice(0, 200)}`); });
  if (login) await ghAccounts.switchProject(dest, String(login)).catch(() => {}); // sem chave com apelido: fica no endereço https
  return dest;
}));

// Chave "salvar cada tarefa no git flow": avisa em uma linha se algo falhar.
async function autoSave() {
  if (!config || !knownProjects.length) return;
  try {
    for (const body of (await pulls.autoSaveDone(knownProjects)) || []) if (Notification.isSupported()) new Notification({ title: 'GitHub', body }).show();
  } catch { /* arquivo ilegível: tenta na próxima */ }
}

// A cada 10 minutos, só leitura: situação das issues e pull requests, e avisos novos.
let checking = false;
async function checkGithub() {
  if (!config || checking) return;
  checking = true;
  try {
    await github.pull();
    await pulls.pull();
    const news = await pulls.notices(allProjects());
    if (Notification.isSupported()) {
      for (const n of news.slice(0, 5)) {
        const note = new Notification({ title: n.title, body: n.body });
        note.on('click', () => { if (n.url.startsWith('https://github.com/')) shell.openExternal(n.url); });
        note.show();
      }
    }
  } catch { /* arquivo ilegível ou sem GitHub: tenta na próxima */ } finally { checking = false; }
}

// ---------------- conversas anteriores ----------------

ipcMain.handle('chats:list', () => chats.list(CHATS));
ipcMain.handle('chats:remove', (_e, id) => {
  if (running?.chat === id) throw new Error('Ainda estou fazendo essa tarefa.');
  stopBackground(id);
  chats.remove(CHATS, id);
  if (chat?.id === id) { resetSession(); chat = null; }
  tabsChanged();
});
// Abas: conversas abertas (não encerradas) dos últimos 7 dias, as que trabalham em segundo plano e a atual.
const TABS = 6;
ipcMain.handle('chats:tabs', () => {
  const since = new Date(Date.now() - 7 * 864e5).toISOString();
  return chats.list(CHATS)
    .filter((c) => background.has(c.id) || c.id === chat?.id || (!c.auto && !c.closed && c.updated >= since))
    .slice(0, TABS)
    .map((c) => ({ id: c.id, title: c.title, current: c.id === chat?.id, working: background.has(c.id) || (c.id === chat?.id && answering(chat)) }));
});
// Encerrar: sai das abas (continua no histórico). Se ainda trabalhava em segundo plano, para.
function closeChat(id) {
  if (running?.chat === id) throw new Error('Ainda estou fazendo essa tarefa.');
  const c = background.get(id)?.chat ?? (chat?.id === id ? chat : chats.load(CHATS, id));
  c.closed = true; // no objeto vivo também: o salvamento do fim da resposta não desfaz
  stopBackground(id);
  if (chat?.id === id) {
    if (session && answering(chat)) { // a atual ainda respondia: termina como "parada a pedido"
      const e = { type: 'done', error: null, stopped: true };
      record(chat, e, session);
      win?.webContents.send('chat:event', e);
    }
    resetSession();
    chat = null;
  }
  saveChat(c);
}
ipcMain.handle('chats:close', (_e, id) => { closeChat(id); tabsChanged(); });
// Limpar: encerra as abertas que estão paradas (nem a atual nem as que ainda trabalham).
ipcMain.handle('chats:close-idle', () => {
  const idle = chats.list(CHATS).filter((c) => !c.closed && !c.auto && c.id !== chat?.id && !background.has(c.id) && running?.chat !== c.id);
  for (const c of idle) closeChat(c.id);
  tabsChanged();
  return idle.length;
});
// A conversa mais recente (até 7 dias) que ficou pela metade, para o cartão "Continuar de onde paramos".
ipcMain.handle('chats:pending', () => {
  const waiting = new Set(loadRuns().filter((r) => r.status === 'scheduled' || r.status === 'running').map((r) => r.chat));
  const since = new Date(Date.now() - 7 * 864e5).toISOString();
  return chats.list(CHATS).find((c) => c.resume && c.updated >= since && !waiting.has(c.id) && !background.has(c.id) && !(session && chat?.id === c.id)) || null;
});
ipcMain.handle('chats:dismiss', (_e, id) => chats.dismiss(CHATS, id));
ipcMain.handle('chat:open', (_e, id) => {
  if (running?.chat === id) throw new Error('Ainda estou fazendo essa tarefa. Te aviso quando terminar.');
  if (chat?.id === id && session) return { chat, workdir, live: answering(chat), mode: chatMode, ask: asking.get(id) }; // já é a atual
  const b = background.get(id);
  const c = b?.chat ?? chats.load(CHATS, id);
  detach();
  chat = c;
  if (c.closed) { delete c.closed; saveChat(c); } // reabrir desfaz o "encerrada"
  if (b) { // ainda respondendo em segundo plano: volta a ser a conversa ao vivo
    background.delete(id);
    session = b.session;
    chatMode = b.mode;
  }
  // volta para a pasta da conversa (o --resume só funciona nela), se ela ainda existir
  if (c.workdir !== workdir && fs.statSync(c.workdir, { throwIfNoEntry: false })?.isDirectory()) workdir = c.workdir;
  tabsChanged();
  return { chat: c, workdir, live: !!b, mode: chatMode, ask: b ? asking.get(id) : null };
});

// ---------------- tarefas que o assistente executa sozinho ----------------

const taskPrompt = (t, pr, every) => [
  `Execute esta tarefa da lista de ${config.userName}: "${t.title}" (id ${t.id}).`,
  t.notes && `Notas da tarefa: ${t.notes}`,
  t.plan && `Siga este plano:\n${t.plan}`,
  t.project && `Projeto: ${t.project}.`,
  pr
    ? 'A pasta atual é uma cópia separada do projeto, para virar um pull request. Mude arquivos SOMENTE nela. Não salve versões nem envie nada (o app faz isso depois), não conclua a tarefa e conte em poucas linhas o que fez.'
    : every
      ? `É uma rotina que se repete ${every === 'day' ? 'todo dia' : 'toda semana'}: NÃO conclua nem mude a tarefa no arquivo de tarefas; só faça e conte em poucas linhas o que fez.`
      : 'Quando terminar, marque a tarefa como concluída no arquivo de tarefas (status "done", doneAt de agora e os tópicos do que fez em "notes") e conte em poucas linhas o que fez.',
].filter(Boolean).join('\n');

// Só roda dentro das pastas que a pessoa liberou (ou da pasta aberta agora); senão, na pasta global.
// Subpasta vale (projeto dentro de uma pasta liberada); as "só olhar" seguem bloqueadas pelo sandbox.
const runDir = (dir) => runs.pickDir(dir, [workdir, ...(config.dirs || []).map((d) => d.path)], GLOBAL_DIR);

function mutateRuns(fn) {
  const list = runs.load(SCHEDULES); // estragado lança erro e nada é sobrescrito
  runs.save(SCHEDULES, fn(list));
  win?.webContents.send('todos:changed');
  return todosState();
}
const setRun = (todo, patch) => mutateRuns((l) => l.map((r) => (r.todo === todo ? { ...r, ...patch } : r)));

ipcMain.handle('runs:schedule', (_e, r) => mutateRuns((l) => runs.schedule(l, r)));
ipcMain.handle('runs:cancel', (_e, todo) => mutateRuns((l) => runs.cancel(l, todo)));
const retryRun = (todo) => { const s = mutateRuns((l) => runs.again(l, todo)); setTimeout(runDueTasks, 500); return s; };
ipcMain.handle('runs:retry', (_e, todo) => retryRun(todo));

// A cada minuto: executa a próxima tarefa cujo horário chegou. Uma por vez, num processo separado
// da conversa aberta (não atrapalha quem está conversando), sempre no modo Implementar com sandbox.
function runDueTasks() {
  if (!config || running) return;
  let next;
  let all;
  try {
    all = todos.load(TODOS).todos;
    for (const r of runs.orphans(runs.load(SCHEDULES), all)) {
      setRun(r.todo, { status: 'failed', note: 'A tarefa anterior foi apagada, então pausei a sequência.' });
      notify('Pausei uma sequência de tarefas', 'A tarefa anterior foi apagada.');
    }
    next = runs.due(runs.load(SCHEDULES), Date.now(), all)[0];
  } catch { return; }
  if (!next) return;
  const task = all.find((t) => t.id === next.todo);
  if (!task || task.status === 'done') { setRun(next.todo, { status: 'failed', note: 'A tarefa foi apagada ou já estava feita.' }); return; }

  const dir = runDir(next.dir);
  if (next.pr && dir !== next.dir) { setRun(next.todo, { status: 'failed', note: 'A cópia de trabalho não existe mais.' }); return; }
  // retomada depois do limite: mesma conversa, sem perder o que já foi feito
  let c;
  if (next.resume) try { c = chats.load(CHATS, next.chat); } catch { /* apagada: começa de novo */ }
  const resumed = !!c;
  c ||= chats.create(`⏰ ${task.title}`, dir, { auto: true });
  const turn = { q: `${resumed ? 'Continuar' : 'Fazer'} a tarefa agendada: ${task.title}`, a: '', sources: [], error: null, limit: null, mode: 'build' };
  c.turns.push(turn);
  c.model = chatModel();
  saveChat(c);
  running = { todo: task.id, chat: c.id };
  setRun(task.id, { status: 'running', chat: c.id });

  let over = false;
  const s = spawnClaude({
    cwd: dir,
    mode: 'build',
    lookOnly: next.pr,
    resume: resumed && c.workdir === dir ? c.sessionId : null,
    onEvent: (e) => {
      if (e.type === 'usage') return saveUsage(e);
      if (e.type === 'ask') return s.then((x) => x.answer(e.id, false), () => {}); // sozinho, sem ninguém para perguntar: recusa como antes
      if (over) return;
      record(c, e, s);
      if (e.type === 'done' || e.type === 'exit' || e.type === 'error') end();
    },
  });
  const timer = setTimeout(() => { turn.error ||= 'Passou de 30 minutos e eu parei.'; end(); }, 30 * 60 * 1000);
  s.then(
    (x) => x.send(`${CHAT_MODES.build.note}\nTarefa agendada: ninguém está acompanhando agora. Não faça perguntas; se faltar uma decisão, faça só o que for seguro e explique no fim.\n\n${resumed ? 'Você parou no meio por limite de uso. Antes, confira o que já foi feito e não repita; faça só o que falta.\n\n' : ''}${taskPrompt(task, next.pr, next.every)}`),
    (err) => { turn.error = err.message; end(); },
  );

  function end() {
    if (over) return;
    over = true;
    clearTimeout(timer);
    s.then((x) => { c.sessionId = x.id(); x.kill(); }, () => {}).finally(() => {
      saveChat(c);
      // fim de verdade: sem erro E tarefa concluída (a cópia para pull request não conclui a tarefa)
      let done = null;
      if (!turn.error && !next.pr && !next.every) {
        try { done = todos.load(TODOS).todos.find((t) => t.id === task.id)?.status === 'done'; } catch { done = false; }
      }
      const again = turn.limit && !turn.limit.tooBig ? runs.retry(next, usage) : null;
      let waiting = false;
      try { waiting = loadRuns().some((r) => r.after === task.id && r.status === 'scheduled'); } catch { /* ilegível */ }
      const out = notices.runEnd({ turn, done, again, waiting, name: config.assistantName, title: task.title });
      try {
        // rotina que deu certo: já fica agendada para a próxima vez
        setRun(task.id, again ? { ...again, note: out.note }
          : next.every && !out.failed ? { status: 'scheduled', at: runs.nextAt(next), note: out.note, resume: false, tries: 0 }
            : { status: out.failed ? 'failed' : 'done', note: out.note, resume: false });
      } catch { /* agendamentos ilegíveis */ }
      running = null;
      notify(out.title, out.body, c.id, out.failed && !again ? () => retryRun(task.id) : null);
      setTimeout(runDueTasks, 2000); // próxima da fila, se houver
    });
  }
}

// onRetry: mostra o botão "Tentar de novo" na notificação (o macOS só mostra no estilo "alerta"; senão, fica o da tarefa).
function notify(title, body, chatId, onRetry) {
  if (!Notification.isSupported()) return;
  const n = new Notification({ title, body, ...(onRetry && { actions: [{ type: 'button', text: 'Tentar de novo' }] }) });
  if (onRetry) n.on('action', () => { try { onRetry(); } catch { /* agendamentos ilegíveis */ } });
  if (chatId) n.on('click', () => { showWindow(); win.webContents.send('chat:show', chatId); });
  n.show();
}

// App fechado no meio de uma execução: não repete sozinho (pode ter feito metade), marca como falha.
function recoverRuns() {
  try {
    if (runs.load(SCHEDULES).some((r) => r.status === 'running')) {
      mutateRuns((l) => l.map((r) => (r.status === 'running' ? { ...r, status: 'failed', note: 'O app foi fechado enquanto eu fazia a tarefa.' } : r)));
    }
  } catch { /* sem agendamentos legíveis: nada a recuperar */ }
}
// Projetos das pastas liberadas (e da pasta aberta agora), para agrupar os lembretes.
let knownProjects = [];
ipcMain.handle('projects:list', () => {
  knownProjects = findProjects([...(config?.dirs || []).map((d) => d.path), ...(workdir !== GLOBAL_DIR ? [workdir] : [])]);
  return knownProjects;
});

// Página do projeto: só projetos da última lista (a janela não escolhe pastas livres).
const projectDir = (dir) => {
  if (!knownProjects.some((p) => p.path === dir)) throw new Error('Não encontrei esse projeto nas suas pastas.');
  return dir;
};
ipcMain.handle('project:map', (_e, dir) => projectMap.mapProject(projectDir(dir)));
ipcMain.handle('map:list', () => maps.roots());
ipcMain.handle('map:get', (_e, dir) => maps.get(projectDir(dir)));
ipcMain.handle('map:build', (_e, dir) => maps.build(projectDir(dir)));
ipcMain.handle('map:remove', (_e, dir) => maps.remove(projectDir(dir)));
ipcMain.handle('project:file', (_e, dir, rel) => projectMap.readMapped(projectDir(dir), String(rel)));
ipcMain.handle('project:reveal', (_e, dir, rel) => {
  const base = projectDir(dir);
  const p = rel ? path.resolve(base, String(rel)) : base;
  if (p !== base && !p.startsWith(base + path.sep)) throw new Error('Caminho inválido.');
  if (rel) shell.showItemInFolder(p); else shell.openPath(p);
});

// Ferramentas (habilidades, regras, agentes e conectores): valem a partir da próxima conversa (a sessão atual não é interrompida).
const KINDS = ['skills', 'rules', 'agents', 'connectors'];
const lib = (k) => { if (!KINDS.includes(k)) throw new Error('Tipo inválido.'); return k === 'connectors' ? connectors : library; };
// Agentes: junto dos seus e dos pacotes vêm os do próprio Claude, e cada um leva a sua ficha (nome, cor, avatar, frase).
ipcMain.handle('lib:list', (_e, kind) => {
  const items = lib(kind).list(kind);
  if (kind !== 'agents') return items;
  return [...items, ...personas.builtinItems()].map((i) => {
    const p = personas.resolve(i.key, config?.personas, i.title);
    const photo = agentPic(p.key);
    return { ...i, persona: { ...p, photo, custom: p.custom || !!photo, colors: personas.COLORS, avatars: personas.AVATARS } };
  });
});
const picFile = (k) => (/^[a-z0-9._-]+$/.test(k) ? path.join(AGENT_PICS, `${k}.png`) : null); // a chave vira nome de arquivo
const agentPic = (k) => { const f = picFile(k); return f && fs.existsSync(f) ? `data:image/png;base64,${fs.readFileSync(f, 'base64')}` : null; };
// Aparência do ajudante: vale para qualquer um, inclusive os de só leitura. Vazio = volta ao original (e tira a foto).
// photo: data URL PNG = nova foto; null = tira a foto; undefined = mantém.
ipcMain.handle('persona:save', (_e, key, data, photo) => {
  const k = personas.keyOf(key);
  if (!k) throw new Error('Ajudante inválido.');
  const mine = personas.clean(data);
  const all = { ...config?.personas };
  if (Object.keys(mine).length) all[k] = mine; else delete all[k];
  config = { ...config, personas: all };
  saveConfig();
  const f = picFile(k);
  if (f && typeof photo === 'string' && photo.startsWith('data:image/png;base64,')) {
    fs.mkdirSync(AGENT_PICS, { recursive: true });
    fs.writeFileSync(f, Buffer.from(photo.split(',')[1], 'base64'));
  } else if (f && (photo === null || !Object.keys(mine).length)) fs.rmSync(f, { force: true });
  return { ...personas.resolve(k, all), photo: agentPic(k) };
});
// Fichas de todos os ajudantes que já têm algo (para a conversa achar foto, rosto e cor pela chave).
ipcMain.handle('personas:all', () => {
  const keys = new Set([...Object.keys(config?.personas || {}), ...(fs.existsSync(AGENT_PICS) ? fs.readdirSync(AGENT_PICS).filter((f) => f.endsWith('.png')).map((f) => f.slice(0, -4)) : [])]);
  return Object.fromEntries([...keys].map((k) => [k, { ...personas.resolve(k, config?.personas), photo: agentPic(k) }]));
});
ipcMain.handle('lib:save', (_e, kind, item) => lib(kind).save(kind, item));
ipcMain.handle('lib:remove', (_e, kind, id) => lib(kind).remove(kind, id));
ipcMain.handle('connectors:login', () => connectors.login());

// ---------------- resumo de produtividade: exportar ----------------

// O HTML vem da janela (report-view.js) e é impresso numa janela escondida, sem JavaScript.
ipcMain.handle('report:pdf', async (_e, html, name) => {
  if (typeof html !== 'string' || html.length > 2_000_000) throw new Error('Resumo inválido.');
  const r = await dialog.showSaveDialog(win, {
    defaultPath: path.join(app.getPath('downloads'), `${String(name || 'Resumo').replace(/[/\\:]/g, '-')}.pdf`),
    filters: [{ name: 'PDF', extensions: ['pdf'] }],
  });
  if (r.canceled || !r.filePath) return null;
  const page = new BrowserWindow({ show: false, webPreferences: { javascript: false, sandbox: true } });
  try {
    await page.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    fs.writeFileSync(r.filePath, await page.webContents.printToPDF({ printBackground: true, pageSize: 'A4' }));
  } finally { page.destroy(); }
  shell.openPath(r.filePath);
  return r.filePath;
});

// E-mail abre o app de e-mail; WhatsApp abre o wa.me (app ou site), com o texto pronto para escolher o contato.
ipcMain.handle('report:share', (_e, via, text) => {
  const body = encodeURIComponent(String(text ?? '').slice(0, 6000));
  if (via === 'email') return shell.openExternal(`mailto:?subject=${encodeURIComponent('Resumo de produtividade')}&body=${body}`);
  if (via === 'whatsapp') return shell.openExternal(`https://wa.me/?text=${body}`);
  throw new Error('Forma de envio inválida.');
});

ipcMain.handle('ui:hide', () => win.hide());

app.on('second-instance', (_e, argv) => {
  const dir = dirArg(argv);
  if (dir && dir !== workdir) switchDir(dir);
  else showWindow();
});

app.whenReady().then(() => {
  ensureGlobalDir();
  createTray();
  createWindow();
  fs.watchFile(TODOS, { interval: 2000 }, () => { win?.webContents.send('todos:changed'); autoSave(); });
  globalShortcut.register('Alt+Space', toggleWindow);
  registerPtt(config?.voice?.pttKey || '');
  setTimeout(remind, 4000);
  setInterval(remind, 30 * 60 * 1000);
  setTimeout(checkGithub, 6000);
  setInterval(checkGithub, 10 * 60 * 1000);
  recoverRuns();
  refreshOmni();
  setTimeout(runDueTasks, 8000);
  setInterval(runDueTasks, 60 * 1000);
});

app.on('before-quit', () => { quitting = true; });
app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  localVoice.stopAll();
  scripts.stopAll();
  for (const b of background.values()) b.session.then((x) => x.kill(), () => {});
  resetSession();
});
