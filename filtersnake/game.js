/* Filter Snake — Ned Games. The classic Nokia-style snake, but you're an AC filter eating dust. */
(function () {
  "use strict";

  var COLS = 15, ROWS = 15, CELL = 24, TOP = 30;   // logical board: 360 x 390
  var W = COLS * CELL, H = ROWS * CELL + TOP;
  var PX = 2.4;                                     // one LCD "pixel" (9x9 per cell)
  var SPEEDS = [{ name: "SLOW", ms: 260, mult: 1 }, { name: "NORMAL", ms: 190, mult: 2 }, { name: "FAST", ms: 135, mult: 3 }];
  var LCD_BG = "#c7d3a0", LCD_GHOST = "#c0cc97", LCD_INK = "#2b3a1f";
  var BEST_KEY = "ng_filtersnake_best", MUTE_KEY = "ng_muted", OPT_KEY = "ng_filtersnake_opts";

  var $ = function (id) { return document.getElementById(id); };
  var canvas = $("canvas"), ctx = canvas.getContext("2d");
  var el = {
    score: $("score"), length: $("length"), best: $("best"), status: $("status"),
    start: $("startOverlay"), pause: $("pauseOverlay"), over: $("overOverlay"),
    count: $("countOverlay"), countNum: $("countNum"), countTip: $("countTip"),
    finalScore: $("finalScore"), bestLine: $("bestLine"), pauseBtn: $("pauseBtn"), soundBtn: $("soundBtn")
  };

  function load(k, d) { try { var v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } }
  function save(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  var best = parseInt(load(BEST_KEY, "0"), 10) || 0;
  var muted = load(MUTE_KEY, "1") !== "0";
  var opts = { speed: 1, walls: 0 };
  try { var o = JSON.parse(load(OPT_KEY, "{}")); if (o.speed >= 0 && o.speed <= 2) opts.speed = o.speed; if (o.walls === 0 || o.walls === 1) opts.walls = o.walls; } catch (e) {}

  // ---------- sound (Nokia-ish beeps) ----------
  var actx = null;
  function beep(freq, dur, vol) {
    if (muted) return;
    try {
      if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
      if (actx.state === "suspended") actx.resume();
      var now = actx.currentTime, osc = actx.createOscillator(), g = actx.createGain();
      osc.type = "square"; osc.frequency.setValueAtTime(freq, now);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(vol || 0.05, now + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      osc.connect(g).connect(actx.destination); osc.start(now); osc.stop(now + dur + 0.02);
    } catch (e) {}
  }
  var sfx = {
    eat: function () { beep(1320, 0.05); },
    bonus: function () { beep(1568, 0.06); setTimeout(function () { beep(2093, 0.08); }, 70); },
    bonusShow: function () { beep(988, 0.04, 0.03); },
    tick: function () { beep(880, 0.08, 0.04); },
    go: function () { beep(1760, 0.14, 0.05); },
    die: function () { beep(330, 0.15, 0.07); setTimeout(function () { beep(220, 0.3, 0.07); }, 160); }
  };
  function renderSound() { el.soundBtn.textContent = muted ? "🔇 Sound off" : "🔊 Sound on"; el.soundBtn.setAttribute("aria-pressed", String(!muted)); }
  el.soundBtn.addEventListener("click", function () { muted = !muted; save(MUTE_KEY, muted ? "1" : "0"); renderSound(); sfx.eat(); });
  renderSound();

  // ---------- sprites ----------
  // Sprites are 9x9; "#" = dark LCD pixel.
  var DUST_A = [
    "..#.#.#..",
    ".#######.",
    "#########",
    "##.###.##",
    "##.###.##",
    "#########",
    ".#######.",
    "#.#####.#",
    "..#.#.#.."];
  var DUST_B = [
    ".#.#.#.#.",
    "#.#####.#",
    ".#######.",
    "##.###.##",
    "##.###.##",
    "#########",
    "#########",
    ".#######.",
    "#.#.#.#.#"];
  var POLLEN_A = [
    "....#....",
    ".#..#..#.",
    "..#####..",
    "..#...#..",
    "###...###",
    "..#...#..",
    "..#####..",
    ".#..#..#.",
    "....#...."];
  var POLLEN_B = [
    "#...#...#",
    ".#.###.#.",
    "..#####..",
    ".##...##.",
    "###...###",
    ".##...##.",
    "..#####..",
    ".#.###.#.",
    "#...#...#"];
  // A little pleated filter: thick cardboard frame with pleats. Dirty = it just swallowed dust.
  var BODY = [
    "#########",
    "#########",
    "#.#.#.#.#",
    "#.#.#.#.#",
    "#.#.#.#.#",
    "#.#.#.#.#",
    "#.#.#.#.#",
    "#########",
    "#########"];
  var BODY_DIRTY = [
    "#########",
    "#########",
    "#.###.#.#",
    "###.#####",
    "#.#####.#",
    "####.##.#",
    "#.#.###.#",
    "#########",
    "#########"];
  // Head: a filter with a face, facing right. Pleats at the back, eyes and a mouth at the front.
  var HEAD_OPEN = [
    "########.",
    "#.#.....#",
    "#.#..##.#",
    "#.#..##..",
    "#.#......",
    "#.#..##..",
    "#.#..##.#",
    "#.#.....#",
    "########."];
  var HEAD_SHUT = HEAD_OPEN.slice();
  HEAD_SHUT[3] = "#.#..##.#"; HEAD_SHUT[4] = "#.#.....#"; HEAD_SHUT[5] = "#.#..##.#";
  function rotate(rows, dir) {
    var n = rows.length, out = [], r, c, g = rows.map(function (s) { return s.split(""); });
    for (r = 0; r < n; r++) { out.push([]); for (c = 0; c < n; c++) {
      var v;
      if (dir === "right") v = g[r][c];
      else if (dir === "left") v = g[r][n - 1 - c];
      else if (dir === "down") v = g[c][r];
      else v = g[n - 1 - c][r]; // up
      out[r].push(v);
    } }
    return out.map(function (a) { return a.join(""); });
  }
  var BODY_V = rotate(BODY, "down"), BODY_DIRTY_V = rotate(BODY_DIRTY, "down");
  var HEADS = {};
  ["right", "left", "up", "down"].forEach(function (d) { HEADS[d] = { open: rotate(HEAD_OPEN, d), shut: rotate(HEAD_SHUT, d) }; });

  // ---------- sizing ----------
  var scale = 1;
  function resize() {
    var rect = canvas.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    canvas.width = Math.round(rect.width * dpr); canvas.height = Math.round(rect.height * dpr);
    scale = canvas.width / W; draw();
  }
  window.addEventListener("resize", resize);

  // ---------- state ----------
  var state = "ready"; // ready | countdown | playing | paused | over
  var snake, dir, queue, grow, food, foodAnim, bonus, eatenCount, score, acc, tickCount, mouth, flash;
  var DIRS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
  var OPP = { up: "down", down: "up", left: "right", right: "left" };

  function reset() {
    var cx = 5, cy = 7;
    snake = [];
    for (var i = 0; i < 4; i++) snake.push({ x: cx - i, y: cy, full: false });
    dir = "right"; queue = []; grow = 0; bonus = null; eatenCount = 0; score = 0; acc = 0; tickCount = 0; mouth = 0; flash = 0;
    placeFood();
    updateHud();
  }
  function occupied(x, y) {
    for (var i = 0; i < snake.length; i++) if (snake[i].x === x && snake[i].y === y) return true;
    if (food && food.x === x && food.y === y) return true;
    if (bonus && bonus.x === x && bonus.y === y) return true;
    return false;
  }
  function randomFree() {
    var free = [];
    for (var y = 0; y < ROWS; y++) for (var x = 0; x < COLS; x++) if (!occupied(x, y)) free.push({ x: x, y: y });
    return free.length ? free[Math.floor(Math.random() * free.length)] : null;
  }
  function placeFood() { food = null; food = randomFree(); }

  function updateHud() {
    el.score.textContent = score; el.length.textContent = snake.length; el.best.textContent = best;
  }
  function say(m) { el.status.textContent = m; }

  // ---------- input ----------
  function steer(d) {
    if (state === "ready" || state === "over") return;
    if (state === "paused") resume();
    var last = queue.length ? queue[queue.length - 1] : dir;
    if (d === last || d === OPP[last]) return;
    if (queue.length < 3) queue.push(d);
  }
  var KEYMAP = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right", w: "up", s: "down", a: "left", d: "right", W: "up", S: "down", A: "left", D: "right",
    "8": "up", "2": "down", "4": "left", "6": "right" };
  document.addEventListener("keydown", function (e) {
    var t = e.target; if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
    if (KEYMAP[e.key] && (state === "playing" || state === "paused" || state === "countdown")) { e.preventDefault(); steer(KEYMAP[e.key]); return; }
    if ((e.key === " " || e.key === "Enter") && (state === "ready" || state === "over") && document.activeElement === document.body) { e.preventDefault(); start(); return; }
    if (e.key === "p" || e.key === "P" || e.key === "Escape" || (e.key === " " && state !== "ready" && state !== "over")) {
      e.preventDefault(); state === "paused" ? resume() : pause();
    }
  });
  // swipe on the board
  var sx = null, sy = null;
  canvas.addEventListener("pointerdown", function (e) { sx = e.clientX; sy = e.clientY; });
  canvas.addEventListener("pointermove", function (e) {
    if (sx === null) return;
    var dx = e.clientX - sx, dy = e.clientY - sy;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 22) return;
    steer(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "right" : "left") : (dy > 0 ? "down" : "up"));
    sx = e.clientX; sy = e.clientY;
  });
  ["pointerup", "pointercancel", "pointerleave"].forEach(function (ev) { canvas.addEventListener(ev, function () { sx = sy = null; }); });
  // d-pad
  Array.prototype.forEach.call(document.querySelectorAll(".dpad [data-dir]"), function (b) {
    b.addEventListener("pointerdown", function (e) { e.preventDefault(); b.classList.add("down"); steer(b.getAttribute("data-dir")); });
    ["pointerup", "pointercancel", "pointerleave"].forEach(function (ev) { b.addEventListener(ev, function () { b.classList.remove("down"); }); });
  });
  $("padPause").addEventListener("click", function () {
    if (state === "playing") pause(); else if (state === "paused") resume(); else if (state === "ready" || state === "over") start();
  });

  // options
  function renderOpts() {
    Array.prototype.forEach.call(document.querySelectorAll("#speedSeg button"), function (b) { b.setAttribute("aria-pressed", String(+b.getAttribute("data-speed") === opts.speed)); });
    Array.prototype.forEach.call(document.querySelectorAll("#wallSeg button"), function (b) { b.setAttribute("aria-pressed", String(+b.getAttribute("data-walls") === opts.walls)); });
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("#speedSeg button, #wallSeg button");
    if (!b) return;
    if (b.hasAttribute("data-speed")) opts.speed = +b.getAttribute("data-speed");
    if (b.hasAttribute("data-walls")) opts.walls = +b.getAttribute("data-walls");
    save(OPT_KEY, JSON.stringify(opts)); renderOpts(); draw();
  });
  renderOpts();

  // ---------- game logic ----------
  function tick() {
    tickCount++;
    if (queue.length) dir = queue.shift();
    var head = snake[0], v = DIRS[dir], nx = head.x + v[0], ny = head.y + v[1];
    if (nx < 0 || nx >= COLS || ny < 0 || ny >= ROWS) {
      if (opts.walls) return die("You hit the wall!");
      nx = (nx + COLS) % COLS; ny = (ny + ROWS) % ROWS;
    }
    var willEat = food && food.x === nx && food.y === ny;
    var willBonus = bonus && bonus.x === nx && bonus.y === ny;
    var growing = grow > 0 || willEat;
    var limit = growing ? snake.length : snake.length - 1; // tail moves away unless growing
    for (var i = 0; i < limit; i++) if (snake[i].x === nx && snake[i].y === ny) return die("You bit your own tail!");

    snake.unshift({ x: nx, y: ny, full: willEat || willBonus });
    if (grow > 0) grow--; else if (!willEat) snake.pop();

    var mult = SPEEDS[opts.speed].mult;
    if (willEat) {
      score += 10 * mult; eatenCount++; mouth = 3;
      sfx.eat(); placeFood();
      if (eatenCount % 5 === 0 && !bonus) spawnBonus();
      if (!food) return win();
    }
    if (willBonus) {
      var pts = (10 + bonus.life) * mult;
      score += pts; grow += 1; mouth = 3; bonus = null; flash = 6;
      sfx.bonus(); say("Pollen bonus! +" + pts);
    }
    if (bonus) { bonus.life--; if (bonus.life <= 0) { bonus = null; } }
    if (mouth > 0) mouth--;
    updateHud();
  }
  function spawnBonus() {
    var spot = randomFree(); if (!spot) return;
    bonus = { x: spot.x, y: spot.y, life: 40 }; sfx.bonusShow();
    say("Pollen! Grab it before it blows away.");
  }

  function die(msg) {
    state = "over"; flash = 0; sfx.die();
    var isBest = score > best;
    if (isBest) { best = score; save(BEST_KEY, String(best)); }
    updateHud();
    el.finalScore.textContent = score;
    el.bestLine.textContent = isBest && score > 0 ? "★ NEW BEST! ★" : "BEST: " + best;
    el.over.querySelector("h2").textContent = "CLOGGED!";
    el.over.hidden = false; el.pauseBtn.disabled = true; el.pauseBtn.textContent = "❚❚ Pause";
    say(msg + " Your filter grew to " + snake.length + " and scored " + score + ".");
    deadAt = performance.now();
  }
  function win() {
    die("You filled the whole screen!");
    el.over.querySelector("h2").textContent = "SPOTLESS!";
  }

  // Filter tips shown during the 3-2-1 countdown (one per game, in rotation).
  var TIPS = [
    "A filter traps dust every minute your AC runs. Once it clogs, your system works harder.",
    "Change your AC filter every 1 to 3 months. Sooner with pets or allergies.",
    "A dusty filter cuts airflow, raises your power bill and wears out your AC.",
    "Pet hair and pollen clog filters fast. Check yours every month.",
    "Hold your filter up to a light. If you can't see through it, it's time to swap it.",
    "A clean filter means cleaner air and a longer life for your AC."
  ];
  var tipIndex = Math.floor(Math.random() * TIPS.length);
  var countLeft = 0, countShown = 0;

  function start() {
    reset(); state = "countdown";
    el.start.hidden = true; el.over.hidden = true; el.pause.hidden = true;
    el.pauseBtn.disabled = true; el.pauseBtn.textContent = "❚❚ Pause";
    el.countTip.textContent = TIPS[tipIndex]; tipIndex = (tipIndex + 1) % TIPS.length;
    countLeft = 3; countShown = 3; showCount(3); el.count.hidden = false;
    sfx.tick(); say("Get ready. 3");
    last = performance.now();
    canvas.focus && canvas.focus();
  }
  function showCount(n) {
    el.countNum.textContent = String(n);
    el.countNum.style.animation = "none"; void el.countNum.offsetWidth; el.countNum.style.animation = "";
  }
  function countdownStep(dt) {
    countLeft -= dt;
    var n = Math.ceil(countLeft);
    if (n !== countShown && n > 0) { countShown = n; showCount(n); sfx.tick(); say(String(n)); }
    if (countLeft <= 0) go();
  }
  function go() {
    el.count.hidden = true; state = "playing"; acc = 0;
    el.pauseBtn.disabled = false; sfx.go();
    say(SPEEDS[opts.speed].name.charAt(0) + SPEEDS[opts.speed].name.slice(1).toLowerCase() + " speed, walls " + (opts.walls ? "on" : "off") + ". Go eat some dust!");
  }
  function pause() { if (state !== "playing") return; state = "paused"; el.pause.hidden = false; el.pauseBtn.textContent = "▶ Resume"; say("Paused."); }
  function resume() { if (state !== "paused") return; state = "playing"; el.pause.hidden = true; el.pauseBtn.textContent = "❚❚ Pause"; say(""); last = performance.now(); }
  function showMenu() { el.over.hidden = true; el.start.hidden = false; state = "ready"; reset(); draw(); }

  $("startBtn").addEventListener("click", start);
  $("againBtn").addEventListener("click", start);
  $("menuBtn").addEventListener("click", showMenu);
  $("resumeBtn").addEventListener("click", resume);
  el.pauseBtn.addEventListener("click", function () { state === "paused" ? resume() : pause(); });
  el.pauseBtn.disabled = true;
  document.addEventListener("visibilitychange", function () { if (document.hidden) pause(); });
  window.addEventListener("blur", pause);

  $("shareBtn").addEventListener("click", function () {
    var data = { title: "Filter Snake", text: best > 0 ? "My best in Filter Snake is " + best + ". Can you beat it?" : "The classic snake game, but you're an AC filter eating dust!", url: "https://games.nedwebservices.com/filtersnake/" };
    if (navigator.share) { navigator.share(data).catch(function () {}); return; }
    try { navigator.clipboard.writeText(data.text + " " + data.url).then(function () { say("Link copied. Share it with a friend!"); }, function () { say("Share this link: " + data.url); }); }
    catch (e) { say("Share this link: " + data.url); }
  });

  // ---------- drawing ----------
  function spriteAt(rows, ox, oy) {
    ctx.fillStyle = LCD_INK;
    for (var r = 0; r < rows.length; r++) for (var c = 0; c < rows[r].length; c++)
      if (rows[r].charAt(c) === "#") ctx.fillRect(ox + c * PX, oy + r * PX, PX - 0.35, PX - 0.35);
  }
  function sprite(rows, cx, cy) { spriteAt(rows, cx * CELL + 1.2, TOP + cy * CELL + 1.2); }
  function digits(text, x, y, size, align) {
    ctx.fillStyle = LCD_INK; ctx.font = size + "px VT323, monospace"; ctx.textAlign = align || "left"; ctx.textBaseline = "alphabetic";
    ctx.fillText(text, x, y);
  }

  var clock = 0, deadAt = 0, held = false;
  function draw() {
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.fillStyle = LCD_BG; ctx.fillRect(0, 0, W, H);
    // faint LCD pixel grid
    ctx.fillStyle = LCD_GHOST;
    for (var y = 0; y < ROWS; y++) for (var x = 0; x < COLS; x++) ctx.fillRect(x * CELL + 1, TOP + y * CELL + 1, CELL - 2.4, CELL - 2.4);
    ctx.fillStyle = LCD_BG;
    for (y = 0; y < ROWS; y++) for (x = 0; x < COLS; x++) ctx.fillRect(x * CELL + 2.1, TOP + y * CELL + 2.1, CELL - 4.6, CELL - 4.6);

    // top bar
    var s = String(score); while (s.length < 4) s = "0" + s;
    digits(s, 8, 23, 28);
    digits(SPEEDS[opts.speed].name + (opts.walls ? " · WALLS" : ""), W / 2, 22, 20, "center");
    if (bonus) {
      // pollen countdown bar
      ctx.fillStyle = LCD_INK;
      var w = Math.max(0, bonus.life / 40) * 70;
      ctx.fillRect(W - 8 - 70, 11, 70, 2); ctx.fillRect(W - 8 - 70, 17, w, 6);
      spriteAt(POLLEN_A, W - 8 - 70 - 28, 4);
    } else {
      digits("LEN " + (snake ? snake.length : 4), W - 8, 23, 22, "right");
    }
    ctx.fillStyle = LCD_INK; ctx.fillRect(0, TOP - 3, W, 2);
    if (opts.walls) { ctx.strokeStyle = LCD_INK; ctx.lineWidth = 2; ctx.strokeRect(1, TOP, W - 2, H - TOP - 1); }

    if (!snake) return;
    var blinkOn = Math.floor(clock * 4) % 2 === 0;
    if (food) sprite(blinkOn ? DUST_A : DUST_B, food.x, food.y);
    if (bonus && (bonus.life > 12 || blinkOn)) sprite(Math.floor(clock * 6) % 2 ? POLLEN_A : POLLEN_B, bonus.x, bonus.y);

    var dead = state === "over";
    var showSnake = !dead || Math.floor((performance.now() - deadAt) / 180) % 2 === 0 || performance.now() - deadAt > 1100;
    if (showSnake) {
      for (var i = snake.length - 1; i >= 1; i--) {
        var seg = snake[i], horiz = snake[i - 1].y === seg.y;
        sprite(seg.full ? (horiz ? BODY_DIRTY : BODY_DIRTY_V) : (horiz ? BODY : BODY_V), seg.x, seg.y);
      }
      var head = snake[0];
      sprite(mouth > 0 ? HEADS[dir].shut : HEADS[dir].open, head.x, head.y);
    }
    if (flash > 0) { ctx.fillStyle = "rgba(43,58,31,0.12)"; ctx.fillRect(0, TOP, W, H - TOP); }
  }

  // ---------- loop ----------
  var last = performance.now();
  function frame(now) {
    var dt = Math.min(0.1, (now - last) / 1000); last = now; clock += dt;
    if (state === "countdown" && !held) countdownStep(dt);
    if (state === "playing" && !held) {
      acc += dt * 1000;
      var step = SPEEDS[opts.speed].ms;
      while (acc >= step && state === "playing") { acc -= step; tick(); if (flash > 0) flash--; }
    }
    draw();
    requestAnimationFrame(frame);
  }

  if (/[?&]test\b/.test(location.search)) window.__snake = {
    get: function () { return { state: state, score: score, len: snake.length, dir: dir, food: food, bonus: bonus, head: snake[0] }; },
    tick: function () { if (state === "playing") tick(); draw(); }, steer: steer,
    setSnake: function (arr, d) { snake = arr.map(function (p) { return { x: p[0], y: p[1], full: !!p[2] }; }); dir = d; queue = []; },
    setFood: function (x, y) { food = { x: x, y: y }; }, bonus: function (x, y) { bonus = { x: x, y: y, life: 30 }; },
    hold: function () { held = true; }, skipCount: function () { if (state === "countdown") go(); }
  };

  reset();
  resize();
  requestAnimationFrame(frame);
})();
