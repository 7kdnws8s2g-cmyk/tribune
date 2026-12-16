// Recherche tolérante aux fautes, partagée avec le serveur (index des joueurs).
const norm = s => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
export const fold = x => norm(x).replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
export function lev(a, b) {
  if (a === b) return 0;
  const m = a.length, n = b.length; if (!m || !n) return m || n;
  let prev = Array.from({ length: n + 1 }, (_, j) => j), cur = new Array(n + 1);
  for (let i = 1; i <= m; i++) {
    cur[0] = i;
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    [prev, cur] = [cur, prev];
  }
  return prev[n];
}
export const squeeze = x => x.replace(/(.)\1+/g, "$1").replace(/ph/g, "f").replace(/y/g, "i").replace(/k/g, "c").replace(/w/g, "v");
export function fuzzy(q, name) {
  const Q = fold(q), N = fold(name);
  if (!Q || !N) return 0;
  if (N.includes(Q)) return N.startsWith(Q) ? 100 : 95;
  const nt = N.split(" ");
  let total = 0;
  for (const t of Q.split(" ")) {
    let best = 0;
    for (const u of nt) {
      if (u.startsWith(t)) { best = Math.max(best, 92); continue; }
      const st = squeeze(t), su = squeeze(u);
      if (su.startsWith(st)) { best = Math.max(best, 88); continue; }
      const L = Math.max(st.length, su.length), whole = 1 - lev(st, su) / L;
      const pre = st.length >= 3 ? 1 - lev(st, su.slice(0, st.length)) / st.length : 0;
      best = Math.max(best, whole >= 0.62 ? whole * 85 : 0, pre >= 0.7 ? pre * 80 : 0);
    }
    if (!best) return 0;
    total += best;
  }
  const qn = squeeze(Q.replace(/ /g, "")), nn = squeeze(N.replace(/ /g, ""));
  const joined = 1 - lev(qn, nn) / Math.max(qn.length, nn.length);
  return Math.max(total / Q.split(" ").length, joined >= 0.7 ? joined * 85 : 0);
}
