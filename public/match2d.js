// Vue « Match 2D » : terrain vu du dessus, joueurs aux couleurs des équipes, ballon avec une traînée blanche.
// Les actions jouées viennent du vrai match : commentaire minute par minute d'ESPN (tirs, corners, fautes,
// hors-jeu, cartons, changements) et score réel pour les buts. Seul le placement exact des joueurs est approximatif.
const W = 105, H = 68;
const rnd = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const fold = s => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

/* ---------- Lecture du commentaire ESPN (textes Opta en anglais) ---------- */
export function parseCommentary(list, names) {
  const sideOf = (txt, teamObj) => {
    const id = teamObj?.id != null ? String(teamObj.id) : "";
    if (id && id === names.homeId) return "home";
    if (id && id === names.awayId) return "away";
    const t = fold(txt);
    const hit = k => names[k].some(n => n && t.includes(fold(n)));
    const h = hit("home"), a = hit("away");
    return h && !a ? "home" : a && !h ? "away" : "";
  };
  const out = [];
  for (const c of list || []) {
    const txt = String(c.text || c.play?.text || "");
    if (!txt) continue;
    const low = txt.toLowerCase();
    const seq = String(c.sequence ?? c.id ?? `${c.time?.displayValue}-${txt.slice(0, 40)}`);
    const min = c.time?.displayValue || c.clock?.displayValue || "";
    const who = txt.match(/([A-ZÀ-Ý][^.()]*?) \(([^)]+)\)/) || [];
    const player = (who[1] || "").replace(/^(Attempt (saved|missed|blocked)|Foul by|Offside,[^.]*\.|Corner,[^.]*\.|Substitution,[^.]*\.)\s*/i, "").trim();
    const side = sideOf(who[2] || txt, c.play?.team || c.team);
    let kind = "", res = "", loc = "";
    if (/^goal!/i.test(txt) || /\bgoal!/i.test(low)) kind = "goal";
    else if (/attempt (saved|missed|blocked)/i.test(txt)) { kind = "shot"; res = low.match(/attempt (saved|missed|blocked)/)[1]; }
    else if (/^corner,/i.test(txt)) kind = "corner";
    else if (/^offside/i.test(txt)) kind = "offside";
    else if (/^foul by/i.test(txt) || /hand ball/i.test(txt)) kind = "foul";
    else if (/wins a free kick/i.test(txt)) kind = "freekick";
    else if (/(yellow|red) card/i.test(txt)) { kind = "card"; res = /red/i.test(txt) ? "red" : "yellow"; }
    else if (/^substitution/i.test(txt)) kind = "sub";
    else if (/penalty/i.test(txt) && /(saved|missed)/i.test(txt)) { kind = "shot"; res = /saved/i.test(txt) ? "saved" : "missed"; loc = "pen"; }
    else if (/(first|second) half (begins|ends)|match ends|half time/i.test(txt)) kind = "whistle";
    if (!kind) continue;
    if (!loc) loc = /very close range|six yard/.test(low) ? "close" : /outside the box|long range|more than 35/.test(low) ? "far" : /centre of the box/.test(low) ? "centre" : /left side/.test(low) ? "left" : /right side/.test(low) ? "right" : "centre";
    let side2 = side;
    // « Corner, Équipe. » : l'équipe qui obtient le corner ; « Offside, Équipe. » : celle qui est hors-jeu
    const m = txt.match(/^(?:corner|offside|substitution),\s*([^.]+)\./i);
    if (m) side2 = sideOf(m[1]) || side;
    const off = kind === "offside" ? (txt.match(/(?:but |\. )([^.,]+?) is caught offside/i) || [])[1] : "";
    out.push({ seq, min, kind, res, loc, side: side2, player: kind === "corner" ? "" : off || player, head: /header/.test(low), text: txt });
  }
  return out;
}
const FR = {
  shot: a => `${a.res === "saved" ? "🧤 Tir arrêté" : a.res === "blocked" ? "🛡️ Tir contré" : "🎯 Tir non cadré"}${a.head ? " (de la tête)" : ""}`,
  corner: () => "🚩 Corner", offside: () => "🚩 Hors-jeu", foul: () => "⚠️ Faute", freekick: () => "🦶 Coup franc obtenu",
  card: a => a.res === "red" ? "🟥 Carton rouge" : "🟨 Carton jaune", sub: () => "🔁 Changement",
  whistle: () => "⏱️ Coup de sifflet", goal: () => "⚽ BUT !",
};

export function mount2d(host, cfg) {
  host.innerHTML = `<div class="m2d">
    <div class="m2d-top"><span class="m2d-t h"></span><b class="m2d-sc"></b><span class="m2d-t a"></span></div>
    <div class="m2d-wrap"><canvas></canvas><div class="m2d-cap"></div><div class="m2d-msg"></div><div class="m2d-goal"><b>BUT !</b><span></span></div></div>
    <div class="m2d-feed"></div>
    <p class="m2d-note"></p>
  </div>`;
  const cv = host.querySelector("canvas"), ctx = cv.getContext("2d");
  const msg = host.querySelector(".m2d-msg"), goalBox = host.querySelector(".m2d-goal"), cap = host.querySelector(".m2d-cap");
  let C = cfg, raf = 0, last = 0, scale = 1, mode = "play", modeT = 0;
  const pendingGoals = [], teams = { home: [], away: [] };
  const ball = { x: W / 2, y: H / 2, from: null, to: null, t: 0, dur: 0, owner: null, pendingOwner: null, side: "home", trail: [] };
  let hold = 0, script = [], scriptT = 0, crowd = null, capT = 0;
  const seen = new Set(), actQ = [];

  function build() {
    const ref = q => q ? [q.side, teams[q.side].indexOf(q)] : null;
    const ro = ref(ball.owner), rp = ref(ball.pendingOwner), rc = crowd ? [...crowd].map(ref) : null;
    for (const side of ["home", "away"]) {
      teams[side] = C[side].players.map((p, i) => {
        const bx = side === "home" ? p.x : W - p.x, by = side === "home" ? p.y : H - p.y, old = teams[side][i];
        return { ...p, side, dir: side === "home" ? 1 : -1, bx, by, x: old?.x ?? bx, y: old?.y ?? by, gk: i === 0 };
      });
    }
    // les joueurs viennent d'être recréés : on garde qui a le ballon
    const back = r => r ? teams[r[0]][r[1]] || null : null;
    ball.owner = back(ro); ball.pendingOwner = back(rp);
    if (rc) { const g = crowd.goalX, d = crowd.dir; crowd = new Set(rc.map(back).filter(Boolean)); crowd.goalX = g; crowd.dir = d; }
  }
  function resize() {
    const w = host.querySelector(".m2d-wrap").clientWidth || 340, dpr = Math.min(2, window.devicePixelRatio || 1);
    scale = w / (W + 6);
    cv.style.width = w + "px"; cv.style.height = (H + 6) * scale + "px";
    cv.width = w * dpr; cv.height = (H + 6) * scale * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  const P = v => (v + 3) * scale;
  const other = s => s === "home" ? "away" : "home";
  const forward = side => teams[side].filter(p => !p.gk).sort((a, b) => (b.bx - a.bx) * (side === "home" ? 1 : -1))[0];
  const nearest = (list, x, y) => list.slice().sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0];
  const findPlayer = (side, name) => { const n = fold(name); return n ? teams[side].find(p => p.n && n.includes(fold(p.n))) || null : null; };
  function kickoff(side) {
    for (const s of ["home", "away"]) teams[s].forEach(p => { p.x = p.bx; p.y = p.by; });
    const fw = forward(side);
    if (fw) { fw.x = W / 2 - fw.dir; fw.y = H / 2; }
    ball.x = W / 2; ball.y = H / 2; ball.from = null; ball.owner = fw || null; ball.side = side; ball.trail = []; hold = rnd(.8, 1.4);
  }
  function passTo(target, dur, newOwner = null) {
    ball.from = { x: ball.x, y: ball.y }; ball.to = target; ball.t = 0; ball.dur = dur; ball.owner = null; ball.pendingOwner = newOwner;
  }
  function place(pl, x, y, side) {
    if (pl) { pl.x = x; pl.y = y; pl.tx = x; pl.ty = y; }
    ball.x = x + (pl ? pl.dir * .9 : 0); ball.y = y; ball.owner = pl || null; ball.side = side; ball.from = null; ball.pendingOwner = null; ball.trail = [];
  }
  function caption(text, min) { cap.innerHTML = `${min ? `<i>${min}</i>` : ""}${text}`; cap.classList.add("on"); capT = 3.4; }

  // Jeu d'attente entre deux vraies actions : des passes seulement, jamais de tir inventé
  function ambient() {
    const o = ball.owner; if (!o) return;
    const mates = teams[o.side].filter(p => p !== o && !(p.gk && Math.random() < .85));
    let best = null, bs = -1e9;
    for (const m of mates) { const sc = (m.x - o.x) * o.dir * .35 - Math.abs(dist(m, o) - 15) * .5 + rnd(0, 16); if (sc > bs) { bs = sc; best = m; } }
    if (!best) return;
    const [ph, pa] = C.possession || [50, 50], share = (o.side === "home" ? ph : pa) / ((ph + pa) || 100);
    const tgt = Math.random() < .14 * (1 - share) * 2 ? nearest(teams[other(o.side)].filter(p => !p.gk), best.x, best.y) || best : best;
    passTo({ x: tgt.x + tgt.dir * .8, y: tgt.y }, clamp(dist(o, tgt) / 22, .4, 1.2), tgt);
  }

  // Une vraie action du match devient une courte séquence animée
  function play(a) {
    const side = a.side || ball.side, dir = side === "home" ? 1 : -1, goalX = dir > 0 ? W : 0, opp = other(side);
    const p = findPlayer(side, a.player) || forward(side);
    caption(`${FR[a.kind](a)}${a.player ? ` · ${a.player}` : ""}`, a.min);
    script = []; crowd = null; scriptT = 0;
    if (a.kind === "shot") {
      const dx = a.loc === "close" ? 5 : a.loc === "far" ? rnd(20, 27) : a.loc === "pen" ? 11 : rnd(10, 15);
      const lat = a.loc === "left" ? -dir * rnd(9, 15) : a.loc === "right" ? dir * rnd(9, 15) : rnd(-5, 5);
      const sp = { x: goalX - dir * dx, y: H / 2 + lat };
      script.push([0, () => { place(p, sp.x - dir * 7, sp.y + rnd(-3, 3), side); if (p) { p.tx = sp.x; p.ty = sp.y; } }]);
      script.push([1.1, () => {
        const gk = teams[opp][0];
        if (a.res === "saved") passTo({ x: goalX - dir, y: H / 2 + rnd(-2, 2) }, .45, gk);
        else if (a.res === "blocked") passTo({ x: ball.x + dir * 3, y: ball.y + rnd(-2, 2) }, .3, nearest(teams[opp].filter(q => !q.gk), ball.x + dir * 3, ball.y));
        else passTo({ x: goalX + dir * 3, y: H / 2 + (Math.random() < .5 ? -1 : 1) * rnd(5, 9) }, .55, null);
      }]);
      script.push([2.5, () => { if (!ball.owner) { const gk = teams[opp][0]; place(gk, gk.bx, H / 2, opp); } }]);
    } else if (a.kind === "corner") {
      const cx = dir > 0 ? W - .6 : .6, cy = Math.random() < .5 ? .6 : H - .6;
      const taker = nearest(teams[side].filter(q => !q.gk), cx, cy);
      const att = teams[side].filter(q => !q.gk && q !== taker).sort((m, n) => (n.bx - m.bx) * dir).slice(0, 5);
      const def = teams[opp].filter(q => !q.gk).sort((m, n) => (n.bx - m.bx) * dir).slice(0, 7);
      crowd = new Set([...att, ...def]);
      crowd.goalX = goalX; crowd.dir = dir;
      script.push([0, () => place(taker, cx, cy, side)]);
      script.push([1.6, () => passTo({ x: goalX - dir * rnd(6, 11), y: H / 2 + rnd(-6, 6) }, .7, att[0] || null)]);
      script.push([2.5, () => { const d = nearest(def, ball.x, ball.y); if (d) place(d, ball.x, ball.y, opp); }]);
      script.push([2.7, () => { crowd = null; const m = forward(opp); if (m) passTo({ x: m.x, y: m.y }, 1, m); }]);
    } else if (a.kind === "foul" || a.kind === "freekick" || a.kind === "offside") {
      const gets = a.kind === "freekick" ? side : opp;
      const x = a.kind === "offside" ? goalX - dir * rnd(14, 24) : W / 2 + rnd(-22, 22), y = rnd(10, H - 10);
      const taker = a.kind === "freekick" && p ? p : nearest(teams[gets].filter(q => !q.gk), x, y);
      script.push([0, () => place(taker, x, y, gets)]);
      script.push([1.5, () => {}]);
    } else if (a.kind === "card" || a.kind === "sub") {
      script.push([1.5, () => {}]); // le jeu est arrêté le temps de l'annonce
    }
    mode = script.length ? "act" : "play";
  }

  function step(dt) {
    if (capT > 0) { capT -= dt; if (capT <= 0) cap.classList.remove("on"); }
    const running = C.state === "in" && !C.paused;
    if (mode === "goal") {
      modeT -= dt; if (ball.from) flyBall(dt);
      if (modeT <= 0) { goalBox.classList.remove("on"); const g = pendingGoals.shift(); mode = "play"; kickoff(other(g.side)); if (pendingGoals.length) startGoal(); }
    } else if (mode === "act") {
      scriptT += dt;
      while (script.length && script[0][0] <= scriptT) script.shift()[1]();
      if (ball.from) flyBall(dt);
      if (!script.length && !ball.from) { mode = "play"; crowd = null; hold = rnd(.8, 1.5); }
    } else if (running) {
      if (actQ.length && !ball.from) play(actQ.shift());
      else if (ball.from) flyBall(dt);
      else if (ball.owner) {
        const o = ball.owner;
        o.tx = clamp(o.x + o.dir * 3, 3, W - 3); o.ty = clamp(o.y + rnd(-1.5, 1.5), 3, H - 3);
        hold -= dt; if (hold <= 0) { hold = rnd(.9, 2); ambient(); }
      }
    }
    const moving = running || mode !== "play";
    for (const side of ["home", "away"]) {
      const inPoss = (ball.owner?.side || ball.pendingOwner?.side || ball.side) === side;
      const chaser = moving && !inPoss && !crowd ? nearest(teams[side].filter(p => !p.gk), ball.x, ball.y) : null;
      for (const p of teams[side]) {
        let tx, ty;
        if (!moving) { tx = p.bx; ty = p.by; }
        else if (p === ball.owner) { tx = p.tx ?? p.x; ty = p.ty ?? p.y; }
        else if (p.gk) { tx = p.bx + (ball.x - W / 2) * .06; ty = H / 2 + (ball.y - H / 2) * .25; }
        else if (crowd?.has(p)) { tx = crowd.goalX - crowd.dir * (4 + ((p.num * 7) % 9)); ty = H / 2 + (p.by - H / 2) * .4; }
        else if (p === chaser) { tx = ball.x - p.dir * 1.2; ty = ball.y; }
        else { tx = p.bx + (ball.x - W / 2) * .5 + (inPoss ? p.dir * 8 : -p.dir * 5); ty = p.by + (ball.y - H / 2) * .3; }
        tx = clamp(tx, 2, W - 2); ty = clamp(ty, 2, H - 2);
        const dx = tx - p.x, dy = ty - p.y, d = Math.hypot(dx, dy), v = (moving ? 7 : 10) * dt;
        if (d > .05) { const k = Math.min(1, v / d); p.x += dx * k; p.y += dy * k; }
      }
    }
    if (ball.owner) { ball.x = ball.owner.x + ball.owner.dir * .9; ball.y = ball.owner.y + .3; }
    const now = performance.now();
    ball.trail.push({ x: ball.x, y: ball.y, t: now });
    while (ball.trail.length && now - ball.trail[0].t > 450) ball.trail.shift();
  }
  function flyBall(dt) {
    ball.t += dt;
    const k = Math.min(1, ball.t / ball.dur), e = 1 - (1 - k) * (1 - k);
    ball.x = ball.from.x + (ball.to.x - ball.from.x) * e; ball.y = ball.from.y + (ball.to.y - ball.from.y) * e;
    if (k < 1) return;
    ball.from = null;
    const o = ball.pendingOwner; ball.pendingOwner = null;
    if (o) { ball.owner = o; ball.side = o.side; o.tx = o.x; o.ty = o.y; hold = rnd(.6, 1.6); }
  }
  function startGoal() {
    const g = pendingGoals[0]; if (!g) return;
    mode = "goal"; modeT = 3.4; script = []; crowd = null; actQ.length = 0;
    const dir = g.side === "home" ? 1 : -1;
    const sc = findPlayer(g.side, g.scorer) || forward(g.side);
    if (sc) { sc.x = dir > 0 ? W - 14 : 14; sc.y = H / 2 + rnd(-6, 6); ball.x = sc.x + dir; ball.y = sc.y; }
    ball.owner = null; ball.pendingOwner = null; ball.trail = [];
    passTo({ x: dir > 0 ? W + 1.6 : -1.6, y: H / 2 + rnd(-2.4, 2.4) }, .55);
    goalBox.querySelector("span").textContent = [g.team, g.scorer].filter(Boolean).join(" · ");
    setTimeout(() => goalBox.classList.add("on"), 520);
  }

  function draw() {
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height); ctx.restore();
    for (let i = 0; i < 12; i++) { ctx.fillStyle = i % 2 ? "#2f8f45" : "#35994c"; ctx.fillRect(P(-3 + i * (W + 6) / 12), 0, (W + 6) / 12 * scale + 1, (H + 6) * scale); }
    ctx.strokeStyle = "rgba(255,255,255,.8)"; ctx.lineWidth = Math.max(1, .25 * scale);
    const R = (x, y, ww, hh) => ctx.strokeRect(P(x), P(y), ww * scale, hh * scale);
    R(0, 0, W, H); ctx.beginPath(); ctx.moveTo(P(W / 2), P(0)); ctx.lineTo(P(W / 2), P(H)); ctx.stroke();
    ctx.beginPath(); ctx.arc(P(W / 2), P(H / 2), 9.15 * scale, 0, 7); ctx.stroke();
    for (const s of [0, 1]) {
      R(s ? W - 16.5 : 0, H / 2 - 20.16, 16.5, 40.32); R(s ? W - 5.5 : 0, H / 2 - 9.16, 5.5, 18.32);
      ctx.beginPath(); ctx.arc(P(s ? W - 11 : 11), P(H / 2), 9.15 * scale, s ? Math.PI - .93 : -.93, s ? Math.PI + .93 : .93); ctx.stroke();
      const gx = s ? W : -2;
      ctx.fillStyle = "rgba(255,255,255,.18)"; ctx.fillRect(P(gx), P(H / 2 - 3.66), 2 * scale, 7.32 * scale);
      ctx.save(); ctx.strokeStyle = "rgba(255,255,255,.45)"; ctx.lineWidth = .6;
      for (let k = .6; k < 7.32; k += .9) { ctx.beginPath(); ctx.moveTo(P(gx), P(H / 2 - 3.66 + k)); ctx.lineTo(P(gx + 2), P(H / 2 - 3.66 + k)); ctx.stroke(); }
      ctx.restore();
      ctx.strokeStyle = "#fff"; ctx.lineWidth = Math.max(1.5, .4 * scale); R(gx, H / 2 - 3.66, 2, 7.32);
      ctx.strokeStyle = "rgba(255,255,255,.8)"; ctx.lineWidth = Math.max(1, .25 * scale);
    }
    ctx.fillStyle = "rgba(255,255,255,.85)"; ctx.beginPath(); ctx.arc(P(W / 2), P(H / 2), .5 * scale, 0, 7); ctx.fill();
    const r = Math.max(7.5, 2.4 * scale);
    for (const side of ["away", "home"]) {
      const col = C[side].color, ink = C[side].ink;
      for (const p of teams[side]) {
        ctx.beginPath(); ctx.arc(P(p.x), P(p.y) + 1.5, r, 0, 7); ctx.fillStyle = "rgba(0,0,0,.25)"; ctx.fill();
        ctx.beginPath(); ctx.arc(P(p.x), P(p.y), r, 0, 7); ctx.fillStyle = p.gk ? C[side].gk : col; ctx.fill();
        ctx.lineWidth = p === ball.owner ? 2.5 : 1.2; ctx.strokeStyle = p === ball.owner ? "#fff" : "rgba(0,0,0,.35)"; ctx.stroke();
        ctx.fillStyle = p.gk ? "#0b1736" : ink; ctx.font = `800 ${Math.round(r * .95)}px system-ui,sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillText(String(p.num || ""), P(p.x), P(p.y) + .5);
      }
    }
    const o = ball.owner;
    if (o?.n && (C.state === "in" || mode !== "play")) {
      ctx.font = `700 ${Math.round(r * .95)}px system-ui,sans-serif`; const tw = ctx.measureText(o.n).width + 10;
      const lx = clamp(P(o.x), tw / 2 + 2, cv.clientWidth - tw / 2 - 2), ly = Math.max(10, P(o.y) - r - 10);
      ctx.fillStyle = "rgba(11,23,54,.8)"; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(lx - tw / 2, ly - 8, tw, 16, 8) : ctx.rect(lx - tw / 2, ly - 8, tw, 16); ctx.fill();
      ctx.fillStyle = "#fff"; ctx.fillText(o.n, lx, ly + .5);
    }
    const tr = ball.trail;
    for (let i = 1; i < tr.length; i++) {
      const a = i / tr.length;
      ctx.strokeStyle = `rgba(255,255,255,${(a * .85).toFixed(3)})`; ctx.lineWidth = Math.max(1, a * 1.1 * scale); ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(P(tr[i - 1].x), P(tr[i - 1].y)); ctx.lineTo(P(tr[i].x), P(tr[i].y)); ctx.stroke();
    }
    ctx.beginPath(); ctx.arc(P(ball.x), P(ball.y), Math.max(3.5, .9 * scale), 0, 7); ctx.fillStyle = "#fff"; ctx.fill(); ctx.lineWidth = 1.2; ctx.strokeStyle = "#0b1736"; ctx.stroke();
  }
  function frame(t) {
    if (!cv.isConnected) { cancelAnimationFrame(raf); window.removeEventListener("resize", resize); return; }
    const dt = Math.min(.05, (t - (last || t)) / 1000); last = t;
    step(dt); draw();
    raf = requestAnimationFrame(frame);
  }
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  function header() {
    const q = s => host.querySelector(s);
    q(".m2d-t.h").innerHTML = `<i style="background:${C.home.color}"></i>${C.home.name}`;
    q(".m2d-t.a").innerHTML = `${C.away.name}<i style="background:${C.away.color}"></i>`;
    q(".m2d-sc").innerHTML = `${C.state === "pre" ? "–" : `${C.score[0]} – ${C.score[1]}`}<small>${C.clock || ""}</small>`;
    msg.textContent = C.state === "pre" ? (C.kickoff ? `Coup d'envoi ${C.kickoff}` : "Le match n'a pas commencé") : C.state === "post" ? "Match terminé" : C.paused ? "Mi-temps" : "";
    msg.classList.toggle("on", !!msg.textContent);
    const acts = (C.actions || []).filter(a => a.kind !== "whistle");
    const nm = s => s === "home" ? C.home.name : s === "away" ? C.away.name : "";
    q(".m2d-feed").innerHTML = acts.length ? `<div class="m2d-fh">Actions du match</div>${acts.slice(-8).reverse().map(a =>
      `<div class="m2d-fi"><span class="min">${esc(a.min)}</span><span>${FR[a.kind](a)}${a.player ? ` · <b>${esc(a.player)}</b>` : ""}${a.side ? ` <small>${nm(a.side)}</small>` : ""}</span></div>`).join("")}` : "";
    q(".m2d-note").textContent = acts.length
      ? "Les actions (tirs, corners, fautes, hors-jeu, cartons, buts) et le score viennent du vrai match, au fil des minutes. Le placement exact des joueurs est approximatif."
      : "Pas de commentaire détaillé pour ce match : seuls le score, le temps et les buts sont réels ; entre deux buts, les passes sont animées.";
  }
  function takeActions(first) {
    const fresh = (C.actions || []).filter(a => a.kind !== "goal" && a.kind !== "whistle" && !seen.has(a.seq));
    fresh.forEach(a => seen.add(a.seq));
    if (C.state !== "in") return;
    actQ.push(...(first ? fresh.slice(-1) : fresh.slice(-4))); // si beaucoup d'actions d'un coup, seulement les dernières
    if (actQ.length > 4) actQ.splice(0, actQ.length - 4);
  }

  build(); resize(); kickoff("home"); header(); takeActions(true);
  window.addEventListener("resize", resize);
  raf = requestAnimationFrame(frame);
  return {
    id: cfg.id,
    update(next) {
      const prev = C; C = next; build(); header(); takeActions(false);
      if (prev.state === "in" && next.state === "in") {
        if (next.score[0] > prev.score[0]) pendingGoals.push({ side: "home", team: next.home.name, scorer: next.lastScorer?.home });
        if (next.score[1] > prev.score[1]) pendingGoals.push({ side: "away", team: next.away.name, scorer: next.lastScorer?.away });
        if (pendingGoals.length && mode !== "goal") startGoal();
      }
    },
  };
}
