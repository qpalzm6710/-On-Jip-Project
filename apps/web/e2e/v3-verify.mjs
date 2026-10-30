// v3 확인 2~7, 9 (frontend-prompt.md v3 7절). 결과: docs/design/screens/v3/states/*.png, verify-report.json
// 실행: PW_DIR=… CHROME_PATH=… WEB_BASE=http://localhost:5174 node e2e/v3-verify.mjs (apps/web/README.md)
import fs from 'node:fs';
import path from 'node:path';
import * as fx from './fixtures.mjs';
import { AxeBuilder, BASE, OUT, launch, mockApi, newPage, settle } from './lib.mjs';

const dir = path.join(OUT, 'v3');
const states = path.join(dir, 'states');
fs.mkdirSync(states, { recursive: true });
const report = {};
const browser = await launch();

async function open(opts, { width = 390, height = 844, url, motion = 'reduce', ctx = {} } = {}) {
  const page = await newPage(browser, { width, height, reducedMotion: motion, ...ctx });
  await mockApi(page, opts);
  await page.goto(BASE + (url ?? opts.url));
  if (!opts.homeHang) await settle(page); else await page.waitForTimeout(400);
  return page;
}

const screens = [
  { name: 'start', mode: 'demo', url: '/start', registered: false },
  { name: 'setup', mode: 'live', url: '/setup', registered: false },
  { name: 'home', mode: 'demo', url: '/home', home: fx.homes['v3-03'] },
  { name: 'home-cold', mode: 'demo', url: '/home', home: fx.homes['v3-05'] },
  { name: 'now', mode: 'demo', url: '/home/now', home: fx.homes['v3-03'] },
  { name: 'now-evidence', mode: 'live', url: '/home/now?tab=evidence', home: fx.homes['10-207'] },
  { name: 'now-history', mode: 'demo', url: '/home/now?tab=history', home: fx.homes['v3-03'] },
  { name: 'history', mode: 'demo', url: '/history', home: fx.homes['v3-03'] },
  { name: 'settings', mode: 'demo', url: '/settings', home: fx.homes['v3-03'] },
  { name: 'admin', mode: 'demo', url: '/admin', adminAuthed: true },
];

// ---- 2. 상태 캡처 ----
const stateList = [
  ['VENTILATE', { mode: 'demo', home: fx.homes['v3-03'] }],
  ['CLOSE_WINDOW', { mode: 'demo', home: fx.homes['v3-close'] }],
  ['USE_HEATING', { mode: 'demo', home: fx.homes['v3-05'] }],
  ['USE_COOLING', { mode: 'demo', home: fx.homes['v3-cool'] }],
  ['HOLD_DATA_MISSING', { mode: 'live', home: fx.homes['10-207'] }],
  ['KEEP_SETTING', { mode: 'live', home: fx.homes['v3-keep'] }],
  ['CHECK_COMFORT', { mode: 'live', home: fx.homes['v3-check'] }],
  ['indoor-unknown', { mode: 'demo', home: fx.homes['10-149'] }, '/home/now'],
  ['air-missing', { mode: 'live', home: fx.homes['10-207'] }, '/home/now?tab=evidence'],
  ['air-stale', { mode: 'live', home: fx.homes['stale'] }],
  ['air-stale-evidence', { mode: 'live', home: fx.homes['stale'] }, '/home/now?tab=evidence'],
  ['long-title', { mode: 'live', home: fx.homes['v3-long'] }],
  ['expired', { mode: 'live', home: fx.homes['expired'] }],
  ['loading', { mode: 'live', homeHang: true }],
  ['server-error', { mode: 'live', homeStatus: 503 }],
];
report.states = [];
for (const [name, opts, url = '/home'] of stateList) {
  const page = await open(opts, { url });
  await page.screenshot({ path: path.join(states, `${name}.png`), fullPage: true });
  report.states.push(name);
  await page.close();
}
for (const [name, act] of [
  ['offline', async p => { await p.context().setOffline(true); await p.evaluate(() => window.dispatchEvent(new Event('offline'))); }],
  ['save-failed', async p => { await p.getByRole('button', { name: '했어요' }).click(); await p.getByText('저장하지 못했어요. 다시 시도해 주세요.').first().waitFor(); }],
  ['sheet', async p => { await p.getByRole('button', { name: '하기 어려워요' }).click(); }],
  ['indoor-sheet', async p => { await p.getByRole('button', { name: '집 안 온도 고치기' }).click(); }],
  ['preview-pressed', async p => { await p.getByRole('button', { name: /가까운 쉼터/ }).click(); }],
]) {
  const page = await open({ mode: 'demo', home: name === 'preview-pressed' ? fx.homes['v3-05'] : fx.homes['v3-03'], failActions: name === 'save-failed' }, { url: '/home' });
  await act(page); await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(states, `${name}.png`), fullPage: name !== 'sheet' && name !== 'indoor-sheet' });
  report.states.push(name);
  await page.close();
}

// ---- 3. 화면 크기: 가로 스크롤(카드 줄 안쪽 제외) ----
report.sizes = [];
for (const [w, h] of [[360, 800], [390, 844], [768, 1024], [1280, 800]]) {
  for (const s of screens) {
    const page = await open(s, { width: w, height: h });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    report.sizes.push({ w, screen: s.name, overflow });
    if (w === 360) await page.screenshot({ path: path.join(states, `w360-${s.name}.png`), fullPage: true });
    await page.close();
  }
}

// ---- 4. 200% 확대(360px 화면 → CSS 180px) · 루트 글꼴 20px: 말줄임·겹침·넘침 ----
const checkLayout = () => {
  const issues = [];
  const r = el => el.getBoundingClientRect();
  const hit = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
  for (const sel of ['.compare__labels', '.stats', '.chips', '.btn-row', '.action-bar__row', '.sheet__actions', '.scene__top', '.indoor-pill', '.home__head', '.bottom-nav', '.section-head', '.summary', '.history-row', '.setup__head']) {
    for (const box of document.querySelectorAll(sel)) {
      const kids = [...box.children].filter(k => r(k).width > 0 && getComputedStyle(k).position !== 'absolute');
      for (let i = 0; i < kids.length; i++) for (let j = i + 1; j < kids.length; j++) if (hit(r(kids[i]), r(kids[j]))) issues.push(`겹침 ${sel}: ${i}/${j}`);
    }
  }
  // 정보 상자는 카드 밖으로 넘치지 않는다
  for (const f of document.querySelectorAll('.frost')) { const c = r(f.closest('.scene')), b = r(f); if (b.bottom > c.bottom + 0.5 || b.top < c.top - 0.5 || b.right > c.right + 0.5) issues.push('정보 상자 넘침'); }
  // 말줄임 없음, 글자가 상자 밖으로 넘치지 않음(가로 넘김 영역 제외)
  for (const el of document.querySelectorAll('body *')) {
    const cs = getComputedStyle(el);
    if (cs.textOverflow === 'ellipsis') issues.push('말줄임 ' + el.className);
    if (el.closest('.rail') && el.classList.contains('rail')) continue;
    if (cs.overflowX === 'hidden' && el.scrollWidth > el.clientWidth + 1 && el.textContent.trim() && !el.classList.contains('sr-only') && !el.closest('.sr-only')) issues.push('잘림 ' + el.className);
  }
  if (document.documentElement.scrollWidth > document.documentElement.clientWidth) issues.push('가로 스크롤');
  // 고정 요소(하단 메뉴)가 화면 밖으로 넘치지 않음
  for (const el of document.querySelectorAll('.bottom-nav, .bottom-nav *')) { const b = r(el); if (b.right > innerWidth + 0.5 || b.left < -0.5) { issues.push('하단 메뉴 넘침'); break; } }
  // 한 글자씩 끊기는 줄: 두 글자 이상 낱말이 들어 있는데 글자 상자 폭이 글자 하나(1.3em) 이하
  for (const el of document.querySelectorAll('p, span, h1, h2, a, button, dt, dd, label')) {
    if (el.closest('.sr-only') || el.children.length) continue;
    const t = el.textContent.trim(); const b = r(el); const fs = parseFloat(getComputedStyle(el).fontSize);
    if (t.replace(/\s/g, '').length >= 3 && b.width > 0 && b.width < fs * 1.3) issues.push(`글자 단위 줄바꿈 "${t.slice(0, 8)}"`);
  }
  return issues;
};
report.zoom = [];
for (const s of screens) {
  for (const variant of ['zoom200', 'root20']) {
    const page = variant === 'zoom200' ? await open(s, { width: 180, height: 400 }) : await open(s, { width: 390, height: 844 });
    if (variant === 'root20') { await page.addStyleTag({ content: 'html{font-size:20px}' }); await page.waitForTimeout(200); }
    const issues = await page.evaluate(checkLayout);
    report.zoom.push({ screen: s.name, variant, issues });
    if (variant === 'zoom200' && ['home', 'now', 'home-cold'].includes(s.name)) await page.screenshot({ path: path.join(states, `zoom200-${s.name}.png`), fullPage: true });
    await page.close();
  }
}
// 버튼 쌓기 확인(180px): 응답 버튼·상세 아래 버튼·시트 버튼이 세로로
{
  const page = await open({ mode: 'demo', home: fx.homes['v3-03'] }, { width: 180, height: 400, url: '/home' });
  const stacked = await page.evaluate(() => { const b = [...document.querySelectorAll('.btn-row > .btn')].map(e => e.getBoundingClientRect().top); return b.length === 2 && b[1] > b[0]; });
  await page.getByRole('button', { name: '하기 어려워요' }).click();
  const sheetStacked = await page.evaluate(() => { const b = [...document.querySelectorAll('.sheet__actions > .btn')].map(e => e.getBoundingClientRect().top); return b[1] > b[0]; });
  await page.close();
  const now = await open({ mode: 'demo', home: fx.homes['v3-03'] }, { width: 180, height: 400, url: '/home/now' });
  const barStacked = await now.evaluate(() => { const b = [...document.querySelectorAll('.action-bar__row > .btn')].map(e => e.getBoundingClientRect().top); return b[1] > b[0]; });
  await now.close();
  report.stackAt200 = { homeButtons: stacked, sheetButtons: sheetStacked, detailBar: barStacked };
}

// ---- 5. 정보 상자 대비: 7가지 그림 + 큰 카드 + 흐림 없는 대체 바탕 ----
const lum = ([r, g, b]) => { const f = c => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
async function lightestUnder(page, selector, solid) {
  await page.evaluate(({ selector, solid }) => {
    document.querySelectorAll(selector).forEach(el => { el.style.color = 'transparent'; el.querySelectorAll('*').forEach(c => { c.style.color = 'transparent'; c.style.stroke = 'transparent'; }); if (solid) el.classList.add('frost--solid'); });
  }, { selector, solid });
  await page.waitForTimeout(150);
  const shot = await page.locator(selector).first().screenshot();
  const px = await page.evaluate(async b64 => {
    const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d'); x.drawImage(img, 0, 0);
    const d = x.getImageData(0, 0, c.width, c.height).data; let best = [0, 0, 0], bl = -1;
    // 둥근 모서리 바깥 6px은 빼고 잰다
    for (let y = 6; y < c.height - 6; y++) for (let i = 6; i < c.width - 6; i++) { const k = (y * c.width + i) * 4; const s = d[k] * 0.2126 + d[k + 1] * 0.7152 + d[k + 2] * 0.0722; if (s > bl) { bl = s; best = [d[k], d[k + 1], d[k + 2]]; } }
    return best;
  }, shot.toString('base64'));
  return Math.round((1.05 / (lum(px) + 0.05)) * 100) / 100;
}
report.contrast = [];
const scenes = [
  ['ventilate', { mode: 'demo', home: fx.homes['v3-03'] }, '/home', 0],
  ['close', { mode: 'demo', home: fx.homes['v3-close'] }, '/home', 0],
  ['heating', { mode: 'demo', home: fx.homes['v3-05'] }, '/home', 0],
  ['cooling', { mode: 'demo', home: fx.homes['v3-cool'] }, '/home', 0],
  ['hold', { mode: 'live', home: fx.homes['10-207'] }, '/home', 0],
  ['keep', { mode: 'live', home: fx.homes['v3-keep'] }, '/home', 0],
  ['preview', { mode: 'demo', home: fx.homes['v3-05'] }, '/home', 1],
  ['hero-ventilate', { mode: 'demo', home: fx.homes['v3-03'] }, '/home/now', 0],
  ['hero-cooling', { mode: 'demo', home: fx.homes['v3-cool'] }, '/home/now', 0],
];
for (const [name, opts, url, nth] of scenes) {
  for (const solid of [false, true]) {
    const page = await open(opts, { url });
    await page.evaluate(n => { const f = document.querySelectorAll('.frost')[n]; f.id = 'measure'; f.scrollIntoView({ inline: 'start', block: 'center' }); }, nth);
    await page.waitForTimeout(300);
    const ratio = await lightestUnder(page, '#measure', solid);
    report.contrast.push({ scene: name, fallback: solid, minRatio: ratio, pass: ratio >= 4.5 });
    await page.close();
  }
}
for (const [name, opts] of [['hero-pill-cooling', { mode: 'demo', home: fx.homes['v3-cool'] }], ['hero-pill-ventilate', { mode: 'demo', home: fx.homes['v3-03'] }]]) {
  const page = await open(opts, { url: '/home/now' });
  await page.evaluate(() => { document.querySelector('.scene__top .mode-pill').id = 'measure'; });
  const ratio = await lightestUnder(page, '#measure', false);
  report.contrast.push({ scene: name, fallback: false, minRatio: ratio, pass: ratio >= 4.5 });
  await page.close();
}
{
  const page = await open({ mode: 'demo', url: '/start', registered: false });
  await page.evaluate(() => { document.querySelector('.mode-pill--start').id = 'measure'; });
  const ratio = await lightestUnder(page, '#measure', false);
  report.contrast.push({ scene: 'start-pill', fallback: false, minRatio: ratio, pass: ratio >= 4.5 });
  await page.close();
}

// ---- 6. 접근성: axe + 키보드 ----
report.axe = [];
for (const s of screens) {
  const page = await open(s);
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  report.axe.push({ screen: s.name, violations: r.violations.map(v => ({ id: v.id, nodes: v.nodes.length, target: v.nodes[0]?.target })) });
  await page.close();
}
{
  const page = await open({ mode: 'demo', home: fx.homes['v3-03'] }, { url: '/home' });
  await page.getByRole('button', { name: '하기 어려워요' }).click();
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  report.axe.push({ screen: 'sheet-open', violations: r.violations.map(v => ({ id: v.id, nodes: v.nodes.length, target: v.nodes[0]?.target })) });
  await page.close();
}
report.keyboard = {};
{
  const page = await open({ mode: 'demo', home: fx.homes['v3-05'] }, { url: '/home' });
  const chip = page.getByRole('radio', { name: '전체' });
  await chip.focus(); await page.keyboard.press('ArrowRight');
  report.keyboard.chipArrowSelects = await page.getByRole('radio', { name: '환기' }).getAttribute('aria-checked') === 'true';
  await page.keyboard.press('Home');
  const hot = page.getByRole('radio', { name: '더워요' });
  await hot.focus(); await page.keyboard.press('ArrowRight');
  report.keyboard.comfortArrowMovesFocusOnly = await page.evaluate(() => document.activeElement?.textContent) === '딱 좋아요' && await page.getByRole('radio', { name: '딱 좋아요' }).getAttribute('aria-checked') === 'false';
  const opener = page.getByRole('button', { name: '하기 어려워요' });
  await opener.focus(); await page.keyboard.press('Enter');
  for (let i = 0; i < 8; i++) await page.keyboard.press('Tab');
  report.keyboard.sheetTrapsFocus = await page.evaluate(() => !!document.activeElement?.closest('[role=dialog]'));
  await page.keyboard.press('Escape');
  report.keyboard.sheetReturnsFocus = await page.evaluate(() => document.activeElement?.textContent) === '하기 어려워요';
  report.keyboard.navAriaCurrent = await page.getByRole('navigation', { name: '주요 메뉴' }).getByRole('link', { name: '홈' }).getAttribute('aria-current');
  await page.close();
  const now = await open({ mode: 'demo', home: fx.homes['v3-03'] }, { url: '/home/now' });
  await now.getByRole('tab', { name: '안내' }).focus(); await now.keyboard.press('ArrowRight');
  report.keyboard.tabsArrowAndUrl = now.url().endsWith('?tab=evidence') && await now.getByRole('tab', { name: '판단 근거' }).getAttribute('aria-selected') === 'true';
  await now.close();
}
// 수치: 44px 미만 터치 대상, 버튼 높이, 16px 미만 글자
report.metrics = [];
for (const s of screens.filter(s => s.name !== 'admin')) {
  const page = await open(s);
  report.metrics.push({ screen: s.name, ...await page.evaluate(() => {
    const small = [], btn = [], tiny = new Set();
    for (const el of document.querySelectorAll('a, button, [role=button], [role=radio], [role=tab], input:not([type=radio])')) {
      const b = el.getBoundingClientRect();
      if (!b.width || el.closest('.sr-only')) continue;
      if (b.height < 43.5 || b.width < 43.5) small.push(`${el.tagName}.${el.className} ${Math.round(b.width)}×${Math.round(b.height)}`);
      if (el.classList.contains('btn') && !el.classList.contains('btn--text')) btn.push(Math.round(b.height));
    }
    for (const el of document.querySelectorAll('body *')) {
      if (![...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) continue;
      const fs = parseFloat(getComputedStyle(el).fontSize);
      if (fs < 16 && !el.closest('.sr-only')) tiny.add(`${fs}px:${el.closest('[class*=type-caption], .type-caption') ? 'Caption' : el.className}`);
    }
    return { touchUnder44: small, buttonHeights: [...new Set(btn)], under16: [...tiny] };
  }) });
  await page.close();
}

// ---- 7. 움직임 ----
{
  const page = await open({ mode: 'demo', home: fx.homes['v3-03'] }, { url: '/home', motion: 'no-preference' });
  report.motion = await page.evaluate(() => ({
    animationsAtLoad: document.getAnimations().length,
    chip: getComputedStyle(document.querySelector('.chip')).transitionDuration,
    rail: getComputedStyle(document.querySelector('.rail')).scrollBehavior,
  }));
  await page.getByRole('button', { name: '하기 어려워요' }).click();
  report.motion.sheet = await page.evaluate(() => `${getComputedStyle(document.querySelector('.sheet')).animationName} ${getComputedStyle(document.querySelector('.sheet')).animationDuration}`);
  await page.close();
  const reduce = await open({ mode: 'demo', home: fx.homes['v3-03'] }, { url: '/home', motion: 'reduce' });
  await reduce.getByRole('button', { name: '하기 어려워요' }).click();
  report.motionReduced = await reduce.evaluate(() => ({ chip: getComputedStyle(document.querySelector('.chip')).transitionDuration, sheet: getComputedStyle(document.querySelector('.sheet')).animationName, rail: getComputedStyle(document.querySelector('.rail')).scrollBehavior }));
  await reduce.close();
}

// ---- 9. 문구 검사: 금지 표현 0건, 주민 화면마다 공지 알약 1개 ----
report.wording = [];
const banned = [/안전합니다/, /정확히\s*-?\d+(\.\d+)?\s*(도|°)/, /최적/, /괜찮아요/];
const allStates = [...screens, ...stateList.map(([name, opts, url = '/home']) => ({ name, ...opts, url }))];
for (const s of allStates) {
  const page = await open(s);
  const text = await page.evaluate(() => document.body.innerText);
  const pills = await page.locator('aside.mode-pill').count();
  report.wording.push({ screen: s.name, banned: banned.filter(b => b.test(text)).map(String), modePills: s.name === 'admin' ? 'n/a' : pills });
  await page.close();
}

await browser.close();
const summary = {
  sizesOverflow: report.sizes.filter(s => s.overflow > 0).length + ' / ' + report.sizes.length,
  zoomIssues: report.zoom.filter(z => z.issues.length).length + ' / ' + report.zoom.length,
  contrastFail: report.contrast.filter(c => !c.pass).length + ' / ' + report.contrast.length,
  axeViolations: report.axe.reduce((n, a) => n + a.violations.length, 0),
  bannedWords: report.wording.reduce((n, w) => n + w.banned.length, 0),
  modePillNot1: report.wording.filter(w => w.modePills !== 'n/a' && w.modePills !== 1).map(w => w.screen),
};
report.summary = summary;
fs.writeFileSync(path.join(dir, 'verify-report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(summary, null, 2));
