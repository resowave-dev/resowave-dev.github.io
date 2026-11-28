/* ResoWave — hero field animation, status readout, and a couple of small secrets. */
(function () {
  'use strict';

  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var yearEl = document.getElementById('year');
  if (yearEl) yearEl.textContent = String(new Date().getFullYear());

  /* ---------------- Status readout ---------------- */
  var lines = Array.prototype.slice.call(document.querySelectorAll('.terminal [data-step]'));
  if (reduceMotion) {
    lines.forEach(function (l) { l.classList.remove('pending'); });
  } else {
    lines.forEach(function (l) { l.classList.add('pending'); });
    lines.forEach(function (l, i) {
      setTimeout(function () { l.classList.remove('pending'); }, 450 + i * 420);
    });
  }

  /* ---------------- Field figure ---------------- */
  var canvas = document.getElementById('field');
  if (!canvas || !canvas.getContext) return;
  var ctx = canvas.getContext('2d');

  var BRAND = '#3a73c1';
  var NAVY = '#14213d';
  var LABEL = '#74777f';
  var MONO = '500 11px "Google Sans Code", ui-monospace, Menlo, monospace';

  // Layer stack, as fractions of the frame height. Wavelength shortens in denser media.
  var layers = [
    { name: 'medium 01', top: 0.30, fill: '#f1f5fc', lambda: 0.80, texture: 'dots' },
    { name: 'medium 02', top: 0.51, fill: '#e7eef9', lambda: 0.62, texture: 'strata' },
    { name: 'medium 03', top: 0.72, fill: '#dbe6f6', lambda: 0.50, texture: 'grains' }
  ];
  var AIR_LAMBDA = 1.0;

  var W = 0, H = 0, dpr = 1, bg = null, phaseAt = null;
  var burst = 0, burstRings = [];
  var running = false, visible = true, t0 = performance.now(), frozenT = 2.6;

  function rand(seed) {
    return function () {
      seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
      var r = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
      return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
    };
  }

  function nodeA() { return { x: W * 0.5, y: H * 0.15 }; }
  function nodeB() { return { x: W * 0.5, y: H * 0.88 }; }

  function buildBackground() {
    bg = document.createElement('canvas');
    bg.width = Math.round(W * dpr); bg.height = Math.round(H * dpr);
    var g = bg.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, H);

    // faint measurement grid in the air
    g.strokeStyle = 'rgba(58,115,193,0.07)'; g.lineWidth = 1;
    var step = Math.max(22, Math.round(W / 18));
    for (var gx = step / 2; gx < W; gx += step) { g.beginPath(); g.moveTo(gx + 0.5, 0); g.lineTo(gx + 0.5, H * layers[0].top); g.stroke(); }
    for (var gy = step / 2; gy < H * layers[0].top; gy += step) { g.beginPath(); g.moveTo(0, gy + 0.5); g.lineTo(W, gy + 0.5); g.stroke(); }

    var r = rand(7);
    layers.forEach(function (L, i) {
      var y0 = H * L.top, y1 = i < layers.length - 1 ? H * layers[i + 1].top : H;
      g.fillStyle = L.fill; g.fillRect(0, y0, W, y1 - y0);
      g.save(); g.beginPath(); g.rect(0, y0, W, y1 - y0); g.clip();
      var area = W * (y1 - y0), n, k;
      if (L.texture === 'dots') {
        g.fillStyle = 'rgba(58,115,193,0.22)';
        n = area / 260;
        for (k = 0; k < n; k++) { g.beginPath(); g.arc(r() * W, y0 + r() * (y1 - y0), 0.9, 0, Math.PI * 2); g.fill(); }
      } else if (L.texture === 'strata') {
        g.strokeStyle = 'rgba(58,115,193,0.22)'; g.lineWidth = 1.1; g.lineCap = 'round';
        n = area / 520;
        for (k = 0; k < n; k++) {
          var sx = r() * W, sy = y0 + r() * (y1 - y0), len = 6 + r() * 16;
          g.beginPath(); g.moveTo(sx, sy); g.lineTo(sx + len, sy + (r() - 0.5) * 1.5); g.stroke();
        }
      } else {
        g.strokeStyle = 'rgba(20,33,61,0.16)'; g.lineWidth = 1;
        n = area / 900;
        for (k = 0; k < n; k++) {
          var cx = r() * W, cy = y0 + r() * (y1 - y0), rad = 2 + r() * 5.5;
          g.beginPath(); g.ellipse(cx, cy, rad, rad * (0.6 + r() * 0.35), r() * Math.PI, 0, Math.PI * 2); g.stroke();
        }
      }
      g.restore();
      // boundary
      g.strokeStyle = i === 0 ? 'rgba(20,33,61,0.55)' : 'rgba(58,115,193,0.35)';
      g.lineWidth = i === 0 ? 1.25 : 1;
      if (i > 0) g.setLineDash([3, 4]);
      g.beginPath(); g.moveTo(0, Math.round(y0) + 0.5); g.lineTo(W, Math.round(y0) + 0.5); g.stroke();
      g.setLineDash([]);
      // label
      g.font = MONO; g.textAlign = 'right'; g.textBaseline = 'top';
      var tw = g.measureText(L.name).width;
      g.fillStyle = L.fill; g.fillRect(W - 14 - tw - 6, y0 + 6, tw + 12, 18);
      g.fillStyle = LABEL; g.fillText(L.name, W - 14, y0 + 10);
    });
    g.font = MONO; g.fillStyle = LABEL; g.textAlign = 'right'; g.textBaseline = 'bottom';
    g.fillText('air', W - 14, H * layers[0].top - 8);

    // phase along the path, integrated so wavelength can change per medium
    var a = nodeA(), b = nodeB(), base = H * 0.26;
    phaseAt = new Float32Array(Math.ceil(b.y - a.y) + 2);
    var p = 0;
    for (var y = 0; y < phaseAt.length; y++) {
      var yy = a.y + y, lam = AIR_LAMBDA;
      for (var j = layers.length - 1; j >= 0; j--) if (yy >= H * layers[j].top) { lam = layers[j].lambda; break; }
      phaseAt[y] = p;
      p += (Math.PI * 2) / (base * lam);
    }
  }

  function resize() {
    var rect = canvas.getBoundingClientRect();
    W = Math.max(1, rect.width); H = Math.max(1, rect.height);
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    buildBackground();
    if (!running) draw(reduceMotion ? frozenT : (performance.now() - t0) / 1000);
  }

  function drawNode(p, label, t, phaseOffset) {
    // expanding resonance rings
    var period = 2.2;
    for (var k = 0; k < 3; k++) {
      var f = ((t + phaseOffset) / period + k / 3) % 1;
      var rad = 10 + f * Math.min(W, H) * 0.2;
      ctx.strokeStyle = 'rgba(58,115,193,' + (0.45 * (1 - f)).toFixed(3) + ')';
      ctx.lineWidth = 1.25;
      ctx.beginPath(); ctx.arc(p.x, p.y, rad, 0, Math.PI * 2); ctx.stroke();
    }
    // the node: a rounded square, echoing the logo's letterforms
    var s = 22, r = 6;
    ctx.fillStyle = '#ffffff'; ctx.strokeStyle = NAVY; ctx.lineWidth = 2;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(p.x - s / 2, p.y - s / 2, s, s, r); else ctx.rect(p.x - s / 2, p.y - s / 2, s, s);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = BRAND; ctx.beginPath(); ctx.arc(p.x, p.y, 3.2, 0, Math.PI * 2); ctx.fill();
    ctx.font = MONO; ctx.fillStyle = NAVY; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText(label, p.x + s / 2 + 10, p.y);
  }

  function draw(t) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(bg, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    var a = nodeA(), b = nodeB();
    var span = b.y - a.y;
    var amp = Math.min(W * 0.075, 34) * (1 + burst * 0.3);
    var gap = Math.max(4.5, Math.min(W * 0.013, 6.5));
    var omega = 2.0 + burst * 3;

    drawNode(a, 'A', t, 0);
    drawNode(b, 'B', t, 1.1);

    // burst rings
    burstRings = burstRings.filter(function (br) { return t - br.start < 1.6; });
    burstRings.forEach(function (br) {
      var f = (t - br.start) / 1.6;
      ctx.strokeStyle = 'rgba(248,188,100,' + (0.9 * (1 - f)).toFixed(3) + ')';
      ctx.lineWidth = 2;
      [a, b].forEach(function (p) {
        ctx.beginPath(); ctx.arc(p.x, p.y, 12 + f * Math.max(W, H) * 0.6, 0, Math.PI * 2); ctx.stroke();
      });
    });

    // centre line of the travelling wave
    var pts = [], startY = a.y + 20, endY = b.y - 20, y, k;
    for (y = startY; y <= endY; y += 2) {
      var s = (y - a.y) / span;
      var env = Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, s))), 0.7);
      var ph = phaseAt[Math.min(phaseAt.length - 1, Math.max(0, Math.round(y - a.y)))] - omega * t;
      pts.push(a.x + amp * env * Math.sin(ph), y);
    }

    // four parallel strands offset along the curve's normal, like the stripes in the logo
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.strokeStyle = BRAND; ctx.lineWidth = 1.9;
    var n = pts.length / 2;
    for (var i = 0; i < 4; i++) {
      var off = (i - 1.5) * gap;
      ctx.beginPath();
      for (k = 0; k < n; k++) {
        var k0 = Math.max(0, k - 1), k1 = Math.min(n - 1, k + 1);
        var dx = pts[k1 * 2] - pts[k0 * 2], dy = pts[k1 * 2 + 1] - pts[k0 * 2 + 1];
        var len = Math.sqrt(dx * dx + dy * dy) || 1;
        var px = pts[k * 2] + (dy / len) * off, py = pts[k * 2 + 1] - (dx / len) * off;
        if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
  }

  function frame(now) {
    if (!running) return;
    var t = (now - t0) / 1000;
    burst = Math.max(0, burst - 0.012);
    draw(t);
    requestAnimationFrame(frame);
  }
  function start() { if (running || reduceMotion) return; running = true; requestAnimationFrame(frame); }
  function stop() { running = false; }
  function sync() { (visible && !document.hidden) ? start() : stop(); }

  var ro = 'ResizeObserver' in window ? new ResizeObserver(resize) : null;
  if (ro) ro.observe(canvas); else window.addEventListener('resize', resize);
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(function (e) { visible = e[0].isIntersecting; sync(); }).observe(canvas);
  }
  document.addEventListener('visibilitychange', sync);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(resize);
  resize();
  sync();

  /* ---------------- Secrets ---------------- */
  var typed = '';
  document.addEventListener('keydown', function (e) {
    if (e.metaKey || e.ctrlKey || e.altKey || e.key.length !== 1) return;
    typed = (typed + e.key.toLowerCase()).slice(-4);
    if (typed === 'reso') {
      typed = '';
      var t = reduceMotion ? frozenT : (performance.now() - t0) / 1000;
      burst = 1;
      burstRings.push({ start: t });
      if (reduceMotion) draw(t);
      console.log('%c∿ resonance acquired. You have good ears.', 'color:#3a73c1;font:600 13px monospace');
    }
  });

  var wave = '  ∙∿∿∿∿∙  ';
  console.log(
    '%cResoWave%c\n' + wave + '\n\nYou found the carrier. Keep listening — the first wave is on its way.\n' +
    '01110111 01100001 01110110 01100101\n\nhttps://github.com/resowave-dev',
    'color:#fff;background:#3a73c1;font:600 14px sans-serif;padding:4px 10px;border-radius:4px',
    'color:#14213d;font:12px monospace;line-height:1.6'
  );
})();
