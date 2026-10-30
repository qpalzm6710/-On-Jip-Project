// v3 확인 1: Figma v3 7장을 390×844로 캡처해 docs/design/figma/v3/의 Figma 스크린샷과 나란히 저장한다.
// 결과: docs/design/screens/v3/figma-compare/<nodeId>-impl.png, -side-by-side.png
import fs from 'node:fs';
import path from 'node:path';
import * as fx from './fixtures.mjs';
import { BASE, FIGMA, OUT, launch, mockApi, newPage, settle } from './lib.mjs';

const dir = path.join(OUT, 'v3', 'figma-compare');
fs.mkdirSync(dir, { recursive: true });

export const screens = [
  { id: '19-2', mode: 'demo', url: '/start', registered: false },
  { id: '19-22', mode: 'live', url: '/setup', registered: false, act: async p => { await p.getByLabel('동네 이름 검색').fill('행궁'); await p.getByText('수원시 팔달구 행궁동').click(); } },
  { id: '20-2', mode: 'demo', url: '/home', home: fx.homes['v3-03'] },
  { id: '20-96', mode: 'demo', url: '/home/now', home: fx.homes['v3-03'] },
  { id: '21-4', mode: 'demo', url: '/home', home: fx.homes['v3-05'] },
  { id: '21-116', mode: 'demo', url: '/home', home: fx.homes['v3-05'], act: async p => { await p.getByRole('button', { name: '하기 어려워요' }).click(); await p.getByText('요금이 걱정돼요').click(); } },
  { id: '21-242', mode: 'demo', url: '/history', home: fx.homes['v3-03'] },
];

const browser = await launch();
for (const s of screens) {
  const page = await newPage(browser, { width: 390, height: 844, reducedMotion: 'reduce' });
  await mockApi(page, s);
  await page.goto(BASE + s.url);
  await settle(page);
  if (s.act) { await s.act(page); await settle(page); }
  const impl = path.join(dir, `${s.id}-impl.png`);
  await page.screenshot({ path: impl });
  await page.close();
  const b64 = f => `data:image/png;base64,${fs.readFileSync(f).toString('base64')}`;
  const cmp = await newPage(browser, { width: 2 * 390 + 48, height: 400 });
  await cmp.setContent(`<body style="margin:0;display:flex;gap:16px;padding:16px;background:#ccc;align-items:flex-start;font:12px sans-serif">
    <figure style="margin:0"><figcaption>Figma ${s.id}</figcaption><img src="${b64(path.join(FIGMA, 'v3', s.id, 'screenshot.png'))}" style="width:390px"></figure>
    <figure style="margin:0"><figcaption>구현</figcaption><img src="${b64(impl)}" style="width:390px"></figure></body>`);
  await cmp.screenshot({ path: path.join(dir, `${s.id}-side-by-side.png`), fullPage: true });
  await cmp.close();
  console.log('captured', s.id);
}
await browser.close();
