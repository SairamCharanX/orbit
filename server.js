#!/usr/bin/env node
'use strict';
/**
 * Orbit — live component-flow dashboard for any codebase.
 *
 *   node server.js [projectPath] [--port 4400]
 *
 * Zero dependencies. Serves the dashboard, exposes the component graph,
 * watches the project for changes and streams live updates over SSE.
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { analyzeProject, LANGS, IGNORED_DIRS } = require('./src/analyzer');
const { isInfraCandidate, INFRA_DOT_DIRS, INFRA_DOT_FILES } = require('./src/infra');

// --- CLI ---------------------------------------------------------------

const args = process.argv.slice(2);
let projectRoot = null;
let port = parseInt(process.env.PORT, 10) || 4400;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--port' || args[i] === '-p') port = parseInt(args[++i], 10) || 4400;
  else if (!args[i].startsWith('-')) projectRoot = args[i];
}
projectRoot = path.resolve(projectRoot || path.join(__dirname, 'demo'));

if (!fs.existsSync(projectRoot) || !fs.statSync(projectRoot).isDirectory()) {
  console.error(`Orbit: project path is not a directory: ${projectRoot}`);
  process.exit(1);
}

// --- Analysis state ------------------------------------------------------

let graph = null;
let graphJson = '';
let graphGzip = null;
let summaryJson = '';
let summaryGzip = null;

function gzipIfUseful(json) {
  return json.length > 1024 ? zlib.gzipSync(json) : null;
}

function summarizeGraph(fullGraph) {
  return {
    meta: fullGraph.meta,
    modules: fullGraph.modules,
    fileIndex: fullGraph.nodes.map(n => ({ id: n.id, dir: n.dir, lang: n.lang, domain: n.domain })),
  };
}

function setGraph(nextGraph) {
  graph = nextGraph;
  graphJson = JSON.stringify(graph);
  graphGzip = gzipIfUseful(graphJson);
  summaryJson = JSON.stringify(summarizeGraph(graph));
  summaryGzip = gzipIfUseful(summaryJson);
}

setGraph(analyzeProject(projectRoot));
console.log(`Orbit analyzed ${graph.meta.files} components, ${graph.meta.edges} connections in "${graph.meta.name}"`);

// --- SSE clients ---------------------------------------------------------

const clients = new Set();

function broadcast(event, data) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of clients) res.write(payload);
}

function broadcastJson(event, json) {
  const payload = `event: ${event}\ndata: ${json}\n\n`;
  for (const res of clients) res.write(payload);
}

function acceptsGzip(req) {
  return /\bgzip\b/.test(req.headers['accept-encoding'] || '');
}

function sendJson(req, res, json, gzipped) {
  if (gzipped && acceptsGzip(req)) {
    res.writeHead(200, {
      'Content-Type': 'application/json',
      'Content-Encoding': 'gzip',
      'Vary': 'Accept-Encoding',
    });
    res.end(gzipped);
  } else {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(json);
  }
}

// --- File watcher: re-analyze on change, push updates ---------------------

let pending = new Set();
let debounce = null;

function isRelevant(rel) {
  if (!rel) return false;
  const parts = rel.split(path.sep);
  if (parts.some(p => IGNORED_DIRS.has(p))) return false;
  const base = path.basename(rel);
  // Allow dotted paths only inside the small infra allowlist (CI configs, etc.).
  const dotParts = parts.filter(p => p.startsWith('.') && p !== '.');
  if (dotParts.length) {
    const allowed = parts.some(p => INFRA_DOT_DIRS.has(p)) || INFRA_DOT_FILES.has(base.toLowerCase());
    if (!allowed) return false;
  }
  return !!LANGS[path.extname(rel).toLowerCase()] || isInfraCandidate(base);
}

function onFsEvent(_type, filename) {
  if (!isRelevant(filename)) return;
  pending.add(filename.split(path.sep).join('/'));
  clearTimeout(debounce);
  debounce = setTimeout(() => {
    const changed = [...pending];
    pending = new Set();
    try {
      setGraph(analyzeProject(projectRoot));
      broadcastJson('graph', summaryJson);
      broadcast('activity', { changed, at: Date.now() });
      console.log(`re-analyzed after change: ${changed.join(', ')}`);
    } catch (err) {
      console.error('re-analysis failed:', err.message);
    }
  }, 250);
}

try {
  fs.watch(projectRoot, { recursive: true }, onFsEvent);
  console.log(`watching ${projectRoot} for changes`);
} catch (err) {
  console.error('file watching unavailable:', err.message);
}

// --- HTTP server -----------------------------------------------------------

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
};

const PUBLIC = path.join(__dirname, 'public');

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  if (url.pathname === '/api/graph') {
    const summaryOnly = url.searchParams.get('summary') === '1';
    sendJson(req, res, summaryOnly ? summaryJson : graphJson, summaryOnly ? summaryGzip : graphGzip);
    return;
  }

  if (url.pathname === '/api/file') {
    const rel = url.searchParams.get('path') || '';
    const abs = path.resolve(projectRoot, rel);
    // Containment check: no escaping the project root.
    if (!abs.startsWith(projectRoot + path.sep) || !isRelevant(rel)) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'invalid path' }));
      return;
    }
    try {
      const src = fs.readFileSync(abs, 'utf8');
      const lines = src.split('\n');
      const stat = fs.statSync(abs);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        path: rel,
        lines: lines.length,
        modified: stat.mtime.toISOString(),
        preview: lines.slice(0, 60).join('\n'),
        truncated: lines.length > 60,
      }));
    } catch {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'not found' }));
    }
    return;
  }

  if (url.pathname === '/api/events') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
    });
    res.write(`event: hello\ndata: ${JSON.stringify({ project: graph.meta.name })}\n\n`);
    clients.add(res);
    const ping = setInterval(() => res.write(': ping\n\n'), 25000);
    req.on('close', () => { clients.delete(res); clearInterval(ping); });
    return;
  }

  // Static files
  let file = url.pathname === '/' ? '/index.html' : url.pathname;
  file = path.normalize(file).replace(/^(\.\.[/\\])+/, '');
  const abs = path.join(PUBLIC, file);
  if (!abs.startsWith(PUBLIC)) { res.writeHead(403); res.end(); return; }
  fs.readFile(abs, (err, data) => {
    if (err) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(abs)] || 'application/octet-stream' });
    res.end(data);
  });
});

server.listen(port, () => {
  console.log(`\n  Orbit live dashboard → http://localhost:${port}\n`);
});
