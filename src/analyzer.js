'use strict';
/**
 * FlowScope multi-language static analyzer.
 *
 * Walks a project tree, extracts import/dependency statements per language,
 * resolves them to files inside the project, and produces a component graph:
 *   { nodes: [...], edges: [...], modules: { nodes, edges }, meta: {...} }
 *
 * Zero dependencies — regex-based extraction tuned for dependency mapping,
 * not full parsing.
 */

const fs = require('fs');
const path = require('path');
const { analyzeInfrastructure, detectTech, isInfraCandidate, INFRA_DOT_DIRS, INFRA_DOT_FILES } = require('./infra');

const IGNORED_DIRS = new Set([
  'node_modules', '.git', '.hg', '.svn', '.idea', '.vscode', '__pycache__',
  'venv', '.venv', 'env', '.tox', 'dist', 'build', 'out', 'target', 'bin',
  'obj', '.gradle', '.mvn', 'vendor', 'coverage', '.next', '.nuxt',
  '.pytest_cache', '.mypy_cache', 'site-packages', 'Pods', 'DerivedData',
]);

const LANGS = {
  '.js': 'javascript', '.mjs': 'javascript', '.cjs': 'javascript',
  '.jsx': 'javascript', '.ts': 'typescript', '.tsx': 'typescript',
  '.py': 'python', '.java': 'java', '.cs': 'csharp', '.go': 'go',
  '.kt': 'kotlin', '.kts': 'kotlin', '.rs': 'rust', '.rb': 'ruby',
  '.php': 'php', '.c': 'c', '.h': 'c', '.cpp': 'cpp', '.cc': 'cpp',
  '.hpp': 'cpp', '.swift': 'swift', '.scala': 'scala', '.vue': 'vue',
  // Broader recognition (nodes are graphed; import resolution is best-effort).
  '.dart': 'dart', '.ex': 'elixir', '.exs': 'elixir', '.clj': 'clojure',
  '.cljs': 'clojure', '.lua': 'lua', '.sh': 'shell', '.bash': 'shell',
  '.sql': 'sql', '.pl': 'perl', '.pm': 'perl', '.hs': 'haskell',
  '.groovy': 'groovy', '.r': 'r', '.R': 'r',
};

const MAX_FILE_BYTES = 1.5 * 1024 * 1024;

// ---------------------------------------------------------------------------
// File walking
// ---------------------------------------------------------------------------

function walk(root) {
  const code = [];
  const infra = [];
  const stack = [root];
  while (stack.length) {
    const dir = stack.pop();
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); }
    catch { continue; }
    for (const e of entries) {
      const isDot = e.name.startsWith('.') && e.name !== '.';
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        // Skip dot-dirs except a small allowlist that holds CI/infra configs.
        if (isDot) { if (INFRA_DOT_DIRS.has(e.name)) stack.push(full); continue; }
        if (!IGNORED_DIRS.has(e.name)) stack.push(full);
      } else if (e.isFile()) {
        if (isDot && !INFRA_DOT_FILES.has(e.name.toLowerCase())) continue;
        const ext = path.extname(e.name).toLowerCase();
        const isCode = !!LANGS[ext];
        const isInfra = !isCode && isInfraCandidate(e.name);
        if (!isCode && !isInfra) continue;
        try {
          if (fs.statSync(full).size > MAX_FILE_BYTES) continue;
        } catch { continue; }
        (isCode ? code : infra).push(full);
      }
    }
  }
  return { code: code.sort(), infra: infra.sort() };
}

// ---------------------------------------------------------------------------
// Per-language import extraction. Each extractor returns
// { internalCandidates: [...], externals: [...] } where candidates are
// language-specific references resolved to files in a later pass.
// ---------------------------------------------------------------------------

function stripComments(src, lang) {
  // Good-enough comment stripping so commented-out imports don't count.
  if (lang === 'python' || lang === 'ruby') {
    return src.replace(/^[ \t]*#.*$/gm, '');
  }
  return src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^[ \t]*\/\/.*$/gm, '');
}

function extractJs(src) {
  const refs = [];
  const re = /(?:import\s[\s\S]*?from\s*|import\s*\(\s*|export\s[\s\S]*?from\s*|require\s*\(\s*|import\s+)['"]([^'"]+)['"]/g;
  let m;
  while ((m = re.exec(src))) refs.push(m[1]);
  return refs;
}

function extractPython(src) {
  const refs = [];
  let m;
  const reFrom = /^[ \t]*from[ \t]+([.\w]+)[ \t]+import[ \t]+/gm;
  while ((m = reFrom.exec(src))) refs.push(m[1]);
  const reImp = /^[ \t]*import[ \t]+([\w.]+(?:[ \t]*,[ \t]*[\w.]+)*)/gm;
  while ((m = reImp.exec(src))) {
    for (const part of m[1].split(',')) refs.push(part.trim());
  }
  return refs;
}

function extractJavaLike(src) {
  // Java / Kotlin / Scala: package + import fqcn (possibly wildcard).
  const pkg = (src.match(/^\s*package\s+([\w.]+)/m) || [])[1] || '';
  const refs = [];
  const re = /^\s*import\s+(?:static\s+)?([\w.]+(?:\.\*)?)/gm;
  let m;
  while ((m = re.exec(src))) refs.push(m[1]);
  return { pkg, refs };
}

function extractCSharp(src) {
  const ns = (src.match(/^\s*namespace\s+([\w.]+)/m) || [])[1] || '';
  const refs = [];
  const re = /^\s*(?:global\s+)?using\s+(?:static\s+)?(?:\w+\s*=\s*)?([\w.]+)\s*;/gm;
  let m;
  while ((m = re.exec(src))) refs.push(m[1]);
  return { ns, refs };
}

function extractGo(src) {
  const pkg = (src.match(/^\s*package\s+(\w+)/m) || [])[1] || '';
  const refs = [];
  let m;
  const reBlock = /import\s*\(([\s\S]*?)\)/g;
  while ((m = reBlock.exec(src))) {
    const rePath = /"([^"]+)"/g;
    let p;
    while ((p = rePath.exec(m[1]))) refs.push(p[1]);
  }
  const reSingle = /^\s*import\s+(?:\w+\s+)?"([^"]+)"/gm;
  while ((m = reSingle.exec(src))) refs.push(m[1]);
  return { pkg, refs };
}

function extractRust(src) {
  const refs = [];
  let m;
  const reUse = /^\s*(?:pub\s+)?use\s+(?:crate|self|super)::([\w:]+)/gm;
  while ((m = reUse.exec(src))) refs.push(m[1].split('::')[0]);
  const reMod = /^\s*(?:pub\s+)?mod\s+(\w+)\s*;/gm;
  while ((m = reMod.exec(src))) refs.push(m[1]);
  return refs;
}

function extractRuby(src) {
  const refs = { rel: [], ext: [] };
  let m;
  const reRel = /^\s*require_relative\s+['"]([^'"]+)['"]/gm;
  while ((m = reRel.exec(src))) refs.rel.push(m[1]);
  const reReq = /^\s*require\s+['"]([^'"]+)['"]/gm;
  while ((m = reReq.exec(src))) refs.ext.push(m[1]);
  return refs;
}

function extractPhp(src) {
  const ns = (src.match(/^\s*namespace\s+([\w\\]+)/m) || [])[1] || '';
  const refs = { uses: [], files: [] };
  let m;
  const reUse = /^\s*use\s+([\w\\]+)/gm;
  while ((m = reUse.exec(src))) refs.uses.push(m[1]);
  const reInc = /(?:include|require)(?:_once)?\s*\(?\s*(?:__DIR__\s*\.\s*)?['"]\/?([^'"]+)['"]/g;
  while ((m = reInc.exec(src))) refs.files.push(m[1]);
  return { ns, refs };
}

function extractC(src) {
  const refs = [];
  const re = /^\s*#\s*include\s+"([^"]+)"/gm;
  let m;
  while ((m = re.exec(src))) refs.push(m[1]);
  return refs;
}

// ---------------------------------------------------------------------------
// Component classification
// ---------------------------------------------------------------------------

const TYPE_RULES = [
  { type: 'entrypoint', name: /^(main|index|app|program|application|server|cmd)\.[^.]+$/i,
    content: /(func\s+main\s*\(|if\s+__name__\s*==|public\s+static\s+void\s+main|static\s+(?:async\s+)?Task\s+Main|fn\s+main\s*\()/ },
  { type: 'test', name: /(test|spec|_test\.|\.test\.|\.spec\.)/i },
  { type: 'api', name: /(controller|route|router|handler|endpoint|resource|api|rest|gateway)/i,
    content: /(@RestController|@Controller|\[ApiController\]|@app\.(get|post|route)|@(Get|Post|Put|Delete)Mapping|app\.(get|post|put|delete)\s*\(|http\.HandleFunc|router\.(GET|POST|Get|Post|HandleFunc)|mux\.Handle)/ },
  { type: 'data', name: /(model|entity|schema|dto|repository|repo\b|dao|store|storage|warehouse|\bdb\b|database|migration|record|\bdata\b)/i,
    content: /(@Entity\b|CREATE TABLE|DbContext|sql\.(Open|DB)|SELECT\s+.+\s+FROM|sqlalchemy|@dataclass|gorm\.)/i },
  { type: 'config', name: /(config|settings|env\b|setup|options|constants)/i },
  { type: 'service', name: /(service|manager|worker|processor|engine|scheduler|dispatcher|client|provider|consumer|producer|publisher|queue|collector|pipeline)/i },
  { type: 'ui', name: /(component|view|page\b|screen|widget|layout|\bform\b|dashboard)/i },
  { type: 'util', name: /(util|utils|helper|helpers|common|shared|lib|tools|format|validator)/i },
];

function classify(relPath, src, lang) {
  // Match the filename first, then parent directories innermost-out, so
  // "gateway/config/config.go" is config (not api via the "gateway" segment).
  const segments = relPath.split(/[\\/]/);
  const levels = [segments[segments.length - 1], ...segments.slice(0, -1).reverse()];
  for (const seg of levels) {
    for (const rule of TYPE_RULES) {
      if (rule.name && rule.name.test(seg)) return rule.type;
    }
  }
  for (const rule of TYPE_RULES) {
    if (rule.content && rule.content.test(src)) return rule.type;
  }
  if (lang === 'vue' || /\.(jsx|tsx)$/.test(relPath)) return 'ui';
  return 'module';
}

// ---------------------------------------------------------------------------
// Resolution helpers
// ---------------------------------------------------------------------------

const JS_EXTS = ['.js', '.ts', '.jsx', '.tsx', '.mjs', '.cjs', '.vue', '.json'];

function resolveJsRef(fromFile, ref, fileSet) {
  if (!ref.startsWith('.') && !ref.startsWith('/')) return null; // external pkg
  const base = ref.startsWith('/') ? ref.slice(1) : path.join(path.dirname(fromFile), ref);
  const candidates = [base];
  for (const ext of JS_EXTS) candidates.push(base + ext);
  for (const ext of JS_EXTS) candidates.push(path.join(base, 'index' + ext));
  for (const c of candidates) {
    const norm = path.normalize(c);
    if (fileSet.has(norm)) return norm;
  }
  return null;
}

function resolvePythonRef(fromFile, ref, fileSet, rootPrefixes) {
  let baseDirs;
  if (ref.startsWith('.')) {
    const dots = (ref.match(/^\.+/) || ['.'])[0].length;
    let dir = path.dirname(fromFile);
    for (let i = 1; i < dots; i++) dir = path.dirname(dir);
    ref = ref.slice(dots);
    baseDirs = [dir === '.' ? '' : dir];
  } else {
    baseDirs = rootPrefixes;
  }
  const parts = ref ? ref.split('.').filter(Boolean) : [];
  for (const baseDir of baseDirs) {
    // Try progressively shorter prefixes: a.b.c may be module a/b.py, attr c.
    for (let take = parts.length; take >= 0; take--) {
      const rel = path.join(baseDir, ...parts.slice(0, take));
      for (const cand of [rel + '.py', path.join(rel, '__init__.py')]) {
        const norm = path.normalize(cand);
        if (norm !== '__init__.py' && fileSet.has(norm)) return norm;
      }
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Main analysis
// ---------------------------------------------------------------------------

function analyzeProject(root) {
  root = path.resolve(root);
  const walked = walk(root);
  const absFiles = walked.code;
  const relFiles = absFiles.map(f => path.relative(root, f));
  const fileSet = new Set(relFiles);

  // Go module path, if any.
  let goModule = '';
  try {
    const gomod = fs.readFileSync(path.join(root, 'go.mod'), 'utf8');
    goModule = (gomod.match(/^module\s+(\S+)/m) || [])[1] || '';
  } catch { /* no go.mod */ }

  // First pass: read files, extract declarations, build symbol maps.
  const infos = new Map();            // rel -> info
  const javaFqcnToFile = new Map();   // com.x.Foo -> rel
  const javaPkgFiles = new Map();     // com.x -> [rel]
  const csNsFiles = new Map();        // Namespace -> [rel]
  const phpNsFiles = new Map();
  const goPkgDirs = new Map();        // dir -> [rel .go files]
  const pyRoots = new Set(['']);      // python import roots (project root + src-ish dirs)

  for (const rel of relFiles) {
    const dir = path.dirname(rel);
    const top = rel.split(path.sep)[0];
    if (['src', 'lib', 'app', 'source'].includes(top)) pyRoots.add(top);
    if (dir !== '.' && ['src', 'lib', 'app', 'source'].includes(path.basename(dir))) pyRoots.add(dir);
  }

  for (let i = 0; i < absFiles.length; i++) {
    const abs = absFiles[i];
    const rel = relFiles[i];
    const lang = LANGS[path.extname(rel).toLowerCase()];
    let src;
    try { src = fs.readFileSync(abs, 'utf8'); } catch { continue; }
    const clean = stripComments(src, lang);
    const loc = src.split('\n').length;
    const info = { rel, lang, loc, size: Buffer.byteLength(src), raw: clean,
                   deps: new Set(), externals: new Set(), type: classify(rel, clean, lang) };
    infos.set(rel, info);

    if (lang === 'java' || lang === 'kotlin' || lang === 'scala') {
      const { pkg } = extractJavaLike(clean);
      info.pkg = pkg;
      const cls = path.basename(rel).replace(/\.[^.]+$/, '');
      if (pkg) {
        javaFqcnToFile.set(pkg + '.' + cls, rel);
        if (!javaPkgFiles.has(pkg)) javaPkgFiles.set(pkg, []);
        javaPkgFiles.get(pkg).push(rel);
      }
    } else if (lang === 'csharp') {
      const { ns } = extractCSharp(clean);
      info.pkg = ns;
      if (ns) {
        if (!csNsFiles.has(ns)) csNsFiles.set(ns, []);
        csNsFiles.get(ns).push(rel);
      }
    } else if (lang === 'php') {
      const { ns } = extractPhp(clean);
      info.pkg = ns;
      if (ns) {
        if (!phpNsFiles.has(ns)) phpNsFiles.set(ns, []);
        phpNsFiles.get(ns).push(rel);
      }
    } else if (lang === 'go') {
      const dir = path.dirname(rel);
      if (!goPkgDirs.has(dir)) goPkgDirs.set(dir, []);
      goPkgDirs.get(dir).push(rel);
    }
  }

  const pyRootList = [...pyRoots];

  // Second pass: resolve references to edges.
  for (const info of infos.values()) {
    const { rel, lang, raw } = info;
    const addDep = (target) => { if (target && target !== rel) info.deps.add(target); };

    if (lang === 'javascript' || lang === 'typescript' || lang === 'vue') {
      for (const ref of extractJs(raw)) {
        const t = resolveJsRef(rel, ref, fileSet);
        if (t) addDep(t);
        else if (!ref.startsWith('.')) info.externals.add(ref.split('/').slice(0, ref.startsWith('@') ? 2 : 1).join('/'));
      }
    } else if (lang === 'python') {
      for (const ref of extractPython(raw)) {
        const t = resolvePythonRef(rel, ref, fileSet, pyRootList);
        if (t) addDep(t);
        else if (!ref.startsWith('.')) info.externals.add(ref.split('.')[0]);
      }
    } else if (lang === 'java' || lang === 'kotlin' || lang === 'scala') {
      for (const ref of extractJavaLike(raw).refs) {
        if (/^(java|javax|jakarta|kotlin|scala)\./.test(ref)) continue;
        if (ref.endsWith('.*')) {
          const pkg = ref.slice(0, -2);
          const files = javaPkgFiles.get(pkg);
          if (files) files.forEach(addDep);
          else info.externals.add(pkg);
        } else {
          const t = javaFqcnToFile.get(ref);
          if (t) addDep(t);
          else info.externals.add(ref.split('.').slice(0, 3).join('.'));
        }
      }
    } else if (lang === 'csharp') {
      for (const ref of extractCSharp(raw).refs) {
        if (/^(System|Microsoft\.(AspNetCore|Extensions|EntityFrameworkCore))\b/.test(ref) && !csNsFiles.has(ref)) {
          info.externals.add(ref.split('.').slice(0, 2).join('.'));
          continue;
        }
        const files = csNsFiles.get(ref);
        if (files) files.forEach(addDep);
        else info.externals.add(ref.split('.').slice(0, 2).join('.'));
      }
    } else if (lang === 'go') {
      for (const ref of extractGo(raw).refs) {
        let relDir = null;
        if (goModule && ref.startsWith(goModule + '/')) relDir = ref.slice(goModule.length + 1);
        else if (goModule && ref === goModule) relDir = '.';
        else if (goPkgDirs.has(path.normalize(ref))) relDir = ref; // module path unknown
        if (relDir != null) {
          const files = goPkgDirs.get(path.normalize(relDir));
          if (files) files.forEach(addDep);
        } else if (ref.includes('.')) {
          info.externals.add(ref);
        }
        // stdlib (no dot in first segment) ignored
      }
    } else if (lang === 'rust') {
      for (const ref of extractRust(raw)) {
        const dir = path.dirname(rel);
        for (const cand of [path.join(dir, ref + '.rs'), path.join(dir, ref, 'mod.rs'),
                            path.join('src', ref + '.rs'), path.join('src', ref, 'mod.rs')]) {
          const norm = path.normalize(cand);
          if (fileSet.has(norm)) { addDep(norm); break; }
        }
      }
    } else if (lang === 'ruby') {
      const { rel: rels, ext } = extractRuby(raw);
      for (const r of rels) {
        const cand = path.normalize(path.join(path.dirname(rel), r + '.rb'));
        if (fileSet.has(cand)) addDep(cand);
      }
      for (const r of ext) {
        const cand = path.normalize(path.join('lib', r + '.rb'));
        if (fileSet.has(cand)) addDep(cand);
        else info.externals.add(r);
      }
    } else if (lang === 'php') {
      const { refs } = extractPhp(raw);
      for (const u of refs.uses) {
        const ns = u.split('\\').slice(0, -1).join('\\');
        const files = phpNsFiles.get(u) || phpNsFiles.get(ns);
        if (files) files.forEach(addDep);
        else info.externals.add(u.split('\\').slice(0, 2).join('\\'));
      }
      for (const f of refs.files) {
        const cand = path.normalize(path.join(path.dirname(rel), f));
        if (fileSet.has(cand)) addDep(cand);
      }
    } else if (lang === 'c' || lang === 'cpp') {
      for (const ref of extractC(raw)) {
        for (const cand of [path.join(path.dirname(rel), ref), ref,
                            path.join('include', ref), path.join('src', ref)]) {
          const norm = path.normalize(cand);
          if (fileSet.has(norm)) { addDep(norm); break; }
        }
      }
    }
    delete info.raw;
  }

  // Build graph.
  const nodes = [];
  const edges = [];
  const langCounts = {};
  for (const info of infos.values()) {
    langCounts[info.lang] = (langCounts[info.lang] || 0) + 1;
    const externals = [...info.externals].sort();
    nodes.push({
      id: info.rel,
      label: path.basename(info.rel),
      dir: path.dirname(info.rel) === '.' ? '' : path.dirname(info.rel),
      lang: info.lang,
      type: info.type,
      domain: 'code',
      loc: info.loc,
      size: info.size,
      pkg: info.pkg || '',
      externals,
      tech: detectTech(externals),
      out: info.deps.size,
      in: 0,
    });
  }
  const nodeById = new Map(nodes.map(n => [n.id, n]));
  for (const info of infos.values()) {
    for (const dep of info.deps) {
      edges.push({ source: info.rel, target: dep });
      const t = nodeById.get(dep);
      if (t) t.in++;
    }
  }

  // Infrastructure pass: read the collected infra files, turn them into nodes
  // and edges, and wire them to the code they run / connect to.
  const infraFiles = [];
  for (const abs of walked.infra) {
    let src;
    try { src = fs.readFileSync(abs, 'utf8'); } catch { continue; }
    const rel = path.relative(root, abs);
    infraFiles.push({ rel, src, loc: src.split('\n').length, size: Buffer.byteLength(src) });
  }
  const infra = analyzeInfrastructure(infraFiles, nodes, fileSet);
  for (const n of infra.nodes) nodes.push(n);
  for (const e of infra.edges) edges.push(e);
  for (const [lang, count] of Object.entries(infra.langCounts)) {
    langCounts[lang] = (langCounts[lang] || 0) + count;
  }

  return {
    meta: {
      root,
      name: path.basename(root),
      generatedAt: new Date().toISOString(),
      files: nodes.length,
      edges: edges.length,
      infra: infra.nodes.length,
      languages: langCounts,
    },
    nodes,
    edges,
    modules: buildModuleGraph(nodes, edges),
  };
}

/**
 * Aggregate the file graph into a directory/module-level graph for the
 * "Modules" view — essential for large projects.
 */
function buildModuleGraph(nodes, edges) {
  // Code files aggregate by directory; each infra node stays its own module so
  // the "toggle infrastructure" control and per-service inspection keep working
  // in the Modules view.
  const isInfra = (n) => !!n && n.domain === 'infra';
  const moduleOf = (n) => (isInfra(n) ? n.id : (n.dir || '(root)'));
  const mods = new Map();
  for (const n of nodes) {
    const key = moduleOf(n);
    if (!mods.has(key)) {
      if (isInfra(n)) {
        mods.set(key, { id: key, label: n.label, dir: n.dir || '', domain: 'infra',
          type: n.type, lang: n.lang, tech: n.tech || [], meta: n.meta || {}, kind: n.kind,
          files: 0, loc: 0, langs: {}, types: {}, in: 0, out: 0, _infra: true });
      } else {
        mods.set(key, { id: key, label: path.basename(key) || key, dir: path.dirname(key) === '.' ? '' : path.dirname(key),
          domain: 'code', files: 0, loc: 0, langs: {}, types: {}, tech: [], _techSeen: new Set(), in: 0, out: 0 });
      }
    }
    const m = mods.get(key);
    m.files++;
    m.loc += n.loc;
    m.langs[n.lang] = (m.langs[n.lang] || 0) + 1;
    m.types[n.type] = (m.types[n.type] || 0) + 1;
    // Roll the frameworks/datastores detected on member files up to the module,
    // so the Modules view can badge e.g. a "service" module as Spring too.
    if (m._techSeen) {
      for (const t of (n.tech || [])) {
        if (!m._techSeen.has(t.id)) { m._techSeen.add(t.id); m.tech.push(t); }
      }
    }
  }
  const nodeById = new Map(nodes.map(n => [n.id, n]));
  const edgeCount = new Map();
  for (const e of edges) {
    const s = moduleOf(nodeById.get(e.source));
    const t = moduleOf(nodeById.get(e.target));
    if (s === t) continue;
    const key = s + ' ' + t;
    edgeCount.set(key, (edgeCount.get(key) || 0) + 1);
  }
  const modEdges = [];
  for (const [key, count] of edgeCount) {
    const [source, target] = key.split(' ');
    modEdges.push({ source, target, count });
    mods.get(source).out += count;
    mods.get(target).in += count;
  }
  const modNodes = [...mods.values()].map(m => {
    if (m._infra) { const { _infra, ...rest } = m; return rest; }  // keep explicit lang/type
    const { _techSeen, ...rest } = m;
    return { ...rest, lang: Object.entries(m.langs).sort((a, b) => b[1] - a[1])[0][0], type: dominantType(m.types) };
  });
  return { nodes: modNodes, edges: modEdges };
}

function dominantType(types) {
  const priority = ['entrypoint', 'api', 'service', 'data', 'ui', 'config', 'util', 'test', 'module'];
  const entries = Object.entries(types).filter(([t]) => t !== 'module');
  if (!entries.length) return 'module';
  entries.sort((a, b) => (b[1] - a[1]) || (priority.indexOf(a[0]) - priority.indexOf(b[0])));
  return entries[0][0];
}

module.exports = { analyzeProject, LANGS, IGNORED_DIRS };
