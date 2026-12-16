// Photos de joueurs de secours : Wikipédia (photos libres) puis TheSportsDB (clé publique gratuite « 123 », ~30 requêtes/min).
// Utilisé seulement quand ESPN n'a pas de photo. Résultats (trouvés ou non) gardés en cache sur disque.
import fs from "node:fs";
import path from "node:path";

let file = "", cache = {}, dirty = false;
const queue = [];
let busy = false;
const fold = s => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();

export function init(dir) {
  file = path.join(dir, "faces.json");
  try { cache = JSON.parse(fs.readFileSync(file, "utf8")); } catch { cache = {}; }
  setInterval(() => { if (dirty) { dirty = false; fs.writeFile(file, JSON.stringify(cache), () => {}); } }, 30e3).unref();
}

// Wikipédia : photo libre de droits de la page du joueur (anglais puis français)
async function wiki(name) {
  const want = fold(name), parts = want.split(" ");
  for (const [lang, word] of [["en", "footballer"], ["fr", "footballeur"]]) {
    const u = `https://${lang}.wikipedia.org/w/api.php?action=query&format=json&generator=search&gsrlimit=4&gsrsearch=${encodeURIComponent(`${name} ${word}`)}&prop=pageimages|description&pithumbsize=320&pilicense=any`;
    const r = await fetch(u, { headers: { "User-Agent": "Tribune/1.0 (app de suivi du football)" }, signal: AbortSignal.timeout(8000) }).catch(() => null);
    if (!r?.ok) continue;
    const d = await r.json().catch(() => ({}));
    const pages = Object.values(d.query?.pages || {}).sort((a, b) => (a.index || 0) - (b.index || 0));
    for (const pg of pages) {
      const t = fold(String(pg.title || "").replace(/\s*\(.*\)$/, ""));
      const isFoot = /football|soccer|footballeur|joueur/i.test(pg.description || "");
      const sameName = t === want || (parts.length > 1 && parts.every(w => t.includes(w))) || (parts.length === 1 && t.split(" ").includes(want));
      if (isFoot && sameName && pg.thumbnail?.source) return pg.thumbnail.source;
    }
  }
  return "";
}

async function lookup(name) {
  const w = await wiki(name).catch(() => "");
  if (w) return w;
  return tsdb(name);
}
async function tsdb(name) {
  const r = await fetch(`https://www.thesportsdb.com/api/v1/json/123/searchplayers.php?p=${encodeURIComponent(name.replace(/ /g, "_"))}`, { signal: AbortSignal.timeout(8000) });
  if (r.status === 429) throw new Error("limite");
  if (!r.ok) return "";
  const d = await r.json().catch(() => ({}));
  const want = fold(name);
  const ps = (d.player || []).filter(p => /soccer/i.test(p.strSport || "Soccer"));
  const best = ps.find(p => fold(p.strPlayer) === want) || ps[0];
  return best ? (best.strCutout || best.strThumb || best.strRender || "") : "";
}
function pump() {
  if (busy || !queue.length) return;
  busy = true;
  const { key, name, waiters } = queue.shift();
  lookup(name)
    .then(url => { cache[key] = { u: url, t: Date.now() }; dirty = true; waiters.forEach(w => w(url)); })
    .catch(() => waiters.forEach(w => w(null)))
    .finally(() => setTimeout(() => { busy = false; pump(); }, 900));
}
// Renvoie l'URL de la photo ("" si aucune, null si inconnue pour l'instant)
export function face(name) {
  const key = fold(name);
  if (!key || key.length < 3) return Promise.resolve("");
  const hit = cache[key];
  if (hit && (hit.u || Date.now() - hit.t < 3 * 864e5)) return Promise.resolve(hit.u);
  const q = queue.find(x => x.key === key);
  if (queue.length > 300 && !q) return Promise.resolve(null);
  return new Promise(res => { if (q) q.waiters.push(res); else queue.push({ key, name, waiters: [res] }); pump(); });
}
