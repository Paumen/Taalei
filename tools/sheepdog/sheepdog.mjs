import { readFileSync, readdirSync, writeFileSync, existsSync, mkdirSync, rmSync, copyFileSync, renameSync } from 'node:fs';
import { execFileSync, execFile } from 'node:child_process';
import { join, dirname, resolve, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { copyGlb } from '../../catalog/tools/glb.mjs';

const HELP = `sheepdog.mjs pick [--out <dir>] [--count 6] [--kits 2] [--min 6] [--max 50] [--per-sheet 12] [--jobs 3]
                  [--kind <id[,id]>] [--dry] [--no-render] [--family [--min 30] [--max 100]]
sheepdog.mjs record --run <dir>
sheepdog.mjs review [--run <id>] [--out <list.json>] [--base origin/main]
sheepdog.mjs check <result.json>
sheepdog.mjs verdicts (--file <verdicts> | --ok <id[,id]> --nok <id[,id]>) [--run <id>]
sheepdog.mjs brief [--run <dir> --kind <group>]
sheepdog.mjs stats
sheepdog.mjs open

pick    draws --count random catalogue kinds with models from at least --kits
        kits, kinds never worked first, then those worked longest ago by any run, and starts a run: the log gets one entry per kind with the
        file hash and tags of every model as they are now, and <out>/<kind>/
        gets the kind's dossier, its files under src/ and one pbr sheet per
        --per-sheet models in random order, each tile fitted to its model,
        c01.png, c02.png, ….
        <out> defaults to kits/.cache/sheepdog/<run>. A kind of over --max
        models is not drawn; a kind under --min models is taken along in its
        parent's group, else in its smallest sibling's, while that stays
        within --max. A small kind first bundles with its small parent, and a
        bundle of --min models or more is a group of its own. A small kind is
        never drawn on its own. --kind takes those kinds
        instead of random ones, whatever their size. --dry prints the pool
        and the draw only.

        --family draws groups of related kinds instead of single kinds: a
        parent kind with every kind under it when they hold --max models or
        fewer, else the parent with its leaf kinds, split into groups of at
        most --max models; a group under --min models joins its parent's group
        while that stays within --max. Only groups of four or more kinds with
        models are drawn. A group is named after its parent kind, ~2, ~3, …
        for further splits, and families are drawn by the same history: any run that held a kind.
        --kind names parent kinds and takes every group of each.

record  reads <run>/<kind>/result.json for every kind of the run, applies its
        tag edits to catalog/data/tags.json, lints every changed model against
        its file before the run and flags new findings as doubt, stores the
        changes in the log.

        result.json:
        { "kind": "<id>",
          "changes": [ { "id": "kit/name",
                         "category": "colour" | "glitch" | "shape" | "detail" | "scale" |
                                     "placement" | "material" | "tag" | "kind" | "look",
                         "change": "what was done, 60 characters at most",
                         "doubt": true | false,
                         "why": "what makes it doubtful, 50 at most" } ],
          "tags": { "kit/name": { "add": ["id"], "remove": ["id"] } },
          "notes": [ "what was seen and left, for the PO" ] }
        A tag edit is also listed under changes with category tag or kind.

review  writes a list for tools/review/review.mjs build: one item per model
        changed in --run (default the latest) or doubted and not judged in an
        earlier run, with the why of its doubted changes, grouped by kind.
        A model whose only changes are tag edits not doubted is left out.
        --base is the commit before the run.

verdicts takes the review page's verdicts (the file review.mjs apply reads):
        keep, keepbut, relax and other are ok; revert and retry are nok and put
        the model back as it was before the run, file and tags; later stays
        open. The verdict lands on the open changes of that model in one run:
        --run, else the run named by the page's review title, else the latest
        run with an open change on it. --ok and --nok take ids instead of a file.

check   lists every problem record would refuse in one result.json.

brief   prints what the verdicts so far say per category, with changes the PO
        sent back and changes the PO starred, the newest of each kind, for the
        agents' briefing. --run and --kind put related kinds first and leave
        out every change on a model of that group.
stats   prints counts per category and per run.
open    prints the doubted models not judged yet.`;

const PER_LIST = 20;
const CATEGORIES = ['colour', 'glitch', 'shape', 'detail', 'scale', 'placement', 'material', 'tag', 'kind', 'look'];

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const LOG = join(ROOT, 'tools', 'sheepdog', 'log.json');
const TAGS = join(ROOT, 'catalog', 'data', 'tags.json');
const REVIEWS = join(ROOT, 'tools', 'review', 'log.json');
const CATALOG = join(ROOT, 'catalog', 'build', 'catalog.json');
const KINDS = join(ROOT, 'lint', 'kinds.json');
const KIND_SHEET = join(ROOT, 'tools', 'renders', 'kind-sheet.mjs');
const RENDER = join(ROOT, 'tools', 'renders', 'render.mjs');
const GLB_LINT = join(ROOT, 'lint', 'glb-lint.mjs');
const COLORMAP = join(ROOT, 'kits', 'colormap.png');

const args = process.argv.slice(2);
const command = args[0];
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i === -1 ? fallback : args[i + 1];
};
const has = (name) => args.includes(`--${name}`);
const shuffle = (list) => {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
};
const list = (name) => flag(name)?.split(',').map((s) => s.trim()).filter(Boolean) ?? [];

if (!command || has('help')) {
  console.log(HELP);
  process.exit(0);
}

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
const writeJson = (file, data) => writeFileSync(file, `${JSON.stringify(data, null, 1)}\n`);
const log = existsSync(LOG) ? readJson(LOG) : [];
const saveLog = () => {
  log.sort((a, b) => a.run.localeCompare(b.run) || a.kind.localeCompare(b.kind));
  writeJson(LOG, log);
};
const workfile = (id) => join(ROOT, 'kits', 'workfiles', `${id}.glb`);
const git = (argv, opts = {}) => execFileSync('git', argv, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28, ...opts });
const blobOf = (file) => git(['hash-object', '-w', file]).trim();
const hasBlob = (hash) => {
  try {
    git(['cat-file', '-e', hash], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
};
const blob = (hash, what) => {
  while (!hasBlob(hash) && git(['rev-parse', '--is-shallow-repository']).trim() === 'true') git(['fetch', '--deepen=100', '-q', 'origin'], { stdio: 'ignore' });
  if (!hasBlob(hash)) throw new Error(`${what}: file before the run (${hash}) is not in this clone; put it back by hand`);
  return git(['cat-file', 'blob', hash], { encoding: 'buffer' });
};

function tagsOf(id, tags) {
  return tags.tags.filter((t) => t.models?.includes(id)).map((t) => t.id);
}

function setTags(id, wanted, tags) {
  const want = new Set(wanted);
  for (const t of tags.tags) {
    const i = t.models?.indexOf(id) ?? -1;
    if (want.has(t.id) && i === -1) (t.models ??= []).push(id);
    if (!want.has(t.id) && i !== -1) t.models.splice(i, 1);
  }
}

function openChanges() {
  const notes = new Map();
  for (const entry of log) {
    for (const c of entry.changes ?? []) {
      if (!c.doubt || c.verdict !== null) continue;
      const text = `${c.category}: ${c.change}${c.why ? ` (${c.why})` : ''}${c.lint?.length ? ` [lint: ${c.lint.map((f) => f.split(':')[0]).join(', ')}]` : ''}`;
      notes.set(c.id, [...(notes.get(c.id) ?? []), text]);
    }
  }
  return [...notes].sort(([a], [b]) => a.localeCompare(b)).map(([id, texts]) => ({ id, note: texts.join(' · ') }));
}

function lintFindings(files) {
  const dir = join(tmpdir(), `sheepdog-lint-${process.pid}-${Math.random().toString(36).slice(2)}`);
  mkdirSync(join(dir, 'Textures'), { recursive: true });
  copyFileSync(COLORMAP, join(dir, 'Textures', 'colormap.png'));
  const names = new Map();
  for (const [name, source] of files) {
    const target = join(dir, `${name}.glb`);
    copyGlb(Buffer.isBuffer(source) ? workfile(name.replace('__', '/')) : source, target, Buffer.isBuffer(source) ? source : undefined);
    names.set(target, name);
  }
  const report = join(dir, 'report.json');
  try {
    execFileSync('node', [GLB_LINT, dir, '--only-problems', '--json', report], { cwd: ROOT, stdio: 'pipe', maxBuffer: 1 << 26 });
  } catch (e) {
    if (!existsSync(report)) throw new Error(`glb-lint failed: ${e.stderr?.toString().trim() || e.message}`);
  }
  const out = new Map();
  for (const entry of readJson(report)) {
    const name = basename(entry.file, '.glb');
    out.set(name, (entry.findings ?? []).map((f) => `${f.check}: ${f.msg}`));
  }
  rmSync(dir, { recursive: true, force: true });
  return out;
}

const runAll = (tasks, jobs) =>
  new Promise((done, fail) => {
    let next = 0;
    let active = 0;
    let failed = false;
    const step = () => {
      if (failed) return;
      if (next >= tasks.length && active === 0) return done();
      while (active < jobs && next < tasks.length) {
        active++;
        tasks[next++]().then(() => { active--; step(); }, (e) => { failed = true; fail(e); });
      }
    };
    step();
  });

const spawn = (argv) =>
  new Promise((done, fail) => {
    execFile('node', argv, { cwd: ROOT, maxBuffer: 1 << 26 }, (e, stdout, stderr) => {
      if (e) fail(new Error(`${basename(argv[0])} failed: ${stderr?.toString().trim() || e.message}`));
      else done(stdout);
    });
  });

function families(byKind, min, max) {
  const count = (kinds) => kinds.reduce((n, id) => n + (byKind.get(id)?.length ?? 0), 0);
  const ids = (k) => [k.id, ...(k.children ?? []).flatMap(ids)];
  const plan = (k) => {
    const children = k.children ?? [];
    if (!children.length) return [];
    if (count(ids(k)) <= max) return [{ root: k.id, kinds: ids(k), whole: true }];
    const out = children.filter((c) => c.children?.length).flatMap(plan);
    const rest = [k.id, ...children.filter((c) => !c.children?.length).map((c) => c.id)];
    for (const group of [...out].sort((a, b) => count(a.kinds) - count(b.kinds))) {
      if (!group.whole || count(group.kinds) >= min || count(rest) + count(group.kinds) > max) continue;
      rest.push(...group.kinds);
      out.splice(out.indexOf(group), 1);
    }
    const target = count(rest) / Math.ceil(count(rest) / max);
    const chunks = [[]];
    for (const id of rest) {
      if (chunks.at(-1).length && (count(chunks.at(-1)) >= target || count(chunks.at(-1)) + count([id]) > max)) chunks.push([]);
      chunks.at(-1).push(id);
    }
    return [...chunks.map((kinds) => ({ root: k.id, kinds, whole: chunks.length === 1 })), ...out];
  };
  const named = new Map();
  for (const { root, kinds: all } of readJson(KINDS).kinds.flatMap(plan)) {
    const kinds = all.filter((id) => byKind.has(id));
    if (kinds.length < 4) continue;
    let id = root;
    for (let i = 2; named.has(id); i++) id = `${root}~${i}`;
    named.set(id, kinds);
  }
  return named;
}

function singles(byKind, min, max) {
  const count = (kinds) => kinds.reduce((n, id) => n + (byKind.get(id)?.length ?? 0), 0);
  const parent = new Map();
  const walk = (k) => (k.children ?? []).forEach((c) => (parent.set(c.id, k.id), walk(c)));
  readJson(KINDS).kinds.forEach(walk);
  const groups = new Map([...byKind.keys()].filter((id) => count([id]) >= min).map((id) => [id, [id]]));
  const small = new Set([...byKind.keys()].filter((id) => count([id]) < min));
  const root = (id) => (small.has(parent.get(id)) ? root(parent.get(id)) : id);
  const bundles = [...Map.groupBy(small, root)].sort((a, b) => count(a[1]) - count(b[1]));
  for (const [id, kinds] of bundles) {
    if (count(kinds) >= min) {
      groups.set(id, kinds);
      continue;
    }
    const up = parent.get(id);
    const siblings = [...groups.keys()].filter((g) => g !== up && parent.get(g) === up).sort((a, b) => count(groups.get(a)) - count(groups.get(b)));
    const host = [up, ...siblings].find((g) => groups.has(g) && count(groups.get(g)) + count(kinds) <= max);
    if (host) groups.get(host).push(...kinds);
  }
  for (const [id, kinds] of groups) if (count(kinds) > max) groups.delete(id);
  return groups;
}

async function pick() {
  const family = has('family');
  const count = Number(flag('count', '6'));
  const minKits = Number(flag('kits', '2'));
  const min = Number(flag('min', family ? '30' : '6'));
  const max = Number(flag('max', family ? '100' : '50'));
  const perSheet = Number(flag('per-sheet', '12'));
  const jobs = Number(flag('jobs', '3'));
  const catalog = readJson(CATALOG);
  const byKind = new Map();
  for (const m of catalog.models) {
    if (!byKind.has(m.kind)) byKind.set(m.kind, []);
    byKind.get(m.kind).push(`${m.kit}/${m.name}`);
  }
  const groups = family ? families(byKind, min, max) : singles(byKind, min, max);
  const modelsOf = (group) => groups.get(group).flatMap((kind) => byKind.get(kind));
  const kitsOf = (group) => new Set(modelsOf(group).map((id) => id.split('/')[0])).size;
  const worked = new Map();
  for (const e of log)
    for (const k of new Set([e.kind, ...(e.family ?? []), ...e.models.flatMap((m) => m.tags)]))
      if ((worked.get(k) ?? '') < e.run) worked.set(k, e.run);
  const last = new Map();
  for (const [group, kinds] of groups) {
    const run = kinds.map((k) => worked.get(k) ?? '').sort().at(-1);
    if (run) last.set(group, run);
  }

  let kinds = list('kind');
  if (kinds.length) {
    if (family) {
      const wanted = kinds;
      kinds = [...groups.keys()].filter((g) => wanted.includes(g.split('~')[0]));
      for (const root of wanted) if (!kinds.some((g) => g.split('~')[0] === root)) throw new Error(`no family under ${root}`);
    } else
      for (const kind of kinds) {
        if (!byKind.has(kind)) throw new Error(`no catalogue models of kind ${kind}`);
        if (!groups.has(kind)) groups.set(kind, [kind]);
      }
  } else {
    const pool = [...groups.keys()].filter((group) => kitsOf(group) >= minKits);
    shuffle(pool);
    pool.sort((a, b) => (last.get(a) ?? '').localeCompare(last.get(b) ?? ''));
    kinds = pool.slice(0, count);
    console.log(`${pool.length} kinds in the pool, ${pool.filter((g) => !last.has(g)).length} never picked`);
  }
  for (const kind of kinds) console.log(`${kind}  ${modelsOf(kind).length} models from ${kitsOf(kind)} kits${groups.get(kind).length > 1 ? `: ${groups.get(kind).join(', ')}` : ''}`);
  if (has('dry')) return;

  const run = new Date().toISOString().slice(0, 16).replace('T', '-').replace(':', '');
  const out = resolve(flag('out', join(ROOT, 'kits', '.cache', 'sheepdog', run)));
  const tags = readJson(TAGS);
  const open = new Set(openChanges().map((c) => c.id));
  for (const kind of kinds) {
    const models = modelsOf(kind).sort().map((id) => ({ id, before: blobOf(workfile(id)), tags: tagsOf(id, tags) }));
    const stuck = models.find((m) => open.has(m.id));
    if (stuck) throw new Error(`${kind}: ${stuck.id} still has open changes; review those first`);
    log.push({ kind, ...(family ? { family: groups.get(kind) } : {}), run, models, changes: [], notes: [] });
  }
  saveLog();

  const runFile = { run, dir: out, perSheet, kinds: [] };
  mkdirSync(out, { recursive: true });
  const tasks = kinds.map((kind) => async () => {
    const dir = join(out, kind);
    const n = modelsOf(kind).length;
    await spawn([KIND_SHEET, '--kind', groups.get(kind).join(','), '--out', dir, '--no-render', '--no-glb-lint', '--no-chunks']);
    const dossier = readJson(join(dir, 'dossier.json'));
    const order = shuffle(dossier.models.map((m) => m.id));
    const size = Math.ceil(n / Math.ceil(n / perSheet));
    const sheets = [];
    for (let i = 0; i < order.length; i += size) {
      const name = `c${String(sheets.length + 1).padStart(2, '0')}`;
      const ids = order.slice(i, i + size);
      const target = join(dir, 'sheets', name);
      if (!has('no-render')) {
        await spawn([RENDER, ...ids.map((id) => join(dir, 'src', `${id.replace('/', '__')}.glb`)), '--out', target, '--modes', 'pbr', '--views', 'iso', '--sheet', '--sheet-only']);
        const made = existsSync(join(target, 'sheet.png')) ? 'sheet.png' : readdirSync(target).find((f) => f.endsWith('_sheet.png'));
        renameSync(join(target, made), join(dir, `${name}.png`));
        rmSync(target, { recursive: true, force: true });
      }
      sheets.push({ sheet: join(dir, `${name}.png`), models: ids });
    }
    rmSync(join(dir, 'sheets'), { recursive: true, force: true });
    runFile.kinds.push({ kind, kinds: groups.get(kind), dir, dossier: join(dir, 'dossier.json'), count: n, sheets });
    console.log(`${kind}: ${sheets.length} sheet${sheets.length === 1 ? '' : 's'} in ${dir}`);
  });
  await runAll(tasks, jobs);
  runFile.kinds.sort((a, b) => a.kind.localeCompare(b.kind));
  writeJson(join(out, 'run.json'), runFile);
  console.log(`run ${run}: ${kinds.length} kinds -> ${join(out, 'run.json')}`);
}

function record() {
  const dir = resolve(flag('run') ?? '');
  if (!flag('run')) throw new Error('--run <dir> is required');
  const runFile = readJson(join(dir, 'run.json'));
  const tags = readJson(TAGS);
  const rows = new Map(tags.tags.map((t) => [t.id, t]));
  const changedFiles = [];
  let total = 0;
  let doubted = 0;
  const problems = runFile.kinds.flatMap(({ kind }) => {
    const entry = log.find((e) => e.kind === kind && e.run === runFile.run);
    const file = join(dir, kind, 'result.json');
    if (!entry) return [`${kind}: not in the log for run ${runFile.run}`];
    if (!existsSync(file)) return [];
    const result = readJson(file);
    if (result.kind !== kind) return [`${file} is for ${result.kind}, not ${kind}`];
    return problemsOf(result, new Set(entry.models.map((m) => m.id))).map((p) => `${kind}: ${p}`);
  });
  if (problems.length) throw new Error(`nothing recorded, fix these first:\n${problems.join('\n')}`);
  for (const { kind } of runFile.kinds) {
    const entry = log.find((e) => e.kind === kind && e.run === runFile.run);
    const file = join(dir, kind, 'result.json');
    if (!existsSync(file)) {
      console.log(`${kind}: no result.json, skipped`);
      continue;
    }
    const result = readJson(file);
    for (const [id, edit] of Object.entries(result.tags ?? {})) {
      const current = new Set(tagsOf(id, tags));
      for (const t of edit.remove ?? []) current.delete(t);
      for (const t of edit.add ?? []) {
        const row = rows.get(t);
        if (!row) throw new Error(`${id}: no tag ${t} in tags.json`);
        if (row.po) throw new Error(`${id}: ${t} is the PO's to assign`);
        if (row.type === 'kind') for (const other of current) if (rows.get(other)?.type === 'kind') current.delete(other);
        if (row.parent) current.delete(row.parent);
        if ([...current].some((other) => rows.get(other)?.parent === t)) throw new Error(`${id}: ${t} is the parent of a subtype the model carries`);
        current.add(t);
      }
      setTags(id, [...current], tags);
    }
    for (const c of result.changes ?? []) {
      entry.changes = entry.changes.filter((x) => x.id !== c.id || x.change !== c.change);
      entry.changes.push({ id: c.id, category: c.category, change: c.change, doubt: c.doubt, why: c.why ?? null, lint: [], verdict: null });
      total++;
    }
    entry.notes = result.notes ?? [];
    for (const m of entry.models) {
      const after = blobOf(workfile(m.id));
      if (after !== m.before) changedFiles.push([kind, m]);
    }
  }
  writeJson(TAGS, tags);

  if (changedFiles.length) {
    const before = lintFindings(changedFiles.map(([, m]) => [m.id.replace('/', '__'), blob(m.before, m.id)]));
    const after = lintFindings(changedFiles.map(([, m]) => [m.id.replace('/', '__'), workfile(m.id)]));
    for (const [kind, m] of changedFiles) {
      const name = m.id.replace('/', '__');
      const shape = (f) => f.replace(/[\d.,]+/g, '#');
      const had = new Set((before.get(name) ?? []).map(shape));
      const fresh = (after.get(name) ?? []).filter((f) => !had.has(shape(f)));
      const entry = log.find((e) => e.kind === kind && e.run === runFile.run);
      const own = entry.changes.filter((c) => c.id === m.id);
      if (!own.length) {
        entry.changes.push({ id: m.id, category: 'look', change: 'file changed without a listed change', doubt: true, why: 'unlisted', lint: fresh, verdict: null });
        total++;
      } else if (fresh.length) {
        for (const c of own) {
          c.lint = fresh;
          c.doubt = true;
          c.why = c.why ?? 'new lint findings';
        }
      }
    }
  }
  for (const { kind } of runFile.kinds) {
    const entry = log.find((e) => e.kind === kind && e.run === runFile.run);
    doubted += entry.changes.filter((c) => c.doubt && c.verdict === null).length;
  }
  saveLog();
  console.log(`${total} changes recorded, ${doubted} doubted; ${changedFiles.length} files changed; ${openChanges().length} models open`);
}

function problemsOf(result, known) {
  const out = [];
  for (const id of Object.keys(result.tags ?? {})) if (known && !known.has(id)) out.push(`${id}: not a model of this kind`);
  for (const c of result.changes ?? []) {
    if (known && !known.has(c.id)) out.push(`${c.id}: not a model of this kind`);
    if (!CATEGORIES.includes(c.category)) out.push(`${c.id}: category ${c.category} is not one of ${CATEGORIES.join(', ')}`);
    if (!c.change || typeof c.doubt !== 'boolean') out.push(`${c.id}: change and doubt are required`);
    if (c.doubt && !c.why) out.push(`${c.id}: a doubted change needs a why`);
    if ((c.change ?? '').length > 60) out.push(`${c.id}: change is ${c.change.length} characters, 60 at most: ${c.change}`);
    if ((c.why ?? '').length > 50) out.push(`${c.id}: why is ${c.why.length} characters, 50 at most: ${c.why}`);
  }
  return out;
}

function check() {
  const file = resolve(args[1] ?? '');
  const problems = problemsOf(readJson(file));
  console.log(problems.length ? problems.join('\n') : 'ok');
  if (problems.length) process.exit(1);
}

function review() {
  const run = flag('run', log.map((e) => e.run).sort().at(-1));
  const items = new Map();
  for (const entry of log) {
    for (const c of entry.changes) {
      if (c.verdict !== null || (entry.run !== run && !c.doubt)) continue;
      const item = items.get(c.id) ?? { model: c.id, group: entry.kind, change: [], why: [], show: false };
      item.change.push(c.change);
      item.show ||= c.doubt || c.category !== 'tag';
      if (c.doubt) {
        item.why.push(`${c.why}${c.lint?.length ? ` [lint: ${c.lint.map((f) => f.split(':')[0]).join(', ')}]` : ''}`);
      }
      items.set(c.id, item);
    }
  }
  const list = {
    title: `Sheepdog ${run}`,
    base: flag('base', 'origin/main'),
    items: [...items.values()]
      .filter((i) => i.show)
      .sort((a, b) => a.group.localeCompare(b.group) || a.model.localeCompare(b.model))
      .map(({ show, ...i }) => ({ ...i, change: i.change.join('; '), why: i.why.join('; ') || undefined })),
  };
  const out = resolve(flag('out', join(tmpdir(), 'sheepdog-review.json')));
  writeJson(out, list);
  console.log(`${list.items.length} models, ${list.items.filter((i) => i.why).length} doubted -> ${out}`);
}

const OK = new Set(['keep', 'keepbut', 'relax', 'other']);
const NOK = new Set(['revert', 'retry']);

function verdicts() {
  const given = new Map();
  for (const id of list('ok')) given.set(id, { verdict: 'ok', run: flag('run') });
  for (const id of list('nok')) given.set(id, { verdict: 'nok', run: flag('run') });
  if (flag('file')) {
    const text = readFileSync(resolve(flag('file')), 'utf8');
    const parsed = /^\s*[[{]/.test(text) ? JSON.parse(text) : null;
    const items = parsed
      ? (Array.isArray(parsed) ? parsed : parsed.items ?? parsed.docs).map((r) => r.data ?? r)
      : text.split('\n').filter((l) => l.includes(':')).map((l) => ({ model: l.slice(0, l.indexOf(':')).trim(), verdict: l.slice(l.indexOf(':') + 1).trim().split(/\s+[—-]\s+/)[0].trim().toLowerCase() }));
    for (const { model, verdict, review } of items) {
      const run = flag('run') ?? review?.match(/^Sheepdog (\S+)/)?.[1];
      if (OK.has(verdict)) given.set(model, { verdict: 'ok', run });
      else if (NOK.has(verdict)) given.set(model, { verdict: 'nok', run });
      else console.log(`${model}: ${verdict}, left open`);
    }
  }
  if (!given.size) throw new Error('nothing to apply: give --file, or --ok and --nok');
  const tags = readJson(TAGS);
  let judged = 0;
  let reverted = 0;
  for (const [id, { verdict, run }] of given) {
    const open = log.filter((e) => e.changes.some((c) => c.id === id && c.verdict === null));
    const entry = run ? open.find((e) => e.run === run) : open.sort((a, b) => a.run.localeCompare(b.run)).at(-1);
    if (!entry) {
      console.log(`${id}: no open change${run ? ` in run ${run}` : ''}, skipped`);
      continue;
    }
    for (const c of entry.changes) if (c.id === id && c.verdict === null) c.verdict = verdict;
    if (verdict === 'nok') {
      const m = entry.models.find((x) => x.id === id);
      writeFileSync(workfile(id), blob(m.before, id));
      setTags(id, m.tags, tags);
      reverted++;
    }
    judged++;
  }
  writeJson(TAGS, tags);
  saveLog();
  console.log(`${judged} models judged, ${reverted} put back; ${openChanges().length} still open`);
}

function brief() {
  const runDir = flag('run');
  const group = runDir ? readJson(join(resolve(runDir), 'run.json')).kinds.find((k) => k.kind === flag('kind')) : null;
  if (runDir && !group) throw new Error(`no group ${flag('kind')} in ${runDir}`);
  const skip = new Set(group?.sheets.flatMap((s) => s.models));
  const changes = log.flatMap((e) => e.changes.map((c) => ({ ...c, run: e.run }))).filter((c) => !skip.has(c.id));
  const judged = changes.filter((c) => c.verdict);
  console.log(`${log.length} kinds in ${new Set(log.map((e) => e.run)).size} runs, ${changes.length} changes, ${judged.length} judged`);
  if (!judged.length) return;
  console.log('\ncategory       doubted ok/nok   not doubted ok/nok');
  for (const cat of CATEGORIES) {
    const of = (doubt) => judged.filter((c) => c.category === cat && c.doubt === doubt);
    const tally = (l) => `${l.filter((c) => c.verdict === 'ok').length}/${l.filter((c) => c.verdict === 'nok').length}`;
    if (of(true).length + of(false).length) console.log(`${cat.padEnd(14)} ${tally(of(true)).padStart(12)}   ${tally(of(false)).padStart(16)}`);
  }
  const near = (kind) => Math.max(0, ...(group?.kinds ?? []).map((own) => {
    const path = kind.split('-');
    const parts = own.split('-');
    const split = parts.findIndex((part, i) => part !== path[i]);
    return split === -1 ? parts.length : split;
  }));
  const newest = readJson(REVIEWS).filter((e) => /^sheepdog/i.test(e.review ?? '') && e.kind && e.change && !skip.has(e.model)).reverse();
  const show = (title, wanted) => {
    const perKind = new Map();
    for (const e of newest) if (wanted(e) && !perKind.has(e.kind)) perKind.set(e.kind, e);
    const l = [...perKind.values()].sort((a, b) => near(b.kind) - near(a.kind)).slice(0, PER_LIST);
    if (!l.length) return;
    console.log(`\n${title}`);
    for (const e of l) console.log(`- ${e.kind} ${e.model}: ${e.change}${e.mark === 'bad' ? ' (marked as the opposite of the goal)' : ''}${e.comment ? ` (PO: ${e.comment})` : ''}`);
  };
  show('Sent back by the PO, so not wanted on that model; the same category elsewhere is still made, doubted:', (e) => NOK.has(e.verdict));
  show('Starred by the PO as spot on, so more like these:', (e) => e.mark === 'great' && OK.has(e.verdict));
}

function stats() {
  const changes = log.flatMap((e) => e.changes.map((c) => ({ ...c, kind: e.kind, run: e.run })));
  const tally = (l) => `${l.length} changes, ${l.filter((c) => c.doubt).length} doubted, ok ${l.filter((c) => c.verdict === 'ok').length}, nok ${l.filter((c) => c.verdict === 'nok').length}, open ${l.filter((c) => c.doubt && !c.verdict).length}`;
  console.log(`all: ${tally(changes)}`);
  for (const cat of CATEGORIES) {
    const l = changes.filter((c) => c.category === cat);
    if (l.length) console.log(`${cat.padEnd(12)} ${tally(l)}`);
  }
  console.log('');
  for (const run of [...new Set(log.map((e) => e.run))].sort()) {
    const entries = log.filter((e) => e.run === run);
    console.log(`run ${run}: ${entries.map((e) => e.kind).join(', ')}; ${tally(entries.flatMap((e) => e.changes))}`);
  }
}

const commands = { pick, record, check, review, verdicts, brief, stats, open: () => console.log(JSON.stringify(openChanges(), null, 1)) };
if (!commands[command]) throw new Error(`unknown command ${command}; see --help`);
await commands[command]();
