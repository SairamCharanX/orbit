# Orbit

A live, interactive component map for any codebase — inspired by n8n-style
workflow canvases. Orbit statically analyzes a project, maps every component
and the connections between them, and renders the result as an animated flow
graph that updates **live** as files change on disk.

![Orbit dashboard showing a live component graph](orbit.png)

## Table of contents

- [Features](#features)
- [Quick start](#quick-start)
- [CLI reference](#cli-reference)
- [Architecture](#architecture)
- [The analyzer](#the-analyzer)
  - [File discovery](#file-discovery)
  - [Per-language extraction & resolution](#per-language-extraction--resolution)
  - [Component classification](#component-classification)
  - [Module aggregation](#module-aggregation)
  - [Output shape](#output-shape)
- [Infrastructure mapping](#infrastructure-mapping)
  - [What is recognized](#what-is-recognized)
  - [Cross-domain edges](#cross-domain-edges)
  - [Toggling infrastructure](#toggling-infrastructure)
- [The server](#the-server)
- [The dashboard](#the-dashboard)
  - [Layout algorithm](#layout-algorithm)
  - [Rendering](#rendering)
  - [Interactions & keyboard shortcuts](#interactions--keyboard-shortcuts)
  - [Live updates](#live-updates)
- [HTTP API reference](#http-api-reference)
- [Project structure](#project-structure)
- [The bundled demo](#the-bundled-demo)
- [Extending Orbit](#extending-orbit)
- [Known limitations](#known-limitations)
- [Troubleshooting](#troubleshooting)

## Features

- **Multi-language analysis** — Java, Python, C#, Go, JavaScript/TypeScript,
  Kotlin, Scala, Rust, Ruby, PHP, C/C++, Vue, plus recognition for Dart,
  Elixir, Clojure, Lua, Shell, SQL, Perl, Haskell, Groovy and R. Imports,
  packages, namespaces and includes are resolved to files *inside* the project
  to build the graph (external/third-party packages are recorded separately,
  not graphed).
- **Infrastructure mapping** — Dockerfiles, Docker Compose, Kubernetes
  manifests, Terraform/HCL and CI pipelines (GitHub Actions, GitLab CI,
  Jenkins) become first-class nodes wired to each other *and to the code they
  run* — e.g. a `CMD ["node","server.js"]` draws an edge into `server.js`, a
  compose `depends_on` connects services, and a code file that imports `pg`
  links to the `postgres` service. Toggle the whole infrastructure layer on/off
  from the top bar (or `I`). See [Infrastructure mapping](#infrastructure-mapping).
- **Framework & datastore recognition** — every node is tagged with the
  frameworks, ORMs, databases, caches and message queues it uses (Express,
  Django, Spring, React, Prisma, SQLAlchemy, GORM, PostgreSQL, Redis, Kafka,
  and more), detected from both dependencies and container images.
- **Live dashboard** — a recursive file watcher re-analyzes the whole project
  on every save (debounced 250ms) and streams the updated graph plus a
  change event over Server-Sent Events. Changed components pulse green,
  their edges flash white with moving "packet" dots, and a toast names the
  changed file.
- **Progressive connections** — every edge is an animated dashed line
  (n8n-style) flowing in the direction of the dependency, with a small
  `n refs` label on aggregated (module-level) edges.
- **Two granularities** — *Modules* view (one node per directory, edges
  carry a reference count) and *Files* view (one node per source file).
  Switch with the toggle in the top bar; each view keeps its own manually
  dragged layout.
- **Scales to large monorepos** — projects above ~300 nodes open a
  *filter-first* scope picker instead of rendering everything at once.
  Filter by language or drill down through subtrees (level by level, e.g.
  `src/main/java` → … → `de/tum/cit/aet/artemis/exam`) to a readable slice.
  On dense slices, edge animation auto-disables to keep the canvas smooth.
- **Component classification** — every node is tagged as one of
  `entrypoint`, `api`, `service`, `data`, `config`, `ui`, `util`, `test`, or
  the `module` fallback, each with a distinct icon and accent color.
  Entrypoints render with the rounded n8n "trigger" card shape.
- **Interactive canvas** — pan (drag background), zoom (scroll wheel,
  cursor-anchored), drag individual nodes, fuzzy search, fit-to-screen, and
  a click-to-open **Inspector** panel showing dependencies, dependents,
  external packages used, and a live source preview (first 60 lines).
- **Navigator minimap** — a VSCode-style overview in the top-right shows the
  whole graph as colored dots with a viewport rectangle; click or drag it to
  jump anywhere instantly instead of scrolling. Collapsible; tucks away while
  the Inspector is open.
- **Power Scrolling** — a top-bar toggle (or `P`) that boosts wheel-zoom
  sensitivity for fast traversal of big graphs.
- **Zero dependencies** — pure Node.js (`http`, `fs`, `path` only) and
  vanilla JS/SVG on the frontend. Nothing to `npm install`.

## Quick start

```sh
# Analyze any project on disk
node server.js /path/to/your/project

# Or run the bundled 5-language demo (Go, Java, Python, C#, JavaScript)
npm run demo
```

Open **http://localhost:4400**. Edit any source file in the analyzed
project — add an import, rename a function, create a file — and watch the
graph re-layout and the affected node/edges pulse within about a second.

Requires **Node.js 18+**. No build step, no `npm install`.

## CLI reference

```
node server.js [projectPath] [--port <n> | -p <n>]
```

| Argument | Default | Description |
|---|---|---|
| `projectPath` | `./demo` | Directory to analyze. Must exist and be a directory; the process exits with an error otherwise. |
| `--port`, `-p` | `4400` | HTTP port for the dashboard and API. |

There is no config file — every run is a fresh analysis of the given path,
kept up to date by the file watcher for the lifetime of the process.

## Architecture

```
┌────────────┐   walk + regex    ┌────────────┐   SSE / JSON   ┌────────────┐
│  codebase  │ ────────────────▶ │  analyzer  │ ─────────────▶ │  dashboard │
│ (any langs)│    fs.watch       │ graph:     │  /api/graph    │  SVG canvas│
│            │ ◀──────────────── │ nodes+edges│  /api/events   │  layout +  │
└────────────┘   change events   │ +modules   │  /api/file     │  animation │
                                  └────────────┘                └────────────┘
```

1. **`src/analyzer.js`** walks the target directory (skipping build output,
   VCS metadata, and dependency folders), reads every recognized source
   file, strips comments, extracts import/include/using statements with
   per-language regexes, resolves each reference to a file inside the
   project when possible, classifies each file into a component type, and
   emits a file-level graph plus a directory-level ("module") roll-up.
2. **`server.js`** runs the analysis once at startup, serves it over a JSON
   API, watches the project recursively with `fs.watch`, and re-runs the
   analysis (debounced) whenever a relevant file changes — broadcasting the
   new graph and a list of changed paths to every connected browser over
   Server-Sent Events.
3. **`public/app.js`** fetches the graph, computes an automatic layered
   layout, renders it as SVG, and reacts to live SSE events by pulsing the
   nodes/edges touched by the most recent change.

## The analyzer

### File discovery

`walk()` in [src/analyzer.js](src/analyzer.js) does an iterative (non-recursive-call)
directory-stack traversal starting at the project root. It:

- Skips any directory in `IGNORED_DIRS`: `node_modules`, `.git`, `.hg`,
  `.svn`, `.idea`, `.vscode`, `__pycache__`, `venv`/`.venv`/`env`, `.tox`,
  `dist`, `build`, `out`, `target`, `bin`, `obj`, `.gradle`, `.mvn`,
  `vendor`, `coverage`, `.next`, `.nuxt`, `.pytest_cache`, `.mypy_cache`,
  `site-packages`, `Pods`, `DerivedData`.
- Skips dotfiles/dot-directories (anything starting with `.`, except the
  root itself) — with a small allowlist so CI configs under `.github`,
  `.gitlab` and `.circleci` (and `.gitlab-ci.yml`) are still discovered.
- Collects two buckets, each ≤ 1.5 MB (`MAX_FILE_BYTES`) to avoid choking on
  generated/minified/vendored blobs: **code files** whose extension is a key
  in the `LANGS` map (see table below), and **infrastructure candidates**
  (Dockerfiles, `*.yml`/`*.yaml`, `*.tf`/`*.tfvars`/`*.hcl`, `Jenkinsfile`) —
  the latter are content-sniffed in [`src/infra.js`](src/infra.js) and dropped
  if they aren't actually infrastructure. See [Infrastructure mapping](#infrastructure-mapping).
- Returns absolute paths, sorted, for deterministic output.

| Extension(s) | Language tag |
|---|---|
| `.js` `.mjs` `.cjs` `.jsx` | `javascript` |
| `.ts` `.tsx` | `typescript` |
| `.py` | `python` |
| `.java` | `java` |
| `.cs` | `csharp` |
| `.go` | `go` |
| `.kt` `.kts` | `kotlin` |
| `.rs` | `rust` |
| `.rb` | `ruby` |
| `.php` | `php` |
| `.c` `.h` | `c` |
| `.cpp` `.cc` `.hpp` | `cpp` |
| `.swift` | `swift` |
| `.scala` | `scala` |
| `.vue` | `vue` |
| `.dart` `.ex`/`.exs` `.clj`/`.cljs` `.lua` `.sh`/`.bash` `.sql` `.pl`/`.pm` `.hs` `.groovy` `.r` | `dart` `elixir` `clojure` `lua` `shell` `sql` `perl` `haskell` `groovy` `r` — recognized and graphed as nodes; import resolution is best-effort |

### Per-language extraction & resolution

Extraction is regex-based (not a full parser — see
[Known limitations](#known-limitations)). Comments are stripped first
(`stripComments`) so commented-out imports don't produce phantom edges.
Each language then gets its own extractor and resolver:

| Language | Extracts | Resolves via |
|---|---|---|
| JS/TS/Vue | `import ... from '...'`, dynamic `import(...)`, `export ... from '...'`, `require('...')` | Relative (`./`, `../`) and root-absolute (`/`) specifiers only, tried against the literal path, then with each of `.js .ts .jsx .tsx .mjs .cjs .vue .json`, then `index.*` inside the path. Bare specifiers (`react`, `@scope/pkg`) are recorded as externals (package name up to the first `/`, or scope+name for `@scope/pkg`), never graphed. |
| Python | `import a.b.c`, `from .rel import x`, `from a.b import x` | Relative imports (leading dots) walk up the directory tree by dot count; absolute imports are tried against the project root and any `src`/`lib`/`app`/`source` directories found in the tree. Tries progressively shorter dotted prefixes as `prefix.py` or `prefix/__init__.py` so `from a.b import c` still resolves if `c` is an attribute, not a submodule. |
| Java / Kotlin / Scala | `package x.y.z`, `import x.y.Z` (incl. `import static` and wildcard `import x.y.*`) | Builds a project-wide map of fully-qualified class name → file (from each file's own `package` + its class-name-from-filename) and a package → files map for wildcard imports. `java.*`, `javax.*`, `jakarta.*`, `kotlin.*`, `scala.*` are treated as stdlib and skipped; anything else unresolved becomes an external (package truncated to 3 segments). |
| C# | `namespace X.Y`, `using X.Y;` (incl. `using static`, aliased `using X = Y;`) | Namespace → files map built from every file's own `namespace` declaration. `System*` and common `Microsoft.AspNetCore`/`Extensions`/`EntityFrameworkCore` namespaces are treated as framework/stdlib unless a matching in-project namespace exists. |
| Go | `package x`, single and block `import (...)` with `"path"` strings | If a `go.mod` exists, its `module` directive strips the prefix from import paths so `demo/gateway/routes` resolves to files whose directory is `gateway/routes`. Paths without a dot in the first segment (i.e. standard library) are ignored; everything else unresolved is recorded as external. |
| Rust | `use crate::a::b`, `use self::...`, `use super::...`, `pub mod a;` | Tried as `<dir>/a.rs`, `<dir>/a/mod.rs`, and the same under `src/`. |
| Ruby | `require_relative '...'`, `require '...'` | `require_relative` resolves relative to the requiring file; `require` is tried under `lib/`, otherwise recorded as external (gem name). |
| PHP | `namespace X\Y;`, `use X\Y;`, `include`/`require` (+ `_once`) | Namespace → files map, matched on the full `use` target or its parent namespace; `include`/`require` string literals are resolved relative to the requiring file. |
| C/C++ | `#include "local.h"` | Tried relative to the including file, then as given, then under `include/` and `src/`. Angle-bracket `#include <...>` (system headers) are intentionally not extracted. |

Anything that doesn't resolve to an in-project file is added to that file's
`externals` set (shown in the Inspector) rather than becoming a graph edge —
Orbit only draws connections it can prove exist inside the codebase.

### Component classification

`classify()` assigns exactly one type per file, checked in this order:

1. **Filename/path rules** (`TYPE_RULES`), tested innermost-out — the
   filename itself first, then each parent directory name from nearest to
   root. This ordering means `gateway/config/config.go` classifies as
   `config` (matched on the immediate parent), not `service` from a
   `gateway`-shaped ancestor further out.
2. **Content rules** — regex signatures like `@RestController`,
   `[ApiController]`, `func main(`, `if __name__ ==`, `@Entity`,
   `CREATE TABLE`, `DbContext`, `gorm.`, etc., checked only if no name rule
   matched.
3. **Fallback** — `.vue`/`.jsx`/`.tsx` files with no other match become
   `ui`; everything else becomes the generic `module` type.

| Type | Icon | Typical name/content match |
|---|---|---|
| `entrypoint` | ⚡ bolt (rounded trigger card) | `main`, `index`, `app`, `program`, `server`, `cmd`; or a literal `main()`/`__main__`/`Main(` function |
| `api` | globe | `controller`, `route`, `router`, `handler`, `endpoint`, `api`; or `@RestController`, `app.get(`, `router.GET`, etc. |
| `service` | gear | `service`, `manager`, `worker`, `processor`, `scheduler`, `client`, `pipeline`, `collector`, etc. |
| `data` | database | `model`, `entity`, `schema`, `repository`, `dao`, `store`, `warehouse`, `db`, `database`, `migration`; or `@Entity`, `CREATE TABLE`, `DbContext`, `sqlalchemy` |
| `config` | sliders | `config`, `settings`, `env`, `setup`, `options`, `constants` |
| `ui` | pencil/screen | `component`, `view`, `page`, `screen`, `widget`, `dashboard`, `form` |
| `util` | wrench | `util(s)`, `helper(s)`, `common`, `shared`, `lib`, `format`, `validator` |
| `test` | flask | `test`, `spec`, `.test.`, `.spec.` |
| `module` | brackets | fallback — no other rule matched |

### Module aggregation

`buildModuleGraph()` groups file nodes by directory (`(root)` for
top-level files) into a second graph used by the **Modules** view:

- Each module node aggregates file count, total line count, a language
  histogram (the plurality language becomes the module's displayed
  language), and a type histogram resolved to one **dominant type** via a
  fixed priority order (`entrypoint > api > service > data > ui > config >
  util > test`, `module` only if nothing else present).
- Edges between two different modules are counted (not just present/absent)
  — the count becomes the `n refs` label in the UI. Intra-module edges are
  dropped (they're implementation detail, not inter-component flow).

### Output shape

`analyzeProject(root)` returns:

```jsonc
{
  "meta": {
    "root": "/abs/path", "name": "project-name",
    "generatedAt": "ISO-8601", "files": 46, "edges": 53, "infra": 21,
    "languages": { "python": 5, "java": 6, "compose": 8, "terraform": 6, "...": 0 }
  },
  "nodes": [
    { "id": "auth-service/src/.../Main.java", "label": "Main.java",
      "dir": "auth-service/src/...", "lang": "java", "type": "entrypoint",
      "domain": "code", "loc": 12, "size": 412, "pkg": "com.demo.auth",
      "externals": [], "tech": [], "out": 3, "in": 0 },
    // Infrastructure nodes carry domain:"infra", a tech list and a meta blob.
    { "id": "docker-compose.yml#postgres", "label": "postgres",
      "dir": "", "lang": "compose", "type": "datastore", "domain": "infra",
      "tech": [ { "id": "postgres", "name": "PostgreSQL", "kind": "database" } ],
      "meta": { "image": "postgres:16", "ports": ["5432:5432"] },
      "kind": "compose service", "out": 0, "in": 4 }
  ],
  "edges": [
    { "source": "a/File.js", "target": "b/Other.js" },
    { "source": "Dockerfile", "target": "server.js", "rel": "runs" },
    { "source": "warehouse.py", "target": "docker-compose.yml#postgres",
      "rel": "connects", "inferred": true }
  ],
  "modules": {
    "nodes": [ { "id": "auth-service/.../service", "label": "service",
      "dir": "...", "files": 2, "loc": 40, "lang": "java", "type": "service",
      "domain": "code", "in": 2, "out": 1 } ],
    "edges": [ { "source": "a/dir", "target": "b/dir", "count": 2 } ]
  }
}
```

## Infrastructure mapping

Beyond source code, Orbit reads the files that *deploy and connect* it, turning
them into infrastructure nodes rendered alongside the code on the same canvas
(dashed, cooler-toned cards). This lives in [`src/infra.js`](src/infra.js) — a
zero-dependency subset parser for YAML, HCL and Dockerfiles plus a technology
signature table — and is invoked by the analyzer after the code pass.

### What is recognized

| Source | Nodes produced | Node type(s) |
| --- | --- | --- |
| **Dockerfile** (`Dockerfile`, `*.dockerfile`) | one per file | `container` |
| **Docker Compose** (`docker-compose.yml`, `compose.yml`) | one per service | `container`, or `datastore` / `cache` / `queue` / `proxy` by image |
| **Kubernetes** (`*.yaml` with `apiVersion`+`kind`) | one per object | `container` (workloads), `proxy` (Service/Ingress), `datastore` (PVC), `config` (ConfigMap/Secret) |
| **Terraform / HCL** (`*.tf`, `*.tfvars`) | one per `resource`/`module`/`data` | `datastore`, `cache`, `queue`, `proxy` or `cloud` by resource type |
| **CI/CD** (`.github/workflows/*`, `.gitlab-ci.yml`, `Jenkinsfile`) | one per pipeline | `pipeline` |

Container images and code dependencies are matched against a signature table to
recognize **databases** (PostgreSQL, MySQL, MongoDB, Elasticsearch, Cassandra,
DynamoDB, …), **caches** (Redis, Memcached), **message queues** (Kafka,
RabbitMQ, NATS, SQS/SNS), **web frameworks** (Express, NestJS, React, Next.js,
Vue, Angular, Django, Flask, FastAPI, Spring, Rails, Laravel, Gin, ASP.NET, …)
and **ORMs** (Prisma, TypeORM, Sequelize, SQLAlchemy, GORM, Hibernate, EF Core).

### Cross-domain edges

The payoff is that infrastructure and code end up in **one connected graph**
rather than two separate diagrams:

- A compose service's `build:` links to the **Dockerfile** it builds from.
- A Dockerfile's `CMD` / `ENTRYPOINT` links to the **code entry file** it runs
  (`node server.js` → `server.js`, `python app.py` → `app.py`).
- Compose `depends_on` connects services to each other; Terraform resources are
  wired by their interpolated references (`aws_db_instance.x` → `aws_db_subnet_group.y`).
- A code file that uses a technology (e.g. imports `pg` / `psycopg2`) links to
  the matching datastore when exactly one instance of it exists — surfaced as an
  `inferred` edge and capped so large repos can't produce a hairball.

### Toggling infrastructure

Infrastructure is shown by default. The **Infra** toggle in the top bar (or the
`I` shortcut) hides or reveals the entire infrastructure layer — nodes and every
edge touching them — in both Modules and Files views. Each infra "language"
(`docker`, `compose`, `kubernetes`, `terraform`, `cicd`) also appears as a
clickable chip in the language bar for filtering.

## The server

[server.js](server.js) is a dependency-free `http` server:

- Runs `analyzeProject()` once at boot and logs a summary line.
- `fs.watch(projectRoot, { recursive: true }, ...)` watches the whole tree;
  each event is filtered through `isRelevant()` (same extension/ignore
  rules as the analyzer) and coalesced into a 250ms debounce window so a
  save-triggered flurry of FS events becomes a single re-analysis and a
  single broadcast.
- Serves static assets from `public/` with path traversal protection
  (`.normalize()` + a prefix check against the resolved `public/` dir).
- Holds open SSE connections in a `Set`; broadcasts write to every open
  response and send a `: ping` comment every 25s to keep proxies/browsers
  from timing out the connection.

## The dashboard

### Layout algorithm

`layout()` in [public/app.js](public/app.js) implements a classic layered
("Sugiyama-style") graph layout, tuned for a left-to-right flow rather than
force-directed placement (so a re-analysis doesn't jitter the whole graph):

1. **Layering** — longest path from each node's dependents, computed with
   cycle-safe DFS coloring (a node mid-recursion contributes depth 0 to
   break cycles rather than recursing forever).
2. **Ordering** — 4 alternating forward/backward barycenter passes, sorting
   each layer by the average column-position of its neighbors in the
   adjacent layer, to reduce edge crossings.
3. **Coordinates** — each layer is spaced `X_GAP` (250px) apart
   horizontally; nodes within a layer are spaced `Y_GAP` (160px) apart
   vertically and the whole layer is centered against the tallest layer.

Manually dragged positions are preserved per-view (`state.positions`, keyed
by `modules`/`files`) and take priority over the computed layout on
re-render, so exploring one view doesn't disturb the other and a live
re-analysis doesn't undo your arrangement.

### Rendering

Everything is hand-built SVG (no charting library):

- **Edges** are cubic Bézier paths between the source's right-center port
  and the target's left-center port; a dashed stroke animates via CSS
  `stroke-dashoffset` to read as flowing data. Back-edges (target left of
  or equal to source) route below both nodes instead of doubling back
  through them.
- **Nodes** are rounded-rect cards (or the asymmetric "trigger" shape for
  entrypoints) with a centered 24-unit-viewbox icon per type, an input port
  (pill) and output port (circle), a small colored strip encoding the
  component type, a language-colored dot in the corner, and text labels
  below the card (name + file/line summary).
- **Hot state** — an edge touching the selected node, or touching a file
  changed by the live watcher, gets a brighter stroke, a drop-shadow glow,
  a faster dash animation, and an `<animateMotion>`-driven particle that
  physically travels along the path.

### Interactions & keyboard shortcuts

| Action | How |
|---|---|
| Pan | Drag empty canvas |
| Zoom | Mouse wheel (zooms toward cursor position) |
| Jump anywhere | Click or drag on the Navigator minimap (top-right) |
| Faster zoom | Toggle **Power Scroll** in the top bar, or press `P` |
| Move a node | Drag the node card |
| Select / inspect | Click a node |
| Deselect | Click empty canvas, or `Esc` |
| Search/filter | Type in the search box, or press `/` to focus it |
| Fit graph to screen | Click **Fit**, or press `f` |
| Switch granularity | **Modules** / **Files** toggle in the top bar |
| Show/hide infrastructure | Toggle **Infra** in the top bar, or press `i` |

The chrome is organized into a fixed **top bar** (logo + project name · search +
Modules/Files · Fit + Infra + Power Scroll + LIVE status) and a **sub-toolbar**
(component/connection counts · language filter chips · subtree drill-down),
leaving the entire area below for the graph. The **Navigator minimap** and the
**Inspector** share the top-right corner — the minimap is shown for navigation
and hides while the Inspector is open.

Selecting a node dims everything except itself and its direct
neighbors, and opens the **Inspector** (right panel) showing: type + language
badges, file/line/size stats, the dependency and dependent lists (click any
entry to jump to that node), detected tech (frameworks/databases), external
packages used, and — in Files view — a live-fetched preview of the first 60
lines of source. Infrastructure nodes additionally show their kind, image,
ports and resource type.

### Filter-first scaling

Rendering thousands of animated SVG nodes at once blanks the canvas, so
Orbit caps what it draws:

- If the active view has more than **`SCOPE_THRESHOLD`** (300) nodes and no
  filter is set, the graph is replaced by a **scope picker** — pick a
  language or a starting subtree to render only that slice.
- The **subtree dropdown is a drill-down**: it always lists the immediate
  child directories of the current path (with file counts) plus an "up a
  level" entry, so a deep monorepo can be narrowed one segment at a time.
  The active language/path filters show as removable pills.
- Language chips in the top bar double as one-click language filters.
- Above **`MOTION_EDGE_LIMIT`** (500) edges in a slice, the flowing-dash
  animation and packet particles are dropped (a `reduce-motion` class on the
  canvas) so panning/zooming stays responsive; edges are still drawn.

Both thresholds are constants at the top of [public/app.js](public/app.js).
Small projects (like the demo) never hit them and render whole, with no
filter UI shown.

### Live updates

The frontend opens `EventSource('/api/events')` on load and listens for:

- `hello` — initial handshake; flips the **LIVE** badge on.
- `graph` — a full replacement graph (sent after every re-analysis);
  triggers a re-render that preserves your current pan/zoom/selection/drag
  state.
- `activity` — `{ changed: [...paths], at: timestamp }`; drives the toast
  notification and the 4-second pulse effect on the affected node(s) and
  their edges (mapped to the enclosing module if you're in Modules view).

If the connection drops, the badge flips to **RECONNECTING** and the client
retries every 2 seconds.

## HTTP API reference

| Endpoint | Method | Response |
|---|---|---|
| `/api/graph` | GET | The full graph JSON (see [Output shape](#output-shape)). |
| `/api/file?path=<rel>` | GET | `{ path, lines, modified, preview, truncated }` — first 60 lines of a source file, rejecting any path outside the project root or with a disallowed extension (400) or that doesn't exist (404). |
| `/api/events` | GET (SSE) | `text/event-stream` of `hello` / `graph` / `activity` events, see [Live updates](#live-updates). |
| `/` and other paths | GET | Static files from `public/`, path-traversal protected. |

## Project structure

```
orbit/
├── server.js              # HTTP server, SSE broadcast, file watcher
├── src/
│   ├── analyzer.js        # Multi-language walk/extract/resolve/classify
│   └── infra.js           # Docker/Compose/K8s/Terraform/CI + tech signatures
├── public/
│   ├── index.html         # Dashboard shell
│   ├── style.css          # n8n-style dark theme, dot grid, animations
│   └── app.js             # Layout engine, SVG rendering, interactions, SSE client
├── demo/                  # Bundled polyglot sample project + infra (see below)
├── package.json
├── .claude/launch.json    # Preview-tool launch config (npm run demo)
└── README.md
```

## The bundled demo

`demo/` is a small polyglot system used for development and screenshots —
5 code languages plus a full infrastructure layer:

| Service | Language | Shape |
|---|---|---|
| `gateway/` | Go | `main.go` → `routes/` (api) → `clients/` (service) + `config/` (config) |
| `auth-service/` | Java | `Main.java` (entrypoint) → `api/AuthController` → `service/{User,Token}Service` → `repo/UserRepository` + `model/User` |
| `analytics/` | Python | `app.py` (entrypoint) → `pipeline.py` (service) → `collectors/events.py` + `storage/warehouse.py` (data) + `metrics.py` |
| `billing/` | C# | `Program.cs` (entrypoint) → `Api/InvoiceController` → `Services/InvoiceService` → `Data/BillingContext` + `Models/Invoice` |
| `web/` | JavaScript | `index.js` (entrypoint) → `api/client.js` + `components/Dashboard.js` → `components/InvoiceTable.js` → `utils/format.js` |

Its infrastructure layer exercises every recognizer: a `docker-compose.yml`
(services + `postgres`/`redis`/`kafka`), per-service `Dockerfile`s that link
back to each code entrypoint, Kubernetes manifests (`k8s/gateway.yaml`),
Terraform (`infra/main.tf`) and a GitHub Actions workflow — plus a few Python
files that import `psycopg2` / `redis` / `kafka` so the code-to-datastore edges
light up. All told: 46 components and 53 connections.

Run it with `npm run demo` (equivalent to `node server.js demo`).

## Extending Orbit

**Add a language**: add its extension(s) to `LANGS` in
[src/analyzer.js](src/analyzer.js), write an `extractX(src)` function that
returns the raw reference strings found in the (comment-stripped) source,
and add a resolution branch in the main loop of `analyzeProject()` that
turns each reference into either an in-project relative path (`addDep`) or
an external package name (`info.externals.add`).

**Adjust classification**: edit the `TYPE_RULES` array — order matters,
each rule is tried filename-first then directory-outward; add a `content`
regex for signature-based detection when filenames alone aren't
distinctive enough (mirrors how `entrypoint` detects `func main(`/
`__main__`/`Main(` across languages that don't share a naming convention).

**Adjust ignored directories**: edit `IGNORED_DIRS` in
`src/analyzer.js` — the same set is imported by `server.js` for the file
watcher, so both stay in sync automatically.

**Change layout spacing/behavior**: `X_GAP`/`Y_GAP`/`NODE_W`/`NODE_H` at the
top of `public/app.js` control card size and spacing; `layout()` itself is
a self-contained Sugiyama-style implementation you can swap for a different
algorithm without touching rendering code, since it only needs to return an
`id -> {x, y}` map.

## Known limitations

- **Regex-based, not a real parser.** Extraction is tuned for common,
  idiomatic import styles per language, not exhaustive language grammars.
  Unusual constructs (computed dynamic imports, reflection-based loading,
  preprocessor macros that generate `#include`, string-concatenated
  `require`) won't be detected.
- **Static analysis only.** Orbit shows what *could* connect based on
  declared dependencies, not runtime call graphs, actual network calls, or
  conditional/dead code paths.
- **No cross-language edges.** Two services that only talk over HTTP/RPC
  (like `gateway` calling `auth-service` in the demo) are separate,
  disconnected subgraphs — Orbit doesn't infer wire-level API contracts,
  only source-level `import`/`use`/`include` relationships.
- **Standard library / framework imports are not graphed** by design
  (`java.*`, `System.*`, Go's stdlib, etc.) — only in-project files become
  edges; everything else is surfaced as an external-package chip in the
  Inspector instead.
- **Large binary or minified files are skipped** (>1.5MB), and generated/
  vendored directories are excluded by name — a renamed vendor folder
  outside `IGNORED_DIRS` would still be scanned.

## Troubleshooting

| Symptom | Likely cause / fix |
|---|---|
| "project path is not a directory" on startup | Check the path argument; it must exist and be a directory, not a file. |
| Blank page on a large project | Expected before you pick a scope — projects over 300 nodes show the filter-first scope picker; choose a language or subtree. If even the top bar is missing, it's usually the port issue below. |
| Server crashes with `EADDRINUSE` / blank page | Another Orbit (e.g. an earlier run) already holds port 4400. Run with `--port 4401`, or free it: `lsof -ti tcp:4400 \| xargs kill`. |
| Empty canvas / "No components found" | The target directory has no files with a recognized extension, or everything is inside an ignored directory (e.g. you pointed it at `node_modules`). |
| **LIVE** badge shows **RECONNECTING** | The server process died or the port is unreachable; check the terminal running `server.js` for errors. |
| Edits don't trigger updates | Confirm the changed file's extension is in the supported list and isn't under an ignored directory; `fs.watch(recursive:true)` has platform quirks — this is well-supported on macOS/Windows and on Linux kernels with `inotify` recursive support. |
| A dependency I know exists isn't graphed | It may be an external package (check the Inspector's "External packages" section) or use an import style the current regex extractor doesn't recognize — see [Extending Orbit](#extending-orbit). |
