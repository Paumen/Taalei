import { readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { writeGlb } from '../../catalog/tools/glb.mjs';
import { readPng } from '../../catalog/tools/png.mjs';
import { BRONKITS } from '../../catalog/tools/bronkits.mjs';
import { alleBestanden, bronModellen } from '../../catalog/tools/bronmodellen.mjs';
import { MeshoptSimplifier } from 'meshoptimizer';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const WERK_DIR = join(ROOT, 'kits', 'workfiles');
const COLORMAP = join(ROOT, 'kits', 'colormap.png');

const KOLOMMEN = 16;
const RIJEN = 4;
const BANDEN = JSON.parse(readFileSync(join(ROOT, 'lint', 'materials.json'), 'utf8')).bands;

const LICHT = 0.15;
const MONSTERPUNTEN = [
  [1 / 3, 1 / 3, 1 / 3],
  [2 / 3, 1 / 6, 1 / 6], [1 / 6, 2 / 3, 1 / 6], [1 / 6, 1 / 6, 2 / 3],
  [1 / 6, 5 / 12, 5 / 12], [5 / 12, 1 / 6, 5 / 12], [5 / 12, 5 / 12, 1 / 6],
];
const SPREIDING = 0.6;
const PROEFPUNTEN = [
  [1 / 3, 1 / 3, 1 / 3],
  [0.6, 0.2, 0.2], [0.2, 0.6, 0.2], [0.2, 0.2, 0.6],
  [0.5, 0.5, 0], [0, 0.5, 0.5], [0.5, 0, 0.5],
];

const atlassen = new Map();
function alsPng(pad) {
  if (extname(pad).toLowerCase() === '.png') return pad;
  const uit = join(tmpdir(), `taalei-${createHash('sha1').update(pad).digest('hex').slice(0, 12)}.png`);
  if (!existsSync(uit)) execFileSync('convert', [pad, uit]);
  return uit;
}

function monster(pad, u, v) {
  if (!atlassen.has(pad)) atlassen.set(pad, readPng(alsPng(pad)));
  const png = atlassen.get(pad);
  const x = Math.min(Math.max(Math.floor(u * png.width), 0), png.width - 1);
  const y = Math.min(Math.max(Math.floor(v * png.height), 0), png.height - 1);
  const i = (y * png.width + x) * 4;
  return `${png.pixels[i]},${png.pixels[i + 1]},${png.pixels[i + 2]}`;
}

const veldCache = new Map();
function velden(pad) {
  if (veldCache.has(pad)) return veldCache.get(pad);
  const png = readPng(alsPng(pad));
  const { width: W, height: H } = png;
  const opKleur = new Map();
  const label = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) {
    const k = `${png.pixels[i * 4]},${png.pixels[i * 4 + 1]},${png.pixels[i * 4 + 2]}`;
    if (!opKleur.has(k)) {
      if (opKleur.size >= 16) return veldCache.set(pad, null).get(pad);
      opKleur.set(k, opKleur.size);
    }
    label[i] = opKleur.get(k);
  }
  const R = Math.max(1, Math.round(W / 512));
  const vervaag = (a) => {
    const b = new Float32Array(W * H);
    for (let ronde = 0; ronde < 3; ronde++) {
      for (let y = 0; y < H; y++) {
        let som = 0;
        for (let x = -R; x <= R; x++) som += a[y * W + Math.min(W - 1, Math.max(0, x))];
        for (let x = 0; x < W; x++) {
          b[y * W + x] = som / (2 * R + 1);
          som += a[y * W + Math.min(W - 1, x + R + 1)] - a[y * W + Math.max(0, x - R)];
        }
      }
      for (let x = 0; x < W; x++) {
        let som = 0;
        for (let y = -R; y <= R; y++) som += b[Math.min(H - 1, Math.max(0, y)) * W + x];
        for (let y = 0; y < H; y++) {
          a[y * W + x] = som / (2 * R + 1);
          som += b[Math.min(H - 1, y + R + 1) * W + x] - b[Math.max(0, y - R) * W + x];
        }
      }
    }
    return a;
  };
  const F = [...opKleur.keys()].map((_, k) => vervaag(Float32Array.from(label, (l) => (l === k ? 1 : 0))));
  const uit = { W, H, F, kleuren: [...opKleur.keys()] };
  veldCache.set(pad, uit);
  return uit;
}

function veldOp({ W, H, F }, u, v) {
  const x = Math.min(Math.max(u * W - 0.5, 0), W - 1.001), y = Math.min(Math.max(v * H - 0.5, 0), H - 1.001);
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0, i = y0 * W + x0;
  return F.map((a) => (a[i] * (1 - fx) + a[i + 1] * fx) * (1 - fy) + (a[i + W] * (1 - fx) + a[i + W + 1] * fx) * fy);
}

function vlakNormaal(p, a, b, c) {
  const ux = p[b * 3] - p[a * 3], uy = p[b * 3 + 1] - p[a * 3 + 1], uz = p[b * 3 + 2] - p[a * 3 + 2];
  const vx = p[c * 3] - p[a * 3], vy = p[c * 3 + 1] - p[a * 3 + 1], vz = p[c * 3 + 2] - p[a * 3 + 2];
  return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
}

// Vertex normals averaged over the faces meeting at a position, a face joining in
// only where its normal stays within the threshold of the face being shaded.
function gladdeNormalen(posities, driehoeken, drempel) {
  const cos = Math.cos((drempel * Math.PI) / 180);
  const sleutel = (i) => [0, 1, 2].map((k) => Math.round(posities[i * 3 + k] * 1e5)).join(',');

  const opPunt = new Map();
  for (const [f, tri] of driehoeken.entries()) {
    for (const hoek of tri.hoeken) {
      const s = sleutel(hoek);
      if (opPunt.has(s)) opPunt.get(s).push(f);
      else opPunt.set(s, [f]);
    }
  }

  const normalen = driehoeken.map((tri) => {
    const n = vlakNormaal(posities, ...tri.hoeken);
    const lengte = Math.hypot(...n) || 1;
    return { n: n.map((v) => v / lengte), oppervlak: Math.hypot(...n) / 2 };
  });

  const uit = [];
  for (const [f, tri] of driehoeken.entries()) {
    const eigen = normalen[f].n;
    for (const hoek of tri.hoeken) {
      let x = 0, y = 0, z = 0;
      for (const buur of opPunt.get(sleutel(hoek))) {
        const { n, oppervlak } = normalen[buur];
        if (n[0] * eigen[0] + n[1] * eigen[1] + n[2] * eigen[2] < cos) continue;
        x += n[0] * oppervlak;
        y += n[1] * oppervlak;
        z += n[2] * oppervlak;
      }
      const lengte = Math.hypot(x, y, z);
      uit.push(lengte > 1e-12 ? [x / lengte, y / lengte, z / lengte] : [0, 1, 0]);
    }
  }
  return uit;
}

function bandUv(band, normaalY, extra = 0) {
  const [naam, toon = '0'] = band.split(/(?=[+-]\d)/);
  const cel = BANDEN[naam];
  if (!cel) throw new Error(`unknown band: ${band}`);
  const [kolom, rij] = cel.split(',').map(Number);
  const donker = 1 - (normaalY + 1) / 2;
  const v = Math.min(Math.max(LICHT + SPREIDING * donker + Number(toon) + extra, 0.02), 0.98);
  return [(kolom + 0.5) / KOLOMMEN, (rij + v) / RIJEN];
}

function treffers(posities, driehoeken, o, d, zelf) {
  let n = 0;
  for (const [f, tri] of driehoeken.entries()) {
    if (f === zelf) continue;
    const [a, b, c] = tri.hoeken.map((i) => [posities[i * 3], posities[i * 3 + 1], posities[i * 3 + 2]]);
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const p = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]];
    const det = e1[0] * p[0] + e1[1] * p[1] + e1[2] * p[2];
    if (Math.abs(det) < 1e-12) continue;
    const s = [o[0] - a[0], o[1] - a[1], o[2] - a[2]];
    const u = (s[0] * p[0] + s[1] * p[1] + s[2] * p[2]) / det;
    if (u < 0 || u > 1) continue;
    const q = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]];
    const v = (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]) / det;
    if (v < 0 || u + v > 1) continue;
    if ((e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) / det > 1e-6) n++;
  }
  return n;
}

function keerBinnenstebuiten(posities, driehoeken) {
  for (const [f, tri] of driehoeken.entries()) {
    const n = vlakNormaal(posities, ...tri.hoeken);
    const lengte = Math.hypot(...n);
    if (!lengte) continue;
    const d = n.map((v) => v / lengte);
    const o = [0, 1, 2].map((k) => tri.hoeken.reduce((som, i) => som + posities[i * 3 + k], 0) / 3);
    if (treffers(posities, driehoeken, o, d.map((v) => -v), f) > 0) continue;
    if (treffers(posities, driehoeken, o, d, f) > 0) {
      tri.hoeken.reverse();
      tri.lagen?.reverse();
    }
  }
}

function textuurkaart(uitgepakt) {
  const pad = join(uitgepakt, 'texture-map.json');
  if (!existsSync(pad)) return new Map();
  return new Map(Object.entries(JSON.parse(readFileSync(pad, 'utf8'))).map(([bestand, regel]) => [basename(bestand), regel]));
}

function cutAlongV(corners, cuts) {
  let pieces = [corners];
  for (const c of cuts) {
    const next = [];
    for (const poly of pieces) {
      for (const below of [true, false]) {
        const inside = (q) => (below ? q.uv[1] < c : q.uv[1] >= c);
        const out = [];
        for (let i = 0; i < poly.length; i++) {
          const a = poly[i], b = poly[(i + 1) % poly.length];
          if (inside(a)) out.push(a);
          if (inside(a) !== inside(b)) {
            const t = (c - a.uv[1]) / (b.uv[1] - a.uv[1]);
            out.push({
              pos: a.pos.map((v, k) => v + (b.pos[k] - v) * t),
              uv: [a.uv[0] + (b.uv[0] - a.uv[0]) * t, c],
            });
          }
        }
        if (out.length >= 3) next.push(out);
      }
    }
    pieces = next;
  }
  return pieces.flatMap((poly) => poly.slice(2).map((_, i) => [poly[0], poly[i + 1], poly[i + 2]]));
}

function bronVanModel(bronkit, uitgepakt, model, texturen = {}, wortel = uitgepakt, monsters = 1, cuts = [], { rijen = 4, binnenstebuiten = true, splits = 0 } = {}) {
  const eigenMap = dirname(join(wortel, model.bestand ?? ''));
  const opNaam = new Map(
    alleBestanden(uitgepakt)
      .sort((a, b) => (dirname(a) === eigenMap) - (dirname(b) === eigenMap))
      .map((pad) => [basename(pad).toLowerCase(), pad]),
  );
  const gevraagd = (pad) => texturen[basename(pad)] ?? basename(pad);
  const regel = textuurkaart(uitgepakt).get(basename(model.bestand ?? ''));
  const driehoeken = [];
  const posities = [];
  const index = new Map();

  const punt = (p, i) => {
    const sleutel = [0, 1, 2].map((k) => p.posities[i * 3 + k]).join(',');
    if (index.has(sleutel)) return index.get(sleutel);
    const n = posities.length / 3;
    posities.push(p.posities[i * 3], p.posities[i * 3 + 1], p.posities[i * 3 + 2]);
    index.set(sleutel, n);
    return n;
  };

  for (const p of model.primitieven) {
    const kaart = regel?.materials?.[p.materiaal.naam]?.texture ?? regel?.texture;
    const textuur = kaart
      ? opNaam.get(kaart.toLowerCase()) ?? null
      : p.materiaal.textuur
        ? opNaam.get(gevraagd(p.materiaal.textuur).toLowerCase()) ??
          (existsSync(p.materiaal.textuur) ? p.materiaal.textuur : null)
        : null;
    for (let t = 0; t < p.indices.length; t += 3) {
      const hoeken = [0, 1, 2].map((k) => punt(p, p.indices[t + k]));
      const volgorde = [0, 1, 2];
      if (p.normalen) {
        const vlak = vlakNormaal(posities, ...hoeken);
        let langs = 0;
        for (let k = 0; k < 3; k++) {
          for (let a = 0; a < 3; a++) langs += vlak[a] * p.normalen[p.indices[t + k] * 3 + a];
        }
        if (langs < 0) {
          hoeken.reverse();
          volgorde.reverse();
        }
      }
      if (textuur && p.uvs && cuts.length) {
        const flipped = hoeken[0] !== punt(p, p.indices[t]);
        const corners = [0, 1, 2].map((k) => {
          const i = p.indices[t + k];
          return { pos: [0, 1, 2].map((a) => p.posities[i * 3 + a]), uv: [p.uvs[i * 2], p.uvs[i * 2 + 1]] };
        });
        for (const piece of cutAlongV(corners, cuts)) {
          const area = Math.hypot(...vlakNormaal(piece.flatMap((q) => q.pos), 0, 1, 2));
          if (area < 1e-12) continue;
          const order = flipped ? [...piece].reverse() : piece;
          const sub = order.map((q) => punt({ posities: q.pos }, 0));
          const kleuren = MONSTERPUNTEN.slice(0, monsters).map((w) =>
            monster(textuur, w.reduce((som, x, k) => som + x * order[k].uv[0], 0), w.reduce((som, x, k) => som + x * order[k].uv[1], 0)),
          );
          driehoeken.push({ hoeken: sub, kleur: kleuren[0], kleuren });
        }
        continue;
      }
      const veld = textuur && p.uvs && splits ? velden(textuur) : null;
      if (veld) {
        const flipped = hoeken[0] !== punt(p, p.indices[t]);
        const hoek = (u, v, pos) => ({ pos, uv: [u, v], f: veldOp(veld, u, v) });
        const corners = [0, 1, 2].map((k) => {
          const i = p.indices[t + k];
          return hoek(p.uvs[i * 2], p.uvs[i * 2 + 1], [0, 1, 2].map((a) => p.posities[i * 3 + a]));
        });
        const label = (f) => f.indexOf(Math.max(...f));
        const opUv = (tri, w) => label(veldOp(veld, w.reduce((s, x, k) => s + x * tri[k].uv[0], 0), w.reduce((s, x, k) => s + x * tri[k].uv[1], 0)));
        const midden = (a, b) => hoek((a.uv[0] + b.uv[0]) / 2, (a.uv[1] + b.uv[1]) / 2, a.pos.map((v, k) => (v + b.pos[k]) / 2));
        const leg = (poly, l) => {
          if (poly.length < 3) return;
          const order = flipped ? [...poly].reverse() : poly;
          for (let i = 1; i < order.length - 1; i++) {
            const stuk = [order[0], order[i], order[i + 1]];
            if (Math.hypot(...vlakNormaal(stuk.flatMap((q) => q.pos), 0, 1, 2)) < 1e-12) continue;
            driehoeken.push({ hoeken: stuk.map((q) => punt({ posities: q.pos }, 0)), kleur: veld.kleuren[l], kleuren: [veld.kleuren[l]] });
          }
        };
        const knip = (poly, g) => {
          const uit = [];
          for (let i = 0; i < poly.length; i++) {
            const a = poly[i], b = poly[(i + 1) % poly.length], ga = g(a), gb = g(b);
            if (ga >= 0) uit.push(a);
            if (ga >= 0 !== gb >= 0) {
              const x = ga / (ga - gb);
              uit.push({ pos: a.pos.map((v, k) => v + (b.pos[k] - v) * x), uv: a.uv.map((v, k) => v + (b.uv[k] - v) * x), f: a.f.map((v, k) => v + (b.f[k] - v) * x) });
            }
          }
          return uit;
        };
        const deel = (tri, diepte) => {
          const labels = new Set([...PROEFPUNTEN.map((w) => opUv(tri, w)), ...tri.map((q) => label(q.f))]);
          if (labels.size === 1) return leg(tri, [...labels][0]);
          if (diepte > 0) {
            const [a, b, c] = tri;
            const ab = midden(a, b), bc = midden(b, c), ca = midden(c, a);
            for (const kind of [[a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]]) deel(kind, diepte - 1);
            return;
          }
          for (const l of labels) {
            let poly = tri;
            for (const m of labels) if (m !== l) poly = knip(poly, (q) => q.f[l] - q.f[m]);
            leg(poly, l);
          }
        };
        deel(corners, splits);
        continue;
      }
      let kleuren;
      if (textuur && p.uvs) {
        kleuren = MONSTERPUNTEN.slice(0, monsters).map((w) => {
          let u = 0, v = 0;
          for (let k = 0; k < 3; k++) {
            u += p.uvs[p.indices[t + k] * 2] * w[k];
            v += p.uvs[p.indices[t + k] * 2 + 1] * w[k];
          }
          return monster(textuur, u, v);
        });
      } else kleuren = [(p.materiaal.kleur ?? [255, 255, 255]).join(',')];
      const lagen = textuur && p.uvs ? volgorde.map((k) => (p.uvs[p.indices[t + k] * 2 + 1] * rijen) % 1) : null;
      driehoeken.push({ hoeken, kleur: kleuren[0], kleuren, lagen });
    }
  }
  if (binnenstebuiten) keerBinnenstebuiten(posities, driehoeken);
  return { posities, driehoeken };
}

function kiesMeerderheid(bron, banden) {
  for (const tri of bron.driehoeken) {
    const telling = new Map();
    for (const kleur of tri.kleuren) telling.set(banden[kleur], (telling.get(banden[kleur]) ?? 0) + 1);
    const band = [...telling].sort((a, b) => b[1] - a[1])[0][0];
    tri.kleur = tri.kleuren.find((kleur) => banden[kleur] === band);
  }
}

function egaliseerVlakken(bron, banden) {
  const { posities, driehoeken } = bron;
  const ouder = driehoeken.map((_, f) => f);
  const wortel = (f) => (ouder[f] === f ? f : (ouder[f] = wortel(ouder[f])));
  const vlak = driehoeken.map((tri) => {
    const n = vlakNormaal(posities, ...tri.hoeken);
    const lengte = Math.hypot(...n);
    const e = lengte ? n.map((v) => v / lengte) : [0, 0, 0];
    const a = tri.hoeken[0];
    return { n: e, d: e[0] * posities[a * 3] + e[1] * posities[a * 3 + 1] + e[2] * posities[a * 3 + 2], oppervlak: lengte / 2 };
  });
  const randen = new Map();
  for (const [f, tri] of driehoeken.entries()) {
    for (let k = 0; k < 3; k++) {
      const a = tri.hoeken[k], b = tri.hoeken[(k + 1) % 3];
      const sleutel = a < b ? `${a},${b}` : `${b},${a}`;
      if (randen.has(sleutel)) randen.get(sleutel).push(f);
      else randen.set(sleutel, [f]);
    }
  }
  for (const zijden of randen.values()) {
    for (let i = 1; i < zijden.length; i++) {
      const p = vlak[zijden[0]], q = vlak[zijden[i]];
      const dot = p.n[0] * q.n[0] + p.n[1] * q.n[1] + p.n[2] * q.n[2];
      if (dot > 0.9998 && Math.abs(p.d - q.d) < 1e-4) ouder[wortel(zijden[i])] = wortel(zijden[0]);
    }
  }
  const groepen = new Map();
  for (const f of driehoeken.keys()) {
    const g = wortel(f);
    if (!groepen.has(g)) groepen.set(g, new Map());
    const kleuren = groepen.get(g);
    kleuren.set(driehoeken[f].kleur, (kleuren.get(driehoeken[f].kleur) ?? 0) + vlak[f].oppervlak);
  }
  const keuze = new Map();
  for (const [g, kleuren] of groepen) {
    const perBand = new Map();
    for (const [kleur, oppervlak] of kleuren) perBand.set(banden[kleur], (perBand.get(banden[kleur]) ?? 0) + oppervlak);
    const band = [...perBand].sort((a, b) => b[1] - a[1])[0][0];
    keuze.set(g, [...kleuren].filter(([kleur]) => banden[kleur] === band).sort((a, b) => b[1] - a[1])[0][0]);
  }
  for (const [f, tri] of driehoeken.entries()) tri.kleur = keuze.get(wortel(f));
}

function ruimEilanden(bron, banden, aandeel) {
  const { posities, driehoeken } = bron;
  const oppervlak = driehoeken.map((tri) => Math.hypot(...vlakNormaal(posities, ...tri.hoeken)) / 2);
  const totaal = oppervlak.reduce((a, b) => a + b, 0);
  const randen = new Map();
  for (const [f, tri] of driehoeken.entries()) {
    for (let k = 0; k < 3; k++) {
      const a = tri.hoeken[k], b = tri.hoeken[(k + 1) % 3];
      const sleutel = a < b ? `${a},${b}` : `${b},${a}`;
      if (randen.has(sleutel)) randen.get(sleutel).zijden.push(f);
      else {
        const lengte = Math.hypot(...[0, 1, 2].map((i) => posities[a * 3 + i] - posities[b * 3 + i]));
        randen.set(sleutel, { lengte, zijden: [f] });
      }
    }
  }
  const buren = driehoeken.map(() => []);
  for (const { lengte, zijden } of randen.values()) {
    for (const f of zijden) for (const g of zijden) if (f !== g) buren[f].push([g, lengte]);
  }
  for (let ronde = 0; ronde < 4; ronde++) {
    const band = driehoeken.map((tri) => banden[tri.kleur]);
    const groep = new Array(driehoeken.length).fill(-1);
    let veranderd = false;
    for (const start of driehoeken.keys()) {
      if (groep[start] !== -1) continue;
      const leden = [start];
      groep[start] = start;
      for (let i = 0; i < leden.length; i++) {
        for (const [g] of buren[leden[i]]) {
          if (groep[g] === -1 && band[g] === band[start]) {
            groep[g] = start;
            leden.push(g);
          }
        }
      }
      const opp = leden.reduce((som, f) => som + oppervlak[f], 0);
      if (opp >= totaal * aandeel) continue;
      const grens = new Map();
      for (const f of leden) {
        for (const [g, lengte] of buren[f]) {
          if (band[g] !== band[start]) grens.set(g, (grens.get(g) ?? 0) + lengte);
        }
      }
      const perBand = new Map();
      for (const [g, lengte] of grens) perBand.set(band[g], (perBand.get(band[g]) ?? 0) + lengte);
      if (!perBand.size) continue;
      const nieuw = [...perBand].sort((a, b) => b[1] - a[1])[0][0];
      const kleur = [...grens.keys()].find((g) => band[g] === nieuw);
      for (const f of leden) driehoeken[f].kleur = driehoeken[kleur].kleur;
      veranderd = true;
    }
    if (!veranderd) break;
  }
}

function bouwGlb(naam,bron, banden, schaal, drempel, bronkitNaam, bronbestand, verloop = 0, samenvoegen = 0) {
  const { posities, driehoeken } = bron;
  const normalen = gladdeNormalen(posities, driehoeken, drempel);

  const uitPositie = [];
  const uitNormaal = [];
  const uitUv = [];
  const uitIndex = [];
  const gezien = new Map();

  for (const [f, tri] of driehoeken.entries()) {
    const band = banden[tri.kleur];
    if (!band) throw new Error(`${naam}: no band for source colour ${tri.kleur}`);
    for (const [k, hoek] of tri.hoeken.entries()) {
      const n = normalen[f * 3 + k];
      const uv = bandUv(band, n[1], verloop && tri.lagen ? (tri.lagen[k] - 0.5) * verloop : 0);
      const p = [posities[hoek * 3] * schaal, posities[hoek * 3 + 1] * schaal, posities[hoek * 3 + 2] * schaal];
      const sleutel = [...p, ...n.map((v) => v.toFixed(4)), ...uv.map((v) => v.toFixed(5))].join(',');
      let i = gezien.get(sleutel);
      if (i === undefined) {
        i = uitPositie.length / 3;
        gezien.set(sleutel, i);
        uitPositie.push(...p);
        uitNormaal.push(...n);
        uitUv.push(...uv);
      }
      uitIndex.push(i);
    }
  }

  if (samenvoegen) {
    const [kort] = MeshoptSimplifier.simplify(Uint32Array.from(uitIndex), Float32Array.from(uitPositie), 3, 0, samenvoegen, []);
    const nieuw = new Map();
    const [p, n, u] = [[...uitPositie], [...uitNormaal], [...uitUv]];
    uitPositie.length = uitNormaal.length = uitUv.length = uitIndex.length = 0;
    for (const i of kort) {
      if (!nieuw.has(i)) {
        nieuw.set(i, nieuw.size);
        uitPositie.push(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]);
        uitNormaal.push(n[i * 3], n[i * 3 + 1], n[i * 3 + 2]);
        uitUv.push(u[i * 2], u[i * 2 + 1]);
      }
      uitIndex.push(nieuw.get(i));
    }
  }

  const laag = [Infinity, Infinity, Infinity];
  const hoog = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < uitPositie.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      if (uitPositie[i + k] < laag[k]) laag[k] = uitPositie[i + k];
      if (uitPositie[i + k] > hoog[k]) hoog[k] = uitPositie[i + k];
    }
  }

  const positieBuf = Buffer.from(new Float32Array(uitPositie).buffer);
  const normaalBuf = Buffer.from(new Float32Array(uitNormaal).buffer);
  const uvBuf = Buffer.from(new Float32Array(uitUv).buffer);
  const groot = uitPositie.length / 3 > 65535;
  const indexBuf = Buffer.from((groot ? new Uint32Array(uitIndex) : new Uint16Array(uitIndex)).buffer);
  const pad4 = (b) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4, 0)]);
  const delen = [positieBuf, normaalBuf, uvBuf, pad4(indexBuf)];

  let offset = 0;
  const bufferViews = delen.map((deel, i) => {
    const view = { buffer: 0, byteOffset: offset, byteLength: deel.length, target: i === 3 ? 34963 : 34962 };
    offset += deel.length;
    return view;
  });

  const json = {
    asset: {
      generator: 'tools/importer/importeer.mjs',
      version: '2.0',
      extras: {
        taaleiland: {
          versie: 1,
          schaal,
          palet: 1,
          bron: bronkitNaam,
          bronmodel: bronbestand,
        },
      },
    },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [
      {
        name: naam,
        mesh: 0,
        translation: [-(laag[0] + hoog[0]) / 2, -laag[1], -(laag[2] + hoog[2]) / 2],
      },
    ],
    meshes: [
      {
        name: naam,
        primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3, material: 0 }],
      },
    ],
    materials: [
      {
        name: 'colormap',
        pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0, roughnessFactor: 1 },
        doubleSided: true,
        alphaMode: 'OPAQUE',
      },
    ],
    textures: [{ sampler: 0, source: 0, name: 'colormap' }],
    samplers: [{ minFilter: 9987 }],
    images: [{ uri: 'Textures/colormap.png', name: 'colormap' }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: uitPositie.length / 3, type: 'VEC3', min: laag, max: hoog },
      { bufferView: 1, componentType: 5126, count: uitNormaal.length / 3, type: 'VEC3' },
      { bufferView: 2, componentType: 5126, count: uitUv.length / 2, type: 'VEC2' },
      { bufferView: 3, componentType: groot ? 5125 : 5123, count: uitIndex.length, type: 'SCALAR' },
    ],
    bufferViews,
    buffers: [{ byteLength: offset }],
  };

  return { json, bin: Buffer.concat(delen) };
}

await MeshoptSimplifier.ready;
const config = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const bronkit = BRONKITS.find((b) => b.map === config.map);
if (!bronkit) throw new Error(`${config.map}: no row in BRONKITS`);

const { map: wortel, uitgepakt, modellen } = bronModellen(bronkit);
const opBronnaam = new Map(modellen.map((m) => [m.naam, m]));

const doel = join(WERK_DIR, config.kit);
mkdirSync(join(doel, 'Textures'), { recursive: true });
copyFileSync(COLORMAP, join(doel, 'Textures', 'colormap.png'));
if (config.licentie && existsSync(join(ROOT, config.licentie))) {
  copyFileSync(join(ROOT, config.licentie), join(doel, 'LICENSE.txt'));
}

for (const rij of config.modellen) {
  const model = opBronnaam.get(rij.bron);
  if (!model) throw new Error(`${config.map}: no source model named ${rij.bron}`);
  const bron = bronVanModel(bronkit, uitgepakt, model, config.texturen, wortel, config.monsters ?? 1, rij.cuts ?? config.cuts ?? [], {
    rijen: config.verloopRijen ?? 4,
    binnenstebuiten: rij.binnenstebuiten ?? config.binnenstebuiten ?? true,
    splits: rij.splits ?? config.splits ?? 0,
  });
  const banden = { ...(config.banden ?? {}), ...(rij.banden ?? {}) };
  for (const kleur of new Set(bron.driehoeken.flatMap((tri) => tri.kleuren))) {
    if (!banden[kleur]) throw new Error(`${rij.naam}: no band for source colour ${kleur}`);
  }
  kiesMeerderheid(bron, banden);
  if (rij.vlakken) egaliseerVlakken(bron, banden);
  if (rij.eilanden) ruimEilanden(bron, banden, rij.eilanden);
  const { json, bin } = bouwGlb(
    rij.naam,
    bron,
    banden,
    config.schaal * (rij.factor ?? 1),
    config.drempel,
    config.bron,
    bronkit.splitsPerMesh ? model.naam : model.bestand,
    rij.verloop ?? config.verloop ?? 0,
    rij.samenvoegen ?? config.samenvoegen ?? 0,
  );
  writeGlb(join(doel, `${rij.naam}.glb`), json, bin, writeFileSync);
  console.log(`${config.kit}/${rij.naam}  ${json.accessors[3].count / 3} tris`);
}
