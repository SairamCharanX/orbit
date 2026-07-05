'use strict';
/* Orbit dashboard — renders the live component map as an n8n-style
 * workflow canvas: layered auto-layout, animated dashed connectors,
 * pan/zoom/drag, minimap navigator, inspector panel, and live pulses
 * driven by SSE events. */

// ---------------------------------------------------------------------------
// Constants & state
// ---------------------------------------------------------------------------

const NODE_W = 96, NODE_H = 96;
const X_GAP = 250, Y_GAP = 160;

const LANG_COLORS = {
  javascript: '#f2d55c', typescript: '#6cb6ff', python: '#7fd47f',
  java: '#f0955c', csharp: '#b58cf0', go: '#5cd6d6', kotlin: '#e08cc0',
  rust: '#e0a06c', ruby: '#f07070', php: '#9aa5f0', c: '#9aa0a6',
  cpp: '#7f9ff0', swift: '#f0a05c', scala: '#e05c5c', vue: '#5cd69a',
  dart: '#4fc3f7', elixir: '#a98cd6', clojure: '#8ce08c', lua: '#6f8cff',
  shell: '#8fbf6f', sql: '#e0b45c', perl: '#c76fa0', haskell: '#a06cd6',
  groovy: '#7fd4d4', r: '#6c9ded',
  // Infrastructure "languages"
  docker: '#2f9ceb', compose: '#3f6fe0', kubernetes: '#6c8cff',
  helm: '#5c9ded', terraform: '#a06cf0', cicd: '#9aa0a6',
};

const TYPE_COLORS = {
  entrypoint: '#6ee7a0', api: '#6cb6ff', service: '#f2d55c', data: '#b58cf0',
  config: '#9aa0a6', ui: '#f07caa', util: '#5cd6d6', test: '#f0955c', module: '#d0d0d0',
  // Infrastructure node types
  container: '#6cb6ff', datastore: '#b58cf0', cache: '#f0955c', queue: '#e0b050',
  proxy: '#5cd6d6', cloud: '#8a9af0', pipeline: '#7fd47f', infra: '#9aa0a6',
};

// 24x24 icon paths per component type (n8n-style pictograms).
const ICONS = {
  entrypoint: { fill: true, d: 'M13 2 L4.5 13.2 H10.6 L9.2 22 L19.5 9.8 H12.6 Z' },
  api:        { d: 'M12 3 a9 9 0 1 0 0 18 a9 9 0 1 0 0 -18 M3 12 h18 M12 3 c-3.5 4-3.5 14 0 18 M12 3 c3.5 4 3.5 14 0 18' },
  service:    { d: 'M12 8 a4 4 0 1 0 0 8 a4 4 0 1 0 0-8 M12 2.5 v3 M12 18.5 v3 M2.5 12 h3 M18.5 12 h3 M5.3 5.3 l2.1 2.1 M16.6 16.6 l2.1 2.1 M18.7 5.3 l-2.1 2.1 M7.4 16.6 l-2.1 2.1' },
  data:       { d: 'M12 3 c-4.4 0-8 1.3-8 3 v12 c0 1.7 3.6 3 8 3 s8-1.3 8-3 V6 c0-1.7-3.6-3-8-3 M4 6 c0 1.7 3.6 3 8 3 s8-1.3 8-3 M4 12 c0 1.7 3.6 3 8 3 s8-1.3 8-3' },
  config:     { d: 'M4 7 h16 M4 12 h16 M4 17 h16 M9 5 v4 M15 10 v4 M7 15 v4' },
  ui:         { d: 'M3 5.5 h18 v13 h-18 Z M3 9.5 h18 M6 7.5 h0.01 M8.5 7.5 h0.01' },
  util:       { d: 'M20.5 6.5 a5 5 0 0 1-6.6 6.6 L7 20 a2.1 2.1 0 0 1-3-3 l6.9-6.9 a5 5 0 0 1 6.6-6.6 l-3.2 3.2 2 2 Z' },
  test:       { d: 'M9.5 3 h5 M10.5 3 v6 L5 18.5 a1.8 1.8 0 0 0 1.6 2.5 h10.8 a1.8 1.8 0 0 0 1.6-2.5 L13.5 9 V3 M7.5 15 h9' },
  module:     { d: 'M9 7 l-5 5 5 5 M15 7 l5 5-5 5' },
  // Infrastructure pictograms
  container:  { d: 'M12 2 L21 7 V17 L12 22 L3 17 V7 Z M3 7 L12 12 L21 7 M12 12 V22' },
  datastore:  { d: 'M12 3 c-4.4 0-8 1.3-8 3 v12 c0 1.7 3.6 3 8 3 s8-1.3 8-3 V6 c0-1.7-3.6-3-8-3 M4 6 c0 1.7 3.6 3 8 3 s8-1.3 8-3 M4 12 c0 1.7 3.6 3 8 3 s8-1.3 8-3' },
  cache:      { d: 'M12 3 L2 8 L12 13 L22 8 Z M2 12 L12 17 L22 12 M2 16 L12 21 L22 16' },
  queue:      { d: 'M4 7 h9 M4 12 h9 M4 17 h9 M15 12 h4 M17 9 l3 3 l-3 3' },
  proxy:      { d: 'M12 2 L22 12 L12 22 L2 12 Z M8 12 h8 M12 8 v8' },
  cloud:      { d: 'M7.5 18 A4.5 4.5 0 0 1 7 9 A5.5 5.5 0 0 1 17.5 10.4 A3.8 3.8 0 0 1 17 18 Z' },
  pipeline:   { fill: true, d: 'M4 4 L11 12 L4 20 Z M13 4 L20 12 L13 20 Z' },
  infra:      { d: 'M12 3 L20 7.5 V16.5 L12 21 L4 16.5 V7.5 Z M12 9 a3 3 0 1 0 0 6 a3 3 0 1 0 0 -6' },
};

// ---------------------------------------------------------------------------
// Framework / tech badges
// ---------------------------------------------------------------------------
// Each component keeps its type-based primary icon (controller = api globe,
// service = gear, model/repo = database…). On top of that we stamp a small
// corner badge naming the *framework or datastore* the component belongs to —
// Spring, React, Django, PostgreSQL… — so a Spring controller reads as "an API
// component, and it's Spring", the way the reference request describes.
//
// Glyphs are drawn in a 24-unit box and scaled down. `mono` renders 1–2 letters
// instead of a glyph (a tasteful monogram) for techs without a distinct mark.
const TECH_BADGES = {
  // Frameworks
  react:    { color: '#8ecae6', d: 'M12 10.6 a1.4 1.4 0 1 0 0.01 0 M12 12 m-9 0 a9 3.4 0 1 0 18 0 a9 3.4 0 1 0 -18 0 M12 12 m-9 0 a9 3.4 -60 1 0 18 0 a9 3.4 -60 1 0 -18 0 M12 12 m-9 0 a9 3.4 60 1 0 18 0 a9 3.4 60 1 0 -18 0', stroked: true },
  vue:      { color: '#83c9a0', d: 'M3 4 h4 l5 8.5 L17 4 h4 L12 20 Z', },
  angular:  { color: '#d68fb0', d: 'M12 2.5 L21 6 L19.4 18 L12 21.5 L4.6 18 L3 6 Z M12 7 L7.5 16.5 H9.4 L10.3 14.2 H13.7 L14.6 16.5 H16.5 Z M11 12.5 h2 L12 9.8 Z' },
  svelte:   { color: '#e0a07a', mono: 'Sv' },
  nextjs:   { color: '#b8c0cc', mono: 'N' },
  express:  { color: '#a7b58c', mono: 'ex' },
  nestjs:   { color: '#d68fa0', mono: 'Ne' },
  django:   { color: '#7bb08f', d: 'M8 3.5 h3 v14.5 c-1.4 .5-2.7 .7-4 .7 -3 0-4.7-1.6-4.7-4.6 0-2.9 1.8-4.7 4.6-4.7 .6 0 1.1 .1 1.6 .3 Z M8 8.4 a2 2 0 0 0-1-.3 c-1.3 0-2 .8-2 2.2 0 1.4 .7 2.1 2 2.1 .3 0 .6 0 1-.2 Z M13.5 3.5 h3 v3 h-3 Z M13.5 8 h3 v10 h-3 Z', color2: true },
  flask:    { color: '#c9cdd4', d: 'M9.5 3 h5 M10.5 3 v6 L5 18.5 a1.8 1.8 0 0 0 1.6 2.5 h10.8 a1.8 1.8 0 0 0 1.6-2.5 L13.5 9 V3 M7.5 15 h9', stroked: true },
  fastapi:  { color: '#7bc0b0', mono: 'Fa' },
  spring:   { color: '#8fc47a', d: 'M20.5 4.2 a10 10 0 1 0 1.4 9.6 c-2.2 3-6 3.4-9.4 2.7 -3.6-.7-5-2.9-5-2.9 0 0 3.7 2 7.4 1 3-.8 4.6-3.4 4.6-6.6 M17 3 c1 1.6 1.4 3 1.4 3', stroked: true },
  rails:    { color: '#d68a8a', mono: 'Rb' },
  laravel:  { color: '#d68f8f', mono: 'La' },
  symfony:  { color: '#b8c0cc', mono: 'Sy' },
  gin:      { color: '#7bc0c0', mono: 'Gi' },
  echo:     { color: '#7bc0c0', mono: 'Ec' },
  fiber:    { color: '#7bc0c0', mono: 'Fi' },
  aspnet:   { color: '#a99ad6', mono: '.N' },
  graphql:  { color: '#d68fc0', d: 'M12 2.5 L20 7 V17 L12 21.5 L4 17 V7 Z M12 2.5 L4 17 M12 2.5 L20 17 M4 7 L20 17 M20 7 L4 17', stroked: true },
  // ORMs / data layers
  prisma:   { color: '#9aa5c0', mono: 'Pr' },
  sequelize:{ color: '#8eb0c0', mono: 'Sq' },
  typeorm:  { color: '#c08e8e', mono: 'To' },
  sqlalchemy:{ color: '#b08ad6', mono: 'SA' },
  gorm:     { color: '#7bc0c0', mono: 'Go' },
  hibernate:{ color: '#a7b58c', mono: 'Hb' },
  efcore:   { color: '#a99ad6', mono: 'EF' },
  // Datastores / infra techs (also used when a code node "connects" to one)
  postgres: { color: '#8ab0d6', d: 'M12 3 c-4.4 0-8 1.3-8 3 v12 c0 1.7 3.6 3 8 3 s8-1.3 8-3 V6 c0-1.7-3.6-3-8-3 M4 6 c0 1.7 3.6 3 8 3 s8-1.3 8-3 M4 12 c0 1.7 3.6 3 8 3 s8-1.3 8-3', stroked: true },
  mysql:    { color: '#8ab0d6', d: 'M12 3 c-4.4 0-8 1.3-8 3 v12 c0 1.7 3.6 3 8 3 s8-1.3 8-3 V6 c0-1.7-3.6-3-8-3 M4 6 c0 1.7 3.6 3 8 3 s8-1.3 8-3 M4 12 c0 1.7 3.6 3 8 3 s8-1.3 8-3', stroked: true },
  mongodb:  { color: '#8fc47a', d: 'M12 2.5 c3 4 4.5 7 4.5 10 0 4-2.5 7-4.5 9 -2-2-4.5-5-4.5-9 0-3 1.5-6 4.5-10 Z M12 4 v17', stroked: true },
  sqlite:   { color: '#8ab0d6', d: 'M12 3 c-4.4 0-8 1.3-8 3 v12 c0 1.7 3.6 3 8 3 s8-1.3 8-3 V6 c0-1.7-3.6-3-8-3 M4 6 c0 1.7 3.6 3 8 3 s8-1.3 8-3', stroked: true },
  elasticsearch:{ color: '#8ec9a0', mono: 'Es' },
  redis:    { color: '#d69a7a', d: 'M12 3 L2 8 L12 13 L22 8 Z M2 12 L12 17 L22 12 M2 16 L12 21 L22 16', stroked: true },
  memcached:{ color: '#d69a7a', mono: 'Mc' },
  kafka:    { color: '#c9cdd4', d: 'M9 4 a2 2 0 1 0 0.01 0 M9 20 a2 2 0 1 0 0.01 0 M17 12 a2 2 0 1 0 0.01 0 M10.6 5.4 L15.4 10.6 M10.6 18.6 L15.4 13.4', stroked: true },
  rabbitmq: { color: '#d69a7a', mono: 'Rq' },
  nats:     { color: '#8ec9a0', mono: 'Na' },
  sqs:      { color: '#d6b47a', mono: 'SQ' },
};

// Map a node's tech list to a single badge, preferring the most identity-giving
// kind (framework > orm > datastore/cache/queue). Returns { id, name, ...glyph }.
const TECH_KIND_PRIORITY = { framework: 0, orm: 1, database: 2, cache: 3, queue: 4 };
function badgeForNode(n) {
  const techs = n.tech || [];
  if (!techs.length) return null;
  let best = null;
  for (const t of techs) {
    if (!TECH_BADGES[t.id]) continue;
    const rank = TECH_KIND_PRIORITY[t.kind] ?? 9;
    if (!best || rank < best.rank) best = { rank, id: t.id, name: t.name, glyph: TECH_BADGES[t.id] };
  }
  return best;
}

const state = {
  graph: null,          // full payload from /api/graph
  view: 'modules',      // 'modules' | 'files'
  positions: new Map(), // per-view: id -> {x,y} (manual drags preserved)
  selected: null,
  search: '',
  transform: { x: 60, y: 40, k: 1 },
  hotEdges: new Set(),
  graphVersion: 0,
  layoutCache: new Map(),
  loadingFullGraph: false,
  connected: false,
  filter: { lang: null, subtree: null },  // filter-first scoping for large repos
  showInfra: true,                         // toggle infrastructure components on/off
  powerScroll: false,                      // boosted zoom sensitivity
  minimapCollapsed: false,
};

// Minimap internal coordinate space (matches the SVG viewBox).
const MM_W = 220, MM_H = 150, MM_PAD = 8;
let minimapMap = null;  // { minX, minY, scale, offX, offY } set by renderMinimap

// Above this many nodes in the active view, Orbit will not render the
// whole graph — it requires a language/subtree filter first (filter-first
// mode). Chosen so the demo (21 nodes) renders freely while a monorepo does
// not blank the canvas with thousands of animated elements.
const SCOPE_THRESHOLD = 300;
// Even with a filter applied, very broad slices can still produce thousands
// of SVG elements. Ask the user to narrow again before rendering that much.
const RENDER_NODE_LIMIT = 900;
const RENDER_EDGE_LIMIT = 2200;
// Above this many edges, drop the flowing-dash animation and packets so the
// browser stays responsive on dense slices.
const MOTION_EDGE_LIMIT = 500;

const $ = (s) => document.querySelector(s);
const escHtml = (s) => String(s).replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const escAttr = escHtml;
const svgNS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs = {}) => {
  const e = document.createElementNS(svgNS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
};

// ---------------------------------------------------------------------------
// Layout: layered left-to-right (longest-path layering + barycenter ordering)
// ---------------------------------------------------------------------------

function layout(nodes, edges) {
  const ids = nodes.map(n => n.id);
  const idSet = new Set(ids);
  const outAdj = new Map(ids.map(id => [id, []]));
  const inAdj = new Map(ids.map(id => [id, []]));
  for (const e of edges) {
    if (!idSet.has(e.source) || !idSet.has(e.target)) continue;
    outAdj.get(e.source).push(e.target);
    inAdj.get(e.target).push(e.source);
  }

  // Longest path from sources, cycle-safe via DFS coloring.
  const layer = new Map();
  const color = new Map(); // 0 unvisited, 1 in-stack, 2 done
  function depth(id) {
    if (color.get(id) === 1) return 0;           // cycle — cut here
    if (layer.has(id)) return layer.get(id);
    color.set(id, 1);
    let d = 0;
    for (const p of inAdj.get(id)) if (color.get(p) !== 1) d = Math.max(d, depth(p) + 1);
    color.set(id, 2);
    layer.set(id, d);
    return d;
  }
  ids.forEach(depth);

  // Group by layer.
  const layers = [];
  for (const id of ids) {
    const l = layer.get(id) || 0;
    (layers[l] = layers[l] || []).push(id);
  }
  const layerList = layers.filter(Boolean);

  // Barycenter ordering passes to reduce crossings.
  const order = new Map();
  layerList.forEach(l => l.forEach((id, i) => order.set(id, i)));
  for (let pass = 0; pass < 4; pass++) {
    const forward = pass % 2 === 0;
    const seq = forward ? layerList : [...layerList].reverse();
    for (const l of seq) {
      const adj = forward ? inAdj : outAdj;
      l.sort((a, b) => {
        const bc = (id) => {
          const ns = adj.get(id);
          return ns.length ? ns.reduce((s, n) => s + (order.get(n) || 0), 0) / ns.length : (order.get(id) || 0);
        };
        return bc(a) - bc(b);
      });
      l.forEach((id, i) => order.set(id, i));
    }
  }

  // Assign coordinates, centering each layer vertically.
  const maxCount = Math.max(...layerList.map(l => l.length));
  const pos = new Map();
  layerList.forEach((l, li) => {
    const offset = ((maxCount - l.length) * Y_GAP) / 2;
    l.forEach((id, i) => pos.set(id, { x: li * X_GAP, y: offset + i * Y_GAP }));
  });
  return pos;
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

function currentData() {
  if (!state.graph) return { nodes: [], edges: [] };
  return state.view === 'files'
    ? { nodes: state.graph.nodes || [], edges: state.graph.edges || [] }
    : state.graph.modules;
}

function fileNodes() {
  return state.graph ? (state.graph.nodes || state.graph.fileIndex || []) : [];
}

// Does a node fall inside the active filter's subtree?
function inSubtree(n, prefix) {
  if (!prefix) return true;
  const id = n.id;
  const dir = n.dir || '';
  return id === prefix || id.startsWith(prefix + '/') ||
         dir === prefix || dir.startsWith(prefix + '/');
}

// Apply the language/subtree filter, keeping only edges whose endpoints both
// survive. Returns the raw (unfiltered) counts too, so the UI can report
// "showing X of Y".
function scopedData() {
  const raw = currentData();
  const f = state.filter;
  let nodes = raw.nodes;
  if (!state.showInfra) nodes = nodes.filter(n => n.domain !== 'infra');
  if (f.lang) nodes = nodes.filter(n => n.lang === f.lang);
  if (f.subtree) nodes = nodes.filter(n => inSubtree(n, f.subtree));
  const ids = new Set(nodes.map(n => n.id));
  const edges = raw.edges.filter(e => ids.has(e.source) && ids.has(e.target));
  const infraHidden = !state.showInfra && raw.nodes.some(n => n.domain === 'infra');
  return { nodes, edges, total: raw.nodes.length, filtered: !!(f.lang || f.subtree || infraHidden) };
}

// Whether the active view is too large to render unfiltered.
function needsScope() {
  return currentData().nodes.length > SCOPE_THRESHOLD;
}

function exceedsRenderBudget(scoped) {
  return scoped.nodes.length > RENDER_NODE_LIMIT || scoped.edges.length > RENDER_EDGE_LIMIT;
}

// Candidate subtree prefixes (depth 1–3 directory paths) ranked by file
// count, for the initial scope picker. Computed from the file nodes.
function computeSubtrees(lang = state.filter.lang) {
  if (!state.graph) return [];
  const files = fileNodes();
  const counts = new Map();
  for (const n of files) {
    if (lang && n.lang !== lang) continue;
    const segs = (n.dir || '').split('/').filter(Boolean);
    let prefix = '';
    for (let d = 0; d < Math.min(segs.length, 3); d++) {
      prefix = d === 0 ? segs[0] : prefix + '/' + segs[d];
      counts.set(prefix, (counts.get(prefix) || 0) + 1);
    }
  }
  const total = files.length;
  return [...counts.entries()]
    .filter(([, c]) => c >= Math.max(3, total * 0.01) && c <= total * 0.75)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 30);
}

// Immediate child directories under `base` (one path segment deeper), with
// the count of files beneath each — powers the drill-down subtree dropdown so
// deep monorepos (e.g. src/main/java/de/tum/...) can be narrowed level by level.
function childSubtrees(base, lang = state.filter.lang) {
  if (!state.graph) return [];
  const prefix = base ? base + '/' : '';
  const counts = new Map();
  for (const n of fileNodes()) {
    if (lang && n.lang !== lang) continue;
    const dir = n.dir || '';
    if (base && dir !== base && !dir.startsWith(prefix)) continue;
    const rest = base ? dir.slice(prefix.length) : dir;
    const child = rest.split('/').filter(Boolean)[0];
    if (!child) continue;
    const full = prefix + child;
    counts.set(full, (counts.get(full) || 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]);
}

function parentSubtree(prefix) {
  const i = prefix.lastIndexOf('/');
  return i === -1 ? '' : prefix.slice(0, i);
}

function layoutCacheKey(nodes, edges) {
  return [
    state.graphVersion,
    state.view,
    state.filter.lang || '',
    state.filter.subtree || '',
    nodes.length,
    edges.length,
  ].join('|');
}

function getAutoLayout(nodes, edges) {
  const key = layoutCacheKey(nodes, edges);
  let auto = state.layoutCache.get(key);
  if (!auto) {
    auto = layout(nodes, edges);
    state.layoutCache.set(key, auto);
    if (state.layoutCache.size > 16) state.layoutCache.delete(state.layoutCache.keys().next().value);
  }
  return auto;
}

function getPositions(nodes, edges) {
  const key = state.view;
  if (!state.positions.has(key)) state.positions.set(key, new Map());
  const saved = state.positions.get(key);
  const auto = getAutoLayout(nodes, edges);
  const pos = new Map();
  for (const n of nodes) pos.set(n.id, saved.get(n.id) || auto.get(n.id) || { x: 0, y: 0 });
  return pos;
}

function edgeId(e) { return e.source + '->' + e.target; }

let renderFrame = 0;
function scheduleRender() {
  if (renderFrame) return;
  renderFrame = requestAnimationFrame(() => {
    renderFrame = 0;
    render();
  });
}

function edgePath(a, b) {
  const x1 = a.x + NODE_W, y1 = a.y + NODE_H / 2;
  const x2 = b.x, y2 = b.y + NODE_H / 2;
  const dx = Math.max(50, Math.abs(x2 - x1) * 0.45);
  if (x2 > x1 - 10) {
    return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
  }
  // Back-edge: loop below the nodes.
  const drop = Math.max(y1, y2) + NODE_H;
  return `M ${x1} ${y1} C ${x1 + 70} ${y1}, ${x1 + 70} ${drop}, ${x1} ${drop}
          L ${x2} ${drop} C ${x2 - 70} ${drop}, ${x2 - 70} ${y2}, ${x2} ${y2}`;
}

// A short, human "what is this" line shown under the card.
function subLabel(n) {
  if (n.domain === 'infra') {
    // Infra reads by what it *is*, not "1 file · container": prefer the
    // detected technology (PostgreSQL, Redis…), then its kind (Dockerfile,
    // compose service, CI/CD pipeline).
    const tech = (n.tech && n.tech[0] && n.tech[0].name) || '';
    if (tech) return tech;
    return n.kind || n.type;
  }
  if (state.view === 'files') return n.type;
  return `${n.files} file${n.files > 1 ? 's' : ''} · ${n.type}`;
}

// Stamp the small framework/datastore badge in the card's lower-right corner.
function renderTechBadge(g, n) {
  const badge = badgeForNode(n);
  if (!badge) return;
  const R = 10, cx = NODE_W - 13, cy = NODE_H - 13;
  const glyph = badge.glyph;
  const b = el('g', { class: 'fw-badge', transform: `translate(${cx},${cy})` });
  const title = el('title'); title.textContent = badge.name; b.appendChild(title);
  b.appendChild(el('circle', { class: 'fw-badge-bg', r: R, fill: glyph.color }));
  if (glyph.mono) {
    const t = el('text', { class: 'fw-mono', x: 0, y: 0.5,
      'font-size': glyph.mono.length > 1 ? 8 : 10, 'dominant-baseline': 'middle' });
    t.textContent = glyph.mono;
    b.appendChild(t);
  } else {
    // Scale the 24-box glyph down to ~15px and center it in the badge.
    const s = 0.62;
    b.appendChild(el('path', {
      class: 'fw-glyph' + (glyph.stroked ? ' stroked' : ''),
      d: glyph.d,
      transform: `translate(${-12 * s},${-12 * s}) scale(${s})`,
    }));
  }
  g.appendChild(b);
}

function matchesSearch(n) {
  if (!state.search) return true;
  const q = state.search.toLowerCase();
  return n.id.toLowerCase().includes(q) ||
    (n.label || '').toLowerCase().includes(q) ||
    (n.type || '').toLowerCase().includes(q) ||
    (n.lang || '').toLowerCase().includes(q) ||
    (n.kind || '').toLowerCase().includes(q) ||
    (n.pkg || '').toLowerCase().includes(q) ||
    (n.tech || []).some(t => (t.name || '').toLowerCase().includes(q) || (t.id || '').toLowerCase().includes(q));
}

function render() {
  const edgesG = $('#edges'), nodesG = $('#nodes'), packetsG = $('#packets');
  edgesG.textContent = nodesG.textContent = packetsG.textContent = '';

  if (state.view === 'files' && state.graph && !state.graph.nodes) {
    $('#empty').hidden = true;
    $('#minimap').hidden = true;
    document.body.classList.add('scoping');
    showFileGraphLoading();
    renderHeader();
    ensureFullGraph();
    return;
  }

  const scoped = scopedData();
  // Filter-first: if the view is large and nothing is filtered yet, show the
  // scope picker instead of rendering thousands of nodes.
  const overBudget = scoped.filtered && exceedsRenderBudget(scoped);
  if ((needsScope() && !scoped.filtered) || overBudget) {
    $('#empty').hidden = true;
    $('#minimap').hidden = true;
    document.body.classList.add('scoping');
    showScopePicker(overBudget ? scoped : null);
    renderHeader();
    return;
  }
  $('#scope-overlay').hidden = true;
  document.body.classList.remove('scoping');

  const { nodes, edges } = scoped;
  const pos = getPositions(nodes, edges);
  $('#empty').hidden = nodes.length > 0;

  // Drop motion on dense slices so the browser stays responsive.
  const reduceMotion = edges.length > MOTION_EDGE_LIMIT;
  $('#canvas').classList.toggle('reduce-motion', reduceMotion);

  const searchActive = !!state.search;
  const matched = new Set(nodes.filter(matchesSearch).map(n => n.id));
  const selectedNeighbors = new Set();
  if (state.selected) {
    selectedNeighbors.add(state.selected);
    for (const e of edges) {
      if (e.source === state.selected) selectedNeighbors.add(e.target);
      if (e.target === state.selected) selectedNeighbors.add(e.source);
    }
  }

  // --- edges ---
  for (const e of edges) {
    const a = pos.get(e.source), b = pos.get(e.target);
    if (!a || !b) continue;
    const d = edgePath(a, b);
    const eid = edgeId(e);
    const hot = state.hotEdges.has(eid) ||
      (state.selected && (e.source === state.selected || e.target === state.selected));
    const dim = (searchActive && !(matched.has(e.source) && matched.has(e.target))) ||
      (state.selected && !hot);

    const p = el('path', { d, class: 'edge' + (hot ? ' hot' : '') + (dim ? ' dim' : '') });
    edgesG.appendChild(p);

    // Moving packet on hot edges — the "data flowing" effect.
    if (hot && !dim && !reduceMotion) {
      const dot = el('circle', { r: 3.4, class: 'packet' });
      const mo = el('animateMotion', { dur: '1.4s', repeatCount: 'indefinite', path: d });
      dot.appendChild(mo);
      packetsG.appendChild(dot);
    }
  }

  // --- nodes ---
  for (const n of nodes) {
    const p = pos.get(n.id);
    const g = el('g', { class: 'node', transform: `translate(${p.x},${p.y})` });
    g.dataset.id = n.id;
    if (state.selected === n.id) g.classList.add('selected');
    if (n.domain === 'infra') g.classList.add('infra');
    if ((searchActive && !matched.has(n.id)) ||
        (state.selected && !selectedNeighbors.has(n.id))) g.classList.add('dim');

    // Card: entrypoints get the n8n "trigger" shape (extra-round left side).
    const isEntry = n.type === 'entrypoint';
    const card = el('path', {
      class: 'card',
      d: isEntry
        ? `M ${NODE_H / 2} 0 H ${NODE_W - 18} Q ${NODE_W} 0 ${NODE_W} 18 V ${NODE_H - 18} Q ${NODE_W} ${NODE_H} ${NODE_W - 18} ${NODE_H} H ${NODE_H / 2} A ${NODE_H / 2} ${NODE_H / 2} 0 0 1 ${NODE_H / 2} 0 Z`
        : `M 18 0 H ${NODE_W - 18} Q ${NODE_W} 0 ${NODE_W} 18 V ${NODE_H - 18} Q ${NODE_W} ${NODE_H} ${NODE_W - 18} ${NODE_H} H 18 Q 0 ${NODE_H} 0 ${NODE_H - 18} V 18 Q 0 0 18 0 Z`,
    });
    g.appendChild(card);

    // Icon centered, scaled from its 24-unit box.
    const icon = ICONS[n.type] || ICONS.module;
    const iconScale = 1.6;
    const ip = el('path', {
      d: icon.d,
      class: 'icon' + (icon.fill ? ' fill' : ''),
      transform: `translate(${NODE_W / 2 - 12 * iconScale}, ${NODE_H / 2 - 12 * iconScale}) scale(${iconScale})`,
    });
    g.appendChild(ip);

    // Ports: pill input (left), circle output (right).
    if (n.in > 0 || state.view === 'files') {
      g.appendChild(el('rect', { x: -4, y: NODE_H / 2 - 8, width: 7, height: 16, rx: 3, class: 'port-in' }));
    }
    g.appendChild(el('circle', { cx: NODE_W, cy: NODE_H / 2, r: 5.5, class: 'port-out' }));

    // Type accent strip under the card.
    g.appendChild(el('rect', {
      x: NODE_W / 2 - 14, y: NODE_H + 6, width: 28, height: 3, rx: 1.5,
      fill: TYPE_COLORS[n.type] || TYPE_COLORS.module,
    }));

    // Primary label = just the component/file name. The full path lives in the
    // Inspector, so we don't crowd the canvas with it here.
    const label = el('text', { x: NODE_W / 2, y: NODE_H + 28, class: 'nlabel', 'text-anchor': 'middle' });
    label.textContent = n.label.length > 22 ? n.label.slice(0, 21) + '…' : n.label;
    g.appendChild(label);

    // Concise secondary line: what kind of component it is (not its path).
    const sub = el('text', { x: NODE_W / 2, y: NODE_H + 44, class: 'nsub', 'text-anchor': 'middle' });
    sub.textContent = subLabel(n);
    g.appendChild(sub);

    // Language dot in the card's top-right corner.
    g.appendChild(el('circle', { cx: NODE_W - 14, cy: 14, r: 4, fill: LANG_COLORS[n.lang] || '#888' }));

    // Framework / datastore badge in the lower-right corner.
    renderTechBadge(g, n);

    attachNodeInteractions(g, n, pos);
    nodesG.appendChild(g);
  }

  applyTransform();
  renderHeader();
  renderMinimap(nodes, pos);
}

function renderHeader() {
  if (!state.graph) return;
  const m = state.graph.meta;
  $('#project-name').textContent = m.name;

  if (state.view === 'files' && !state.graph.nodes) {
    $('#stats').textContent = 'Loading file graph...';
    renderActiveFilter();
    return;
  }

  const scoped = scopedData();
  const stats = $('#stats');
  if (scoped.filtered) {
    const budgetHint = exceedsRenderBudget(scoped) ? ' — narrow scope' : '';
    stats.textContent = `${scoped.nodes.length} of ${scoped.total} components · ${scoped.edges.length} connections${budgetHint}`;
  } else if (needsScope()) {
    stats.textContent = `${scoped.total} components — filter to view`;
  } else {
    stats.textContent = `${scoped.nodes.length} components · ${scoped.edges.length} connections`;
  }

  // Language chips double as filters.
  const bar = $('#lang-bar');
  bar.textContent = '';
  const langs = Object.entries(m.languages).sort((a, b) => b[1] - a[1]);
  for (const [lang, count] of langs) {
    const chip = document.createElement('span');
    chip.className = 'lang-chip' + (state.filter.lang === lang ? ' active' : '');
    chip.innerHTML = `<span class="dot" style="background:${LANG_COLORS[lang] || '#888'}"></span>${lang} <b>${count}</b>`;
    chip.addEventListener('click', () => setFilter({ lang: state.filter.lang === lang ? null : lang }));
    bar.appendChild(chip);
  }

  renderActiveFilter();
}

// The active-filter pill row + subtree selector, shown below the top bar.
function renderActiveFilter() {
  const box = $('#filter-bar');
  const f = state.filter;
  // Only surface filtering UI when it's useful: a large project, or an
  // already-active filter. Small projects render whole and stay uncluttered.
  if (!needsScope() && !f.lang && !f.subtree) { box.innerHTML = ''; return; }
  // Drill-down: the dropdown lists the children of the currently selected
  // subtree, so you can keep narrowing into deep package trees.
  const base = f.subtree || '';
  const children = childSubtrees(base);
  const opts = [];
  opts.push(`<option value="">${base ? 'Narrow into ' + base + '/…' : 'Narrow by subtree…'}</option>`);
  if (base) opts.push(`<option value="↑${parentSubtree(base)}">⬆ up to ${parentSubtree(base) || '(root)'}</option>`);
  for (const [p, c] of children) {
    const leaf = p.slice(base ? base.length + 1 : 0);
    opts.push(`<option value="${p}">${leaf}/ (${c})</option>`);
  }
  const active = [];
  if (f.lang) active.push(`<span class="filter-pill">lang: ${f.lang} <button data-clear="lang">✕</button></span>`);
  if (f.subtree) active.push(`<span class="filter-pill">path: ${f.subtree}/ <button data-clear="subtree">✕</button></span>`);
  box.innerHTML = `<select id="subtree-select">${opts.join('')}</select>` + active.join('') +
    (f.lang || f.subtree ? `<button id="clear-filter">clear all</button>` : '');

  $('#subtree-select').addEventListener('change', (e) => {
    const v = e.target.value;
    if (!v) return;
    if (v[0] === '↑') setFilter({ subtree: v.slice(1) || null });  // go up a level
    else setFilter({ subtree: v });
  });
  box.querySelectorAll('[data-clear]').forEach(b =>
    b.addEventListener('click', () => setFilter({ [b.dataset.clear]: null })));
  const clearAll = $('#clear-filter');
  if (clearAll) clearAll.addEventListener('click', () => setFilter({ lang: null, subtree: null }));
}

function setFilter(patch) {
  Object.assign(state.filter, patch);
  state.selected = null;
  $('#inspector').hidden = true;
  render();
  fitToScreen();
}

function showFileGraphLoading() {
  const overlay = $('#scope-overlay');
  overlay.hidden = false;
  overlay.innerHTML = `
    <div class="scope-card">
      <h2>Loading file graph</h2>
      <p>Fetching the full file-level map only when it is needed.</p>
    </div>`;
}

// Full-canvas scope picker for large, unfiltered projects.
function showScopePicker(oversizedScope = null) {
  const overlay = $('#scope-overlay');
  overlay.hidden = false;
  const m = state.graph.meta;
  const langs = Object.entries(m.languages).sort((a, b) => b[1] - a[1]);
  const f = state.filter;
  const subtreeChoices = f.subtree ? childSubtrees(f.subtree).slice(0, 18) : computeSubtrees().slice(0, 18);
  const title = oversizedScope ? 'This slice is still large' : `${m.name} is large`;
  const copy = oversizedScope
    ? `${oversizedScope.nodes.length} components and ${oversizedScope.edges.length} connections are in the current slice — narrow by subtree to keep the map responsive.`
    : `${m.files} components across ${langs.length} languages — pick a scope to render a readable slice.`;
  const active = [
    f.lang ? `<button class="scope-chip active" data-clear="lang">language: ${f.lang} <b>clear</b></button>` : '',
    f.subtree ? `<button class="scope-chip active" data-clear="subtree">path: ${f.subtree}/ <b>clear</b></button>` : '',
  ].filter(Boolean).join('');
  const subtreeTitle = f.subtree ? `Inside ${f.subtree}/` : (f.lang ? `Subtrees in ${f.lang}` : 'By subtree');
  overlay.innerHTML = `
    <div class="scope-card">
      <h2>${title}</h2>
      <p>${copy}</p>
      ${active ? `<h4>Active filters</h4><div class="scope-chips">${active}</div>` : ''}
      <h4>By language</h4>
      <div class="scope-chips">
        ${langs.map(([l, c]) => `<button class="scope-chip" data-lang="${l}">
          <span class="dot" style="background:${LANG_COLORS[l] || '#888'}"></span>${l} <b>${c}</b></button>`).join('')}
      </div>
      <h4>${subtreeTitle}</h4>
      <div class="scope-chips">
        ${f.subtree ? `<button class="scope-chip" data-subtree="${parentSubtree(f.subtree)}">⬆ ${parentSubtree(f.subtree) || '(root)'} <b>up</b></button>` : ''}
        ${subtreeChoices.map(([p, c]) => `<button class="scope-chip" data-subtree="${p}">${p}/ <b>${c}</b></button>`).join('')}
      </div>
    </div>`;
  overlay.querySelectorAll('[data-lang]').forEach(b =>
    b.addEventListener('click', () => setFilter({ lang: b.dataset.lang })));
  overlay.querySelectorAll('[data-subtree]').forEach(b =>
    b.addEventListener('click', () => setFilter({ subtree: b.dataset.subtree || null })));
  overlay.querySelectorAll('[data-clear]').forEach(b =>
    b.addEventListener('click', () => setFilter({ [b.dataset.clear]: null })));
}

// ---------------------------------------------------------------------------
// Interactions: pan / zoom / drag / select
// ---------------------------------------------------------------------------

function applyTransform() {
  const { x, y, k } = state.transform;
  $('#world').setAttribute('transform', `translate(${x},${y}) scale(${k})`);
  updateMinimapViewport();
}

// ---------------------------------------------------------------------------
// Minimap / navigator
// ---------------------------------------------------------------------------

// Draw all scoped nodes as dots in the minimap and remember the graph→minimap
// mapping so the viewport rect and click-to-navigate can use it.
function renderMinimap(nodes, pos) {
  const box = $('#minimap');
  if (!nodes.length) { box.hidden = true; minimapMap = null; return; }
  box.hidden = false;

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const n of nodes) {
    const p = pos.get(n.id); if (!p) continue;
    minX = Math.min(minX, p.x); minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x + NODE_W); maxY = Math.max(maxY, p.y + NODE_H);
  }
  const gw = Math.max(1, maxX - minX), gh = Math.max(1, maxY - minY);
  const scale = Math.min((MM_W - 2 * MM_PAD) / gw, (MM_H - 2 * MM_PAD) / gh);
  const offX = (MM_W - gw * scale) / 2, offY = (MM_H - gh * scale) / 2;
  minimapMap = { minX, minY, scale, offX, offY };

  const dots = $('#minimap-dots');
  dots.textContent = '';
  const dw = Math.max(2.2, NODE_W * scale), dh = Math.max(2.2, NODE_H * scale);
  for (const n of nodes) {
    const p = pos.get(n.id); if (!p) continue;
    dots.appendChild(el('rect', {
      x: (offX + (p.x - minX) * scale).toFixed(1),
      y: (offY + (p.y - minY) * scale).toFixed(1),
      width: dw.toFixed(1), height: dh.toFixed(1), rx: 1,
      fill: (state.selected === n.id) ? 'var(--accent)' : (TYPE_COLORS[n.type] || '#9a9a9a'),
      opacity: (state.selected && state.selected !== n.id) ? 0.4 : 0.9,
    }));
  }
  updateMinimapViewport();
}

// Position the viewport rectangle to reflect what the main canvas is showing.
function updateMinimapViewport() {
  if (!minimapMap || $('#minimap').hidden) return;
  const rect = wrap.getBoundingClientRect();
  const { x, y, k } = state.transform;
  const { minX, minY, scale, offX, offY } = minimapMap;
  // Visible graph rectangle = inverse of the world transform over the viewport.
  const gx0 = (-x) / k, gy0 = (-y) / k;
  const gx1 = (rect.width - x) / k, gy1 = (rect.height - y) / k;
  const toMMx = (gx) => offX + (gx - minX) * scale;
  const toMMy = (gy) => offY + (gy - minY) * scale;
  const vx = toMMx(gx0), vy = toMMy(gy0);
  const vw = (gx1 - gx0) * scale, vh = (gy1 - gy0) * scale;
  // Clamp to the minimap frame so the rect never spills out.
  const cx = Math.max(0, Math.min(MM_W, vx)), cy = Math.max(0, Math.min(MM_H, vy));
  const vp = $('#minimap-viewport');
  vp.setAttribute('x', cx.toFixed(1));
  vp.setAttribute('y', cy.toFixed(1));
  vp.setAttribute('width', Math.max(0, Math.min(MM_W - cx, vw - (cx - vx))).toFixed(1));
  vp.setAttribute('height', Math.max(0, Math.min(MM_H - cy, vh - (cy - vy))).toFixed(1));
}

// Center the main view on the graph point under a minimap coordinate.
function minimapNavigate(clientX, clientY) {
  if (!minimapMap) return;
  const svg = $('#minimap-svg');
  const r = svg.getBoundingClientRect();
  const mmx = (clientX - r.left) / r.width * MM_W;
  const mmy = (clientY - r.top) / r.height * MM_H;
  const { minX, minY, scale, offX, offY } = minimapMap;
  const gx = minX + (mmx - offX) / scale;
  const gy = minY + (mmy - offY) / scale;
  const rect = wrap.getBoundingClientRect();
  const k = state.transform.k;
  state.transform.x = rect.width / 2 - gx * k;
  state.transform.y = rect.height / 2 - gy * k;
  applyTransform();
}

function attachNodeInteractions(g, n, pos) {
  let drag = null;
  g.addEventListener('pointerdown', (ev) => {
    ev.stopPropagation();
    const p = pos.get(n.id);
    drag = { sx: ev.clientX, sy: ev.clientY, ox: p.x, oy: p.y, moved: false };
    g.setPointerCapture(ev.pointerId);
  });
  g.addEventListener('pointermove', (ev) => {
    if (!drag) return;
    const dx = (ev.clientX - drag.sx) / state.transform.k;
    const dy = (ev.clientY - drag.sy) / state.transform.k;
    if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
    if (drag.moved) {
      state.positions.get(state.view).set(n.id, { x: drag.ox + dx, y: drag.oy + dy });
      scheduleRender();
    }
  });
  g.addEventListener('pointerup', () => {
    if (drag && !drag.moved) selectNode(n.id);
    drag = null;
  });
}

const wrap = $('#canvas-wrap');
let panning = null;

wrap.addEventListener('pointerdown', (ev) => {
  if (ev.target.closest('.node')) return;
  if (ev.target.closest('button, input, select, textarea, a, #scope-overlay, #minimap')) return;
  panning = { sx: ev.clientX, sy: ev.clientY, ox: state.transform.x, oy: state.transform.y, moved: false };
  wrap.classList.add('panning');
});
window.addEventListener('pointermove', (ev) => {
  if (!panning) return;
  const dx = ev.clientX - panning.sx, dy = ev.clientY - panning.sy;
  if (Math.abs(dx) + Math.abs(dy) > 3) panning.moved = true;
  state.transform.x = panning.ox + dx;
  state.transform.y = panning.oy + dy;
  applyTransform();
});
window.addEventListener('pointerup', () => {
  if (panning && !panning.moved) selectNode(null);
  panning = null;
  wrap.classList.remove('panning');
});

wrap.addEventListener('wheel', (ev) => {
  if (ev.target.closest('#minimap')) return;  // minimap handles its own wheel
  ev.preventDefault();
  const t = state.transform;
  // Power Scrolling boosts the per-notch zoom step for fast traversal.
  const step = state.powerScroll ? 1.34 : 1.1;
  const factor = ev.deltaY < 0 ? step : 1 / step;
  const k = Math.min(2.5, Math.max(0.06, t.k * factor));
  const rect = wrap.getBoundingClientRect();
  const mx = ev.clientX - rect.left, my = ev.clientY - rect.top;
  t.x = mx - ((mx - t.x) / t.k) * k;
  t.y = my - ((my - t.y) / t.k) * k;
  t.k = k;
  applyTransform();
}, { passive: false });

// Minimap navigation: click or drag anywhere on it to move the main viewport.
const minimapSvg = $('#minimap-svg');
let mmDrag = false;
minimapSvg.addEventListener('pointerdown', (ev) => {
  ev.stopPropagation();
  mmDrag = true;
  minimapNavigate(ev.clientX, ev.clientY);
  try { minimapSvg.setPointerCapture(ev.pointerId); } catch { /* non-capturable pointer */ }
});
minimapSvg.addEventListener('pointermove', (ev) => { if (mmDrag) minimapNavigate(ev.clientX, ev.clientY); });
minimapSvg.addEventListener('pointerup', () => { mmDrag = false; });
$('#minimap').addEventListener('wheel', (ev) => ev.stopPropagation());
$('#minimap-toggle').addEventListener('click', (ev) => {
  ev.stopPropagation();
  state.minimapCollapsed = !state.minimapCollapsed;
  $('#minimap').classList.toggle('collapsed', state.minimapCollapsed);
  ev.currentTarget.textContent = state.minimapCollapsed ? '+' : '–';
  ev.currentTarget.title = state.minimapCollapsed ? 'Show navigator' : 'Hide navigator';
});

function fitToScreen() {
  const scoped = scopedData();
  const { nodes, edges, filtered } = scoped;
  if (!nodes.length || (needsScope() && !filtered) || exceedsRenderBudget(scoped)) return;
  const pos = getPositions(nodes, edges);
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of pos.values()) {
    minX = Math.min(minX, p.x); minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x + NODE_W); maxY = Math.max(maxY, p.y + NODE_H + 50);
  }
  const rect = wrap.getBoundingClientRect();
  const k = Math.min(1.4, Math.min(rect.width / (maxX - minX + 160), rect.height / (maxY - minY + 160)));
  state.transform = {
    k,
    x: (rect.width - (maxX - minX) * k) / 2 - minX * k,
    y: (rect.height - (maxY - minY) * k) / 2 - minY * k,
  };
  applyTransform();
}

// ---------------------------------------------------------------------------
// Inspector
// ---------------------------------------------------------------------------

function selectNode(id) {
  state.selected = id;
  render();
  const panel = $('#inspector');
  if (!id) { panel.hidden = true; document.body.classList.remove('inspecting'); return; }
  const { nodes, edges } = currentData();
  const n = nodes.find(x => x.id === id);
  if (!n) { panel.hidden = true; document.body.classList.remove('inspecting'); return; }
  panel.hidden = false;
  document.body.classList.add('inspecting');

  $('#insp-title').textContent = n.label;
  $('#insp-sub').textContent = n.id;

  const outs = edges.filter(e => e.source === id);
  const ins = edges.filter(e => e.target === id);
  const body = $('#insp-body');
  const typeColor = TYPE_COLORS[n.type] || '#ccc';

  // Split an id into a leading filename/component and its trailing directory,
  // so a dependency reads "Foo.java  ·  src/main/…" instead of one long,
  // wrapping path string.
  const splitId = (rid) => {
    const hash = rid.indexOf('#');
    if (hash !== -1) return { name: rid.slice(hash + 1), dir: rid.slice(0, hash) };
    const slash = rid.lastIndexOf('/');
    return slash === -1 ? { name: rid, dir: '' } : { name: rid.slice(slash + 1), dir: rid.slice(0, slash) };
  };
  const depList = (list, key, cls, arrow) => list.length
    ? list.map(e => {
        const { name, dir } = splitId(e[key]);
        const full = escAttr(e[key]);
        return `<a class="dep-link ${cls}" data-goto="${full}" title="${full}">` +
          `<span class="arrow">${arrow}</span>` +
          `<span class="dep-name">${escHtml(name)}</span>` +
          (dir ? `<span class="dep-path">${escHtml(dir)}</span>` : '') +
          (e.count ? `<span class="dep-count">×${e.count}</span>` : '') +
          `</a>`;
      }).join('')
    : '<div class="dep-empty">none</div>';

  const m = n.meta || {};
  const infraMeta = n.domain === 'infra' ? `
    <div class="insp-section">
      ${n.kind ? `<div class="kv"><span class="k">kind</span><span>${n.kind}</span></div>` : ''}
      ${m.image ? `<div class="kv"><span class="k">image</span><span>${m.image}</span></div>` : ''}
      ${m.resourceType ? `<div class="kv"><span class="k">resource</span><span>${m.resourceType}</span></div>` : ''}
      ${m.kubeKind ? `<div class="kv"><span class="k">kubernetes</span><span>${m.kubeKind}</span></div>` : ''}
      ${m.jobs ? `<div class="kv"><span class="k">jobs</span><span>${m.jobs}</span></div>` : ''}
      ${m.ports && m.ports.length ? `<div class="kv"><span class="k">ports</span><span>${m.ports.join(', ')}</span></div>` : ''}
    </div>` : '';
  const techSection = (n.tech && n.tech.length) ? `
    <div class="insp-section"><h4>Detected tech</h4>
      ${n.tech.map(t => `<span class="tech-chip" data-kind="${t.kind}">${t.name}<span class="tech-kind">${t.kind}</span></span>`).join('')}
    </div>` : '';

  const aboutRows = n.domain === 'infra'
    ? `<div class="kv"><span class="k">Lines in file</span><span>${n.loc}</span></div>`
    : state.view === 'files'
      ? `<div class="kv"><span class="k">Lines of code</span><span>${n.loc}</span></div>
         <div class="kv"><span class="k">File size</span><span>${(n.size / 1024).toFixed(1)} KB</span></div>
         ${n.pkg ? `<div class="kv"><span class="k">Package</span><span>${escHtml(n.pkg)}</span></div>` : ''}`
      : `<div class="kv"><span class="k">Files in module</span><span>${n.files}</span></div>
         <div class="kv"><span class="k">Lines of code</span><span>${n.loc}</span></div>`;

  body.innerHTML = `
    <div class="insp-section">
      <span class="type-badge" style="background:${typeColor}">${n.type}</span>
      <span class="type-badge" style="background:${LANG_COLORS[n.lang] || '#888'}">${n.lang}</span>
      ${n.domain === 'infra' ? '<span class="type-badge domain">infra</span>' : ''}
    </div>
    ${infraMeta}
    <div class="insp-section">${aboutRows}</div>
    ${techSection}
    <div class="insp-section">
      <h4>Depends on (${outs.length})</h4>
      <div class="section-hint">What this ${state.view === 'files' ? 'file' : 'module'} imports / relies on</div>
      ${depList(outs, 'target', '', '→')}
    </div>
    <div class="insp-section">
      <h4>Used by (${ins.length})</h4>
      <div class="section-hint">What imports / relies on this ${state.view === 'files' ? 'file' : 'module'}</div>
      ${depList(ins, 'source', 'incoming', '←')}
    </div>
    ${n.externals && n.externals.length ? `
      <div class="insp-section"><h4>External packages</h4>
        ${n.externals.map(x => `<span class="ext-chip">${escHtml(x)}</span>`).join('')}
      </div>` : ''}
    <div class="insp-section" id="insp-preview"></div>
  `;

  body.querySelectorAll('[data-goto]').forEach(a =>
    a.addEventListener('click', () => selectNode(a.dataset.goto)));

  if (state.view === 'files' && !id.includes('#')) {
    fetch(`/api/file?path=${encodeURIComponent(id)}`)
      .then(r => r.json())
      .then(f => {
        if (f.error || state.selected !== id) return;
        const div = $('#insp-preview');
        if (!div) return;
        div.innerHTML = `<h4>Source ${f.truncated ? '(first 60 lines)' : ''}</h4>`;
        const pre = document.createElement('pre');
        pre.className = 'preview';
        pre.textContent = f.preview;
        div.appendChild(pre);
      })
      .catch(() => {});
  }
}

$('#insp-close').addEventListener('click', () => selectNode(null));

// ---------------------------------------------------------------------------
// Live updates via SSE
// ---------------------------------------------------------------------------

function setLive(on) {
  state.connected = on;
  const badge = $('#live');
  badge.classList.toggle('off', !on);
  badge.lastChild.textContent = on ? 'LIVE' : 'RECONNECTING';
}

function moduleOf(fileId) {
  const i = fileId.lastIndexOf('/');
  return i === -1 ? '(root)' : fileId.slice(0, i);
}

function toast(text, dimText) {
  const t = document.createElement('div');
  t.className = 'toast';
  t.innerHTML = `${text} <span class="t-dim">${dimText || ''}</span>`;
  $('#toasts').appendChild(t);
  setTimeout(() => { t.classList.add('leaving'); setTimeout(() => t.remove(), 400); }, 3200);
}

function pulse(changedFiles) {
  const ids = new Set(state.view === 'files' ? changedFiles : changedFiles.map(moduleOf));
  const { edges } = currentData();
  for (const e of edges) {
    if (ids.has(e.source) || ids.has(e.target)) state.hotEdges.add(edgeId(e));
  }
  render();
  document.querySelectorAll('.node').forEach(node => {
    if (ids.has(node.dataset.id)) node.classList.add('pulse');
  });
  setTimeout(() => { state.hotEdges.clear(); render(); }, 4000);
}

function connectSSE() {
  const es = new EventSource('/api/events');
  es.addEventListener('hello', () => setLive(true));
  es.addEventListener('graph', (ev) => {
    const hadFullGraph = !!state.graph?.nodes;
    state.graph = JSON.parse(ev.data);
    state.graphVersion++;
    state.layoutCache.clear();
    render();
    if (hadFullGraph) ensureFullGraph();
  });
  es.addEventListener('activity', (ev) => {
    const { changed } = JSON.parse(ev.data);
    toast('⚡ change detected', changed.join(', '));
    pulse(changed);
  });
  es.onerror = () => {
    setLive(false);
    es.close();
    setTimeout(connectSSE, 2000);
  };
}

// ---------------------------------------------------------------------------
// Header controls
// ---------------------------------------------------------------------------

$('#view-toggle').addEventListener('click', (ev) => {
  const btn = ev.target.closest('button');
  if (!btn) return;
  state.view = btn.dataset.view;
  state.selected = null;
  $('#inspector').hidden = true;
  document.querySelectorAll('#view-toggle button').forEach(b => b.classList.toggle('active', b === btn));
  if (state.view === 'files' && state.graph && !state.graph.nodes) ensureFullGraph();
  render();
  fitToScreen();
});

$('#search').addEventListener('input', (ev) => {
  state.search = ev.target.value.trim();
  scheduleRender();
});

$('#fit-btn').addEventListener('click', fitToScreen);

function setPowerScroll(on) {
  state.powerScroll = on;
  $('#power-scroll').classList.toggle('active', on);
  wrap.classList.toggle('power', on);
}
$('#power-scroll').addEventListener('click', () => setPowerScroll(!state.powerScroll));

function setShowInfra(on) {
  state.showInfra = on;
  const btn = $('#infra-toggle');
  btn.classList.toggle('active', on);
  btn.title = on ? 'Hide infrastructure components (I)' : 'Show infrastructure components (I)';
  state.selected = null;
  $('#inspector').hidden = true;
  render();
  fitToScreen();
}
$('#infra-toggle').addEventListener('click', () => setShowInfra(!state.showInfra));

const typingInSearch = () => document.activeElement === $('#search');
window.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape') selectNode(null);
  if (typingInSearch()) return;
  if (ev.key === 'f') fitToScreen();
  if (ev.key === 'p') setPowerScroll(!state.powerScroll);
  if (ev.key === 'i') setShowInfra(!state.showInfra);
  if (ev.key === '/') { ev.preventDefault(); $('#search').focus(); }
});

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

async function ensureFullGraph() {
  if (!state.graph || state.graph.nodes || state.loadingFullGraph) return;
  state.loadingFullGraph = true;
  try {
    const full = await fetch('/api/graph').then(r => r.json());
    state.graph = full;
    state.graphVersion++;
    state.layoutCache.clear();
    render();
    fitToScreen();
  } catch {
    $('#empty').hidden = false;
    $('#empty').innerHTML = 'Could not load the file graph.';
  } finally {
    state.loadingFullGraph = false;
  }
}

fetch('/api/graph?summary=1')
  .then(r => r.json())
  .then(g => {
    state.graph = g;
    state.graphVersion++;
    state.layoutCache.clear();
    render();
    fitToScreen();
    connectSSE();
  })
  .catch(() => {
    $('#empty').hidden = false;
    $('#empty').innerHTML = 'Could not reach the Orbit server.';
  });
