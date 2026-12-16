// Index des joueurs et équipes construit à partir des effectifs ESPN : recherche fiable et tolérante aux fautes.
import { fuzzy } from "../public/fuzzy.js";

const CLUB_LEAGUES = ["fra.1", "eng.1", "esp.1", "ita.1", "ger.1", "por.1", "ned.1", "bel.1", "tur.1", "sco.1", "fra.2", "eng.2",
  "usa.1", "ksa.1", "bra.1", "arg.1", "mex.1", "sui.1", "aut.1", "gre.1", "den.1", "jpn.1"];
const NATION_LEAGUES = ["uefa.nations", "fifa.worldq.uefa", "fifa.worldq.conmebol", "fifa.worldq.caf", "fifa.worldq.afc", "fifa.worldq.concacaf"];

const players = new Map(); // id -> { id, n, team, tid, l, img, pos, nat }
const teams = new Map();   // id -> { id, n, logo, l, nat }
let building = false, builtAt = 0;
const sleep = ms => new Promise(r => setTimeout(r, ms));

const flat = (node, out = []) => { if (node?.standings?.entries) out.push(...node.standings.entries); (node?.children || []).forEach(c => flat(c, out)); return out; };

export async function build(getJSON, log = () => {}) {
  if (building) return;
  building = true;
  const t0 = Date.now();
  try {
    for (const [list, nat] of [[CLUB_LEAGUES, false], [NATION_LEAGUES, true]]) {
      for (const l of list) {
        let st;
        try { st = await getJSON(`/apis/v2/sports/soccer/${l}/standings`); } catch { continue; }
        for (const e of flat(st)) {
          const t = e.team;
          if (!t?.id) continue;
          const id = String(t.id);
          if (!teams.has(id) || !nat) teams.set(id, { id, n: t.displayName || t.name, logo: t.logos?.[0]?.href || "", l, nat });
          let ro;
          try { ro = await getJSON(`/apis/site/v2/sports/soccer/${l}/teams/${id}/roster`); } catch { continue; }
          let ath = ro.athletes || [];
          if (ath.length && ath[0].items) ath = ath.flatMap(g => g.items);
          for (const a of ath) {
            if (!a?.id) continue;
            const prev = players.get(String(a.id));
            if (prev && !prev.nat && nat) { prev.natTeam = t.displayName; continue; } // garde le club comme équipe principale
            players.set(String(a.id), { id: String(a.id), n: a.displayName || a.fullName, team: t.displayName, tid: id, l, img: a.headshot?.href || "",
              pos: a.position?.displayName || a.position?.name || "", nat });
          }
          await sleep(120);
        }
      }
    }
    builtAt = Date.now();
    log(`Index de recherche : ${players.size} joueurs, ${teams.size} équipes (${Math.round((Date.now() - t0) / 1000)} s)`);
  } finally { building = false; }
}
export const status = () => ({ players: players.size, teams: teams.size, building, builtAt });
export const stale = () => Date.now() - builtAt > 24 * 3600e3;

export function search(q, limit = 20) {
  const rank = (arr, key) => arr.map(x => [x, fuzzy(q, key(x))]).filter(([, s]) => s >= 55).sort((a, b) => b[1] - a[1]).slice(0, limit).map(([x]) => x);
  const ps = rank([...players.values()], p => p.n);
  const ts = rank([...teams.values()], t => t.n);
  return { results: [
    { type: "player", contents: ps.map(p => ({ uid: `s:600~a:${p.id}`, displayName: p.n, subtitle: [p.team, p.pos].filter(Boolean).join(" · "), image: { default: p.img }, defaultLeagueSlug: p.l })) },
    { type: "team", contents: ts.map(t => ({ uid: `s:600~t:${t.id}`, displayName: t.n, subtitle: t.nat ? "Sélection nationale" : "", image: { default: t.logo }, defaultLeagueSlug: t.l, national: t.nat })) },
  ] };
}
