/* eslint-disable */
// @ts-nocheck
// 숨숨이 소품 그리기. 숨숨이가 이미 그려진 캔버스 위에, 지금 상황(평상시·환기·폭염·비)에 맞는 소품을 겹쳐 그린다.
// 그림 안에서 지붕(초록)과 굴뚝 모자를 직접 찾아 자리를 잡기 때문에, 숨숨이 그림이 달라져도(꾸미기 화면의 정지 그림, 홈의 움직이는 모션) 같은 코드로 붙는다.
// 기본 그림은 바꾸지 않는다. 소품마다 자리가 달라(굴뚝 위=참새, 지붕 꼭대기=새싹, 지붕 위=달팽이·얼음, 처마=풍경, 머리 위 하늘=수박 파라솔) 함께 있어도 겹치지 않는다.
// 이 함수는 홈 모션의 iframe 안에도 글자 그대로 넣어 쓰므로(Sumsum.tsx), 바깥의 값을 참조하지 않고 안에서 모두 끝낸다.
//   ctx: 숨숨이가 그려진 캔버스, set: {자리: 소품 id}, sit: 'normal'|'vent'|'heat'|'rain', t: 끊이지 않는 시간(초), age: 이 상황이 시작된 뒤 지난 시간(초), st: 호출 사이에 이어 쓰는 저장소({keep:true}면 그림 분석을 한 번만 한다)
export function decorate(ctx, W, H, set, sit, t, age, st) {
  var TAU = Math.PI * 2;
  if (!set || !(set.roof || set.chimney || set.eave || set.top || set.shade || set.unit)) return null;
  var clamp = function (v, a, b) { return Math.max(a, Math.min(b, v)); };
  var easeOut = function (v) { v = clamp(v, 0, 1); return 1 - Math.pow(1 - v, 3); };
  var back = function (v) { v = clamp(v, 0, 1); var c = 1.6; return 1 + (c + 1) * Math.pow(v - 1, 3) + c * Math.pow(v - 1, 2); };

  // ── 그림 분석: 초록 지붕 덩어리와 굴뚝 모자를 찾는다(작게 줄여서 본다) ──
  var rainy = sit === 'rain'; // 비 오는 날에는 우산이 초록 지붕에 푸른 빛을 덧입혀서 초록 기준을 조금 늦춘다
  function analyze() {
    var f = Math.min(1, 200 / W), w = Math.max(8, Math.round(W * f)), h = Math.max(8, Math.round(H * f));
    var c = st.c || (st.c = document.createElement('canvas')); c.width = w; c.height = h;
    var x = c.getContext('2d', { willReadFrequently: true }); x.clearRect(0, 0, w, h); x.drawImage(ctx.canvas, 0, 0, w, h);
    var d = x.getImageData(0, 0, w, h).data, N = w * h, m = new Uint8Array(N), lab = new Int32Array(N), comps = [], q, i;
    var ax0 = w, ax1 = 0, ay0 = h, ay1 = 0, yx0 = w, yx1 = 0, yy0 = h, yy1 = 0, yn = 0;
    for (q = 0; q < N; q++) { i = q * 4; if (d[i + 3] < 120) continue; var ox = q % w, oy = (q - ox) / w; if (ox < ax0) ax0 = ox; if (ox > ax1) ax1 = ox; if (oy < ay0) ay0 = oy; if (oy > ay1) ay1 = oy; var r = d[i], g = d[i + 1], b = d[i + 2]; if (r > 225 && g > 160 && g < 228 && b < 125 && r - b > 115) { yn++; if (ox < yx0) yx0 = ox; if (ox > yx1) yx1 = ox; if (oy < yy0) yy0 = oy; if (oy > yy1) yy1 = oy; }
      if (rainy ? clamp((g - r - 1) / 10, 0, 1) * clamp((g - b - 4) / 20, 0, 1) > .5 : clamp((g - r - 2) / 14, 0, 1) * clamp((g - b - 20) / 30, 0, 1) > .5) m[q] = 1; }
    var stack = new Int32Array(N);
    for (var s0 = 0; s0 < N; s0++) {
      if (!m[s0] || lab[s0]) continue;
      var id = comps.length + 1, sp = 0, cm = { id: id, area: 0, x0: w, x1: 0, y0: h, y1: 0 }; stack[sp++] = s0; lab[s0] = id;
      while (sp) {
        var k = stack[--sp], px = k % w, py = (k - px) / w; cm.area++; if (px < cm.x0) cm.x0 = px; if (px > cm.x1) cm.x1 = px; if (py < cm.y0) cm.y0 = py; if (py > cm.y1) cm.y1 = py;
        if (px > 0 && m[k - 1] && !lab[k - 1]) { lab[k - 1] = id; stack[sp++] = k - 1; }
        if (px < w - 1 && m[k + 1] && !lab[k + 1]) { lab[k + 1] = id; stack[sp++] = k + 1; }
        if (py > 0 && m[k - w] && !lab[k - w]) { lab[k - w] = id; stack[sp++] = k - w; }
        if (py < h - 1 && m[k + w] && !lab[k + w]) { lab[k + w] = id; stack[sp++] = k + w; }
      }
      comps.push(cm);
    }
    var fy0 = Math.floor(ay0 + (ay1 - ay0) * .74), fx0 = w, fx1 = 0; // 몸이 땅에 닿는 아랫부분의 가로 범위(날씨 장식은 위쪽에 있어서 걸리지 않는다)
    for (q = fy0 * w; q < N; q++) { if (d[q * 4 + 3] < 120) continue; var fq = q % w; if (fq < fx0) fx0 = fq; if (fq > fx1) fx1 = fq; }
    if (!comps.length) return null;
    var big = comps[0]; comps.forEach(function (cm) { if (cm.area > big.area) big = cm; });
    if ((big.x1 - big.x0) < w * .12) return null;
    // 굴뚝 모자: 지붕 곁(가까이)의 작은 초록 덩어리 중 가장 큰 것. 지붕 위쪽에 있어야 한다.
    var cap = null, bh = big.y1 - big.y0;
    comps.forEach(function (cm) {
      if (cm === big || cm.area < Math.max(5, 120 * f * f) || cm.area > big.area * .3) return;
      var gx = Math.max(0, big.x0 - cm.x1, cm.x0 - big.x1), gy = Math.max(0, big.y0 - cm.y1, cm.y0 - big.y1);
      if (Math.max(gx, gy) > Math.max(3, 30 * f) || cm.y0 > big.y0 + bh * .45) return;
      var asp = (cm.x1 - cm.x0 + 1) / (cm.y1 - cm.y0 + 1); if (asp < 1.25 || asp > 6) return; // 굴뚝 모자는 납작한 둥근 사각형이다(물음표·점 같은 초록 조각은 거른다)
      if (!cap || cm.area > cap.area) cap = cm;
    });
    var u0 = clamp((big.x1 - big.x0 + 1) / f / 540, .45, 1.2), top = new Int16Array(w).fill(-1), low = new Int16Array(w).fill(-1);
    for (q = 0; q < N; q++) if (lab[q] === big.id) { var qx = q % w, qy = (q - qx) / w; if (top[qx] < 0) top[qx] = qy; low[qx] = qy; }
    var col = [150, 210, 70]; if (cap) { var ci = (Math.round((cap.y0 + cap.y1) / 2) * w + Math.round((cap.x0 + cap.x1) / 2)) * 4; col = [d[ci], d[ci + 1], d[ci + 2]]; }
    var inv = 1 / f, capR = cap ? { x0: cap.x0 * inv, x1: (cap.x1 + 1) * inv, y0: cap.y0 * inv, y1: (cap.y1 + 1) * inv } : null, bx0 = big.x0 * inv, bw = (big.x1 + 1 - big.x0) * inv;
    // 비 오는 자세는 굴뚝 모자가 지붕과 붙어 한 덩어리로 잡히고(우산이 가려서), 모자가 지붕 왼쪽 끝 위에 있다. 그림에서 읽은 자리(지붕 너비의 왼쪽 2~18%)를 쓴다.
    if (rainy && (!capR || (capR.x0 + capR.x1) / 2 > bx0 + bw * .4)) capR = { x0: bx0 + bw * .03, x1: bx0 + bw * .19, y0: top[Math.min(w - 1, Math.round(big.x0 + (big.x1 - big.x0) * .1))] * inv - 2, y1: top[Math.min(w - 1, Math.round(big.x0 + (big.x1 - big.x0) * .1))] * inv + 30 * u0 };
    if (rainy && capR) capR.y0 -= 24 * u0;
    return {
      u: clamp((big.x1 - big.x0 + 1) * inv / 540, .45, 1.2),
      box: { x0: big.x0 * inv, x1: (big.x1 + 1) * inv, y0: big.y0 * inv, y1: (big.y1 + 1) * inv },
      top: function (x) { var j = Math.round(x * f); return j < 0 || j >= w || top[j] < 0 ? -1 : top[j] * inv; },
      low: function (x) { var j = Math.round(x * f); return j < 0 || j >= w || low[j] < 0 ? -1 : (low[j] + 1) * inv; },
      cap: capR,
      sun: yn >= 12 && (yx1 - yx0) < w * .45 && (yy1 - yy0) < h * .45 ? { x0: Math.max(0, yx0 * inv - 3), y0: Math.max(0, yy0 * inv - 3), x1: (yx1 + 1) * inv + 3, y1: (yy1 + 1) * inv + 3 } : null, // 그림 속 해(노란 원과 햇살)의 범위
      col: col,
      foot: { x0: fx0 / f, x1: (fx1 + 1) / f, y: (ay1 + 1) / f },
      all: { x0: ax0 * inv, x1: (ax1 + 1) * inv, y0: ay0 * inv, y1: (ay1 + 1) * inv } // 그려진 모든 것(숨숨이와 날씨 표현)의 범위
    };
  }
  var A = st.keep && st.A ? st.A : (st.A = analyze());
  if (!A) return null;
  var u = A.u * (sit === 'normal' ? 1 : 1.35), Wb = A.box.x1 - A.box.x0, spots = {}; // 평상시 말고는 숨숨이가 작게 그려지므로 소품도 그만큼 키운다
  function roofAt(fr, k) {
    var x = A.box.x0 + Wb * fr, tp = A.top(x), lo = A.low(x); if (tp < 0 || lo < 0) return null;
    var tl = A.top(x - 24 * u), tr = A.top(x + 24 * u);
    return { x: x, t: tp, lo: lo, y: tp + (lo - tp) * (k == null ? .5 : k), ang: tl < 0 || tr < 0 ? 0 : Math.atan2(tr - tl, 48 * u) * .85 };
  }
  var rate = function (a, b, c, d) { return sit === 'vent' ? a : sit === 'rain' ? b : sit === 'heat' ? c : d; };
  function shadow(x, y, rx, ry) { ctx.fillStyle = 'rgba(40,60,20,.2)'; ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, TAU); ctx.fill(); }
  function drop(x, y, r, a) { // 물방울
    ctx.save(); ctx.globalAlpha = a == null ? 1 : a; var g = ctx.createLinearGradient(x - r, y - r * 1.6, x + r, y + r); g.addColorStop(0, '#e3f4ff'); g.addColorStop(1, '#6ab8ec');
    ctx.fillStyle = g; ctx.strokeStyle = 'rgba(70,130,190,.55)'; ctx.lineWidth = Math.max(1, r * .18);
    ctx.beginPath(); ctx.moveTo(x, y - r * 1.7); ctx.quadraticCurveTo(x + r * 1.15, y + r * .1, x, y + r); ctx.quadraticCurveTo(x - r * 1.15, y + r * .1, x, y - r * 1.7); ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.8)'; ctx.beginPath(); ctx.ellipse(x - r * .35, y - r * .1, r * .2, r * .42, 0, 0, TAU); ctx.fill(); ctx.restore();
  }

  // ── 새싹(지붕 꼭대기): 평소엔 살랑, 환기엔 크게 흔들, 비에는 쑥 자라 꽃봉오리가 피고, 더우면 잎이 축 처진다 ──
  function sprout() {
    var hot = sit === 'heat' || sit === 'cooling';
    var ft = A.foot; if (!ft) return; var fw = ft.x1 - ft.x0, s = Wb * .045, a = { x: clamp(fw > Wb * 1.25 ? ft.x0 + fw * .1 : ft.x0 - Wb * .07, 16, W - 16), t: ft.y - (A.box.y1 - A.box.y0) * .03, ang: 0 }; // 집 옆 땅에 작게 심는다
    var sway = sit === 'vent' ? .2 * Math.sin(t * 2.8) : hot ? .02 * Math.sin(t * 1.1) : .08 * Math.sin(t * 1.4);
    var lean = hot ? -.55 : sit === 'rain' ? .9 : .6, grow = sit === 'rain' ? 1.18 + .04 * Math.sin(t * 2.2) : 1, h = s * (hot ? 1.7 : 2.3);
    ctx.save(); ctx.translate(a.x, a.t);
    ctx.fillStyle = 'rgba(40,70,10,.28)'; ctx.beginPath(); ctx.ellipse(0, 0, s * 1.15, s * .42, 0, 0, TAU); ctx.fill();
    var mg = ctx.createLinearGradient(0, -s * .5, 0, s * .3); mg.addColorStop(0, '#b99468'); mg.addColorStop(1, '#8c6a46'); ctx.fillStyle = mg; ctx.beginPath(); ctx.ellipse(0, -s * .1, s * .95, s * .45, 0, 0, TAU); ctx.fill(); // 흙 둔덕
    ctx.rotate(sway); ctx.scale(grow, grow);
    ctx.strokeStyle = '#4f9a3a'; ctx.lineCap = 'round'; ctx.lineWidth = s * .3; ctx.beginPath(); ctx.moveTo(0, -s * .2); ctx.quadraticCurveTo(hot ? s * .5 : 0, -h * .6, hot ? s * .7 : 0, -h); ctx.stroke();
    ctx.translate(hot ? s * .7 : 0, -h);
    for (var k = 0; k < 2; k++) {
      ctx.save(); if (k) ctx.scale(-1, 1); ctx.rotate(-lean);
      var lg = ctx.createLinearGradient(0, -s * .5, s * 1.8, s * .5); lg.addColorStop(0, '#a6e06a'); lg.addColorStop(1, '#58ab3c');
      ctx.fillStyle = lg; ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(s * .5, -s * .75, s * 1.7, -s * .1); ctx.quadraticCurveTo(s * .6, s * .65, 0, 0); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = s * .09; ctx.beginPath(); ctx.moveTo(s * .15, 0); ctx.lineTo(s * 1.3, -s * .05); ctx.stroke(); ctx.restore();
    }
    if (sit === 'rain') { // 비를 맞고 꽃봉오리가 핀다
      for (var p = 0; p < 5; p++) { ctx.save(); ctx.rotate(p * TAU / 5); ctx.fillStyle = '#ffb3c4'; ctx.beginPath(); ctx.ellipse(0, -s * .62, s * .34, s * .5, 0, 0, TAU); ctx.fill(); ctx.restore(); }
      ctx.fillStyle = '#ffe28a'; ctx.beginPath(); ctx.arc(0, 0, s * .3, 0, TAU); ctx.fill();
    } else if (sit !== 'heat') { ctx.fillStyle = '#7dc654'; ctx.beginPath(); ctx.ellipse(0, -s * .35, s * .24, s * .36, 0, 0, TAU); ctx.fill(); }
    ctx.restore(); spots.sprout = { x: a.x, y: a.t - s * 2.2, r: s * 5.5 };
  }

  // ── 참새(굴뚝 위): 평소엔 가끔 콩콩 뛰고, 환기엔 고개를 갸웃, 더우면 날개로 부채질하며 땀을 흘린다 ──
  function sparrow() {
    var cp = A.cap; if (!cp) return; var cw = cp.x1 - cp.x0, cx = (cp.x0 + cp.x1) / 2, S = Math.max(cw * .46, 13 * u), by = cp.y0 + 3 * u;
    var burst = Math.max(0, Math.sin(t * 1.3) - .55) / .45, hop = sit === 'normal' ? -burst * Math.abs(Math.sin(t * 10)) * 4 * u : 0;
    var tilt = sit === 'vent' ? .14 * Math.sin(t * 1.8) : 0, blink = (t % 3.6) > 3.46 ? .12 : 1;
    ctx.save(); ctx.translate(cx + cw * .04, by + hop);
    ctx.fillStyle = 'rgba(0,0,0,.14)'; ctx.beginPath(); ctx.ellipse(0, 0, S * .8, S * .16, 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#f0a352'; ctx.lineWidth = Math.max(1.4, S * .07); ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(-S * .22, -S * .2); ctx.lineTo(-S * .22, 0); ctx.moveTo(S * .14, -S * .2); ctx.lineTo(S * .14, 0); ctx.stroke(); // 발
    ctx.rotate(tilt);
    ctx.fillStyle = '#a77d57'; ctx.save(); ctx.translate(S * .78, -S * .58); ctx.rotate(.5); ctx.beginPath(); ctx.ellipse(0, 0, S * .4, S * .16, 0, 0, TAU); ctx.fill(); ctx.restore(); // 꼬리
    var bg = ctx.createRadialGradient(-S * .2, -S * 1.0, S * .1, 0, -S * .75, S * 1.0); bg.addColorStop(0, '#dcb48a'); bg.addColorStop(1, '#bb8d63');
    ctx.fillStyle = bg; ctx.beginPath(); ctx.ellipse(0, -S * .7, S * .82, S * .7, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#fff3e3'; ctx.beginPath(); ctx.ellipse(-S * .2, -S * .52, S * .5, S * .42, 0, 0, TAU); ctx.fill(); // 배
    ctx.save(); ctx.translate(S * .22, -S * .74); ctx.rotate(.25 + (sit === 'heat' ? .55 * Math.sin(t * 15) : 0)); ctx.fillStyle = '#9a704c'; ctx.beginPath(); ctx.ellipse(0, 0, S * .46, S * .27, 0, 0, TAU); ctx.fill(); ctx.fillStyle = 'rgba(255,255,255,.18)'; ctx.beginPath(); ctx.ellipse(-S * .08, -S * .08, S * .26, S * .1, 0, 0, TAU); ctx.fill(); ctx.restore(); // 날개
    ctx.fillStyle = '#f0a352'; ctx.beginPath(); ctx.moveTo(-S * .78, -S * 1.12); ctx.lineTo(-S * 1.08, -S * 1.02); ctx.lineTo(-S * .78, -S * .94); ctx.closePath(); ctx.fill(); // 부리
    ctx.fillStyle = 'rgba(255,150,140,.55)'; ctx.beginPath(); ctx.arc(-S * .42, -S * .9, S * .13, 0, TAU); ctx.fill(); // 볼
    ctx.fillStyle = '#3d2a22'; ctx.beginPath(); ctx.ellipse(-S * .56, -S * 1.08, S * .09, S * .09 * blink, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.beginPath(); ctx.arc(-S * .59, -S * 1.12, S * .03, 0, TAU); ctx.fill();
    ctx.restore();
    if (sit === 'heat') drop(cx - S * .95, by - S * 1.4 + ((t * .9) % 1) * S * .7, S * .1, Math.sin(Math.PI * ((t * .9) % 1)));
    spots.sparrow = { x: cx, y: by - S * .85, r: S * 2.3 };
  }

  // ── 풍경: 환기 때는 열린 창의 윗틀에, 다른 때는 처마에 달린 종과 물고기 장식. 바람이 부는 환기 때 딸랑딸랑 흔들린다 ──
  function chime() { // 환기 자세에서는 열린 창문짝(오른쪽) 윗부분에 건다
    var win = sit === 'vent', a = win ? { x: A.box.x0 + Wb * 1.2, lo: A.box.y0 - (A.box.y1 - A.box.y0) * .05 } : roofAt(.82, 0); if (!a) return; var k = u * (win ? 2 : 1.9); var sw = sit === 'vent' ? .26 * Math.sin(t * 3.1) : sit === 'rain' ? .09 * Math.sin(t * 2) : .05 * Math.sin(t * 1.5);
    ctx.save(); ctx.translate(a.x, a.lo - 3 * k);
    ctx.fillStyle = '#f6efe0'; ctx.strokeStyle = '#d9cba7'; ctx.lineWidth = 1 * k; ctx.beginPath(); ctx.roundRect(-8 * k, -1.6 * k, 16 * k, 3.6 * k, 1.8 * k); ctx.fill(); ctx.stroke();
    ctx.translate(0, 1.8 * k); ctx.rotate(sw);
    ctx.strokeStyle = 'rgba(150,130,90,.85)'; ctx.lineWidth = 1 * k; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, 7 * k); ctx.stroke();
    var bg = ctx.createLinearGradient(-6 * k, 0, 6 * k, 0); bg.addColorStop(0, '#ffe08a'); bg.addColorStop(1, '#e8b94c'); // 종
    ctx.fillStyle = bg; ctx.strokeStyle = '#c99a35'; ctx.lineWidth = 1.1 * k; ctx.beginPath(); ctx.moveTo(-7 * k, 15 * k); ctx.quadraticCurveTo(-7 * k, 7 * k, 0, 7 * k); ctx.quadraticCurveTo(7 * k, 7 * k, 7 * k, 15 * k); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#c99a35'; ctx.beginPath(); ctx.arc(0, 16.4 * k, 1.9 * k, 0, TAU); ctx.fill();
    ctx.save(); ctx.translate(0, 16.4 * k); ctx.rotate(-sw * 1.5);
    ctx.strokeStyle = 'rgba(150,130,90,.85)'; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, 7 * k); ctx.stroke();
    ctx.translate(0, 7 * k); ctx.fillStyle = '#f4907f'; ctx.beginPath(); ctx.ellipse(0, 4 * k, 5.4 * k, 3.4 * k, 1.57, 0, TAU); ctx.fill(); // 물고기
    ctx.beginPath(); ctx.moveTo(0, 7 * k); ctx.lineTo(-3.4 * k, 11 * k); ctx.lineTo(3.4 * k, 11 * k); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(-1.2 * k, 2.2 * k, 1 * k, 0, TAU); ctx.fill(); ctx.fillStyle = '#3d2a22'; ctx.beginPath(); ctx.arc(-1.2 * k, 2.3 * k, .5 * k, 0, TAU); ctx.fill();
    ctx.restore(); ctx.restore();
    if (sit === 'vent' && Math.abs(Math.sin(t * 3.1)) > .85) { // 딸랑
      ctx.save(); ctx.strokeStyle = 'rgba(255,255,255,.95)'; ctx.lineWidth = 1.8 * k; ctx.lineCap = 'round'; ctx.translate(a.x, a.lo + 12 * k);
      [1, -1].forEach(function (d) { ctx.beginPath(); ctx.arc(d * 9 * k, 0, 6 * k, d > 0 ? -.9 : Math.PI - .9 + .0, d > 0 ? .9 : Math.PI + .9); ctx.stroke(); }); ctx.restore();
    }
    spots.chime = { x: a.x, y: a.lo + 14 * k, r: 34 * k };
  }

  // ── 달팽이(지붕 위): 비 오는 날 지붕 위를 느릿느릿 오가며 기어 다닌다 ──
  function snail() {
    var ph = t * .3, a = roofAt(.5 + .2 * Math.sin(ph), 0); if (!a) return; var dir = Math.cos(ph) >= 0 ? 1 : -1, s = Wb * .05, st = 1 + .05 * Math.sin(t * 3);
    ctx.save(); ctx.translate(a.x, a.t + 1.5 * u); ctx.rotate(a.ang); ctx.scale(dir, 1);
    ctx.fillStyle = 'rgba(40,70,10,.25)'; ctx.beginPath(); ctx.ellipse(0, 0, s * 1.7, s * .22, 0, 0, TAU); ctx.fill();
    var bd = ctx.createLinearGradient(0, -s, 0, 0); bd.addColorStop(0, '#fbe6d4'); bd.addColorStop(1, '#efc9ae');
    ctx.fillStyle = bd; ctx.beginPath(); ctx.ellipse(s * .2, -s * .34, s * 1.5 * st, s * .36, 0, 0, TAU); ctx.fill(); // 몸
    ctx.beginPath(); ctx.arc(s * 1.45, -s * .62, s * .42, 0, TAU); ctx.fill(); // 머리
    ctx.strokeStyle = '#efc9ae'; ctx.lineWidth = s * .13; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(s * 1.35, -s * .95); ctx.lineTo(s * 1.28, -s * 1.7); ctx.moveTo(s * 1.62, -s * .95); ctx.lineTo(s * 1.78, -s * 1.65 + Math.sin(t * 2) * s * .06); ctx.stroke(); // 더듬이
    ctx.fillStyle = '#3d2a22'; [[1.28, 1.72], [1.78, 1.67]].forEach(function (p) { ctx.beginPath(); ctx.arc(s * p[0], -s * p[1], s * .13, 0, TAU); ctx.fill(); });
    ctx.fillStyle = 'rgba(255,150,140,.5)'; ctx.beginPath(); ctx.arc(s * 1.55, -s * .5, s * .13, 0, TAU); ctx.fill();
    var sg = ctx.createRadialGradient(-s * .5, -s * 1.5, s * .1, -s * .2, -s * 1.05, s * 1.0); sg.addColorStop(0, '#f6cf9c'); sg.addColorStop(1, '#d9985f'); // 등딱지
    ctx.fillStyle = sg; ctx.beginPath(); ctx.arc(-s * .2, -s * 1.0, s * .95, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#b4723d'; ctx.lineWidth = s * .12; ctx.beginPath(); for (var i = 0; i <= 24; i++) { var q = i / 24, r = s * .12 + q * s * .62, g = q * 7.2; ctx.lineTo(-s * .2 + Math.cos(g) * r, -s * 1.0 + Math.sin(g) * r); } ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.45)'; ctx.beginPath(); ctx.ellipse(-s * .55, -s * 1.5, s * .2, s * .1, -.5, 0, TAU); ctx.fill();
    ctx.restore(); spots.snail = { x: a.x, y: a.t - s, r: s * 3.6 };
  }

  // ── 얼음 조각(지붕 위): 더우면 사르르 녹으며 물방울이 똑똑 떨어진다 ──
  function ice() {
    var a = roofAt(.455, 0); if (!a) return; var w = Wb * .1, cyc = (t * .14) % 1, m = sit === 'heat' ? 1 - cyc * .4 : 1, h = w * .9 * m;
    ctx.save(); ctx.translate(a.x, a.t + 2 * u); ctx.rotate(a.ang * .6);
    if (sit === 'heat') { ctx.fillStyle = 'rgba(140,200,240,.55)'; ctx.beginPath(); ctx.ellipse(0, 0, w * (.6 + cyc * .35), w * .12, 0, 0, TAU); ctx.fill(); } // 녹은 물
    var g = ctx.createLinearGradient(-w / 2, -h, w / 2, 0); g.addColorStop(0, 'rgba(240,252,255,.96)'); g.addColorStop(1, 'rgba(163,218,246,.92)');
    ctx.fillStyle = g; ctx.strokeStyle = 'rgba(110,175,215,.75)'; ctx.lineWidth = Math.max(1.2, w * .05); ctx.beginPath(); ctx.roundRect(-w / 2 * (1 + cyc * .1), -h, w * (1 + cyc * .1), h, w * .2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.8)'; ctx.beginPath(); ctx.roundRect(-w * .36, -h * .86, w * .16, h * .55, w * .06); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.7)'; ctx.lineWidth = Math.max(1, w * .04); ctx.beginPath(); ctx.moveTo(w * .05, -h * .75); ctx.lineTo(w * .28, -h * .5); ctx.stroke();
    if (sit === 'heat') { var dv = (t * .9) % 1; drop(w * .32, -h * .1 + dv * w * .55, w * .075, Math.sin(Math.PI * dv)); }
    ctx.restore(); spots.ice = { x: a.x, y: a.t - w * .45, r: w * 1.9 };
  }

  // ── 수박 파라솔: 지붕 꼭대기에 막대를 꽂아 머리 위로 펼친 수박 조각 양산. 살짝 기울어 있고 두툼한 점토 같은 가장자리, 아래로 보이는 속살면이 있다. ──
  function parasol() {
    var Hb = A.box.y1 - A.box.y0, R = Math.min(Wb * .58, W / 2 - 8), cx = clamp(A.box.x0 + Wb * .53, R + 6, W - R - 6), top = A.top(cx);
    if (top < 0) top = A.box.y0;
    var sun = A.sun, need = sun ? sun.y1 - sun.y0 + 10 : 0, base = top - Hb * .46, ry = Math.max(16, Math.min(R * .6, base - 6 - need)); base = Math.max(base, ry + 6 + need);
    if (sun) { // 해는 파라솔 위 하늘로 옮긴다: 그려진 해를 그대로 떠서(움직임 포함) 지우고 위쪽에 다시 붙인다
      var sw0 = Math.ceil(sun.x1 - sun.x0), sh0 = Math.ceil(sun.y1 - sun.y0), tmp = document.createElement('canvas'); tmp.width = sw0; tmp.height = sh0;
      tmp.getContext('2d').drawImage(ctx.canvas, sun.x0, sun.y0, sw0, sh0, 0, 0, sw0, sh0); ctx.clearRect(sun.x0, sun.y0, sw0, sh0);
      var sx2 = clamp(cx - R * .55 - sw0 / 2, 2, W - sw0 - 2), domeY = base - ry * Math.sqrt(Math.max(0, 1 - Math.pow((sx2 + sw0 / 2 - cx) / R, 2)));
      ctx.drawImage(tmp, sx2, Math.max(2, domeY - sh0 - 4));
    }
    var tilt = .1 + .012 * Math.sin(t * 1.2), th = Math.max(3, R * .05);
    ctx.save();
    // 모자 위에 드리우는 그늘
    ctx.save(); ctx.translate(cx + R * .05, top + Hb * .06); ctx.scale(1, .3); var sg = ctx.createRadialGradient(0, 0, R * .1, 0, 0, R * .75); sg.addColorStop(0, 'rgba(40,60,10,.3)'); sg.addColorStop(1, 'rgba(40,60,10,0)'); ctx.fillStyle = sg; ctx.beginPath(); ctx.arc(0, 0, R * .75, 0, TAU); ctx.fill(); ctx.restore();
    // 막대(지붕에 꽂힌다)
    var pg = ctx.createLinearGradient(cx - R * .04, 0, cx + R * .04, 0); pg.addColorStop(0, '#f0d9c8'); pg.addColorStop(1, '#cfae9b');
    ctx.fillStyle = pg; ctx.beginPath(); ctx.roundRect(cx - R * .05, base - 4, R * .1, top - base + Hb * .05, R * .035); ctx.fill();
    ctx.fillStyle = 'rgba(60,90,20,.45)'; ctx.beginPath(); ctx.ellipse(cx, top + Hb * .015, R * .12, R * .035, 0, 0, TAU); ctx.fill(); // 막대가 꽂힌 자리
    ctx.translate(cx, base); ctx.rotate(tilt); ctx.translate(-cx, -base);
    function dome(rx, ry2, y) { ctx.beginPath(); ctx.moveTo(cx - rx, y); ctx.ellipse(cx, y, rx, ry2, 0, Math.PI, 0); ctx.closePath(); }
    // 아래로 보이는 속살면(타원)
    var ug = ctx.createLinearGradient(0, base - R * .05, 0, base + R * .1); ug.addColorStop(0, '#f0c3a8'); ug.addColorStop(1, '#c58f74');
    ctx.fillStyle = ug; ctx.beginPath(); ctx.ellipse(cx, base, R * .985, R * .1, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(255,110,110,.55)'; ctx.beginPath(); ctx.ellipse(cx - R * .62, base - R * .01, R * .2, R * .05, 0, 0, TAU); ctx.fill();
    // 껍질 → 연한 속껍질 → 과육
    var rg = ctx.createLinearGradient(0, base - ry, 0, base); rg.addColorStop(0, '#58b061'); rg.addColorStop(1, '#2f8a3d');
    ctx.fillStyle = rg; dome(R, ry, base); ctx.fill();
    ctx.fillStyle = '#e4f4b9'; dome(R - th, ry - th * .9, base); ctx.fill();
    ctx.fillStyle = '#f3fad8'; dome(R - th * 1.9, ry - th * 1.7, base); ctx.fill();
    var fg = ctx.createLinearGradient(0, base - ry, 0, base); fg.addColorStop(0, '#ff8f88'); fg.addColorStop(1, '#f2645f'); ctx.fillStyle = fg; dome(R - th * 2.4, ry - th * 2.2, base); ctx.fill();
    ctx.fillStyle = '#3f2a25';
    [[-.27, -.69], [.15, -.69], [-.06, -.5], [.38, -.43], [-.62, -.5]].forEach(function (p, i) { ctx.save(); ctx.translate(cx + p[0] * R, base + p[1] * ry); ctx.rotate(p[0] * .7 + (i % 2 ? .1 : -.1)); ctx.beginPath(); ctx.ellipse(0, 0, R * .038, R * .06, 0, 0, TAU); ctx.fill(); ctx.fillStyle = 'rgba(255,255,255,.3)'; ctx.beginPath(); ctx.ellipse(-R * .01, -R * .02, R * .01, R * .018, 0, 0, TAU); ctx.fill(); ctx.fillStyle = '#3f2a25'; ctx.restore(); });
    ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = Math.max(2, R * .018); ctx.lineCap = 'round'; ctx.beginPath(); ctx.ellipse(cx, base, R * .94, ry * .96, 0, Math.PI * 1.12, Math.PI * 1.42); ctx.stroke(); // 껍질의 윤기
    ctx.strokeStyle = '#2f8a3d'; ctx.lineWidth = Math.max(3, R * .03); ctx.beginPath(); ctx.ellipse(cx, base, R * .985, R * .1, 0, 0, Math.PI); ctx.stroke(); // 아래쪽 가장자리
    ctx.restore(); spots.parasol = { x: cx, y: base - ry * .4, r: R * 1.1 };
  }

  // ── 줄무늬 차양(처마): 평소엔 둘둘 말려 있다가, 열기를 막는 때에 사르르 펼쳐진다 ──
  function awning() {
    var p = sit === 'block' ? back(age / 1.3) : .2, sw2 = Wb * .075, x0 = A.box.x0 + Wb * .2, x1 = A.box.x0 + Wb * .8, hang = 3 * u + Wb * .038 * p, i = 0, last = null;
    var yAt = function (x) { for (var d = 0; d < 30 * u; d += 2) { var a = A.low(x + d); if (a >= 0) return a; a = A.low(x - d); if (a >= 0) return a; } return -1; };
    var sway = sit === 'block' ? Math.sin(t * 1.8) * .8 * u * clamp(p, 0, 1) : 0;
    ctx.save(); ctx.lineJoin = 'round';
    for (var xa = x0; xa < x1 - 4 * u; xa += sw2, i++) {
      var xb = Math.min(xa + sw2, x1), ya = yAt(xa), yb = yAt(xb); if (ya < 0 || yb < 0) continue; ya -= 3 * u; yb -= 3 * u;
      var ym = (ya + yb) / 2, hh = Math.max(2.5 * u, hang);
      ctx.beginPath(); ctx.moveTo(xa, ya); ctx.lineTo(xb, yb); ctx.lineTo(xb + sway, yb + hh * .7); ctx.quadraticCurveTo((xa + xb) / 2 + sway, ym + hh * 1.45, xa + sway, ya + hh * .7); ctx.closePath();
      ctx.fillStyle = i % 2 ? '#fffdf6' : '#f6a090'; ctx.fill(); ctx.strokeStyle = 'rgba(190,100,90,.55)'; ctx.lineWidth = 1.4 * u; ctx.stroke();
      ctx.fillStyle = 'rgba(120,60,40,.13)'; ctx.beginPath(); ctx.moveTo(xa, ya); ctx.lineTo(xb, yb); ctx.lineTo(xb, yb + 2.6 * u); ctx.lineTo(xa, ya + 2.6 * u); ctx.closePath(); ctx.fill();
      last = { x: (xa + xb) / 2, y: ym };
    }
    ctx.restore(); if (last) spots.awning = { x: last.x, y: last.y, r: Wb * .3 };
  }

  // ── 눈송이 에어컨: 숨숨이 머리 위 하늘에 둥실 떠 있는 작은 에어컨. 냉방이 필요한 때 눈송이 바람이 숨숨이 쪽으로 솔솔 내려온다(몸에 붙이지 않는다) ──
  function aircon() {
    var w = Wb * .26, h = w * .4, ax = A.box.x0 + Wb * .45, a = { x: ax, y: Math.max(h / 2 + 8, A.box.y0 - (A.box.y1 - A.box.y0) * .6) + Math.sin(t * 1.6) * 2 * u, ang: 0 }, on = sit === 'cooling', blink = on ? .55 + .45 * Math.sin(t * 4) : .3;
    var tp = A.top(ax); if (tp > 0) { ctx.fillStyle = 'rgba(40,60,10,.08)'; ctx.beginPath(); ctx.ellipse(ax, tp + 4 * u, w * .42, 4 * u, 0, 0, TAU); ctx.fill(); } // 모자 위에 드리운 그늘
    ctx.save(); ctx.translate(a.x, a.y);
    var g = ctx.createLinearGradient(0, -h / 2, 0, h / 2); g.addColorStop(0, '#ffffff'); g.addColorStop(1, '#dfe9f0');
    ctx.fillStyle = g; ctx.strokeStyle = '#b4c6d3'; ctx.lineWidth = Math.max(1.2, w * .02); ctx.beginPath(); ctx.roundRect(-w / 2, -h / 2, w, h, h * .3); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = '#cfdce6'; ctx.beginPath(); ctx.moveTo(-w * .4, -h * .2); ctx.lineTo(w * .4, -h * .2); ctx.stroke();
    ctx.fillStyle = '#8db3cb'; ctx.beginPath(); ctx.roundRect(-w * .42, h * .1, w * .84, h * .18, h * .09); ctx.fill();
    ctx.fillStyle = 'rgba(90,209,184,' + blink + ')'; ctx.beginPath(); ctx.arc(w * .36, -h * .02, h * .07, 0, TAU); ctx.fill();
    ctx.restore();
    for (var i = 0; i < 5; i++) { // 눈송이 바람
      var v = on ? (t * .33 + i / 5) % 1 : (.15 + i * .17) % 1, sx = a.x + (i - 2) * w * .17 + Math.sin(t * 2 + i * 1.3) * w * .05 * (on ? 1 : 0), sy = a.y + h * .5 + v * Math.max(40 * u, A.box.y1 - a.y - h) * .8, r = w * .105 * (i % 2 ? .75 : 1);
      ctx.save(); ctx.globalAlpha = on ? Math.min(1, Math.sin(Math.PI * v) * 1.6) : .7; ctx.translate(sx, sy); ctx.rotate(on ? t * .8 + i : i);
      ctx.strokeStyle = '#7cc6f2'; ctx.lineWidth = Math.max(2, r * .3); ctx.lineCap = 'round';
      for (var k = 0; k < 3; k++) { ctx.rotate(Math.PI / 3); ctx.beginPath(); ctx.moveTo(-r, 0); ctx.lineTo(r, 0); ctx.stroke(); }
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(0, 0, r * .2, 0, TAU); ctx.fill(); ctx.restore();
    }
    spots.aircon = { x: a.x, y: a.y + h * .6, r: w * 1.3 };
  }

  if (set.top === 'sprout') sprout();
  if (set.roof === 'snail') snail();
  if (set.roof === 'ice') ice();
  if (set.eave === 'chime') chime();
  if (set.eave === 'awning') awning();
  if (set.unit === 'aircon') aircon();
  if (set.chimney === 'sparrow') sparrow();
  if (set.shade === 'parasol') parasol();
  return spots;
}
