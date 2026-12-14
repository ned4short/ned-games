/* Dust Buster — Ned Games. Tap the dust before it reaches the AC vent. */
(function () {
  "use strict";

  var W = 400, H = 600;                       // logical play area
  var VENT = { x: 200, y: 560, w: 150, h: 46 }; // centre-bottom return vent
  var BEST_KEY = "ng_dustbuster_best", MUTE_KEY = "ng_muted";
  var reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  var $ = function (id) { return document.getElementById(id); };
  var canvas = $("canvas"), ctx = canvas.getContext("2d"), stage = $("stage");
  var el = {
    score: $("score"), best: $("best"), lives: $("lives"), status: $("status"),
    start: $("startOverlay"), pause: $("pauseOverlay"), over: $("overOverlay"),
    finalScore: $("finalScore"), bestLine: $("bestLine"),
    pauseBtn: $("pauseBtn"), soundBtn: $("soundBtn")
  };

  // ---------- storage ----------
  function load(key, fallback) { try { var v = localStorage.getItem(key); return v === null ? fallback : v; } catch (e) { return fallback; } }
  function save(key, v) { try { localStorage.setItem(key, v); } catch (e) {} }
  var best = parseInt(load(BEST_KEY, "0"), 10) || 0;
  var muted = load(MUTE_KEY, "1") !== "0";

  // ---------- sound ----------
  var actx = null;
  function tone(freq, dur, type, vol, slideTo) {
    if (muted) return;
    try {
      if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
      if (actx.state === "suspended") actx.resume();
      var now = actx.currentTime, o = actx.createOscillator(), g = actx.createGain();
      o.type = type || "square";
      o.frequency.setValueAtTime(freq, now);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, now + dur);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(vol || 0.06, now + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      o.connect(g).connect(actx.destination);
      o.start(now); o.stop(now + dur + 0.02);
    } catch (e) {}
  }
  var sfx = {
    pop: function (combo) { tone(520 + Math.min(combo, 12) * 45, 0.08, "square", 0.05, 900 + Math.min(combo, 12) * 60); },
    hit: function () { tone(300, 0.07, "square", 0.04, 420); },
    leak: function () { tone(160, 0.28, "sawtooth", 0.07, 60); },
    clear: function () { tone(400, 0.35, "triangle", 0.08, 1600); },
    oops: function () { tone(500, 0.25, "triangle", 0.07, 180); },
    over: function () { tone(440, 0.6, "square", 0.06, 90); }
  };
  function renderSound() {
    el.soundBtn.textContent = muted ? "🔇 Sound off" : "🔊 Sound on";
    el.soundBtn.setAttribute("aria-pressed", String(!muted));
  }
  el.soundBtn.addEventListener("click", function () {
    muted = !muted; save(MUTE_KEY, muted ? "1" : "0"); renderSound(); sfx.pop(1);
  });
  renderSound();

  // ---------- canvas sizing ----------
  var scale = 1, dpr = 1;
  function resize() {
    var rect = canvas.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    scale = canvas.width / W;
    draw();
  }
  window.addEventListener("resize", resize);

  // ---------- game state ----------
  var state = "ready"; // ready | playing | paused | over
  var ents = [], fx = [], texts = [];
  var score, lives, elapsed, spawnTimer, nextButterfly, nextFilter, combo, lastBust, shake, ventDirt, ventFlash, busted;

  function reset() {
    ents = []; fx = []; texts = [];
    score = 0; lives = 3; elapsed = 0; spawnTimer = 0.6;
    nextButterfly = 18 + Math.random() * 6; nextFilter = 22 + Math.random() * 8;
    combo = 0; lastBust = -9; shake = 0; ventDirt = 0; ventFlash = 0; busted = 0;
    updateHud();
  }

  function updateHud() {
    el.score.textContent = score;
    el.best.textContent = best;
    var h = ""; for (var i = 0; i < 3; i++) h += i < lives ? "♥" : "♡";
    el.lives.textContent = h;
    el.lives.setAttribute("aria-label", lives + (lives === 1 ? " life" : " lives"));
  }
  function say(msg) { el.status.textContent = msg; }

  // ---------- entity types ----------
  var TYPES = {
    dust:   { r: 17, speed: 46, pts: 10, hp: 1, wob: 26, wobF: 1.6 },
    pollen: { r: 11, speed: 70, pts: 15, hp: 1, wob: 18, wobF: 3.2 },
    hair:   { r: 16, speed: 54, pts: 20, hp: 1, wob: 48, wobF: 2.4 },
    smoke:  { r: 25, speed: 34, pts: 30, hp: 2, wob: 20, wobF: 1.0 }
  };

  function rand(a, b) { return a + Math.random() * (b - a); }
  function speedMul() { return Math.min(2.4, 1 + elapsed * 0.011); }

  function pickType() {
    var pool = [["dust", 5], ["pollen", 3]];
    if (elapsed > 12) pool.push(["hair", 3]);
    if (elapsed > 25) pool.push(["smoke", 2 + Math.min(3, elapsed / 40)]);
    var total = 0, i; for (i = 0; i < pool.length; i++) total += pool[i][1];
    var r = Math.random() * total;
    for (i = 0; i < pool.length; i++) { r -= pool[i][1]; if (r <= 0) return pool[i][0]; }
    return "dust";
  }

  function spawnDebris(forceKind) {
    var kind = forceKind || pickType(), t = TYPES[kind], x, y, side = Math.random();
    if (side < 0.7) { x = rand(24, W - 24); y = -t.r - 4; }
    else if (side < 0.85) { x = -t.r - 4; y = rand(30, H * 0.45); }
    else { x = W + t.r + 4; y = rand(30, H * 0.45); }
    var fuzz = [];
    for (var i = 0; i < 14; i++) fuzz.push({ a: (i / 14) * Math.PI * 2 + rand(-0.2, 0.2), d: rand(0.6, 1.05), s: rand(0.35, 0.6) });
    var hairs = [];
    for (var j = 0; j < 6; j++) hairs.push({ a: rand(0, Math.PI * 2), l: rand(0.7, 1.3), c: rand(-1, 1), col: Math.random() < 0.5 ? "#c98a4b" : "#8a5a32" });
    ents.push({ kind: kind, x: x, y: y, r: t.r, hp: t.hp, age: 0, phase: rand(0, 6.28), spin: rand(-1.5, 1.5),
      speed: t.speed * rand(0.85, 1.15), fuzz: fuzz, hairs: hairs });
  }
  function spawnButterfly() {
    var fromLeft = Math.random() < 0.5;
    ents.push({ kind: "butterfly", x: fromLeft ? -20 : W + 20, y: rand(90, H * 0.6), r: 16, dir: fromLeft ? 1 : -1,
      age: 0, phase: rand(0, 6.28), speed: rand(55, 75), baseY: 0 });
    ents[ents.length - 1].baseY = ents[ents.length - 1].y;
  }
  function spawnFilter() {
    ents.push({ kind: "filter", x: rand(70, W - 70), y: -30, r: 24, age: 0, phase: rand(0, 6.28), speed: 42 });
  }

  // ---------- update ----------
  function update(dt) {
    elapsed += dt;
    var sm = speedMul();

    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnDebris();
      if (elapsed > 45 && Math.random() < Math.min(0.35, (elapsed - 45) / 150)) spawnDebris();
      spawnTimer = Math.max(0.38, 1.25 - elapsed * 0.011) * rand(0.75, 1.25);
    }
    if (elapsed >= nextButterfly) { spawnButterfly(); nextButterfly = elapsed + rand(13, 20); }
    if (elapsed >= nextFilter) { spawnFilter(); nextFilter = elapsed + rand(28, 38); }

    for (var i = ents.length - 1; i >= 0; i--) {
      var e = ents[i];
      e.age += dt;
      if (e.kind === "butterfly") {
        e.x += e.dir * e.speed * dt;
        e.y = e.baseY + Math.sin(e.age * 2.2 + e.phase) * 34;
        if (e.x < -40 || e.x > W + 40) ents.splice(i, 1);
        continue;
      }
      if (e.kind === "filter") {
        e.y += e.speed * dt;
        e.x += Math.sin(e.age * 1.4 + e.phase) * 30 * dt;
        if (e.y > VENT.y - 10) { ents.splice(i, 1); say("The fresh filter floated away."); }
        continue;
      }
      var t = TYPES[e.kind];
      var tx = VENT.x, ty = VENT.y + 6;
      var dx = tx - e.x, dy = ty - e.y, dist = Math.sqrt(dx * dx + dy * dy) || 1;
      var ux = dx / dist, uy = dy / dist;
      var wob = Math.sin(e.age * t.wobF + e.phase) * t.wob * Math.min(1, dist / 160);
      var v = e.speed * sm;
      e.x += (ux * v + -uy * wob) * dt;
      e.y += (uy * v + ux * wob) * dt;
      if (dist < 26 || (e.y > VENT.y - 8 && Math.abs(e.x - VENT.x) < VENT.w / 2)) {
        ents.splice(i, 1);
        leak(e);
      }
    }

    for (i = fx.length - 1; i >= 0; i--) {
      var p = fx[i]; p.t += dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 60 * dt; p.vx *= 0.96;
      if (p.t > p.life) fx.splice(i, 1);
    }
    for (i = texts.length - 1; i >= 0; i--) {
      texts[i].t += dt; texts[i].y -= 34 * dt;
      if (texts[i].t > 0.9) texts.splice(i, 1);
    }
    if (shake > 0) shake = Math.max(0, shake - dt * 30);
    if (ventFlash > 0) ventFlash = Math.max(0, ventFlash - dt * 2.5);
  }

  function leak(e) {
    if (state !== "playing") return;
    lives--; ventDirt = Math.min(1, ventDirt + 0.34); ventFlash = 1;
    if (!reduceMotion) shake = 8;
    burst(e.x, Math.min(e.y, VENT.y), "#8b8aa0", 10);
    sfx.leak();
    var names = { dust: "A dust bunny", pollen: "Pollen", hair: "Pet hair", smoke: "Smoke" };
    say(names[e.kind] + " got into the vent!");
    combo = 0;
    updateHud();
    if (lives <= 0) gameOver();
  }

  function burst(x, y, color, n) {
    for (var i = 0; i < n; i++) {
      var a = rand(0, Math.PI * 2), s = rand(40, 150);
      fx.push({ x: x, y: y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 30, t: 0, life: rand(0.35, 0.7), color: color, size: rand(2, 4.5) });
    }
  }
  function floatText(x, y, txt, color) { texts.push({ x: x, y: y, txt: txt, color: color || "#ffd84d", t: 0 }); }

  function addPoints(base, x, y) {
    if (elapsed - lastBust < 1.0) combo++; else combo = 1;
    lastBust = elapsed;
    var mult = Math.min(5, 1 + Math.floor((combo - 1) / 4));
    var pts = base * mult;
    score += pts; busted++;
    floatText(x, y, "+" + pts + (mult > 1 ? " x" + mult : ""), mult > 1 ? "#6ee7b7" : "#ffd84d");
    return mult;
  }

  // ---------- input ----------
  function tap(px, py) {
    if (state !== "playing") return;
    var bestE = null, bestD = 1e9, i, e, d;
    for (i = 0; i < ents.length; i++) {
      e = ents[i]; if (e.kind === "butterfly") continue;
      d = Math.hypot(e.x - px, e.y - py);
      if (d < e.r + 18 && d < bestD) { bestD = d; bestE = e; }
    }
    if (!bestE) {
      for (i = 0; i < ents.length; i++) {
        e = ents[i]; if (e.kind !== "butterfly") continue;
        if (Math.hypot(e.x - px, e.y - py) < e.r + 6) { hitButterfly(e); return; }
      }
      fx.push({ ring: true, x: px, y: py, t: 0, life: 0.3 });
      return;
    }
    e = bestE;
    if (e.kind === "filter") { useFilter(e); return; }
    e.hp--;
    if (e.hp > 0) {
      e.r *= 0.7; e.speed *= 1.15; burst(e.x, e.y, "#c9c6e8", 6); sfx.hit();
      return;
    }
    ents.splice(ents.indexOf(e), 1);
    var colors = { dust: "#b9b6c9", pollen: "#ffd84d", hair: "#c98a4b", smoke: "#d9d6f5" };
    burst(e.x, e.y, colors[e.kind], 12);
    addPoints(TYPES[e.kind].pts, e.x, e.y);
    sfx.pop(combo);
    updateHud();
  }

  function useFilter(f) {
    ents.splice(ents.indexOf(f), 1);
    var cleared = 0;
    for (var i = ents.length - 1; i >= 0; i--) {
      var e = ents[i]; if (e.kind === "butterfly" || e.kind === "filter") continue;
      burst(e.x, e.y, "#6ee7b7", 8);
      addPoints(TYPES[e.kind].pts, e.x, e.y);
      ents.splice(i, 1); cleared++;
    }
    burst(f.x, f.y, "#ffffff", 22);
    fx.push({ wave: true, x: f.x, y: f.y, t: 0, life: 0.6 });
    sfx.clear();
    say(cleared ? "Fresh filter! Cleared " + cleared + (cleared === 1 ? " piece" : " pieces") + " of dust." : "Fresh filter! The air is clean.");
    updateHud();
  }

  function hitButterfly(b) {
    if (state !== "playing") return;
    ents.splice(ents.indexOf(b), 1);
    lives--; combo = 0; if (!reduceMotion) shake = 6;
    burst(b.x, b.y, "#ff5c8a", 12);
    sfx.oops();
    say("Leave the butterflies alone! They're not dust.");
    updateHud();
    if (lives <= 0) gameOver();
  }

  function toLogical(ev) {
    var rect = canvas.getBoundingClientRect();
    return { x: (ev.clientX - rect.left) / rect.width * W, y: (ev.clientY - rect.top) / rect.height * H };
  }
  canvas.addEventListener("pointerdown", function (ev) {
    ev.preventDefault();
    var p = toLogical(ev); tap(p.x, p.y);
  });

  // ---------- state changes ----------
  function start() {
    reset(); state = "playing";
    el.start.hidden = true; el.over.hidden = true; el.pause.hidden = true;
    el.pauseBtn.disabled = false;
    say("Tap the dust before it reaches the vent!");
    last = performance.now();
  }
  function pause() {
    if (state !== "playing") return;
    state = "paused"; el.pause.hidden = false; el.pauseBtn.textContent = "▶ Resume"; say("Paused.");
  }
  function resume() {
    if (state !== "paused") return;
    state = "playing"; el.pause.hidden = true; el.pauseBtn.textContent = "❚❚ Pause"; say(""); last = performance.now();
  }
  function gameOver() {
    if (state === "over") return;
    state = "over";
    var isBest = score > best;
    if (isBest) { best = score; save(BEST_KEY, String(best)); }
    updateHud();
    el.finalScore.textContent = score;
    el.bestLine.textContent = isBest && score > 0 ? "★ NEW BEST! ★" : "BEST: " + best;
    el.over.hidden = false; el.pauseBtn.disabled = true; el.pauseBtn.textContent = "❚❚ Pause";
    sfx.over();
    say("Game over. You busted " + busted + (busted === 1 ? " piece" : " pieces") + " of dust and scored " + score + ".");
  }

  $("startBtn").addEventListener("click", start);
  $("againBtn").addEventListener("click", start);
  $("resumeBtn").addEventListener("click", resume);
  el.pauseBtn.addEventListener("click", function () { state === "paused" ? resume() : pause(); });
  el.pauseBtn.disabled = true;
  document.addEventListener("visibilitychange", function () { if (document.hidden) pause(); });
  window.addEventListener("blur", pause);
  document.addEventListener("keydown", function (e) {
    if (e.key === "p" || e.key === "P" || e.key === "Escape") { state === "paused" ? resume() : pause(); }
  });

  // ---------- share ----------
  $("shareBtn").addEventListener("click", function () {
    var data = { title: "Dust Buster", text: best > 0 ? "My best in Dust Buster is " + best + ". Can you beat it?" : "Tap the dust before it gets into the AC vent!", url: "https://games.nedwebservices.com/dustbuster/" };
    if (navigator.share) { navigator.share(data).catch(function () {}); return; }
    try {
      navigator.clipboard.writeText(data.text + " " + data.url).then(
        function () { say("Link copied. Share it with a friend!"); },
        function () { say("Share this link: " + data.url); });
    } catch (e) { say("Share this link: " + data.url); }
  });

  // ---------- drawing ----------
  function drawRoom(time) {
    var g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, "#2a2d6e"); g.addColorStop(0.75, "#1b1d4d"); g.addColorStop(1, "#14163a");
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // wallpaper stripes
    ctx.fillStyle = "rgba(255,255,255,0.025)";
    for (var x = 0; x < W; x += 40) ctx.fillRect(x, 0, 20, H - 70);
    // window
    ctx.fillStyle = "#0b0d2a"; roundRect(250, 46, 110, 92, 6); ctx.fill();
    ctx.fillStyle = "#ffd84d"; ctx.beginPath(); ctx.arc(330, 74, 9, 0, 7); ctx.fill();
    ctx.fillStyle = "#faf3e0";
    [[268, 64], [292, 112], [344, 118], [300, 80]].forEach(function (s) { ctx.fillRect(s[0], s[1], 2, 2); });
    ctx.strokeStyle = "#ff7a2b"; ctx.lineWidth = 4; roundRect(250, 46, 110, 92, 6); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(305, 46); ctx.lineTo(305, 138); ctx.moveTo(250, 92); ctx.lineTo(360, 92); ctx.lineWidth = 3; ctx.stroke();
    // picture frame
    ctx.strokeStyle = "#6ee7b7"; ctx.lineWidth = 3; ctx.strokeRect(40, 60, 70, 54);
    ctx.fillStyle = "rgba(110,231,183,0.12)"; ctx.fillRect(41.5, 61.5, 67, 51);
    ctx.fillStyle = "#ff5c8a"; ctx.beginPath(); ctx.moveTo(48, 108); ctx.lineTo(70, 80); ctx.lineTo(86, 98); ctx.lineTo(96, 88); ctx.lineTo(104, 108); ctx.fill();
    // floor + baseboard
    ctx.fillStyle = "#3a2a3e"; ctx.fillRect(0, H - 30, W, 30);
    ctx.fillStyle = "rgba(0,0,0,0.25)";
    for (x = 0; x < W; x += 50) ctx.fillRect(x, H - 30, 2, 30);
    ctx.fillStyle = "#e9e2cf"; ctx.fillRect(0, H - 40, W, 10);
    // airflow hints
    ctx.save(); ctx.strokeStyle = "rgba(124,220,255,0.10)"; ctx.lineWidth = 2; ctx.setLineDash([6, 12]);
    ctx.lineDashOffset = -(time * 30) % 18;
    [[60, 120], [200, 60], [340, 200]].forEach(function (s) {
      ctx.beginPath(); ctx.moveTo(s[0], s[1]);
      ctx.quadraticCurveTo((s[0] + VENT.x) / 2 + (s[0] < VENT.x ? -30 : 30), (s[1] + VENT.y) / 2, VENT.x, VENT.y - 10); ctx.stroke();
    });
    ctx.restore();
  }

  function drawVent() {
    var x = VENT.x - VENT.w / 2, y = VENT.y - VENT.h / 2;
    ctx.fillStyle = "#c9c6d8"; roundRect(x - 6, y - 6, VENT.w + 12, VENT.h + 12, 5); ctx.fill();
    ctx.fillStyle = "#1a1b33"; ctx.fillRect(x, y, VENT.w, VENT.h);
    ctx.fillStyle = "#e9e6f2";
    for (var i = 0; i < 6; i++) ctx.fillRect(x + 4, y + 4 + i * 7.2, VENT.w - 8, 3.4);
    if (ventDirt > 0) { ctx.fillStyle = "rgba(110,98,86," + (ventDirt * 0.6) + ")"; ctx.fillRect(x - 6, y - 6, VENT.w + 12, VENT.h + 12); }
    if (ventFlash > 0) { ctx.fillStyle = "rgba(255,92,138," + (ventFlash * 0.55) + ")"; ctx.fillRect(x - 6, y - 6, VENT.w + 12, VENT.h + 12); }
    ctx.fillStyle = "#c9c6e8"; ctx.font = "16px VT323, monospace"; ctx.textAlign = "center";
    ctx.fillText("RETURN AIR", VENT.x, y - 10);
  }

  function drawDust(e, time) {
    var rot = e.age * e.spin;
    ctx.save(); ctx.translate(e.x, e.y); ctx.rotate(rot);
    ctx.fillStyle = "#8d8aa3";
    for (var i = 0; i < e.fuzz.length; i++) {
      var f = e.fuzz[i];
      ctx.beginPath(); ctx.arc(Math.cos(f.a) * e.r * f.d * 0.75, Math.sin(f.a) * e.r * f.d * 0.75, e.r * f.s, 0, 7); ctx.fill();
    }
    ctx.fillStyle = "#a9a6bd"; ctx.beginPath(); ctx.arc(0, 0, e.r * 0.72, 0, 7); ctx.fill();
    ctx.strokeStyle = "#6e6b85"; ctx.lineWidth = 1.2;
    for (i = 0; i < e.fuzz.length; i += 2) {
      var a = e.fuzz[i].a; ctx.beginPath();
      ctx.moveTo(Math.cos(a) * e.r * 0.9, Math.sin(a) * e.r * 0.9);
      ctx.lineTo(Math.cos(a + 0.2) * e.r * 1.3, Math.sin(a + 0.2) * e.r * 1.3); ctx.stroke();
    }
    ctx.rotate(-rot);
    var blink = Math.sin(time * 3 + e.phase) > 0.96;
    ctx.fillStyle = "#fff";
    if (blink) { ctx.fillRect(-7, -3, 5, 1.5); ctx.fillRect(2, -3, 5, 1.5); }
    else {
      ctx.beginPath(); ctx.arc(-4.5, -3, 3.4, 0, 7); ctx.arc(4.5, -3, 3.4, 0, 7); ctx.fill();
      ctx.fillStyle = "#12142e"; ctx.beginPath(); ctx.arc(-4, -2.4, 1.7, 0, 7); ctx.arc(5, -2.4, 1.7, 0, 7); ctx.fill();
    }
    ctx.restore();
  }

  function drawPollen(e) {
    ctx.save(); ctx.translate(e.x, e.y); ctx.rotate(e.age * e.spin * 1.5);
    ctx.fillStyle = "#f0b429";
    for (var i = 0; i < 12; i++) {
      var a = i / 12 * Math.PI * 2; ctx.beginPath();
      ctx.moveTo(Math.cos(a - 0.18) * e.r * 0.8, Math.sin(a - 0.18) * e.r * 0.8);
      ctx.lineTo(Math.cos(a) * e.r * 1.35, Math.sin(a) * e.r * 1.35);
      ctx.lineTo(Math.cos(a + 0.18) * e.r * 0.8, Math.sin(a + 0.18) * e.r * 0.8); ctx.fill();
    }
    ctx.fillStyle = "#ffd84d"; ctx.beginPath(); ctx.arc(0, 0, e.r * 0.9, 0, 7); ctx.fill();
    ctx.fillStyle = "#e08a1e";
    for (i = 0; i < 6; i++) { var b = i / 6 * Math.PI * 2; ctx.beginPath(); ctx.arc(Math.cos(b) * e.r * 0.45, Math.sin(b) * e.r * 0.45, 1.8, 0, 7); ctx.fill(); }
    ctx.restore();
  }

  function drawHair(e, time) {
    ctx.save(); ctx.translate(e.x, e.y); ctx.lineCap = "round";
    for (var i = 0; i < e.hairs.length; i++) {
      var h = e.hairs[i], a = h.a + Math.sin(time * 2 + i) * 0.25, L = e.r * 1.5 * h.l;
      var cx = Math.cos(a) * L * 0.5 + Math.cos(a + 1.57) * h.c * 10 * Math.sin(time * 4 + i);
      var cy = Math.sin(a) * L * 0.5 + Math.sin(a + 1.57) * h.c * 10 * Math.sin(time * 4 + i);
      ctx.strokeStyle = h.col; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(-Math.cos(a) * L * 0.5, -Math.sin(a) * L * 0.5);
      ctx.quadraticCurveTo(cx, cy, Math.cos(a) * L * 0.6, Math.sin(a) * L * 0.6); ctx.stroke();
    }
    ctx.restore();
  }

  function drawSmoke(e, time) {
    var pulse = 1 + Math.sin(time * 2 + e.phase) * 0.06, r = e.r * pulse;
    ctx.save(); ctx.translate(e.x, e.y);
    var alpha = e.hp > 1 ? 0.85 : 0.6;
    [[-0.45, 0.1, 0.62], [0.42, 0.15, 0.6], [0, -0.3, 0.7], [0, 0.25, 0.66]].forEach(function (c) {
      ctx.fillStyle = "rgba(190,186,214," + alpha + ")";
      ctx.beginPath(); ctx.arc(c[0] * r, c[1] * r, c[2] * r, 0, 7); ctx.fill();
    });
    ctx.fillStyle = "rgba(255,255,255,0.35)"; ctx.beginPath(); ctx.arc(-r * 0.2, -r * 0.45, r * 0.25, 0, 7); ctx.fill();
    if (e.hp > 1) {
      ctx.fillStyle = "#12142e"; ctx.font = "16px VT323, monospace"; ctx.textAlign = "center"; ctx.fillText("x2", 0, 5);
    }
    ctx.restore();
  }

  function drawButterfly(e) {
    var flap = Math.abs(Math.sin(e.age * 14)) * 0.8 + 0.2;
    ctx.save(); ctx.translate(e.x, e.y); ctx.scale(e.dir, 1);
    [[-1, "#7cdcff"], [1, "#ff5c8a"]].forEach(function (s) {
      ctx.fillStyle = s[1];
      ctx.beginPath(); ctx.ellipse(s[0] * 9 * flap, -6, 10 * flap, 9, s[0] * 0.4, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.ellipse(s[0] * 7 * flap, 7, 7 * flap, 6, -s[0] * 0.4, 0, 7); ctx.fill();
    });
    ctx.fillStyle = "#12142e"; ctx.fillRect(-1.6, -10, 3.2, 20);
    ctx.strokeStyle = "#12142e"; ctx.lineWidth = 1.2; ctx.beginPath();
    ctx.moveTo(0, -10); ctx.lineTo(-4, -16); ctx.moveTo(0, -10); ctx.lineTo(4, -16); ctx.stroke();
    ctx.restore();
  }

  function drawFilter(e, time) {
    ctx.save(); ctx.translate(e.x, e.y); ctx.rotate(Math.sin(e.age * 1.4 + e.phase) * 0.15);
    var glow = 0.35 + Math.sin(time * 5) * 0.15;
    ctx.fillStyle = "rgba(110,231,183," + glow + ")"; roundRect(-34, -26, 68, 52, 10); ctx.fill();
    ctx.fillStyle = "#d8b27a"; ctx.fillRect(-27, -19, 54, 38);
    ctx.fillStyle = "#ffffff"; ctx.fillRect(-23, -15, 46, 30);
    ctx.strokeStyle = "#c9c6e8"; ctx.lineWidth = 1.3; ctx.beginPath();
    for (var i = 0; i <= 10; i++) { var x = -23 + i * 4.6; ctx.moveTo(x, -15); ctx.lineTo(x + 2.3, 15); }
    ctx.stroke();
    ctx.fillStyle = "#12142e"; ctx.font = "15px VT323, monospace"; ctx.textAlign = "center"; ctx.fillText("NEW", 0, 5);
    ctx.fillStyle = "#ffd84d";
    var s = 3 + Math.sin(time * 8) * 1.5;
    ctx.fillRect(26, -26, s, s); ctx.fillRect(-30, 18, s, s);
    ctx.restore();
  }

  function drawFx() {
    for (var i = 0; i < fx.length; i++) {
      var p = fx[i], k = p.t / p.life;
      if (p.ring) {
        ctx.strokeStyle = "rgba(255,255,255," + (0.5 * (1 - k)) + ")"; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(p.x, p.y, 6 + k * 16, 0, 7); ctx.stroke();
      } else if (p.wave) {
        ctx.strokeStyle = "rgba(110,231,183," + (0.8 * (1 - k)) + ")"; ctx.lineWidth = 6 * (1 - k) + 1;
        ctx.beginPath(); ctx.arc(p.x, p.y, k * 520, 0, 7); ctx.stroke();
      } else {
        ctx.globalAlpha = 1 - k; ctx.fillStyle = p.color;
        ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
        ctx.globalAlpha = 1;
      }
    }
    ctx.textAlign = "center"; ctx.font = "24px VT323, monospace";
    for (i = 0; i < texts.length; i++) {
      var t = texts[i];
      ctx.globalAlpha = 1 - t.t / 0.9;
      ctx.fillStyle = "#12142e"; ctx.fillText(t.txt, t.x + 1.5, t.y + 1.5);
      ctx.fillStyle = t.color; ctx.fillText(t.txt, t.x, t.y);
    }
    ctx.globalAlpha = 1;
  }

  function roundRect(x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }

  var clock = 0;
  function draw() {
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    if (shake > 0) ctx.translate(rand(-shake, shake) * 0.5, rand(-shake, shake) * 0.5);
    drawRoom(clock);
    drawVent();
    for (var i = 0; i < ents.length; i++) {
      var e = ents[i];
      if (e.kind === "dust") drawDust(e, clock);
      else if (e.kind === "pollen") drawPollen(e);
      else if (e.kind === "hair") drawHair(e, clock);
      else if (e.kind === "smoke") drawSmoke(e, clock);
      else if (e.kind === "butterfly") drawButterfly(e);
      else if (e.kind === "filter") drawFilter(e, clock);
    }
    drawFx();
    if (state === "playing" && combo >= 5) {
      ctx.textAlign = "left"; ctx.font = "22px VT323, monospace";
      ctx.fillStyle = "#6ee7b7"; ctx.fillText("COMBO " + combo, 12, 24);
    }
  }

  // ---------- loop ----------
  var last = performance.now();
  function frame(now) {
    var dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (state === "playing") { update(dt); clock += dt; }
    else if (state === "ready") clock += dt;
    draw();
    requestAnimationFrame(frame);
  }

  // A few idle drifters on the start screen so it doesn't look empty
  reset();
  elapsed = 30;
  for (var k = 0; k < 5; k++) { spawnDebris(); var e0 = ents[ents.length - 1]; e0.x = rand(40, W - 40); e0.y = rand(170, 470); }
  elapsed = 0;

  // Test hook, only with ?test in the address (used for automated checks).
  if (/[?&]test\b/.test(location.search)) window.__dustBuster = { tap: tap, state: function () { return { state: state, score: score, lives: lives, ents: ents.length }; }, update: function (dt) { if (state === "playing") { update(dt); clock += dt; } draw(); }, ents: function () { return ents; }, butterfly: spawnButterfly, filter: spawnFilter, spawn: spawnDebris };

  resize();
  requestAnimationFrame(frame);
})();
