// Vue « Match 2D » : terrain vu du dessus, joueurs aux couleurs des équipes, ballon avec une traînée blanche.
// Le score, le temps, les compositions, la possession et les buts sont réels ; les déplacements sont une animation.
const W = 105, H = 68;
const rnd = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

export function mount2d(host, cfg) {
  host.innerHTML = `<div class="m2d">
    <div class="m2d-top"><span class="m2d-t h"></span><b class="m2d-sc"></b><span class="m2d-t a"></span></div>
    <div class="m2d-wrap"><canvas></canvas><div class="m2d-msg"></div><div class="m2d-goal"><b>BUT !</b><span></span></div></div>
    <div class="m2d-ev"></div>
    <p class="m2d-note">Animation : le score, le temps de jeu, les compositions et les buts sont réels. Les déplacements des joueurs sont simulés.</p>
  </div>`;
  const cv = host.querySelector("canvas"), ctx = cv.getContext("2d");
  const msg = host.querySelector(".m2d-msg"), goalBox = host.querySelector(".m2d-goal");
  let C = cfg, raf = 0, last = 0, scale = 1, mode = "play", modeT = 0, pendingGoals = [];
  const teams = { home: [], away: [] };
  const ball = { x: W / 2, y: H / 2, from: null, to: null, t: 0, dur: 0, owner: null, side: "home", trail: [] };
  let hold = 0, shotPending = null;

  function build() {
    for (const side of ["home", "away"]) {
      const dir = side === "home" ? 1 : -1, list = C[side].players;
      teams[side] = list.map((p, i) => {
        const bx = side === "home" ? p.x : W - p.x, by = side === "home" ? p.y : H - p.y;
        const old = teams[side][i];
        return { ...p, side, dir, bx, by, x: old?.x ?? bx, y: old?.y ?? by, gk: i === 0 };
      });
    }
  }
  function resize() {
    const w = host.querySelector(".m2d-wrap").clientWidth || 340, dpr = Math.min(2, window.devicePixelRatio || 1);
    scale = w / (W + 6);
    cv.style.width = w + "px"; cv.style.height = (H + 6) * scale + "px";
    cv.width = w * dpr; cv.height = (H + 6) * scale * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  const P = v => (v + 3) * scale;

  function kickoff(side) {
    for (const s of ["home", "away"]) teams[s].forEach(p => { p.x = p.bx; p.y = p.by; });
    const fw = teams[side].slice().sort((a, b) => side === "home" ? b.bx - a.bx : a.bx - b.bx)[0];
    if (fw) { fw.x = W / 2 - fw.dir * 1; fw.y = H / 2; }
    ball.x = W / 2; ball.y = H / 2; ball.from = null; ball.owner = fw || null; ball.side = side; ball.trail = []; hold = rnd(.6, 1.2);
  }
  function possShare(side) { const [h, a] = C.possession || [50, 50]; return (side === "home" ? h : a) / ((h + a) || 100); }
  function passTo(target, dur) {
    ball.from = { x: ball.x, y: ball.y }; ball.to = target; ball.t = 0; ball.dur = dur; ball.owner = null;
  }
  function decide() {
    const o = ball.owner; if (!o) return;
    const goalX = o.dir > 0 ? W : 0, dGoal = Math.hypot(goalX - o.x, H / 2 - o.y);
    if (dGoal < 24 && Math.random() < .4) { // tir : jamais de but simulé, seuls les vrais buts rentrent
      const wide = Math.random() < .45;
      shotPending = { kind: wide ? "wide" : "save", side: o.side };
      passTo({ x: goalX + (wide ? o.dir * 3 : -o.dir * .6), y: wide ? H / 2 + (Math.random() < .5 ? -1 : 1) * rnd(5, 9) : H / 2 + rnd(-2.5, 2.5) }, .55);
      return;
    }
    const mates = teams[o.side].filter(p => p !== o && !(p.gk && Math.random() < .85));
    let best = null, bs = -1e9;
    for (const m of mates) {
      const fwd = (m.x - o.x) * o.dir, d = dist(m, o);
      const sc = fwd * .6 - Math.abs(d - 16) * .5 + rnd(0, 14);
      if (sc > bs) { bs = sc; best = m; }
    }
    if (!best) return;
    // Interception plus probable quand l'équipe a moins la balle (d'après la vraie possession)
    const opp = o.side === "home" ? "away" : "home";
    const lose = Math.random() < .16 * (1 - possShare(o.side)) * 2;
    const tgt = lose ? teams[opp].filter(p => !p.gk).sort((a, b) => dist(a, best) - dist(b, best))[0] || best : best;
    ball.pendingOwner = tgt;
    passTo({ x: tgt.x + tgt.dir * .8, y: tgt.y }, clamp(dist(o, tgt) / 24, .35, 1.1));
  }

  function step(dt) {
    if (mode === "goal") {
      modeT -= dt;
      if (ball.from) flyBall(dt);
      if (modeT <= 0) { goalBox.classList.remove("on"); const g = pendingGoals.shift(); mode = "play"; kickoff(g.side === "home" ? "away" : "home"); if (pendingGoals.length) startGoal(); }
    } else if (C.state === "in" && !C.paused) {
      if (ball.from) flyBall(dt);
      else if (ball.owner) {
        const o = ball.owner;
        o.tx = clamp(o.x + o.dir * 5, 3, W - 3); o.ty = clamp(o.y + rnd(-2, 2), 3, H - 3);
        hold -= dt; if (hold <= 0) { hold = rnd(.5, 1.6); decide(); }
      }
    }
    // déplacements des joueurs
    const live = C.state === "in" && !C.paused && mode === "play";
    for (const side of ["home", "away"]) {
      const inPoss = (ball.owner?.side || ball.pendingOwner?.side || ball.side) === side;
      const chaser = live && !inPoss ? teams[side].filter(p => !p.gk).sort((a, b) => dist(a, ball) - dist(b, ball))[0] : null;
      for (const p of teams[side]) {
        let tx, ty;
        if (!live) { tx = p.bx; ty = p.by; }
        else if (p === ball.owner) { tx = p.tx; ty = p.ty; }
        else if (p === chaser) { tx = ball.x - p.dir * 1.2; ty = ball.y; }
        else if (p.gk) { tx = p.bx + (ball.x - W / 2) * .06; ty = H / 2 + (ball.y - H / 2) * .25; }
        else {
          tx = p.bx + (ball.x - W / 2) * .5 + (inPoss ? p.dir * 9 : -p.dir * 5);
          ty = p.by + (ball.y - H / 2) * .3;
        }
        tx = clamp(tx, 2, W - 2); ty = clamp(ty, 2, H - 2);
        const dx = tx - p.x, dy = ty - p.y, d = Math.hypot(dx, dy), v = (live ? 7.5 : 10) * dt;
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
    if (mode === "goal") return;
    if (shotPending) {
      const def = shotPending.side === "home" ? "away" : "home", gk = teams[def][0];
      shotPending = null;
      if (gk) { ball.owner = gk; ball.side = def; gk.tx = gk.x; gk.ty = gk.y; hold = rnd(1, 1.8); }
      return;
    }
    const o = ball.pendingOwner; ball.pendingOwner = null;
    if (o) { ball.owner = o; ball.side = o.side; hold = rnd(.4, 1.4); }
  }
  function startGoal() {
    const g = pendingGoals[0]; if (!g) return;
    mode = "goal"; modeT = 3.4;
    const side = g.side, list = teams[side], dir = side === "home" ? 1 : -1;
    const want = String(g.scorer || "").toLowerCase();
    const sc = (want && list.find(p => p.n && want.includes(String(p.n).toLowerCase()))) ||
      list.slice().sort((a, b) => (b.bx - a.bx) * dir)[0];
    if (sc) { sc.x = dir > 0 ? W - 15 : 15; sc.y = H / 2 + rnd(-6, 6); ball.x = sc.x + dir; ball.y = sc.y; }
    ball.owner = null; ball.pendingOwner = null; shotPending = null; ball.trail = [];
    passTo({ x: dir > 0 ? W + 1.6 : -1.6, y: H / 2 + rnd(-2.4, 2.4) }, .55);
    goalBox.querySelector("span").textContent = [g.team, g.scorer].filter(Boolean).join(" · ");
    setTimeout(() => goalBox.classList.add("on"), 520);
  }

  function draw() {
    const w = cv.width, h = cv.height; ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, w, h); ctx.restore();
    // pelouse rayée
    for (let i = 0; i < 12; i++) { ctx.fillStyle = i % 2 ? "#2f8f45" : "#35994c"; ctx.fillRect(P(-3 + i * (W + 6) / 12), 0, (W + 6) / 12 * scale + 1, (H + 6) * scale); }
    ctx.strokeStyle = "rgba(255,255,255,.8)"; ctx.lineWidth = Math.max(1, .25 * scale);
    const R = (x, y, ww, hh) => ctx.strokeRect(P(x), P(y), ww * scale, hh * scale);
    R(0, 0, W, H); ctx.beginPath(); ctx.moveTo(P(W / 2), P(0)); ctx.lineTo(P(W / 2), P(H)); ctx.stroke();
    ctx.beginPath(); ctx.arc(P(W / 2), P(H / 2), 9.15 * scale, 0, 7); ctx.stroke();
    for (const s of [0, 1]) {
      const x0 = s ? W - 16.5 : 0, x1 = s ? W - 5.5 : 0;
      R(x0, H / 2 - 20.16, 16.5, 40.32); R(x1, H / 2 - 9.16, 5.5, 18.32);
      ctx.beginPath(); ctx.arc(P(s ? W - 11 : 11), P(H / 2), 9.15 * scale, s ? Math.PI - .93 : -.93, s ? Math.PI + .93 : .93); ctx.stroke();
      // cages avec filet
      const gx = s ? W : -2;
      ctx.fillStyle = "rgba(255,255,255,.18)"; ctx.fillRect(P(gx), P(H / 2 - 3.66), 2 * scale, 7.32 * scale);
      ctx.save(); ctx.strokeStyle = "rgba(255,255,255,.45)"; ctx.lineWidth = .6;
      for (let k = .6; k < 7.32; k += .9) { ctx.beginPath(); ctx.moveTo(P(gx), P(H / 2 - 3.66 + k)); ctx.lineTo(P(gx + 2), P(H / 2 - 3.66 + k)); ctx.stroke(); }
      ctx.restore();
      ctx.strokeStyle = "#fff"; ctx.lineWidth = Math.max(1.5, .4 * scale); R(gx, H / 2 - 3.66, 2, 7.32);
      ctx.strokeStyle = "rgba(255,255,255,.8)"; ctx.lineWidth = Math.max(1, .25 * scale);
    }
    ctx.fillStyle = "rgba(255,255,255,.85)"; ctx.beginPath(); ctx.arc(P(W / 2), P(H / 2), .5 * scale, 0, 7); ctx.fill();
    // joueurs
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
    // nom du porteur
    const o = ball.owner;
    if (o?.n && C.state === "in") {
      ctx.font = `700 ${Math.round(r * .95)}px system-ui,sans-serif`; const tw = ctx.measureText(o.n).width + 10;
      const lx = clamp(P(o.x), tw / 2 + 2, cv.clientWidth - tw / 2 - 2), ly = P(o.y) - r - 10;
      ctx.fillStyle = "rgba(11,23,54,.8)"; ctx.beginPath(); ctx.roundRect?.(lx - tw / 2, ly - 8, tw, 16, 8); ctx.fill();
      ctx.fillStyle = "#fff"; ctx.fillText(o.n, lx, ly + .5);
    }
    // traînée blanche puis ballon
    const tr = ball.trail;
    for (let i = 1; i < tr.length; i++) {
      const a = i / tr.length;
      ctx.strokeStyle = `rgba(255,255,255,${(a * .85).toFixed(3)})`; ctx.lineWidth = Math.max(1, a * 1.1 * scale); ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(P(tr[i - 1].x), P(tr[i - 1].y)); ctx.lineTo(P(tr[i].x), P(tr[i].y)); ctx.stroke();
    }
    const br = Math.max(3.5, .9 * scale);
    ctx.beginPath(); ctx.arc(P(ball.x), P(ball.y), br, 0, 7); ctx.fillStyle = "#fff"; ctx.fill(); ctx.lineWidth = 1.2; ctx.strokeStyle = "#0b1736"; ctx.stroke();
  }
  function frame(t) {
    if (!cv.isConnected) { cancelAnimationFrame(raf); window.removeEventListener("resize", resize); return; }
    const dt = Math.min(.05, (t - (last || t)) / 1000); last = t;
    step(dt); draw();
    raf = requestAnimationFrame(frame);
  }
  function header() {
    const q = s => host.querySelector(s);
    q(".m2d-t.h").innerHTML = `<i style="background:${C.home.color}"></i>${C.home.name}`;
    q(".m2d-t.a").innerHTML = `${C.away.name}<i style="background:${C.away.color}"></i>`;
    q(".m2d-sc").innerHTML = `${C.state === "pre" ? "–" : `${C.score[0]} – ${C.score[1]}`}<small>${C.clock || ""}</small>`;
    msg.textContent = C.state === "pre" ? (C.kickoff ? `Coup d'envoi ${C.kickoff}` : "Le match n'a pas commencé") : C.state === "post" ? "Match terminé" : C.paused ? "Mi-temps" : "";
    msg.classList.toggle("on", !!msg.textContent);
    q(".m2d-ev").innerHTML = C.lastEvent || "";
  }

  build(); resize(); kickoff("home"); header();
  window.addEventListener("resize", resize);
  raf = requestAnimationFrame(frame);
  return {
    id: cfg.id,
    update(next) {
      const prev = C; C = next; build(); header();
      if (prev.state === "in" && next.state === "in") {
        if (next.score[0] > prev.score[0]) pendingGoals.push({ side: "home", team: next.home.name, scorer: next.lastScorer?.home });
        if (next.score[1] > prev.score[1]) pendingGoals.push({ side: "away", team: next.away.name, scorer: next.lastScorer?.away });
        if (pendingGoals.length && mode !== "goal") startGoal();
      }
    },
  };
}
