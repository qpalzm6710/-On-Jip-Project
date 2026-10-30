// 공용: Playwright 로드(프로젝트 의존성이 아니므로 PW_DIR의 node_modules에서 읽는다), API 가로채기.
import { createRequire } from 'node:module';
import path from 'node:path';
import * as fx from './fixtures.mjs';

const require = createRequire(path.join(process.env.PW_DIR ?? '.', 'package.json'));
export const { chromium } = require('playwright');
export const AxeBuilder = require('@axe-core/playwright').default;
export const BASE = process.env.WEB_BASE ?? 'http://localhost:5174';
export const OUT = path.resolve(import.meta.dirname, '../../../docs/design/screens');
export const FIGMA = path.resolve(import.meta.dirname, '../../../docs/design/figma');

export async function launch() {
  return chromium.launch({ executablePath: process.env.CHROME_PATH });
}

/** opts: { mode, home, registered, adminAuthed, codeStatus, failActions, offline, homeHang, homeStatus } */
export async function mockApi(page, opts) {
  const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  const unauth = (route) => json(route, { error: { code: 'AUTH_REQUIRED', message: '이용 정보가 필요해요.' } }, 401);
  let authed = !!opts.adminAuthed;
  await page.route('**/api/v1/**', async route => {
    const url = new URL(route.request().url()); const p = url.pathname; const m = route.request().method();
    if (p.endsWith('/meta')) return json(route, fx.meta(opts.mode));
    if (p.endsWith('/regions')) return json(route, url.searchParams.get('q') ? fx.regions : { items: [] });
    if (p.endsWith('/admin/session')) { authed = true; return route.fulfill({ status: 204 }); }
    // 참여 코드: opts.codeStatus(기본 204), 204 뒤 households/current는 opts.registered를 따른다
    if (p.endsWith('/api/v1/session')) return opts.codeStatus && opts.codeStatus !== 204 ? json(route, { error: { code: opts.codeStatus === 429 ? 'RATE_LIMITED' : 'AUTH_REQUIRED', message: 'x' } }, opts.codeStatus) : route.fulfill({ status: 204 });
    if (p.endsWith('/admin/codes')) return !authed ? unauth(route) : m === 'POST' ? json(route, { code: 'HJK247', code_id: 'c9', household: route.request().postDataJSON().household ?? null, issued_at: fx.NOW }, 201) : json(route, { ...fx.adminCodes, mode: opts.mode });
    if (p.endsWith('/admin/summary')) return authed ? json(route, { ...fx.admin, mode: opts.mode }) : unauth(route);
    if (p.endsWith('/admin/recent-records')) return authed ? json(route, { ...fx.recentRecords(url.searchParams.get('only_difficult') === 'true'), mode: opts.mode }) : unauth(route);
    if (p.endsWith('/households/current')) return opts.registered === false ? unauth(route) : json(route, (opts.home ?? fx.homes['10-2']).household);
    if (p.endsWith('/households') && m === 'POST') return json(route, (opts.home ?? fx.homes['10-2']).household, 201);
    if (p.endsWith('/home') && opts.homeHang) return new Promise(() => {}); // 로딩 상태 캡처용
    if (p.endsWith('/home')) return opts.homeStatus ? json(route, { error: { code: 'PROVIDER_UNAVAILABLE', message: '서버에 연결하지 못했어요.' } }, opts.homeStatus) : json(route, opts.home);
    if (p.endsWith('/demo/scenarios')) return json(route, fx.scenarios(opts.home?.demo_scenario ?? 'ventilate_ok'));
    if (p.endsWith('/history')) return json(route, { ...fx.history, mode: opts.mode });
    if (p.includes('/recommendations/') && p.endsWith('/actions')) {
      if (opts.failActions) return json(route, { error: { code: 'PROVIDER_UNAVAILABLE', message: '저장하지 못했어요.' } }, 503);
      const b = route.request().postDataJSON();
      return json(route, { action_event_id: 'a', recommendation_id: 'r', response: b.response, reason: b.reason ?? null, created_at: fx.NOW, duplicate: false }, 201);
    }
    if (p.endsWith('/comfort-feedback')) { const b = route.request().postDataJSON(); return json(route, { comfort_feedback_id: 'c', recommendation_id: b.recommendation_id, feeling: b.feeling, created_at: fx.NOW, duplicate: false }, 201); }
    if (p.endsWith('/indoor-observations')) return json(route, { observation_id: 'o', temperature_c: 21, source: 'manual', observed_at: fx.NOW, entered_at: fx.NOW }, 201);
    return json(route, { error: { code: 'NOT_FOUND', message: 'fixture 없음' } }, 404);
  });
}

export async function newPage(browser, { width = 390, height = 844, ...ctx } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, locale: 'ko-KR', timezoneId: 'Asia/Seoul', ...ctx });
  const page = await context.newPage();
  await page.clock.setFixedTime(new Date(fx.NOW));
  return page;
}

export async function settle(page) {
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(250);
}
