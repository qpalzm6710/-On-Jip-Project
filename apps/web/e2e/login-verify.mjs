// 참여 코드 로그인(디자인 v1) 확인: 상태 4종 캡처, 화면 폭·확대·큰 글씨에서 넘침과 6칸 한 줄, 44px, axe, 키보드.
// 결과: docs/design/screens/login/*.png, login-report.json
// 실행: PW_DIR=… CHROME_PATH=… WEB_BASE=http://localhost:5174 node e2e/login-verify.mjs
import fs from 'node:fs';
import path from 'node:path';
import { AxeBuilder, BASE, OUT, launch, mockApi, newPage, settle } from './lib.mjs';

const dir = path.join(OUT, 'login');
fs.mkdirSync(dir, { recursive: true });
const report = { states: [], layout: [], targets: [], axe: [], keyboard: {} };
const browser = await launch();

async function open(opts, { width = 390, height = 844, url = '/start', ctx = {} } = {}) {
  const page = await newPage(browser, { width, height, reducedMotion: 'reduce', ...ctx });
  await mockApi(page, { registered: false, ...opts });
  await page.goto(BASE + url);
  await settle(page);
  return page;
}
const input = p => p.getByLabel('참여 코드 6자리');

// ---- 상태 캡처 (디자인 4장 + live) ----
for (const [name, opts, act] of [
  ['default', { mode: 'demo' }, async () => {}],
  ['typing', { mode: 'demo' }, async p => { await input(p).focus(); await p.keyboard.type('4k7'); }],
  ['filled', { mode: 'demo' }, async p => { await input(p).fill('4K7Q2N'); }],
  ['error-help', { mode: 'demo', codeStatus: 401 }, async p => { await input(p).fill('4K7Q2N'); await p.keyboard.press('Enter'); await p.getByText('코드를 찾지 못했어요', { exact: false }).waitFor(); await p.getByRole('button', { name: '코드를 잃어버렸어요' }).click(); }],
  ['locked', { mode: 'live', codeStatus: 429 }, async p => { await input(p).fill('ZZZZZZ'); await p.keyboard.press('Enter'); await p.getByText('5분 뒤', { exact: false }).waitFor(); }],
  ['live', { mode: 'live' }, async () => {}],
]) {
  const page = await open(opts);
  await act(page); await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(dir, `${name}.png`), fullPage: true });
  report.states.push(name);
  await page.close();
}

// ---- 넘침·6칸 한 줄·스카이라인 위치 ----
const measure = () => {
  const r = el => el.getBoundingClientRect();
  const cells = [...document.querySelectorAll('.login__cell')].map(r);
  const sheet = r(document.querySelector('.login'));
  const sky = r(document.querySelector('.start__skyline'));
  const doc = document.documentElement;
  const clipped = [...document.querySelectorAll('.login *')].filter(el => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflow !== 'visible').length;
  const glyphOverflow = [...document.querySelectorAll('.login__cell')].filter(c => c.scrollWidth > c.clientWidth + 1).length;
  return {
    hScroll: doc.scrollWidth > doc.clientWidth + 1,
    oneRow: cells.every(c => Math.abs(c.top - cells[0].top) < 1),
    cellsInside: cells.every(c => c.left >= sheet.left - 0.5 && c.right <= sheet.right + 0.5),
    skylineAboveSheet: sky.bottom > sheet.top && sky.top < sheet.top, // 시트 위에 붙고 위로 보인다
    clipped, glyphOverflow,
  };
};
const cases = [[360, 800, 1], [390, 844, 1], [768, 1024, 1], [1280, 800, 1], [360, 800, 2], [320, 640, 2]];
for (const [w, h, zoom] of cases) {
  // 확대는 CSS px 폭을 1/zoom으로 줄인 것과 같다(360 × 200% = 180px)
  const page = await open({ mode: 'demo' }, { width: Math.round(w / zoom), height: Math.round(h / zoom) });
  await input(page).fill('WWWWWW');
  report.layout.push({ width: w, zoom, ...(await page.evaluate(measure)) });
  await page.close();
}
{
  const page = await open({ mode: 'demo' }, { width: 360 });
  await page.addStyleTag({ content: 'html { font-size: 20px !important; }' });
  await input(page).fill('WWWWWW');
  report.layout.push({ width: 360, rootFont: 20, ...(await page.evaluate(measure)) });
  await page.close();
}

// ---- 44px 터치 영역 ----
{
  const page = await open({ mode: 'demo', codeStatus: 401 });
  report.targets = await page.evaluate(() => [...document.querySelectorAll('.login button, .login a')].map(el => ({ name: el.textContent.trim(), h: Math.round(el.getBoundingClientRect().height) })).filter(t => t.h < 44));
  await page.close();
}

// ---- axe ----
for (const [name, opts, url, act] of [
  ['start-demo', { mode: 'demo' }, '/start', async () => {}],
  ['start-live-error', { mode: 'live', codeStatus: 401 }, '/start', async p => { await input(p).fill('ZZZZZZ'); await p.keyboard.press('Enter'); await p.getByText('코드를 찾지 못했어요', { exact: false }).waitFor(); await p.getByRole('button', { name: '코드를 잃어버렸어요' }).click(); }],
  ['admin-codes', { mode: 'live', adminAuthed: true }, '/admin', async p => { await p.getByRole('button', { name: '새 참여 코드 발급' }).click(); await p.getByText('HJK247').waitFor(); }],
]) {
  const page = await open(opts, { url });
  await act(page);
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  report.axe.push({ name, violations: result.violations.map(v => `${v.id}: ${v.nodes.length}`) });
  if (name === 'admin-codes') await page.screenshot({ path: path.join(dir, 'admin-codes.png'), fullPage: true });
  await page.close();
}

// ---- 키보드: Tab으로 입력 칸 → 입력 → Enter로 들어가기 → 설정 ----
{
  const page = await open({ mode: 'live' });
  const order = [];
  for (let i = 0; i < 4; i++) { await page.keyboard.press('Tab'); order.push(await page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent?.trim())); }
  await input(page).focus();
  const focusRing = await page.evaluate(() => getComputedStyle(document.querySelector('.login__cell.is-next')).borderColor);
  await page.keyboard.type('new-234');
  await page.keyboard.press('Enter');
  await page.waitForURL('**/setup');
  report.keyboard = { order, focusRing, reachedSetup: page.url().endsWith('/setup') };
  await page.close();
}

await browser.close();
fs.writeFileSync(path.join(dir, 'login-report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
