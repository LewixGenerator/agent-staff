// "Ficha" de cada ajudante (agente): nome de gente, cor, avatar e frase. Vale para os seus, os dos pacotes e os do próprio Claude.
// As mudanças da pessoa ficam no config do app (nunca nos arquivos do agente: o pacote reescreve esses arquivos ao atualizar).
const COLORS = ['#3b82f6', '#ef4444', '#22c55e', '#8b5cf6', '#f97316', '#eab308', '#64748b', '#14b8a6', '#6366f1', '#0ea5e9', '#d946ef', '#ec4899'];
const AVATARS = ['scale', 'lock', 'check', 'heart', 'rocket', 'map', 'search', 'wrench', 'sparkles', 'globe', 'gear', 'star',
  'lightbulb', 'target', 'flag', 'book', 'chart', 'gem', 'feather', 'users'];

// Ajudantes conhecidos. A chave é o nome do agente sem o prefixo do pacote, em minúsculas.
const KNOWN = {
  'code-reviewer': ['Rafa', 'Revisor de código', 'Não deixo passar nada.', 0, 'scale'],
  'security-auditor': ['Beto', 'Guardião da segurança', 'Desconfio de tudo, por você.', 1, 'lock'],
  'test-engineer': ['Teca', 'Especialista em testes', 'Se não foi testado, não está pronto.', 2, 'check'],
  'accessibility-auditor': ['Aline', 'Acessibilidade', 'Bom para todo mundo, ou não é bom.', 3, 'heart'],
  'web-performance-auditor': ['Vitor', 'Velocidade de sites', 'Cada segundo conta.', 4, 'rocket'],
  plan: ['Lia', 'Planejadora', 'Primeiro o caminho, depois a pressa.', 5, 'map'],
  explore: ['Sherlock', 'Detetive de arquivos', 'Deixa que eu procuro.', 6, 'search'],
  'general-purpose': ['Gael', 'Faz-tudo', 'Pode mandar, eu resolvo.', 7, 'wrench'],
  claude: ['Clara', 'Ajudante padrão', 'Estou aqui para o que vier.', 8, 'sparkles'],
  'web-fetch': ['Nina', 'Leitora da internet', 'Eu leio a página para você.', 9, 'globe'],
  'statusline-setup': ['Téo', 'Ajustador da barrinha', 'Deixo a barrinha do jeito certo.', 10, 'gear'],
};

// Os do próprio Claude não têm arquivo na sua pasta: entram na aba só para ver (e dar cara).
const BUILTIN = {
  plan: 'Desenha o passo a passo de um trabalho antes de começar.',
  explore: 'Procura coisas em muitos arquivos e pastas e volta só com a conclusão.',
  'general-purpose': 'Cuida de pesquisas e tarefas com vários passos.',
  claude: 'O ajudante padrão, para o que não pede um especialista.',
  'web-fetch': 'Lê páginas da internet e conta o que encontrou.',
  'statusline-setup': 'Ajusta a barrinha de status do Claude.',
};

const keyOf = (k) => String(k ?? '').split(':').pop().trim().toLowerCase();
const hash = (s) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);

// Ficha pronta de um ajudante; `title` serve de nome quando ele não é conhecido.
function base(key, title = '') {
  const k = keyOf(key);
  const known = KNOWN[k];
  if (known) return { name: known[0], role: known[1], phrase: known[2], color: COLORS[known[3]], avatar: known[4] };
  const h = hash(k);
  return { name: title || k || 'Ajudante', role: title, phrase: '', color: COLORS[h % COLORS.length], avatar: AVATARS[h % AVATARS.length] };
}

// Limpa o que a pessoa mandou: só valores que a tela oferece.
function clean(p = {}) {
  const out = {};
  const name = String(p.name ?? '').trim().slice(0, 30);
  if (name) out.name = name;
  const phrase = String(p.phrase ?? '').trim().slice(0, 80);
  if (phrase) out.phrase = phrase;
  if (COLORS.includes(p.color)) out.color = p.color;
  if (AVATARS.includes(p.avatar)) out.avatar = p.avatar;
  return out;
}

// Ficha final = a pronta + as mudanças da pessoa.
function resolve(key, overrides, title) {
  const mine = clean(overrides?.[keyOf(key)]);
  return { ...base(key, title), ...mine, custom: Object.keys(mine).length > 0 };
}

const builtinItems = () => Object.entries(BUILTIN).map(([key, description]) => ({
  id: `claude-${key}`, key, title: base(key).role, description, body: '', readOnly: true, source: 'o Claude', model: 'inherit',
}));

module.exports = { COLORS, AVATARS, keyOf, resolve, clean, builtinItems };
