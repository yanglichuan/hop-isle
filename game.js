// 蹦蹦岛 Hop Isle —— 原创蓄力跳跃小游戏（纯 Canvas 2D，无依赖）
(() => {
  'use strict';

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const $ = (id) => document.getElementById(id);

  // ---------- 常量 ----------
  const C = Math.cos(Math.PI / 6), S = 0.5;   // 等距投影系数
  const BLOCK_H = 1.0;                         // 岛块高度
  const MAX_CHARGE = 1.4;                      // 最长蓄力时间（秒）
  const MAX_DIST = 7.0;                        // 满蓄力跳跃距离
  const JUMP_T = 0.5;                          // 跳跃滞空时间
  const JUMP_PEAK = 1.8;                       // 跳跃最高点
  const PERFECT_R = 0.22;                      // 完美落点半径
  const PALETTE = [168, 28, 200, 330, 48, 262, 140, 12];

  let W = 0, H = 0, DPR = 1, SCALE = 60;
  function resize() {
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = W * DPR; canvas.height = H * DPR;
    canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
    SCALE = Math.min(W, H * 0.8) / 9.5;
  }
  window.addEventListener('resize', resize);
  resize();

  // ---------- 状态 ----------
  const cam = { x: 0, z: 0, tx: 0, tz: 0 };
  let blocks = [], cur = null, next = null;
  let player, state = 'menu', score = 0, combo = 0;
  let best = +(localStorage.getItem('hopisle_best') || 0);
  let pressAt = 0, charge = 0, jump = null, fallT = 0;
  let particles = [], texts = [], ripples = [], clouds = [];
  let bgHue = 195;

  const rand = (a, b) => a + Math.random() * (b - a);

  function proj(x, y, z) {
    const dx = x - cam.x, dz = z - cam.z;
    return [W / 2 + (dx - dz) * C * SCALE, H * 0.6 - (dx + dz) * S * SCALE - y * SCALE];
  }

  function makeBlock(x, z, w, shape) {
    const hue = PALETTE[(Math.random() * PALETTE.length) | 0] + rand(-8, 8);
    return {
      x, z, w, shape: shape || (Math.random() < 0.45 ? 'cyl' : 'box'),
      hue, squash: 1, sv: 0, dy: 0,
      star: false, deco: Math.random() < 0.5 ? ((Math.random() * 3) | 0) : -1,
    };
  }

  function spawnNext() {
    const axis = Math.random() < 0.5 ? 'x' : 'z';
    const hard = Math.min(score / 60, 1);
    const w = rand(0.55, 1.05) * (1 - 0.25 * hard);
    const gap = rand(0.5, 2.4 + hard * 0.6);
    const d = cur.w + w + gap;
    const b = makeBlock(axis === 'x' ? cur.x + d : cur.x, axis === 'z' ? cur.z + d : cur.z, w);
    b.star = Math.random() < 0.12;
    b.dy = 4; // 从天而降
    blocks.push(b);
    next = b;
    if (blocks.length > 9) blocks.shift();
    cam.tx = (cur.x + next.x) / 2; cam.tz = (cur.z + next.z) / 2;
  }

  function reset() {
    blocks = []; particles = []; texts = []; ripples = [];
    score = 0; combo = 0; bgHue = 195;
    cur = makeBlock(0, 0, 1.0, 'box');
    cur.deco = -1;
    blocks.push(cur);
    player = { x: 0, y: BLOCK_H, z: 0, sx: 1, sy: 1, rot: 0, look: 1, sv: 0, alpha: 1 };
    spawnNext();
    cam.x = cam.tx; cam.z = cam.tz;
    updateHud();
  }

  function updateHud() {
    $('score').textContent = score;
    $('best').textContent = '最高 ' + best;
  }

  // ---------- 音效（WebAudio 合成，原创） ----------
  let actx = null, chargeOsc = null, chargeGain = null;
  function audio() {
    if (!actx) { try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { } }
    if (actx && actx.state === 'suspended') actx.resume();
    return actx;
  }
  function tone(freq, dur, type = 'sine', vol = 0.15, delay = 0, slideTo) {
    const a = audio(); if (!a) return;
    const t = a.currentTime + delay;
    const o = a.createOscillator(), g = a.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(a.destination); o.start(t); o.stop(t + dur + 0.02);
  }
  function startChargeSound() {
    const a = audio(); if (!a) return;
    chargeOsc = a.createOscillator(); chargeGain = a.createGain();
    chargeOsc.type = 'triangle';
    chargeOsc.frequency.setValueAtTime(180, a.currentTime);
    chargeOsc.frequency.linearRampToValueAtTime(720, a.currentTime + MAX_CHARGE);
    chargeGain.gain.setValueAtTime(0.06, a.currentTime);
    chargeOsc.connect(chargeGain).connect(a.destination); chargeOsc.start();
  }
  function stopChargeSound() {
    if (chargeOsc) { try { chargeOsc.stop(); } catch (e) { } chargeOsc = null; }
  }

  // ---------- 输入 ----------
  function press() {
    if (state !== 'ready') return;
    state = 'charging'; pressAt = performance.now(); charge = 0;
    startChargeSound();
  }
  function release() {
    if (state !== 'charging') return;
    stopChargeSound();
    charge = Math.min((performance.now() - pressAt) / 1000 / MAX_CHARGE, 1);
    const dist = charge * MAX_DIST;
    let dx = next.x - player.x, dz = next.z - player.z;
    const len = Math.hypot(dx, dz) || 1; dx /= len; dz /= len;
    jump = { t: 0, x0: player.x, z0: player.z, y0: player.y, dx, dz, dist };
    player.look = (dx - dz) >= 0 ? 1 : -1;
    // 岛块回弹
    cur.sv = (1 - cur.squash) * 18;
    state = 'jumping';
    tone(520, 0.12, 'sine', 0.12, 0, 900);
  }

  canvas.addEventListener('pointerdown', (e) => { e.preventDefault(); press(); });
  window.addEventListener('pointerup', release);
  window.addEventListener('pointercancel', release);
  window.addEventListener('keydown', (e) => { if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) press(); } });
  window.addEventListener('keyup', (e) => { if (e.code === 'Space') release(); });

  $('startBtn').onclick = () => { audio(); start(); };
  $('restartBtn').onclick = () => { start(); };
  function start() {
    reset(); state = 'ready';
    $('menu').classList.add('hidden'); $('over').classList.add('hidden'); $('hud').classList.remove('hidden');
  }

  // ---------- 判定 ----------
  function inside(b, x, z, pad = 0) {
    if (b.shape === 'cyl') return Math.hypot(x - b.x, z - b.z) <= b.w + pad;
    return Math.abs(x - b.x) <= b.w + pad && Math.abs(z - b.z) <= b.w + pad;
  }

  function land() {
    const x = player.x, z = player.z;
    if (inside(next, x, z)) {
      const d = Math.hypot(x - next.x, z - next.z);
      let add = 1, label = '+1';
      if (d < PERFECT_R) {
        combo++; add = 2 * combo; label = combo > 1 ? `完美 ×${combo}  +${add}` : `完美  +${add}`;
        ripples.push({ x: next.x, z: next.z, t: 0, w: next.w });
        burst(next.x, BLOCK_H, next.z, 18, 'perfect');
        tone(660, 0.12, 'sine', 0.14); tone(880, 0.12, 'sine', 0.14, 0.08); tone(1320, 0.18, 'sine', 0.12, 0.16);
      } else {
        combo = 0;
        tone(330, 0.1, 'square', 0.06);
      }
      if (next.star) { add += 3; label += '  ★+3'; next.star = false; burst(next.x, BLOCK_H + 0.4, next.z, 12, 'star'); tone(990, 0.2, 'triangle', 0.1, 0.05); }
      score += add;
      texts.push({ text: label, x, y: BLOCK_H + 1.2, z, t: 0, big: d < PERFECT_R });
      player.y = BLOCK_H; player.sv = -6; player.sy = 0.7;
      next.sv = -3;
      cur = next; spawnNext();
      bgHue = 195 + score * 2.5;
      updateHud();
      state = 'ready';
    } else if (inside(cur, x, z)) {
      player.y = BLOCK_H; player.sv = -6; player.sy = 0.7;
      combo = 0;
      tone(300, 0.1, 'square', 0.05);
      state = 'ready';
    } else {
      // 落空
      state = 'falling'; fallT = 0; player.vy = 0;
      // 如果在边缘外一点点，往外推一下，避免卡在方块里
      for (const b of [next, cur]) {
        if (inside(b, x, z, 0.3)) { player.x += jump.dx * 0.3; player.z += jump.dz * 0.3; }
      }
      tone(440, 0.5, 'sawtooth', 0.08, 0, 110);
    }
  }

  function gameOver() {
    state = 'over';
    if (score > best) { best = score; localStorage.setItem('hopisle_best', best); }
    $('finalScore').textContent = score;
    $('finalBest').textContent = '最高 ' + best;
    $('over').classList.remove('hidden');
    updateHud();
  }

  function burst(x, y, z, n, kind) {
    for (let i = 0; i < n; i++) {
      const a = rand(0, Math.PI * 2), sp = rand(1.5, 4);
      particles.push({
        x, y, z, vx: Math.cos(a) * sp * 0.5, vz: Math.sin(a) * sp * 0.5, vy: rand(2, 5),
        life: rand(0.5, 0.9), t: 0, kind,
        color: kind === 'star' ? '#ffd257' : `hsl(${(rand(0, 360)) | 0},90%,70%)`,
      });
    }
  }

  // ---------- 更新 ----------
  function update(dt) {
    cam.x += (cam.tx - cam.x) * Math.min(dt * 4, 1);
    cam.z += (cam.tz - cam.z) * Math.min(dt * 4, 1);

    for (const b of blocks) {
      if (b.dy > 0) b.dy = Math.max(0, b.dy - dt * 14);
      if (b !== cur || state !== 'charging') {
        // 弹簧回弹
        b.sv += (1 - b.squash) * 260 * dt;
        b.sv *= Math.pow(0.002, dt);
        b.squash += b.sv * dt;
      }
    }

    if (state === 'charging') {
      charge = Math.min((performance.now() - pressAt) / 1000 / MAX_CHARGE, 1);
      cur.squash = 1 - 0.35 * charge; cur.sv = 0;
      player.y = BLOCK_H * cur.squash;
      player.sy = 1 - 0.38 * charge; player.sx = 1 + 0.18 * charge;
      if (Math.random() < 0.5) {
        const a = rand(0, Math.PI * 2), r = rand(1.2, 1.8);
        particles.push({ x: player.x + Math.cos(a) * r, y: player.y + rand(0, 1), z: player.z + Math.sin(a) * r, kind: 'suck', tx: player.x, tz: player.z, life: 0.45, t: 0, color: `hsla(${bgHue + 160},80%,80%,1)` });
      }
    } else if (state === 'jumping') {
      jump.t += dt;
      const u = Math.min(jump.t / JUMP_T, 1);
      player.x = jump.x0 + jump.dx * jump.dist * u;
      player.z = jump.z0 + jump.dz * jump.dist * u;
      player.y = jump.y0 + (BLOCK_H - jump.y0) * u + 4 * JUMP_PEAK * u * (1 - u);
      player.rot = u * Math.PI * 2 * player.look;
      player.sx = 1; player.sy = 1 + 0.15 * Math.sin(u * Math.PI);
      if (u >= 1) { player.rot = 0; land(); }
    } else if (state === 'falling') {
      fallT += dt;
      player.vy -= 22 * dt;
      player.y = Math.max(0, player.y + player.vy * dt);
      player.rot += dt * 6 * player.look;
      if (player.y <= 0) { player.sy = 0.55; player.sx = 1.3; player.rot = Math.PI / 2 * player.look; }
      if (fallT > 0.9) gameOver();
    }

    if (state === 'ready' || state === 'menu') {
      player.sv += (1 - player.sy) * 300 * dt;
      player.sv *= Math.pow(0.004, dt);
      player.sy += player.sv * dt;
      player.sx = 1 + (1 - player.sy) * 0.5;
      if (state === 'ready') player.y = BLOCK_H * cur.squash;
    }

    for (const p of particles) {
      p.t += dt;
      if (p.kind === 'suck') {
        const k = Math.min(dt * 8, 1);
        p.x += (p.tx - p.x) * k; p.z += (p.tz - p.z) * k; p.y += (player.y + 0.4 - p.y) * k;
      } else {
        p.x += p.vx * dt; p.z += p.vz * dt; p.vy -= 9 * dt; p.y += p.vy * dt;
      }
    }
    particles = particles.filter((p) => p.t < p.life);
    for (const t of texts) t.t += dt;
    texts = texts.filter((t) => t.t < 1.1);
    for (const r of ripples) r.t += dt;
    ripples = ripples.filter((r) => r.t < 0.7);
    for (const c of clouds) { c.x += c.v * dt; if (c.x > W + 200) c.x = -200; }
  }

  // ---------- 绘制 ----------
  const hsl = (h, s, l, a = 1) => `hsla(${h},${s}%,${l}%,${a})`;

  function drawBackground() {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, hsl(bgHue % 360, 60, 86));
    g.addColorStop(1, hsl((bgHue + 40) % 360, 55, 93));
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    if (!clouds.length) for (let i = 0; i < 6; i++) clouds.push({ x: rand(0, W), y: rand(H * 0.05, H * 0.5), r: rand(30, 70), v: rand(6, 16) });
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    for (const c of clouds) {
      ctx.beginPath();
      ctx.ellipse(c.x, c.y, c.r * 1.6, c.r * 0.55, 0, 0, Math.PI * 2);
      ctx.ellipse(c.x + c.r * 0.6, c.y - c.r * 0.3, c.r * 0.8, c.r * 0.5, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function poly(pts, fill) {
    ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
  }

  function drawBlockShadow(b) {
    const [sx, sy] = proj(b.x + 0.35, 0, b.z - 0.35);
    ctx.fillStyle = 'rgba(40,60,90,0.12)';
    ctx.beginPath();
    ctx.ellipse(sx, sy, b.w * SCALE * 1.5, b.w * SCALE * 0.85, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawBlock(b) {
    const h = BLOCK_H * b.squash, y0 = b.dy, y1 = b.dy + h, w = b.w;
    const top = hsl(b.hue, 70, 76), left = hsl(b.hue, 50, 62), right = hsl(b.hue, 45, 52);
    if (b.dy === 0) drawBlockShadow(b);
    if (b.shape === 'box') {
      const A0 = proj(b.x - w, y0, b.z - w), B0 = proj(b.x + w, y0, b.z - w), D0 = proj(b.x - w, y0, b.z + w);
      const A1 = proj(b.x - w, y1, b.z - w), B1 = proj(b.x + w, y1, b.z - w), C1 = proj(b.x + w, y1, b.z + w), D1 = proj(b.x - w, y1, b.z + w);
      poly([A0, D0, D1, A1], left);
      poly([A0, B0, B1, A1], right);
      poly([A1, B1, C1, D1], top);
      // 草皮边
      ctx.strokeStyle = hsl(b.hue, 70, 86); ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(D1[0], D1[1]); ctx.lineTo(A1[0], A1[1]); ctx.lineTo(B1[0], B1[1]); ctx.stroke();
    } else {
      const rx = Math.SQRT2 * w * C * SCALE, ry = Math.SQRT2 * w * S * SCALE;
      const [bx, by] = proj(b.x, y0, b.z), [tx, ty] = proj(b.x, y1, b.z);
      const g = ctx.createLinearGradient(bx - rx, 0, bx + rx, 0);
      g.addColorStop(0, left); g.addColorStop(1, right);
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.ellipse(bx, by, rx, ry, 0, 0, Math.PI); ctx.lineTo(tx - rx, ty); ctx.lineTo(tx + rx, ty); ctx.closePath(); ctx.fill();
      ctx.fillStyle = top;
      ctx.beginPath(); ctx.ellipse(tx, ty, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = hsl(b.hue, 70, 86); ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(tx, ty, rx, ry, 0, 0, Math.PI); ctx.stroke();
    }
    drawDeco(b, y1);
  }

  function drawDeco(b, y) {
    const [cx, cy] = proj(b.x, y, b.z);
    const s = SCALE;
    if (b.star) {
      const t = performance.now() / 300;
      drawStar(cx, cy - s * 0.35 - Math.sin(t) * 4, s * 0.18, '#ffd257');
      return;
    }
    if (b === cur || b === next && state === 'jumping') return;
    if (b.deco === 0) { // 小花
      const [fx, fy] = proj(b.x + b.w * 0.5, y, b.z - b.w * 0.3);
      ctx.strokeStyle = '#4a9a5a'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(fx, fy); ctx.lineTo(fx, fy - s * 0.25); ctx.stroke();
      ctx.fillStyle = '#fff6a8';
      for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2; ctx.beginPath(); ctx.arc(fx + Math.cos(a) * s * 0.06, fy - s * 0.25 + Math.sin(a) * s * 0.06, s * 0.05, 0, 7); ctx.fill(); }
      ctx.fillStyle = '#ff9f6b'; ctx.beginPath(); ctx.arc(fx, fy - s * 0.25, s * 0.04, 0, 7); ctx.fill();
    } else if (b.deco === 1) { // 小石子
      const [fx, fy] = proj(b.x - b.w * 0.4, y, b.z + b.w * 0.4);
      ctx.fillStyle = 'rgba(90,100,120,0.45)';
      ctx.beginPath(); ctx.ellipse(fx, fy - 3, s * 0.12, s * 0.07, 0, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.ellipse(fx + s * 0.13, fy, s * 0.07, s * 0.045, 0, 0, 7); ctx.fill();
    } else if (b.deco === 2) { // 草丛
      const [fx, fy] = proj(b.x + b.w * 0.45, y, b.z + b.w * 0.3);
      ctx.strokeStyle = '#3f9b6b'; ctx.lineWidth = 2.2; ctx.lineCap = 'round';
      for (let i = -2; i <= 2; i++) { ctx.beginPath(); ctx.moveTo(fx + i * 3, fy); ctx.quadraticCurveTo(fx + i * 5, fy - s * 0.12, fx + i * 7, fy - s * 0.2); ctx.stroke(); }
    }
  }

  function drawStar(x, y, r, color) {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r;
      ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    ctx.closePath(); ctx.fillStyle = color; ctx.fill();
    ctx.strokeStyle = '#e0a520'; ctx.lineWidth = 1.5; ctx.stroke();
  }

  // 原创角色：小芽团（头顶两片嫩叶的果冻团子）
  function drawPlayer() {
    const p = player, s = SCALE;
    const [fx, fy] = proj(p.x, p.y, p.z);
    // 影子
    if (state !== 'jumping' && state !== 'falling') {
      ctx.fillStyle = 'rgba(30,50,70,0.18)';
      ctx.beginPath(); ctx.ellipse(fx, fy, s * 0.32 * p.sx, s * 0.14, 0, 0, Math.PI * 2); ctx.fill();
    } else if (state === 'jumping') {
      for (const b of [cur, next]) {
        if (inside(b, p.x, p.z)) {
          const [gx, gy] = proj(p.x, BLOCK_H * b.squash, p.z);
          const k = Math.max(0.3, 1 - (p.y - BLOCK_H) / 3);
          ctx.fillStyle = `rgba(30,50,70,${0.16 * k})`;
          ctx.beginPath(); ctx.ellipse(gx, gy, s * 0.3 * k, s * 0.12 * k, 0, 0, Math.PI * 2); ctx.fill();
        }
      }
    }
    const rx = s * 0.34 * p.sx, ry = s * 0.4 * p.sy;
    ctx.save();
    ctx.translate(fx, fy - ry);
    ctx.rotate(p.rot);
    // 身体
    const g = ctx.createRadialGradient(-rx * 0.35, -ry * 0.4, rx * 0.1, 0, 0, Math.max(rx, ry) * 1.1);
    g.addColorStop(0, '#fff2c9'); g.addColorStop(0.45, '#ffc36b'); g.addColorStop(1, '#f08a3c');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(0, -ry);
    ctx.bezierCurveTo(rx * 1.05, -ry, rx * 1.15, ry * 0.95, 0, ry);
    ctx.bezierCurveTo(-rx * 1.15, ry * 0.95, -rx * 1.05, -ry, 0, -ry);
    ctx.fill();
    // 嫩芽
    ctx.strokeStyle = '#3c9a52'; ctx.lineWidth = Math.max(2, s * 0.035); ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, -ry * 0.95); ctx.lineTo(0, -ry * 1.3); ctx.stroke();
    ctx.fillStyle = '#5cc76a';
    ctx.beginPath(); ctx.ellipse(-s * 0.09, -ry * 1.36, s * 0.1, s * 0.05, -0.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#7bdc7f';
    ctx.beginPath(); ctx.ellipse(s * 0.09, -ry * 1.4, s * 0.11, s * 0.055, 0.5, 0, Math.PI * 2); ctx.fill();
    // 眼睛
    const ex = rx * 0.38, ey = -ry * 0.12, look = p.look * rx * 0.08;
    const blink = state === 'charging' ? 0.35 : 1;
    ctx.fillStyle = '#2b2b3a';
    ctx.beginPath(); ctx.ellipse(-ex + look, ey, s * 0.045, s * 0.065 * blink, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(ex + look, ey, s * 0.045, s * 0.065 * blink, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(-ex + look + s * 0.015, ey - s * 0.025, s * 0.016, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.arc(ex + look + s * 0.015, ey - s * 0.025, s * 0.016, 0, 7); ctx.fill();
    // 腮红 + 嘴
    ctx.fillStyle = 'rgba(255,110,110,0.45)';
    ctx.beginPath(); ctx.ellipse(-ex * 1.55, ey + s * 0.1, s * 0.06, s * 0.035, 0, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.ellipse(ex * 1.55, ey + s * 0.1, s * 0.06, s * 0.035, 0, 0, 7); ctx.fill();
    ctx.strokeStyle = '#6a3a2a'; ctx.lineWidth = Math.max(1.5, s * 0.022);
    ctx.beginPath();
    if (state === 'falling' || state === 'over') ctx.arc(look, ey + s * 0.14, s * 0.04, Math.PI * 1.1, Math.PI * 1.9);
    else ctx.arc(look, ey + s * 0.07, s * 0.045, Math.PI * 0.15, Math.PI * 0.85);
    ctx.stroke();
    ctx.restore();
  }

  function drawFx() {
    for (const r of ripples) {
      const [x, y] = proj(r.x, BLOCK_H, r.z);
      const k = r.t / 0.7, rad = (r.w + k * 1.4) * SCALE;
      ctx.strokeStyle = `rgba(255,255,255,${1 - k})`; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.ellipse(x, y, rad * C * Math.SQRT2, rad * S * Math.SQRT2, 0, 0, Math.PI * 2); ctx.stroke();
    }
    for (const p of particles) {
      const [x, y] = proj(p.x, p.y, p.z);
      ctx.globalAlpha = 1 - p.t / p.life;
      if (p.kind === 'star') drawStar(x, y, SCALE * 0.07, p.color);
      else { ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(x, y, p.kind === 'suck' ? 2.5 : 4, 0, 7); ctx.fill(); }
    }
    ctx.globalAlpha = 1;
    for (const t of texts) {
      const [x, y] = proj(t.x, t.y + t.t * 0.8, t.z);
      ctx.globalAlpha = Math.min(1, (1.1 - t.t) * 3);
      ctx.font = `800 ${t.big ? 24 : 20}px "PingFang SC","Microsoft YaHei",sans-serif`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.strokeText(t.text, x, y);
      ctx.fillStyle = t.big ? '#ff7a45' : '#3b4a5a'; ctx.fillText(t.text, x, y);
    }
    ctx.globalAlpha = 1;
  }

  function draw() {
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    drawBackground();
    // 深度排序：远处（x+z 大）先画
    const items = blocks.map((b) => ({ d: b.x + b.z, f: () => drawBlock(b) }));
    const pItem = { d: player.x + player.z, f: drawPlayer };
    if (state === 'falling' || state === 'over') items.push(pItem);
    items.sort((a, b) => b.d - a.d);
    for (const it of items) it.f();
    if (!(state === 'falling' || state === 'over')) drawPlayer();
    drawFx();
  }

  let last = performance.now();
  function loop(now) {
    const dt = Math.min((now - last) / 1000, 1 / 20);
    last = now;
    update(dt); draw();
    requestAnimationFrame(loop);
  }

  reset();
  requestAnimationFrame(loop);

  // 供自动化测试 / 截图使用的只读接口
  window.__hopIsle = {
    get state() { return state; },
    get score() { return score; },
    neededChargeMs(offset = 0) {
      const d = Math.hypot(next.x - player.x, next.z - player.z) + offset;
      return d / MAX_DIST * MAX_CHARGE * 1000;
    },
  };
})();
