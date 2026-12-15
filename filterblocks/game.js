/* Filter Blocks — Ned Games. A falling block puzzle where every piece is a rectangular AC filter. */
(function () {
  "use strict";

  var COLS = 10, ROWS = 20, CELL = 30;            // logical board 300 x 600
  var W = COLS * CELL, H = ROWS * CELL;
  var T = 60;                                     // texture pixels per cell
  var BEST_KEY = "ng_filterblocks_best", MUTE_KEY = "ng_muted";

  // The seven filter sizes. One cell = 10 inches, so a 2x2 block is a 20x20x1 filter.
  var SIZES = [
    { w: 1, h: 1, frame: "#e9e2cf", name: "10x10x1" },
    { w: 2, h: 1, frame: "#8fd3ff", name: "20x10x1" },
    { w: 3, h: 1, frame: "#6ee7b7", name: "30x10x1" },
    { w: 4, h: 1, frame: "#ffd84d", name: "40x10x1" },
    { w: 2, h: 2, frame: "#ff9f5a", name: "20x20x1" },
    { w: 3, h: 2, frame: "#ff6f9a", name: "30x20x1" },
    { w: 3, h: 3, frame: "#b9a4ff", name: "30x30x1" }
  ];

  var $ = function (id) { return document.getElementById(id); };
  var canvas = $("canvas"), ctx = canvas.getContext("2d");
  var nextCanvas = $("nextCanvas"), nctx = nextCanvas.getContext("2d");
  var el = {
    score: $("score"), lines: $("lines"), level: $("level"), best: $("best"), status: $("status"),
    start: $("startOverlay"), pause: $("pauseOverlay"), over: $("overOverlay"),
    finalScore: $("finalScore"), bestLine: $("bestLine"), pauseBtn: $("pauseBtn"), soundBtn: $("soundBtn")
  };

  function load(k, d) { try { var v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } }
  function save(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  var best = parseInt(load(BEST_KEY, "0"), 10) || 0;
  var muted = load(MUTE_KEY, "1") !== "0";
  var reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // ---------- sound ----------
  var actx = null;
  function tone(freq, dur, type, vol, slideTo) {
    if (muted) return;
    try {
      if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
      if (actx.state === "suspended") actx.resume();
      var now = actx.currentTime, o = actx.createOscillator(), g = actx.createGain();
      o.type = type || "square"; o.frequency.setValueAtTime(freq, now);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, now + dur);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(vol || 0.04, now + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      o.connect(g).connect(actx.destination); o.start(now); o.stop(now + dur + 0.02);
    } catch (e) {}
  }
  var sfx = {
    move: function () { tone(220, 0.03, "square", 0.02); },
    rotate: function () { tone(520, 0.05, "square", 0.03, 700); },
    lock: function () { tone(140, 0.08, "triangle", 0.06, 90); },
    clear: function (n) { [523, 659, 784, 1047].slice(0, Math.max(1, n)).forEach(function (f, i) { setTimeout(function () { tone(f, 0.12, "square", 0.05); }, i * 70); }); },
    over: function () { tone(392, 0.25, "square", 0.06); setTimeout(function () { tone(262, 0.5, "square", 0.06, 120); }, 250); }
  };
  function renderSound() { el.soundBtn.textContent = muted ? "🔇 Sound off" : "🔊 Sound on"; el.soundBtn.setAttribute("aria-pressed", String(!muted)); }
  el.soundBtn.addEventListener("click", function () { muted = !muted; save(MUTE_KEY, muted ? "1" : "0"); renderSound(); sfx.rotate(); });
  renderSound();

  // ---------- filter textures ----------
  // Drawn once per size and orientation, like the photos: pleated media, a cardboard
  // frame with a diamond lattice, and the size printed on a label.
  var texCache = {};
  function sizeLabel(si, w, h) {
    // keep the printed size matched to the orientation (wide x tall)
    return (w * 10) + "x" + (h * 10) + "x1";
  }
  function texture(si, w, h) {
    var key = si + ":" + w + "x" + h;
    if (texCache[key]) return texCache[key];
    var c = document.createElement("canvas"), pw = w * T, ph = h * T;
    c.width = pw; c.height = ph;
    var g = c.getContext("2d"), frame = SIZES[si].frame;
    // pleated media
    var grad = g.createLinearGradient(0, 0, 0, ph);
    grad.addColorStop(0, "#f7f4ec"); grad.addColorStop(1, "#e4e0d4");
    g.fillStyle = grad; g.fillRect(0, 0, pw, ph);
    g.strokeStyle = "rgba(120,130,150,0.55)"; g.lineWidth = 1.4;
    var wavy = pw >= ph;
    for (var k = 6; k < (wavy ? ph : pw); k += 9) {
      g.beginPath();
      for (var t = 0; t <= (wavy ? pw : ph); t += 4) {
        var off = Math.sin(t / 7 + k) * 2.4;
        if (wavy) { if (t === 0) g.moveTo(t, k + off); else g.lineTo(t, k + off); }
        else { if (t === 0) g.moveTo(k + off, t); else g.lineTo(k + off, t); }
      }
      g.stroke();
    }
    // diamond lattice (the cardboard grille)
    g.save();
    g.beginPath(); g.rect(4, 4, pw - 8, ph - 8); g.clip();
    g.strokeStyle = frame; g.lineWidth = 7; g.lineCap = "butt";
    var step = 44;
    for (var d = -ph; d < pw + ph; d += step) {
      g.beginPath(); g.moveTo(d, 0); g.lineTo(d + ph, ph); g.stroke();
      g.beginPath(); g.moveTo(d, ph); g.lineTo(d + ph, 0); g.stroke();
    }
    g.restore();
    // outer frame
    g.strokeStyle = frame; g.lineWidth = 9; g.strokeRect(4.5, 4.5, pw - 9, ph - 9);
    g.strokeStyle = "rgba(18,20,46,0.85)"; g.lineWidth = 2; g.strokeRect(1, 1, pw - 2, ph - 2);
    g.strokeStyle = "rgba(255,255,255,0.55)"; g.lineWidth = 1.5; g.strokeRect(9.5, 9.5, pw - 19, ph - 19);
    // size label
    var label = sizeLabel(si, w, h);
    var vertical = w === 1 && h >= 3, show = w >= 2 || vertical;
    if (show) {
      g.save();
      if (vertical) { g.translate(pw / 2, ph / 2); g.rotate(-Math.PI / 2); } else g.translate(pw / 2, ph / 2);
      var fs = Math.min(24, (vertical ? ph : pw) * 0.17);
      g.font = "700 " + fs + "px 'Bricolage Grotesque', system-ui, sans-serif";
      var tw = g.measureText(label).width;
      g.fillStyle = "rgba(255,255,255,0.94)";
      roundRectOn(g, -tw / 2 - 8, -fs * 0.72, tw + 16, fs * 1.4, 6); g.fill();
      g.strokeStyle = "#1f4fa8"; g.lineWidth = 1.5; g.stroke();
      g.fillStyle = "#1f4fa8"; g.textAlign = "center"; g.textBaseline = "middle";
      g.fillText(label, 0, 1);
      g.restore();
    }
    texCache[key] = c;
    return c;
  }
  function roundRectOn(g, x, y, w, h, r) {
    g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
  }

  // ---------- sizing ----------
  var scale = 1;
  function resize() {
    var rect = canvas.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    canvas.width = Math.max(1, Math.round(rect.width * dpr)); canvas.height = Math.max(1, Math.round(rect.height * dpr));
    scale = canvas.width / W; draw(); drawNext();
  }
  window.addEventListener("resize", resize);

  // ---------- state ----------
  var state = "ready"; // ready | playing | paused | clearing | over
  var grid, cur, nextSi, bag, score = 0, lines = 0, level = 1, dropAcc = 0, lockTimer = 0, lockResets = 0, pieceSeq = 0, clearing = null, popups = [], softHeld = false;

  function emptyGrid() { var g = []; for (var r = 0; r < ROWS; r++) { g.push(new Array(COLS).fill(null)); } return g; }
  function takeFromBag() {
    if (!bag || !bag.length) {
      bag = [0, 1, 2, 3, 4, 5, 6];
      for (var i = bag.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), t = bag[i]; bag[i] = bag[j]; bag[j] = t; }
    }
    return bag.pop();
  }
  function reset() {
    grid = emptyGrid(); bag = []; score = 0; lines = 0; level = 1; dropAcc = 0; lockTimer = 0; lockResets = 0; pieceSeq = 0;
    clearing = null; popups = []; softHeld = false;
    nextSi = takeFromBag(); cur = null; spawn();
    updateHud();
  }
  function spawn() {
    var si = nextSi; nextSi = takeFromBag();
    var s = SIZES[si];
    cur = { si: si, w: s.w, h: s.h, x: Math.floor((COLS - s.w) / 2), y: 0, id: ++pieceSeq };
    lockTimer = 0; lockResets = 0; dropAcc = 0;
    drawNext();
    if (collides(cur.x, cur.y, cur.w, cur.h)) { gameOver(); return false; }
    return true;
  }
  function collides(x, y, w, h) {
    if (x < 0 || x + w > COLS || y + h > ROWS) return true;
    for (var r = Math.max(0, y); r < y + h; r++) for (var c = x; c < x + w; c++) if (grid[r][c]) return true;
    return false;
  }
  // Time (ms) for a filter to fall one row at each level; level 15 and up stay at 50 ms.
  var LEVEL_MS = [600, 500, 400, 300, 250, 200, 150, 130, 110, 100, 90, 80, 70, 60, 50];
  function gravityMs() { return LEVEL_MS[Math.min(level, LEVEL_MS.length) - 1]; }

  function updateHud() {
    el.score.textContent = score; el.lines.textContent = lines; el.level.textContent = level; el.best.textContent = best;
  }
  function say(m) { el.status.textContent = m; }

  // ---------- moves ----------
  function grounded() { return collides(cur.x, cur.y + 1, cur.w, cur.h); }
  function afterMove() { if (grounded() && lockResets < 15) { lockTimer = 0; lockResets++; } }
  function move(dx) {
    if (state !== "playing") return false;
    if (!collides(cur.x + dx, cur.y, cur.w, cur.h)) { cur.x += dx; sfx.move(); afterMove(); return true; }
    return false;
  }
  function rotate() {
    if (state !== "playing" || cur.w === cur.h) { if (state === "playing") sfx.rotate(); return; }
    var nw = cur.h, nh = cur.w;
    var bx = cur.x + Math.floor((cur.w - nw) / 2), by = cur.y + Math.floor((cur.h - nh) / 2);
    var kicks = [[0, 0], [-1, 0], [1, 0], [-2, 0], [2, 0], [0, -1], [-1, -1], [1, -1], [0, -2]];
    for (var i = 0; i < kicks.length; i++) {
      var nx = bx + kicks[i][0], ny = Math.max(0, by + kicks[i][1]);
      if (!collides(nx, ny, nw, nh)) { cur.x = nx; cur.y = ny; cur.w = nw; cur.h = nh; sfx.rotate(); afterMove(); return; }
    }
  }
  function softDrop() {
    if (state !== "playing") return;
    if (!grounded()) { cur.y++; score += 1; dropAcc = 0; updateHud(); } else lockPiece();
  }
  function hardDrop() {
    if (state !== "playing") return;
    var n = 0; while (!grounded()) { cur.y++; n++; }
    score += n * 2; updateHud(); lockPiece();
  }
  function ghostY() { var y = cur.y; while (!collides(cur.x, y + 1, cur.w, cur.h)) y++; return y; }

  function lockPiece() {
    var key = cur.si + ":" + cur.w + "x" + cur.h;
    for (var r = 0; r < cur.h; r++) for (var c = 0; c < cur.w; c++) {
      if (cur.y + r >= 0) grid[cur.y + r][cur.x + c] = { key: key, si: cur.si, w: cur.w, h: cur.h, ox: c, oy: r, id: cur.id };
    }
    sfx.lock();
    var full = [];
    for (r = 0; r < ROWS; r++) if (grid[r].every(function (v) { return v; })) full.push(r);
    if (full.length) {
      clearing = { rows: full, t: 0 }; state = "clearing";
      var pts = [0, 100, 300, 500, 800][Math.min(4, full.length)] * level;
      score += pts;
      var names = ["", "SHIPPED!", "DOUBLE!", "TRIPLE!", "FULL TRUCK!"];
      popups.push({ text: names[Math.min(4, full.length)] + " +" + pts, y: full[0] * CELL, t: 0 });
      sfx.clear(full.length);
      say(full.length === 1 ? "1 row shipped out! +" + pts : full.length + " rows shipped out! +" + pts);
    } else {
      spawn();
    }
    updateHud();
  }
  function finishClear() {
    var rows = clearing.rows;
    grid = grid.filter(function (row, i) { return rows.indexOf(i) < 0; });
    while (grid.length < ROWS) grid.unshift(new Array(COLS).fill(null));
    var before = level;
    lines += rows.length; level = 1 + Math.floor(lines / 10);
    if (level > before) say("Level " + level + "! The filters are falling faster.");
    clearing = null; state = "playing";
    updateHud();
    spawn();
  }

  // ---------- input ----------
  var held = {}, dasTimer = 0, dasDir = 0;
  document.addEventListener("keydown", function (e) {
    var k = e.key;
    if ((k === " " || k === "Enter") && (state === "ready" || state === "over") && document.activeElement === document.body) { e.preventDefault(); start(); return; }
    if (k === "p" || k === "P" || k === "Escape") { e.preventDefault(); state === "paused" ? resume() : pause(); return; }
    if (state !== "playing") { if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", " "].indexOf(k) >= 0 && state !== "ready" && state !== "over") e.preventDefault(); return; }
    if (k === "ArrowLeft" || k === "a" || k === "A") { e.preventDefault(); if (!held.left) { held.left = true; move(-1); dasDir = -1; dasTimer = 0; } }
    else if (k === "ArrowRight" || k === "d" || k === "D") { e.preventDefault(); if (!held.right) { held.right = true; move(1); dasDir = 1; dasTimer = 0; } }
    else if (k === "ArrowUp" || k === "x" || k === "X" || k === "w" || k === "W") { e.preventDefault(); if (!e.repeat) rotate(); }
    else if (k === "ArrowDown" || k === "s" || k === "S") { e.preventDefault(); softHeld = true; }
    else if (k === " ") { e.preventDefault(); if (!e.repeat) hardDrop(); }
  });
  document.addEventListener("keyup", function (e) {
    var k = e.key;
    if (k === "ArrowLeft" || k === "a" || k === "A") { held.left = false; if (dasDir === -1) dasDir = held.right ? 1 : 0; }
    if (k === "ArrowRight" || k === "d" || k === "D") { held.right = false; if (dasDir === 1) dasDir = held.left ? -1 : 0; }
    if (k === "ArrowDown" || k === "s" || k === "S") softHeld = false;
  });

  // touch buttons (with hold-to-repeat for left, right and down)
  Array.prototype.forEach.call(document.querySelectorAll(".touch-pad [data-act]"), function (b) {
    var act = b.getAttribute("data-act"), rep = null;
    function fire() {
      if (act === "left") move(-1); else if (act === "right") move(1);
      else if (act === "rotate") rotate(); else if (act === "soft") softDrop(); else if (act === "hard") hardDrop();
    }
    b.addEventListener("pointerdown", function (e) {
      e.preventDefault(); b.classList.add("down");
      if (state === "paused") resume();
      fire();
      if (act === "left" || act === "right" || act === "soft") rep = setTimeout(function again() { fire(); rep = setTimeout(again, act === "soft" ? 45 : 70); }, 180);
    });
    ["pointerup", "pointercancel", "pointerleave"].forEach(function (ev) { b.addEventListener(ev, function () { b.classList.remove("down"); clearTimeout(rep); rep = null; }); });
  });

  // gestures on the board: tap = turn, drag sideways = move, flick down = drop
  var g0 = null;
  canvas.addEventListener("pointerdown", function (e) {
    if (state !== "playing") return;
    g0 = { x: e.clientX, y: e.clientY, t: performance.now(), stepX: e.clientX, moved: false };
  });
  canvas.addEventListener("pointermove", function (e) {
    if (!g0 || state !== "playing") return;
    var cellPx = canvas.getBoundingClientRect().width / COLS;
    var dx = e.clientX - g0.stepX;
    while (Math.abs(dx) >= cellPx * 0.9) { move(dx > 0 ? 1 : -1); g0.stepX += (dx > 0 ? 1 : -1) * cellPx * 0.9; dx = e.clientX - g0.stepX; g0.moved = true; }
  });
  canvas.addEventListener("pointerup", function (e) {
    if (!g0 || state !== "playing") { g0 = null; return; }
    var dx = e.clientX - g0.x, dy = e.clientY - g0.y, dt = performance.now() - g0.t;
    if (dy > 50 && dy > Math.abs(dx) * 1.5 && dt < 450) hardDrop();
    else if (!g0.moved && Math.abs(dx) < 12 && Math.abs(dy) < 12 && dt < 350) rotate();
    g0 = null;
  });
  canvas.addEventListener("pointercancel", function () { g0 = null; });

  // ---------- state changes ----------
  function start() {
    reset(); state = "playing";
    el.start.hidden = true; el.over.hidden = true; el.pause.hidden = true;
    el.pauseBtn.disabled = false; el.pauseBtn.textContent = "❚❚ Pause";
    say("Fill a whole row to ship it out!");
    last = performance.now();
  }
  function pause() {
    if (state !== "playing" && state !== "clearing") return;
    pausedFrom = state; state = "paused"; el.pause.hidden = false; el.pauseBtn.textContent = "▶ Resume"; say("Paused.");
    held = {}; dasDir = 0; softHeld = false;
  }
  var pausedFrom = "playing";
  function resume() { if (state !== "paused") return; state = pausedFrom; el.pause.hidden = true; el.pauseBtn.textContent = "❚❚ Pause"; say(""); last = performance.now(); }
  function gameOver() {
    state = "over"; sfx.over();
    var isBest = score > best;
    if (isBest) { best = score; save(BEST_KEY, String(best)); }
    updateHud();
    el.finalScore.textContent = score;
    el.bestLine.textContent = isBest && score > 0 ? "★ NEW BEST! ★" : "BEST: " + best;
    el.over.hidden = false; el.pauseBtn.disabled = true; el.pauseBtn.textContent = "❚❚ Pause";
    say("The warehouse is full! You shipped " + lines + (lines === 1 ? " row" : " rows") + " and scored " + score + ".");
  }

  $("startBtn").addEventListener("click", start);
  $("againBtn").addEventListener("click", start);
  $("resumeBtn").addEventListener("click", resume);
  el.pauseBtn.addEventListener("click", function () { state === "paused" ? resume() : pause(); });
  el.pauseBtn.disabled = true;
  document.addEventListener("visibilitychange", function () { if (document.hidden) pause(); });
  window.addEventListener("blur", pause);

  $("shareBtn").addEventListener("click", function () {
    var data = { title: "Filter Blocks", text: best > 0 ? "My best in Filter Blocks is " + best + ". Can you beat it?" : "A falling block puzzle where every piece is an AC filter!", url: "https://games.nedwebservices.com/filterblocks/" };
    if (navigator.share) { navigator.share(data).catch(function () {}); return; }
    try { navigator.clipboard.writeText(data.text + " " + data.url).then(function () { say("Link copied. Share it with a friend!"); }, function () { say("Share this link: " + data.url); }); }
    catch (e) { say("Share this link: " + data.url); }
  });

  // ---------- drawing ----------
  function drawBoard() {
    var g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, "#1b1d4d"); g.addColorStop(1, "#101233");
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = "rgba(124,220,255,0.06)"; ctx.lineWidth = 1;
    for (var c = 1; c < COLS; c++) { ctx.beginPath(); ctx.moveTo(c * CELL + 0.5, 0); ctx.lineTo(c * CELL + 0.5, H); ctx.stroke(); }
    for (var r = 1; r < ROWS; r++) { ctx.beginPath(); ctx.moveTo(0, r * CELL + 0.5); ctx.lineTo(W, r * CELL + 0.5); ctx.stroke(); }
    // danger zone at the top
    ctx.fillStyle = "rgba(255,92,138,0.06)"; ctx.fillRect(0, 0, W, CELL * 2);
  }
  function drawCellFrom(cell, x, y) {
    var tex = texture(cell.si, cell.w, cell.h);
    ctx.drawImage(tex, cell.ox * T, cell.oy * T, T, T, x, y, CELL, CELL);
  }
  function drawGrid() {
    for (var r = 0; r < ROWS; r++) for (var c = 0; c < COLS; c++) {
      var cell = grid[r][c]; if (!cell) continue;
      drawCellFrom(cell, c * CELL, r * CELL);
      // dark edge where this cell meets a different filter (or a cut from a cleared row)
      ctx.strokeStyle = "rgba(18,20,46,0.9)"; ctx.lineWidth = 1.5;
      var up = r > 0 && grid[r - 1][c], dn = r < ROWS - 1 && grid[r + 1][c];
      if (!(up && up.id === cell.id && cell.oy > 0)) { ctx.beginPath(); ctx.moveTo(c * CELL, r * CELL + 0.75); ctx.lineTo(c * CELL + CELL, r * CELL + 0.75); ctx.stroke(); }
      if (!(dn && dn.id === cell.id && cell.oy < cell.h - 1)) { ctx.beginPath(); ctx.moveTo(c * CELL, r * CELL + CELL - 0.75); ctx.lineTo(c * CELL + CELL, r * CELL + CELL - 0.75); ctx.stroke(); }
    }
  }
  function drawPiece(p, y, alpha) {
    ctx.globalAlpha = alpha;
    ctx.drawImage(texture(p.si, p.w, p.h), p.x * CELL, y * CELL, p.w * CELL, p.h * CELL);
    ctx.globalAlpha = 1;
  }
  function drawGhost() {
    var gy = ghostY(); if (gy === cur.y) return;
    ctx.fillStyle = "rgba(255,255,255,0.07)"; ctx.fillRect(cur.x * CELL + 1, gy * CELL + 1, cur.w * CELL - 2, cur.h * CELL - 2);
    ctx.setLineDash([5, 4]); ctx.strokeStyle = SIZES[cur.si].frame; ctx.lineWidth = 2;
    ctx.strokeRect(cur.x * CELL + 2, gy * CELL + 2, cur.w * CELL - 4, cur.h * CELL - 4); ctx.setLineDash([]);
  }
  function drawClearing() {
    if (!clearing) return;
    var k = Math.min(1, clearing.t / 0.32);
    clearing.rows.forEach(function (r) {
      ctx.fillStyle = "rgba(255,255,255," + (0.85 * (1 - k * 0.6)) + ")";
      var w = reduceMotion ? W : W * (1 - k);
      ctx.fillRect((W - w) / 2, r * CELL, w, CELL);
    });
  }
  function drawPopups() {
    ctx.textAlign = "center"; ctx.font = "30px VT323, monospace";
    popups.forEach(function (p) {
      var a = 1 - p.t / 1.2; if (a <= 0) return;
      ctx.globalAlpha = a;
      ctx.fillStyle = "#12142e"; ctx.fillText(p.text, W / 2 + 2, p.y - p.t * 30 + 2);
      ctx.fillStyle = "#ffd84d"; ctx.fillText(p.text, W / 2, p.y - p.t * 30);
      ctx.globalAlpha = 1;
    });
  }
  function draw() {
    if (!grid) return;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    drawBoard();
    drawGrid();
    if (cur && (state === "playing" || state === "paused")) { drawGhost(); drawPiece(cur, cur.y, 1); }
    drawClearing();
    drawPopups();
  }
  function drawNext() {
    var cw = nextCanvas.width, ch = nextCanvas.height;
    nctx.clearRect(0, 0, cw, ch);
    if (nextSi == null) return;
    var s = SIZES[nextSi], unit = Math.min((cw - 16) / s.w, (ch - 16) / s.h, 44);
    var pw = s.w * unit, ph = s.h * unit;
    nctx.drawImage(texture(nextSi, s.w, s.h), (cw - pw) / 2, (ch - ph) / 2, pw, ph);
  }

  // ---------- loop ----------
  var last = performance.now();
  function frame(now) {
    var dt = Math.min(0.1, (now - last) / 1000); last = now;
    if (state === "playing" && !held.__test) {
      // auto-repeat for held left/right keys
      if (dasDir) { dasTimer += dt; while (dasTimer > 0.17) { if (!move(dasDir)) { dasTimer = 0.17 - 0.045; break; } dasTimer -= 0.045; } }
      var interval = softHeld ? Math.min(45, gravityMs()) : gravityMs();
      if (grounded()) {
        lockTimer += dt * 1000;
        if (lockTimer >= 480) lockPiece();
      } else {
        dropAcc += dt * 1000;
        while (dropAcc >= interval && !grounded()) { dropAcc -= interval; cur.y++; if (softHeld) { score += 1; updateHud(); } }
      }
    } else if (state === "clearing") {
      clearing.t += dt;
      if (clearing.t >= 0.32) finishClear();
    }
    for (var i = popups.length - 1; i >= 0; i--) { popups[i].t += dt; if (popups[i].t > 1.2) popups.splice(i, 1); }
    draw();
    requestAnimationFrame(frame);
  }

  if (/[?&]test\b/.test(location.search)) window.__fb = {
    get: function () { return { state: state, score: score, lines: lines, level: level, cur: cur, next: nextSi }; },
    hold: function () { held.__test = true; },
    left: function () { return move(-1); }, right: function () { return move(1); }, rotate: rotate, hard: hardDrop, soft: softDrop,
    setNext: function (si) { nextSi = si; drawNext(); },
    setCur: function (si, x, w, h) { var s = SIZES[si]; cur = { si: si, w: w || s.w, h: h || s.h, x: x, y: 0, id: ++pieceSeq }; },
    fillRow: function (r, gapAt) { for (var c = 0; c < COLS; c++) if (c !== gapAt) grid[r][c] = { key: "0:1x1", si: 0, w: 1, h: 1, ox: 0, oy: 0, id: -1 - r * 100 - c }; },
    place: function (si, x, y, w, h) { var s = SIZES[si]; w = w || s.w; h = h || s.h; var id = ++pieceSeq; for (var r = 0; r < h; r++) for (var c = 0; c < w; c++) grid[y + r][x + c] = { key: "", si: si, w: w, h: h, ox: c, oy: r, id: id }; },
    tick: function (s) { var steps = Math.round(s / 0.016); for (var i = 0; i < steps; i++) { last = performance.now() - 16; held.__test = false; frame(performance.now()); held.__test = true; } }
  };

  // Preview a few stacked filters behind the start screen
  grid = emptyGrid(); nextSi = 4;
  (function demo() {
    var put = function (si, x, y, w, h) { var s = SIZES[si]; w = w || s.w; h = h || s.h; var id = 9000 + si * 10 + x; for (var r = 0; r < h; r++) for (var c = 0; c < w; c++) grid[y + r][x + c] = { si: si, w: w, h: h, ox: c, oy: r, id: id }; };
    put(6, 0, 17); put(4, 3, 18); put(5, 5, 18); put(3, 0, 16); put(2, 8, 15, 1, 3); put(1, 4, 17); put(0, 6, 17); put(0, 9, 18); put(1, 8, 19, 2, 1);
  })();

  resize();
  requestAnimationFrame(frame);
})();
