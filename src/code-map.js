// Mapa de código de um projeto (ideia inspirada no Graphify, sem IA e sem instalar nada): quais arquivos existem,
// que funções há em cada um (com a linha) e quem usa quem. O assistente procura no índice e lê só o trecho.
// Só LÊ o projeto. O índice (texto) vai para a pasta do assistente; o cache fica nos dados do app,
// onde o Claude não escreve (é ele que diz quais pastas o app relê).
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const MAX_FILES = 3000;
const MAX_SIZE = 400 * 1024;
const SKIP = new Set(['node_modules', 'dist', 'build', 'out', 'vendor', 'coverage', 'target', 'Pods', 'DerivedData',
  'venv', 'env', '__pycache__', 'bower_components', 'third_party']);
const JS = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.vue', '.svelte'];

// Peças por linguagem: [expressão, tipo]. O último grupo da expressão é o nome.
// shortcut: lê linha a linha com expressões regulares, não a árvore da linguagem; peças escritas de
// formas incomuns ficam de fora (a busca normal continua valendo). Trocar por tree-sitter se isso pesar.
const JS_RULES = [
  [/^\s*(?:export\s+(?:default\s+)?)?(?:async\s+)?function\b\s*\*?\s*([\w$]+)/, 'função'],
  [/^\s*(?:export\s+(?:default\s+)?)?(?:declare\s+)?(?:abstract\s+)?(?:class|interface|enum)\s+([\w$]+)/, 'tipo'],
  [/^\s*(?:export\s+)?type\s+([\w$]+)\s*(?:<[^=]*)?=/, 'tipo'],
  [/^(?:export\s+)?(?:const|let|var)\s+([\w$]+)\s*(?::[^=]+)?=\s*(?:async\s+)?(?:function\b|\(|<|[\w$]+\s*=>)/, 'função'],
  [/^\s+(?:export\s+)?const\s+([\w$]+)\s*=\s*(?:async\s+)?(?:\([^()]*\)|[\w$]+)\s*=>/, 'função'],
  // constantes que valem procurar: exportadas ou em MAIÚSCULAS
  [/^export\s+(?:const|let|var)\s+([\w$]+)/, 'valor'],
  [/^(?:const|let|var)\s+([A-Z][A-Z0-9_]{2,})\s*(?::[^=]+)?=(?!\s*require\()/, 'valor'],
  [/\b(?:app|router|server|fastify)\.(?:get|post|put|patch|delete)\(\s*['"`](\/[^'"`]*)/, 'rota'],
  [/\bipcMain\.(?:handle|on)\(\s*['"`]([^'"`]+)/, 'evento'],
];
const RULES = {
  '.py': [[/^\s*(?:async\s+)?def\s+(\w+)/, 'função'], [/^\s*class\s+(\w+)/, 'tipo']],
  '.go': [[/^func\s+(?:\([^)]*\)\s*)?(\w+)/, 'função'], [/^type\s+(\w+)/, 'tipo']],
  '.rs': [[/^\s*(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?fn\s+(\w+)/, 'função'], [/^\s*(?:pub(?:\([^)]*\))?\s+)?(?:struct|enum|trait)\s+(\w+)/, 'tipo']],
  '.rb': [[/^\s*def\s+([\w.?!]+)/, 'função'], [/^\s*(?:class|module)\s+([\w:]+)/, 'tipo']],
  '.php': [[/\bfunction\s+&?(\w+)\s*\(/, 'função'], [/^\s*(?:final\s+|abstract\s+)?(?:class|interface|trait)\s+(\w+)/, 'tipo']],
  '.swift': [[/\bfunc\s+(\w+)/, 'função'], [/\b(?:class|struct|enum|protocol)\s+([A-Z]\w*)/, 'tipo']],
  '.kt': [[/\bfun\s+(?:<[^>]+>\s*)?(?:[\w.]+\.)?(\w+)/, 'função'], [/\b(?:class|interface|object)\s+([A-Z]\w*)/, 'tipo']],
  '.java': [[/\b(?:class|interface|enum|record)\s+([A-Z]\w*)/, 'tipo'], [/^\s*(?:public|private|protected)\s+[\w<>[\], ]+\s+(\w+)\s*\(/, 'função']],
  '.cs': [[/\b(?:class|interface|enum|record|struct)\s+([A-Z]\w*)/, 'tipo'], [/^\s*(?:public|private|protected|internal)\s+[\w<>[\], ]+\s+(\w+)\s*\(/, 'função']],
  '.dart': [[/^\s*(?:abstract\s+)?(?:class|enum|mixin)\s+(\w+)/, 'tipo'], [/^[\w<>?]+\s+(\w+)\s*\(/, 'função']],
  '.sh': [[/^\s*(?:function\s+)?(\w+)\s*\(\)\s*\{?/, 'função']],
  '.sql': [[/^\s*create\s+(?:or\s+replace\s+)?(?:table|view|function|type)\s+(?:if\s+not\s+exists\s+)?["`]?([\w.]+)/i, 'tabela']],
  '.prisma': [[/^(?:model|enum)\s+(\w+)/, 'tabela']],
  '.css': [], '.scss': [], '.html': [],
};
for (const e of JS) RULES[e] = JS_RULES;

const COMMENT = /^\s*(?:\/\/+|\/\*+|\*+(?!\/)|<!--|"""|--(?!-))\s?/;
const HASH_COMMENT = /^\s*(?:#+(?!!)|""")\s?/;
const commentRe = (ext) => (['.py', '.rb', '.sh'].includes(ext) ? HASH_COMMENT : COMMENT);
const clean = (s) => s.replace(/\*\/|-->|"""/g, '').replace(/\s+/g, ' ').trim();
const cut = (s, n) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

// Primeira frase do comentário no topo do arquivo: é o "para que serve".
function headComment(lines, ext) {
  const re = commentRe(ext);
  const out = [];
  for (const line of lines.slice(0, 20)) {
    if (!out.length && (!line.trim() || /^(#!|\s*['"]use \w+|\s*<!doctype|\s*package\s|\s*<\?php)/i.test(line))) continue;
    if (!re.test(line)) break;
    const text = clean(line.replace(re, ''));
    if (/eslint|@ts-|prettier|copyright|license|coding[:=]/i.test(text)) continue;
    if (text) out.push(text);
    else if (out.length) break;
  }
  const all = out.join(' ');
  return cut(all.match(/^.*?[.!?](?=\s|$)/)?.[0] || all, 160);
}

function parse(text, ext) {
  const lines = text.split('\n');
  if (lines.at(-1) === '') lines.pop();
  const re = commentRe(ext);
  const symbols = [];
  lines.forEach((line, i) => {
    if (line.length > 500 || re.test(line)) return;
    for (const [rule, kind] of RULES[ext]) {
      const name = line.match(rule)?.[1];
      if (!name) continue;
      const above = i && re.test(lines[i - 1]) ? clean(lines[i - 1].replace(re, '')) : '';
      symbols.push({ name, kind, line: i + 1, ...(above && { about: cut(above, 100) }) });
      break;
    }
  });
  let imports = [];
  if (JS.includes(ext)) imports = [...text.matchAll(/(?:\bfrom\s*|\brequire\(\s*|\bimport\(\s*|^\s*import\s+)['"]([^'"\n]+)['"]/gm)].map((m) => m[1]);
  else if (ext === '.py') imports = [...text.matchAll(/^\s*(?:from\s+([.\w]+)\s+import|import\s+([\w.]+))/gm)].map((m) => m[1] || m[2]);
  else if (ext === '.html') imports = [...text.matchAll(/<(?:script|link)\b[^>]*?\b(?:src|href)=["']([^"'#?]+)/gi)].map((m) => (/^[./]|:/.test(m[1]) ? m[1] : `./${m[1]}`));
  return { lines: lines.length, chars: text.length, summary: headComment(lines, ext), symbols, imports: [...new Set(imports)] };
}

// Arquivo importado → arquivo do projeto (ou null, se for de fora).
// shortcut: liga arquivos só em JavaScript/TypeScript, Python e HTML; nas outras linguagens o mapa não tem linhas.
function resolveImport(from, spec, known) {
  const here = path.posix.dirname(from);
  const ext = path.posix.extname(from);
  let bases = [];
  if (ext === '.py') {
    const dots = spec.match(/^\.*/)[0].length;
    const rest = spec.slice(dots).replace(/\./g, '/');
    bases = dots ? [path.posix.join(here, '../'.repeat(dots - 1), rest)] : [rest, path.posix.join(here, rest)];
    bases = bases.flatMap((b) => [`${b}.py`, `${b}/__init__.py`]);
  } else {
    if (spec.startsWith('.')) bases = [path.posix.join(here, spec)];
    else if (/^[@~]\//.test(spec)) { // atalho comum para a raiz do app (ou o src dele)
      for (let d = here; ; d = path.posix.dirname(d)) {
        bases.push(path.posix.join(d, spec.slice(2)), path.posix.join(d, 'src', spec.slice(2)));
        if (d === '.') break;
      }
    }
    bases = bases.flatMap((b) => [b, ...JS.map((e) => b + e), ...JS.map((e) => `${b}/index${e}`), b.replace(/\.js$/, '.ts'), b.replace(/\.js$/, '.tsx')]);
  }
  return bases.find((b) => b !== from && known.has(b)) ?? null;
}

function listFiles(root) {
  const out = [];
  let truncated = false;
  const walk = (rel, depth) => {
    let entries;
    try { entries = fs.readdirSync(path.join(root, rel), { withFileTypes: true }); } catch { return; }
    for (const d of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (d.name.startsWith('.')) continue;
      const r = rel ? `${rel}/${d.name}` : d.name;
      // atalhos (links) não entram: poderiam apontar para fora do projeto
      if (d.isDirectory()) { if (!SKIP.has(d.name) && depth < 12) walk(r, depth + 1); } else if (d.isFile() && Object.hasOwn(RULES, path.extname(d.name).toLowerCase()) && !/\.(min|bundle|d)\.\w+$/.test(d.name)) {
        if (out.length < MAX_FILES) out.push(r); else truncated = true;
      }
    }
  };
  walk('', 0);
  return { files: out, truncated };
}

// prev: mapa anterior; arquivo com a mesma data e o mesmo tamanho não é relido.
function scan(root, prev = null) {
  const old = new Map((prev?.files || []).map((f) => [f.path, f]));
  const { files: names, truncated } = listFiles(root);
  let changed = !prev;
  const files = names.flatMap((rel) => {
    try {
      const st = fs.statSync(path.join(root, rel));
      if (st.size > MAX_SIZE) return [];
      const had = old.get(rel);
      if (had && had.mtime === st.mtimeMs && had.size === st.size) return [had];
      const text = fs.readFileSync(path.join(root, rel), 'utf8');
      if (text.length > 2000 && text.length / text.split('\n').length > 300) return []; // código comprimido
      changed = true;
      return [{ path: rel, mtime: st.mtimeMs, size: st.size, ...parse(text, path.extname(rel).toLowerCase()) }];
    } catch { return []; } // sumiu no meio da leitura ou sem permissão
  });
  if (!changed && files.length === prev.files.length) return prev;
  const index = new Map(files.map((f, i) => [f.path, i]));
  const edges = files.flatMap((f, i) => [...new Set(f.imports.map((s) => resolveImport(f.path, s, index)).filter(Boolean))].map((to) => [i, index.get(to)]));
  return { root, builtAt: new Date().toISOString(), truncated, files, edges };
}

// Índice em texto: uma informação por linha, para o Claude achar com uma busca (Grep).
function indexText(map) {
  const uses = map.files.map(() => []);
  for (const [a, b] of map.edges) uses[a].push(map.files[b].path);
  return [
    `# Mapa de ${path.basename(map.root)} (gerado automaticamente; não edite)`,
    `# Pasta do projeto: ${map.root}`,
    '# Busque aqui por uma palavra. Cada linha é "arquivo:linha tipo nome — para que serve"; depois leia só esse trecho.',
    '',
    ...map.files.flatMap((f, i) => [
      `${f.path}:1 arquivo (${f.lines} linhas)${f.summary ? ` — ${f.summary}` : ''}${uses[i].length ? ` | usa: ${uses[i].join(', ')}` : ''}`,
      ...f.symbols.map((s) => `${f.path}:${s.line} ${s.kind} ${s.name}${s.about ? ` — ${s.about}` : ''}`),
    ]),
    '',
  ].join('\n');
}

// Área de um arquivo = pasta de cima; se uma pasta concentra quase tudo, ela é dividida pelo nível seguinte.
function areas(paths) {
  const at = (p, n) => p.split('/').slice(0, -1).slice(0, n).join('/') || 'início';
  const first = paths.map((p) => at(p, 1));
  const count = {};
  for (const a of first) count[a] = (count[a] || 0) + 1;
  return paths.map((p, i) => (count[first[i]] > paths.length * 0.6 ? at(p, 2) : first[i]));
}

const tokens = (chars) => Math.round(chars / 4); // estimativa usual: 4 letras por token
const SNIPPET = 80; // linhas de um trecho lido depois de achar no índice

// O que a janela recebe para desenhar.
function view(map, indexChars) {
  const area = areas(map.files.map((f) => f.path));
  const files = map.files.map((f, i) => ({
    path: f.path, area: area[i], lines: f.lines, tokens: tokens(f.chars), summary: f.summary,
    count: f.symbols.length, symbols: f.symbols.slice(0, 60).map(({ name, kind, line }) => ({ name, kind, line })),
  }));
  const big = files.reduce((a, b) => (!a || b.tokens > a.tokens ? b : a), null);
  return {
    builtAt: map.builtAt, truncated: map.truncated, files, edges: map.edges,
    totals: {
      files: files.length,
      pieces: files.reduce((s, f) => s + f.count, 0),
      links: map.edges.length,
      lines: files.reduce((s, f) => s + f.lines, 0),
      all: files.reduce((s, f) => s + f.tokens, 0),
      index: tokens(indexChars),
      biggest: big && { path: big.path, tokens: big.tokens, snippet: Math.round(big.tokens * Math.min(1, SNIPPET / big.lines)) },
    },
  };
}

function writeAtomic(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.tmp`, text);
  fs.renameSync(`${file}.tmp`, file);
}

// cacheDir: dados do app (o Claude não escreve). outDir: pasta do assistente, de onde o Claude lê os índices.
function makeMaps({ cacheDir, outDir }) {
  const id = (root) => `${path.basename(root).replace(/[^\w-]+/g, '-')}-${crypto.createHash('sha1').update(root).digest('hex').slice(0, 6)}`;
  const cacheFile = (root) => path.join(cacheDir, `${id(root)}.json`);
  const indexFile = (root) => path.join(outDir, `${id(root)}.txt`);
  const load = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } }; // é só cache: estragado, refaz
  const all = () => {
    let names = [];
    try { names = fs.readdirSync(cacheDir).filter((f) => f.endsWith('.json')); } catch { /* nenhum mapa ainda */ }
    return names.map((f) => load(path.join(cacheDir, f))).filter((m) => m?.root && Array.isArray(m.files));
  };

  function build(root, prev = load(cacheFile(root))) {
    if (!fs.statSync(root, { throwIfNoEntry: false })?.isDirectory()) throw new Error('Não encontrei a pasta desse projeto.');
    const map = scan(root, prev);
    if (map !== prev) writeAtomic(cacheFile(root), JSON.stringify(map));
    const text = indexText(map);
    if (map !== prev || !fs.existsSync(indexFile(root))) writeAtomic(indexFile(root), text);
    return view(map, text.length);
  }

  // Atualiza os mapas dentro das pastas liberadas e devolve a instrução para o Claude ('' se não há nenhum).
  // shortcut: atualiza quando uma conversa começa; no meio dela as linhas podem mudar (a instrução avisa).
  function note(allowed) {
    const inside = (p) => allowed.some((a) => p === a || p.startsWith(a + path.sep));
    const ready = all().filter((m) => inside(m.root)).flatMap((m) => {
      try { build(m.root, m); return [`- ${m.root} → ${indexFile(m.root)}`]; } catch { return []; }
    });
    if (!ready.length) return '';
    return ['', '', 'MAPAS DE PROJETOS (para gastar menos). Estes projetos têm um índice com arquivos, funções e a linha de cada uma:',
      ...ready,
      'Para achar algo num deles, comece por UMA busca (Grep, output_mode "content") no índice, juntando as palavras prováveis em português e inglês (ex.: "login|entrar|auth"); nunca leia o índice inteiro.',
      'Em seguida leia de uma vez só os trechos indicados (Read com offset e limit, perto de 60 linhas cada) e responda: não repita a busca no código quando o índice já apontou o lugar.',
      'Se não achar no índice ou a linha tiver mudado, procure normalmente no projeto.'].join('\n');
  }

  return {
    roots: () => all().map((m) => m.root),
    get: (root) => (load(cacheFile(root)) ? build(root) : null),
    build: (root) => build(root),
    note,
    remove: (root) => { for (const f of [cacheFile(root), indexFile(root)]) fs.rmSync(f, { force: true }); },
    indexFile,
  };
}

module.exports = { makeMaps, scan, parse, resolveImport, indexText, areas, view };
