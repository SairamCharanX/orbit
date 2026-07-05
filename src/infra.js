'use strict';
/**
 * Orbit infrastructure analyzer.
 *
 * Complements the source-code analyzer by recognizing infrastructure files —
 * Docker, Docker Compose, Kubernetes, Helm, Terraform and CI/CD pipelines —
 * turning them into first-class nodes and connecting them to each other and,
 * where possible, to the application code they run (e.g. a Dockerfile's
 * `CMD ["node","server.js"]` becomes an edge into server.js).
 *
 * It also recognizes frameworks, databases, caches and message queues from
 * both application dependencies and container images, so a node can be tagged
 * "uses PostgreSQL / Express" and a `postgres:16` compose service can be wired
 * to the code that talks to it.
 *
 * Zero dependencies — a small YAML/HCL/Dockerfile subset parser, tuned for
 * dependency mapping rather than full spec compliance.
 */

const path = require('path');

// Dot-directories/files worth descending into for CI/infra despite the
// analyzer's default "skip anything starting with a dot" rule.
const INFRA_DOT_DIRS = new Set(['.github', '.gitlab', '.circleci']);
const INFRA_DOT_FILES = new Set(['.gitlab-ci.yml', '.gitlab-ci.yaml']);

// ---------------------------------------------------------------------------
// Candidate detection (filename-only — content is sniffed later)
// ---------------------------------------------------------------------------

function isInfraCandidate(name) {
  const lower = name.toLowerCase();
  if (lower === 'dockerfile' || lower.startsWith('dockerfile.') || lower.endsWith('.dockerfile')) return true;
  if (lower === 'jenkinsfile') return true;
  if (INFRA_DOT_FILES.has(lower)) return true;
  const ext = path.extname(lower);
  return ext === '.tf' || ext === '.tfvars' || ext === '.hcl' ||
         ext === '.yml' || ext === '.yaml';
}

// The eight infra node types Orbit renders (each has an icon + color in the UI).
const INFRA_TYPES = ['container', 'datastore', 'cache', 'queue', 'proxy', 'cloud', 'pipeline', 'infra'];

// ---------------------------------------------------------------------------
// Minimal YAML parser (subset: maps, lists, scalars, block scalars, multi-doc)
// ---------------------------------------------------------------------------

function stripYamlComment(s) {
  let inS = false, inD = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "'" && !inD) inS = !inS;
    else if (c === '"' && !inS) inD = !inD;
    else if (c === '#' && !inS && !inD && (i === 0 || /\s/.test(s[i - 1]))) return s.slice(0, i);
  }
  return s;
}

function tokenizeYaml(raw) {
  const out = [];
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const noTabs = line.replace(/\t/g, '  ');
    const noComment = stripYamlComment(noTabs);
    if (!noComment.trim()) continue;
    out.push({ indent: noComment.match(/^ */)[0].length, content: noComment.trim() });
  }
  return out;
}

function unquote(s) {
  s = s.trim();
  if ((s[0] === '"' && s[s.length - 1] === '"') || (s[0] === "'" && s[s.length - 1] === "'")) {
    return s.slice(1, -1);
  }
  return s;
}

function parseScalar(s) {
  s = s.trim();
  if (s === '') return null;
  if (s[0] === '[') {
    return s.slice(1, s.lastIndexOf(']') === -1 ? undefined : s.lastIndexOf(']'))
      .split(',').map(x => x.trim()).filter(Boolean).map(unquote);
  }
  if (s[0] === '{') return {};  // inline maps not needed for our field access
  if (s === 'true') return true;
  if (s === 'false') return false;
  if (s === 'null' || s === '~') return null;
  return unquote(s);
}

function parseYamlLevel(lines, start, indent) {
  const first = lines[start];
  if (!first) return [null, start];
  const isList = first.content === '-' || first.content.startsWith('- ');

  if (isList) {
    const arr = [];
    let i = start;
    while (i < lines.length) {
      const ln = lines[i];
      if (ln.indent < indent) break;
      if (ln.indent > indent) { i++; continue; }
      if (ln.content !== '-' && !ln.content.startsWith('- ')) break;
      const after = ln.content.slice(1).trim();
      if (after === '') {
        const cs = i + 1;
        if (cs < lines.length && lines[cs].indent > indent) {
          const [child, next] = parseYamlLevel(lines, cs, lines[cs].indent);
          arr.push(child); i = next;
        } else { arr.push(null); i++; }
      } else if (/^[^:\s][^:]*:(\s|$)/.test(after)) {
        // "- key: val" — item is a map that may continue on deeper lines.
        const sub = [{ indent: indent + 2, content: after }];
        let j = i + 1;
        while (j < lines.length && lines[j].indent > indent) { sub.push(lines[j]); j++; }
        const [child] = parseYamlLevel(sub, 0, indent + 2);
        arr.push(child); i = j;
      } else {
        arr.push(parseScalar(after)); i++;
      }
    }
    return [arr, i];
  }

  const map = {};
  let i = start;
  while (i < lines.length) {
    const ln = lines[i];
    if (ln.indent < indent) break;
    if (ln.indent > indent) { i++; continue; }
    const ci = ln.content.indexOf(':');
    if (ci === -1) { i++; continue; }
    const key = unquote(ln.content.slice(0, ci).trim());
    const rest = ln.content.slice(ci + 1).trim();
    if (rest === '') {
      const cs = i + 1;
      if (cs < lines.length && lines[cs].indent > indent) {
        const [child, next] = parseYamlLevel(lines, cs, lines[cs].indent);
        map[key] = child; i = next;
      } else { map[key] = null; i++; }
    } else if (/^[|>][+-]?\d*$/.test(rest)) {
      const buf = []; let j = i + 1;
      while (j < lines.length && lines[j].indent > indent) { buf.push(lines[j].content); j++; }
      map[key] = buf.join('\n'); i = j;
    } else {
      map[key] = parseScalar(rest); i++;
    }
  }
  return [map, i];
}

function parseYamlDocs(src) {
  const docs = [];
  for (const raw of src.split(/^(?:---|\.\.\.)\s*$/m)) {
    const lines = tokenizeYaml(raw);
    if (!lines.length) continue;
    const [val] = parseYamlLevel(lines, 0, lines[0].indent);
    if (val && typeof val === 'object' && Object.keys(val).length) docs.push(val);
  }
  return docs;
}

// ---------------------------------------------------------------------------
// Technology signatures — frameworks, databases, caches, queues, runtimes.
// `kind` drives icon/category; database|cache|queue kinds can be wired to a
// matching infra datastore. `id` is the shared key that links code to infra.
// ---------------------------------------------------------------------------

const TECH_SIGNATURES = [
  // Databases
  { id: 'postgres', name: 'PostgreSQL', kind: 'database', re: /(^|[^a-z])(pg|node-postgres|postgres(ql)?|psycopg2?|pgx|npgsql|lib\/pq|jackc)([^a-z]|$)/i },
  { id: 'mysql', name: 'MySQL', kind: 'database', re: /(mysql|mariadb|pymysql|mysql2|mysql-connector)/i },
  { id: 'mongodb', name: 'MongoDB', kind: 'database', re: /(mongo(db)?|mongoose|pymongo|mgo)/i },
  { id: 'sqlite', name: 'SQLite', kind: 'database', re: /sqlite/i },
  { id: 'elasticsearch', name: 'Elasticsearch', kind: 'database', re: /(elasticsearch|@elastic|opensearch)/i },
  { id: 'cassandra', name: 'Cassandra', kind: 'database', re: /(cassandra|scylla|gocql)/i },
  { id: 'dynamodb', name: 'DynamoDB', kind: 'database', re: /dynamodb/i },
  { id: 'clickhouse', name: 'ClickHouse', kind: 'database', re: /clickhouse/i },
  { id: 'cockroachdb', name: 'CockroachDB', kind: 'database', re: /cockroach/i },
  // Caches
  { id: 'redis', name: 'Redis', kind: 'cache', re: /(redis|ioredis|go-redis)/i },
  { id: 'memcached', name: 'Memcached', kind: 'cache', re: /memcache/i },
  // Message queues / streaming
  { id: 'kafka', name: 'Kafka', kind: 'queue', re: /kafka/i },
  { id: 'rabbitmq', name: 'RabbitMQ', kind: 'queue', re: /(amqp|amqplib|pika|rabbit)/i },
  { id: 'nats', name: 'NATS', kind: 'queue', re: /(^|[^a-z])nats([^a-z]|$)/i },
  { id: 'sqs', name: 'SQS', kind: 'queue', re: /(sqs|sns)/i },
  { id: 'pulsar', name: 'Pulsar', kind: 'queue', re: /pulsar/i },
  // Web frameworks
  { id: 'express', name: 'Express', kind: 'framework', re: /(^|[^a-z])express([^a-z]|$)/i },
  { id: 'nestjs', name: 'NestJS', kind: 'framework', re: /@nestjs/i },
  { id: 'react', name: 'React', kind: 'framework', re: /(^|[^a-z])react(-dom)?([^a-z]|$)/i },
  { id: 'nextjs', name: 'Next.js', kind: 'framework', re: /(^|[^a-z])next([^a-z]|$)/i },
  { id: 'vue', name: 'Vue', kind: 'framework', re: /(^|[^a-z])(vue|nuxt)([^a-z]|$)/i },
  { id: 'angular', name: 'Angular', kind: 'framework', re: /@angular/i },
  { id: 'svelte', name: 'Svelte', kind: 'framework', re: /svelte/i },
  { id: 'django', name: 'Django', kind: 'framework', re: /django/i },
  { id: 'flask', name: 'Flask', kind: 'framework', re: /(^|[^a-z])flask([^a-z]|$)/i },
  { id: 'fastapi', name: 'FastAPI', kind: 'framework', re: /fastapi|starlette|uvicorn/i },
  { id: 'spring', name: 'Spring', kind: 'framework', re: /springframework|spring-boot|springboot/i },
  { id: 'rails', name: 'Rails', kind: 'framework', re: /(rails|actionpack|activerecord)/i },
  { id: 'laravel', name: 'Laravel', kind: 'framework', re: /(laravel|illuminate)/i },
  { id: 'symfony', name: 'Symfony', kind: 'framework', re: /symfony/i },
  { id: 'gin', name: 'Gin', kind: 'framework', re: /gin-gonic/i },
  { id: 'echo', name: 'Echo', kind: 'framework', re: /labstack\/echo/i },
  { id: 'fiber', name: 'Fiber', kind: 'framework', re: /gofiber/i },
  { id: 'aspnet', name: 'ASP.NET', kind: 'framework', re: /Microsoft\.AspNetCore|aspnet/i },
  { id: 'graphql', name: 'GraphQL', kind: 'framework', re: /graphql/i },
  // ORMs / data layers
  { id: 'prisma', name: 'Prisma', kind: 'orm', re: /prisma/i },
  { id: 'sequelize', name: 'Sequelize', kind: 'orm', re: /sequelize/i },
  { id: 'typeorm', name: 'TypeORM', kind: 'orm', re: /typeorm/i },
  { id: 'sqlalchemy', name: 'SQLAlchemy', kind: 'orm', re: /sqlalchemy|alembic/i },
  { id: 'gorm', name: 'GORM', kind: 'orm', re: /gorm/i },
  { id: 'hibernate', name: 'Hibernate/JPA', kind: 'orm', re: /(hibernate|persistence|jakarta\.persistence)/i },
  { id: 'efcore', name: 'EF Core', kind: 'orm', re: /EntityFrameworkCore/i },
];

const KIND_TO_INFRA_TYPE = { database: 'datastore', cache: 'cache', queue: 'queue' };

function detectTech(externals) {
  if (!externals || !externals.length) return [];
  const found = new Map();
  for (const ext of externals) {
    for (const sig of TECH_SIGNATURES) {
      if (sig.re.test(ext) && !found.has(sig.id)) {
        found.set(sig.id, { id: sig.id, name: sig.name, kind: sig.kind });
      }
    }
  }
  return [...found.values()];
}

// ---------------------------------------------------------------------------
// Container image recognition → { name, type (infra node type), id, kind }
// ---------------------------------------------------------------------------

const IMAGE_RULES = [
  { re: /(^|\/)(postgres|postgis)(:|$)/, type: 'datastore', id: 'postgres', name: 'PostgreSQL', kind: 'database' },
  { re: /(^|\/)(mysql|mariadb|percona)(:|$)/, type: 'datastore', id: 'mysql', name: 'MySQL', kind: 'database' },
  { re: /(^|\/)mongo(:|$)/, type: 'datastore', id: 'mongodb', name: 'MongoDB', kind: 'database' },
  { re: /(elasticsearch|opensearch)/, type: 'datastore', id: 'elasticsearch', name: 'Elasticsearch', kind: 'database' },
  { re: /(cassandra|scylla)/, type: 'datastore', id: 'cassandra', name: 'Cassandra', kind: 'database' },
  { re: /cockroach/, type: 'datastore', id: 'cockroachdb', name: 'CockroachDB', kind: 'database' },
  { re: /clickhouse/, type: 'datastore', id: 'clickhouse', name: 'ClickHouse', kind: 'database' },
  { re: /(^|\/)minio(:|$)/, type: 'datastore', id: 'minio', name: 'MinIO', kind: 'database' },
  { re: /(^|\/)redis(:|$)/, type: 'cache', id: 'redis', name: 'Redis', kind: 'cache' },
  { re: /memcached/, type: 'cache', id: 'memcached', name: 'Memcached', kind: 'cache' },
  { re: /(kafka|redpanda)/, type: 'queue', id: 'kafka', name: 'Kafka', kind: 'queue' },
  { re: /rabbitmq/, type: 'queue', id: 'rabbitmq', name: 'RabbitMQ', kind: 'queue' },
  { re: /(^|\/)nats(:|$)/, type: 'queue', id: 'nats', name: 'NATS', kind: 'queue' },
  { re: /pulsar/, type: 'queue', id: 'pulsar', name: 'Pulsar', kind: 'queue' },
  { re: /(^|\/)nginx(:|$)/, type: 'proxy', id: 'nginx', name: 'nginx', kind: 'proxy' },
  { re: /traefik/, type: 'proxy', id: 'traefik', name: 'Traefik', kind: 'proxy' },
  { re: /envoy/, type: 'proxy', id: 'envoy', name: 'Envoy', kind: 'proxy' },
  { re: /haproxy/, type: 'proxy', id: 'haproxy', name: 'HAProxy', kind: 'proxy' },
  { re: /(^|\/)caddy(:|$)/, type: 'proxy', id: 'caddy', name: 'Caddy', kind: 'proxy' },
  { re: /(^|\/)kong(:|$)/, type: 'proxy', id: 'kong', name: 'Kong', kind: 'proxy' },
  { re: /(prometheus|grafana|jaeger|zipkin|loki)/, type: 'infra', id: 'observability', name: 'Observability', kind: 'infra' },
  { re: /(consul|vault|etcd|zookeeper)/, type: 'infra', id: 'coordination', name: 'Coordination', kind: 'infra' },
];

// Base images that indicate a runtime rather than a service.
const RUNTIME_IMAGE = /(^|\/)(node|python|golang|openjdk|eclipse-temurin|amazoncorretto|ruby|php|dotnet|rust|alpine|ubuntu|debian|busybox|distroless|nginx-unprivileged)(:|$|@)/i;

function normalizeImage(image) {
  if (!image) return '';
  // Drop digest and tag, keep repository path for matching.
  let s = String(image).split('@')[0];
  const lastColon = s.lastIndexOf(':');
  const lastSlash = s.lastIndexOf('/');
  if (lastColon > lastSlash) s = s.slice(0, lastColon);
  return s.toLowerCase();
}

function imageToTech(image) {
  const norm = normalizeImage(image);
  for (const rule of IMAGE_RULES) {
    if (rule.re.test(norm) || rule.re.test(norm + ':')) {
      return { type: rule.type, id: rule.id, name: rule.name, kind: rule.kind };
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// YAML content sniffing → which kind of infra file is this?
// ---------------------------------------------------------------------------

function sniffYaml(rel, docs, src) {
  const base = path.basename(rel).toLowerCase();
  if (/^(docker-)?compose(\.[\w-]+)?\.ya?ml$/.test(base)) return 'compose';
  if (docs.some(d => d && d.services && typeof d.services === 'object' &&
      !d.apiVersion && Object.values(d.services).some(s => s && (s.image || s.build)))) return 'compose';
  if (docs.some(d => d && d.apiVersion && d.kind)) return 'kubernetes';
  if (base === 'chart.yaml' || base === 'values.yaml' || /\/templates\//.test(rel.replace(/\\/g, '/'))) return 'helm';
  if (docs.some(d => d && d.on && d.jobs)) return 'cicd';                 // GitHub Actions
  if (/(^|\/)\.github\/workflows\//.test(rel.replace(/\\/g, '/'))) return 'cicd';
  if (base === '.gitlab-ci.yml' || base === '.gitlab-ci.yaml') return 'cicd';
  if (docs.some(d => d && (d.stages || d.pipelines))) return 'cicd';
  return null;
}

// ---------------------------------------------------------------------------
// Per-kind extractors — each returns { nodes, links } where links are
// resolved after all nodes exist. localId is relative to the file.
// ---------------------------------------------------------------------------

function nodeId(rel, local) { return local ? rel + '#' + local : rel; }

function extractCompose(rel, docs) {
  const nodes = [], links = [];
  const dir = path.dirname(rel);
  for (const doc of docs) {
    const services = doc.services || doc;
    if (!services || typeof services !== 'object') continue;
    for (const [name, svc] of Object.entries(services)) {
      if (!svc || typeof svc !== 'object') continue;
      if (name === 'version' || name === 'networks' || name === 'volumes') continue;
      const id = nodeId(rel, name);
      let type = 'container', tech = [], image = svc.image || '';
      if (image) {
        const t = imageToTech(image);
        if (t) { type = t.type; tech = [{ id: t.id, name: t.name, kind: t.kind }]; }
      }
      const meta = {};
      if (image) meta.image = image;
      if (svc.ports) meta.ports = [].concat(svc.ports).map(String).slice(0, 8);
      nodes.push({ id, label: name, dir, type, tech, meta, kind: 'compose service' });

      // build: link to the Dockerfile it builds from.
      if (svc.build) {
        let ctx = '.', dfName = 'Dockerfile';
        if (typeof svc.build === 'string') ctx = svc.build;
        else { ctx = svc.build.context || '.'; dfName = svc.build.dockerfile || 'Dockerfile'; }
        const dfRel = path.normalize(path.join(dir, ctx, dfName)).split(path.sep).join('/');
        links.push({ from: id, toFile: dfRel, rel: 'builds' });
      }
      // depends_on: link to sibling services.
      let deps = svc.depends_on;
      if (deps && !Array.isArray(deps) && typeof deps === 'object') deps = Object.keys(deps);
      for (const dep of [].concat(deps || [])) {
        if (dep) links.push({ from: id, to: nodeId(rel, dep), rel: 'depends_on' });
      }
    }
  }
  return { nodes, links };
}

function extractKubernetes(rel, docs) {
  const nodes = [], links = [];
  const dir = path.dirname(rel);
  const WORKLOAD = /^(Deployment|StatefulSet|DaemonSet|ReplicaSet|Pod|Job|CronJob|Rollout)$/;
  for (const doc of docs) {
    if (!doc || !doc.kind) continue;
    const name = (doc.metadata && doc.metadata.name) || doc.kind.toLowerCase();
    const id = nodeId(rel, doc.kind + '/' + name);
    let type = 'infra', tech = [];
    if (WORKLOAD.test(doc.kind)) type = 'container';
    else if (doc.kind === 'Service' || doc.kind === 'Ingress' || doc.kind === 'Gateway') type = 'proxy';
    else if (doc.kind === 'ConfigMap' || doc.kind === 'Secret') type = 'config';
    else if (doc.kind === 'PersistentVolumeClaim' || doc.kind === 'PersistentVolume') type = 'datastore';
    // Container images from the pod spec.
    const containers = findContainers(doc);
    for (const c of containers) {
      if (!c || !c.image) continue;
      const t = imageToTech(c.image);
      if (t) { tech.push({ id: t.id, name: t.name, kind: t.kind }); if (type === 'container') type = t.type; }
    }
    nodes.push({ id, label: name, dir, type, tech, meta: { kubeKind: doc.kind }, kind: 'k8s ' + doc.kind });
  }
  return { nodes, links };
}

function findContainers(doc) {
  // Walk to spec.template.spec.containers or spec.containers.
  const spec = doc.spec || {};
  if (Array.isArray(spec.containers)) return spec.containers;
  const tmpl = spec.template && spec.template.spec;
  if (tmpl && Array.isArray(tmpl.containers)) return tmpl.containers;
  const jobTmpl = spec.jobTemplate && spec.jobTemplate.spec &&
    spec.jobTemplate.spec.template && spec.jobTemplate.spec.template.spec;
  if (jobTmpl && Array.isArray(jobTmpl.containers)) return jobTmpl.containers;
  return [];
}

function extractDockerfile(rel, src) {
  const dir = path.dirname(rel);
  const tech = [];
  const stages = new Set();
  let baseImage = '';
  const entryHints = [];
  for (const raw of src.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    let m;
    if ((m = /^FROM\s+(\S+)(?:\s+AS\s+(\S+))?/i.exec(line))) {
      if (!/^\$/.test(m[1]) && !stages.has(m[1].toLowerCase())) {
        baseImage = baseImage || m[1];
        if (!RUNTIME_IMAGE.test(m[1])) {
          const t = imageToTech(m[1]);
          if (t) tech.push({ id: t.id, name: t.name, kind: t.kind });
        }
      }
      if (m[2]) stages.add(m[2].toLowerCase());
    } else if (/^(CMD|ENTRYPOINT)\b/i.test(line)) {
      const re = /[\w./@-]+\.(?:js|mjs|cjs|ts|py|rb|php|go|java|rs|sh)/g;
      let f;
      while ((f = re.exec(line))) entryHints.push(f[0]);
    }
  }
  const label = dir && dir !== '.' ? path.basename(dir) + '/Dockerfile' : 'Dockerfile';
  const node = { id: rel, label, dir, type: 'container', tech, meta: baseImage ? { image: baseImage } : {}, kind: 'Dockerfile' };
  return { nodes: [node], links: [], entryHints: { from: rel, hints: entryHints, dir } };
}

const TF_TYPE_RULES = [
  { re: /(rds|_db_|database|sql|spanner|bigtable|firestore|documentdb|dynamodb|elasticache_replication|neptune)/, type: 'datastore' },
  { re: /(s3_bucket|storage_bucket|blob|_disk|_volume|efs|filestore|gcs)/, type: 'datastore' },
  { re: /(elasticache|memcache|redis)/, type: 'cache' },
  { re: /(sqs|sns|kinesis|pubsub|kafka|_mq|servicebus|eventhub)/, type: 'queue' },
  { re: /(_lb|alb|elb|_gateway|cloudfront|api_gateway|apigatewayv2|load_balancer|front_door|traffic_manager)/, type: 'proxy' },
];

function tfType(resType) {
  for (const r of TF_TYPE_RULES) if (r.re.test(resType)) return r.type;
  return 'cloud';
}

function extractTerraform(rel, src) {
  const dir = path.dirname(rel);
  const nodes = [], links = [];
  const localIds = new Map();  // "type.name" / "module.name" -> node id
  // Match resource / module blocks and capture their bodies (brace-matched).
  const re = /(resource|module|data)\s+"([^"]+)"(?:\s+"([^"]+)")?\s*\{/g;
  let m;
  while ((m = re.exec(src))) {
    const kind = m[1];
    const a = m[2], b = m[3];
    // Find the matching closing brace for the block body.
    let depth = 1, i = re.lastIndex;
    while (i < src.length && depth > 0) {
      if (src[i] === '{') depth++;
      else if (src[i] === '}') depth--;
      i++;
    }
    const body = src.slice(re.lastIndex, i - 1);
    let localKey, label, type;
    if (kind === 'module') { localKey = 'module.' + a; label = a; type = 'cloud'; }
    else if (kind === 'data') { localKey = 'data.' + a + '.' + b; label = b || a; type = tfType(a); }
    else { localKey = a + '.' + b; label = b || a; type = tfType(a); }
    const id = nodeId(rel, localKey);
    localIds.set(localKey, id);
    const resType = kind === 'module' ? 'module' : a;
    nodes.push({ id, label, dir, type, tech: [], meta: { resourceType: resType }, kind: 'terraform ' + kind, _body: body });
  }
  // Resolve references between resources in the same file.
  for (const node of nodes) {
    const refs = new Set();
    const rre = /\b([a-z][a-z0-9_]+)\.([a-z0-9_]+)(?:\.[a-z0-9_]+)?/gi;
    let r;
    while ((r = rre.exec(node._body))) {
      const t = r[1].toLowerCase(), n = r[2];
      if (['var', 'local', 'each', 'count', 'self', 'path', 'terraform'].includes(t)) continue;
      for (const cand of [t + '.' + n, 'module.' + n, 'data.' + t + '.' + n]) {
        if (localIds.has(cand) && localIds.get(cand) !== node.id) refs.add(localIds.get(cand));
      }
    }
    for (const to of refs) links.push({ from: node.id, to, rel: 'references' });
    delete node._body;
  }
  return { nodes, links };
}

function extractPipeline(rel, docs, src) {
  const dir = path.dirname(rel);
  const base = path.basename(rel);
  let label = base.replace(/\.(ya?ml)$/, '');
  let jobs = 0;
  for (const doc of docs) {
    if (doc && doc.name && typeof doc.name === 'string') label = doc.name;
    if (doc && doc.jobs && typeof doc.jobs === 'object') jobs += Object.keys(doc.jobs).length;
    if (doc && doc.stages && Array.isArray(doc.stages)) jobs += doc.stages.length;
  }
  const node = { id: rel, label, dir, type: 'pipeline', tech: [], meta: jobs ? { jobs } : {}, kind: 'CI/CD pipeline' };
  return { nodes: [node], links: [] };
}

// ---------------------------------------------------------------------------
// Orchestration: parse every infra file, then resolve links + cross-domain
// edges into application code.
// ---------------------------------------------------------------------------

/**
 * @param infraFiles  [{ rel, src, loc, size }]
 * @param codeNodes   array of code graph nodes (each has id, dir, tech[])
 * @param codeFileSet Set of code file rel paths
 * @returns { nodes, edges, langCounts }
 */
function analyzeInfrastructure(infraFiles, codeNodes, codeFileSet) {
  const nodes = [];
  const pendingLinks = [];
  const entryHintSets = [];
  const langCounts = {};
  const nodeIndex = new Map();

  const add = (n, lang, loc, size) => {
    n.lang = lang;
    n.domain = 'infra';
    if (n.dir === '.' || n.dir == null) n.dir = '';
    n.loc = loc || 0;
    n.size = size || 0;
    n.externals = [];
    n.out = 0; n.in = 0;
    n.tech = n.tech || [];
    n.meta = n.meta || {};
    nodes.push(n);
    nodeIndex.set(n.id, n);
    langCounts[lang] = (langCounts[lang] || 0) + 1;
  };

  for (const f of infraFiles) {
    const base = path.basename(f.rel).toLowerCase();
    const ext = path.extname(base);
    let kind = null, docs = null;
    if (base === 'dockerfile' || base.startsWith('dockerfile.') || base.endsWith('.dockerfile')) kind = 'docker';
    else if (base === 'jenkinsfile') kind = 'cicd';
    else if (ext === '.tf' || ext === '.tfvars' || ext === '.hcl') kind = 'terraform';
    else if (ext === '.yml' || ext === '.yaml') {
      docs = parseYamlDocs(f.src);
      kind = sniffYaml(f.rel, docs, f.src);
      if (!kind) continue;  // unrecognized YAML → not infra, skip
    } else continue;

    let out;
    if (kind === 'docker') { out = extractDockerfile(f.rel, f.src); entryHintSets.push(out.entryHints); }
    else if (kind === 'compose') out = extractCompose(f.rel, docs);
    else if (kind === 'kubernetes') out = extractKubernetes(f.rel, docs);
    else if (kind === 'helm') continue;  // charts handled as k8s templates when applicable
    else if (kind === 'terraform') out = extractTerraform(f.rel, f.src);
    else if (kind === 'cicd') out = extractPipeline(f.rel, docs || parseYamlDocs(f.src), f.src);
    else continue;

    const lang = kind === 'docker' ? 'docker' : kind;
    for (const n of out.nodes) add(n, lang, f.loc, f.size);
    for (const l of out.links) pendingLinks.push(l);
  }

  // Basename → code node ids, for entrypoint resolution.
  const codeByBasename = new Map();
  for (const n of codeNodes) {
    const b = path.basename(n.id);
    if (!codeByBasename.has(b)) codeByBasename.set(b, []);
    codeByBasename.get(b).push(n.id);
  }

  const edges = [];
  const pushEdge = (source, target, extra) => {
    if (!nodeIndex.has(source) && !codeFileSet.has(source)) return;
    edges.push(Object.assign({ source, target }, extra || {}));
  };

  // Resolve infra→infra and infra→Dockerfile links.
  for (const l of pendingLinks) {
    if (l.to && nodeIndex.has(l.to)) pushEdge(l.from, l.to, { rel: l.rel });
    else if (l.toFile) {
      if (nodeIndex.has(l.toFile)) pushEdge(l.from, l.toFile, { rel: l.rel });
      else if (codeFileSet.has(l.toFile)) pushEdge(l.from, l.toFile, { rel: l.rel });
    }
  }

  // Dockerfile CMD/ENTRYPOINT → application entry file.
  for (const eh of entryHintSets) {
    const seen = new Set();
    for (const hint of eh.hints) {
      let target = null;
      const joined = path.normalize(path.join(eh.dir, hint)).split(path.sep).join('/');
      if (codeFileSet.has(joined)) target = joined;
      else if (codeFileSet.has(hint)) target = hint;
      else {
        const byName = codeByBasename.get(path.basename(hint));
        if (byName && byName.length === 1) target = byName[0];
      }
      if (target && !seen.has(target)) { seen.add(target); pushEdge(eh.from, target, { rel: 'runs' }); }
    }
  }

  // Code → datastore/cache/queue: when exactly one infra node of a given tech
  // id exists, wire the code that uses that technology to it. Bounded so a
  // large codebase can't produce a hairball.
  const infraByTechId = new Map();
  for (const n of nodes) {
    if (!KIND_TO_INFRA_TYPE[techKindOf(n)]) continue;
    for (const t of n.tech) {
      if (!infraByTechId.has(t.id)) infraByTechId.set(t.id, []);
      infraByTechId.get(t.id).push(n.id);
    }
  }
  let inferred = 0;
  const INFER_CAP = 80;
  for (const [techId, infraIds] of infraByTechId) {
    if (infraIds.length !== 1) continue;         // ambiguous which instance — skip
    const target = infraIds[0];
    for (const cn of codeNodes) {
      if (inferred >= INFER_CAP) break;
      if ((cn.tech || []).some(t => t.id === techId)) {
        pushEdge(cn.id, target, { rel: 'connects', inferred: true });
        inferred++;
      }
    }
  }

  // Fill in in/out degrees for infra nodes.
  for (const e of edges) {
    const s = nodeIndex.get(e.source); if (s) s.out++;
    const t = nodeIndex.get(e.target); if (t) t.in++;
  }

  return { nodes, edges, langCounts };
}

function techKindOf(node) {
  // The infra node's own datastore-ness comes from its type; map back to a kind.
  if (node.type === 'datastore') return 'database';
  if (node.type === 'cache') return 'cache';
  if (node.type === 'queue') return 'queue';
  return null;
}

module.exports = {
  isInfraCandidate,
  INFRA_DOT_DIRS,
  INFRA_DOT_FILES,
  INFRA_TYPES,
  analyzeInfrastructure,
  detectTech,
  parseYamlDocs,   // exported for tests
  imageToTech,     // exported for tests
};
