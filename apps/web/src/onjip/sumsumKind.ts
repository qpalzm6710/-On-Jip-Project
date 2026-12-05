// 홈 카드의 숨숨이 모션 고르기. 지금 상황에 맞는 모션이 있으면 그 이름을, 없으면 null(정지 그림)을 준다.
// 모션 파일은 src/assets/sumsum/*.html (배경 투명 루프). 새 상황이 생기면 SumsumKind 와 MOTIONS 에 한 줄씩 더하면 된다.
//  · msg: true  = 멘트가 있는 모션. 모션 안의 말풍선은 끄고, 같은 멘트를 앱이 작은 말풍선으로 그려 준다(BUBBLE).
//  · 모두 카드 오른쪽 빈 자리에 작게 둔다.
import type { HomeResponse } from '../contracts';
import { usable } from '../home-model';
import { coolingAdvised, heatAlert } from './heat';

export type SumsumKind = 'melt' | 'fan' | 'window' | 'curtain' | 'noinfo' | 'storm' | 'rain' | 'wave' | 'talk'; // wave: 인사하는 숨숨이, talk: 말하는 숨숨이(입만 움직임). 둘 다 숨숨이의 방에서만 쓴다. 홈 상황에는 나오지 않는다

// 휴대폰에서 열리도록 미리보기(아티팩트)는 모션 파일을 본문에 넣지 않고, 따로 올린 파일(sumsum/*.html)을 읽는다(MOTION_FILES=1 로 빌드). 그 밖의 빌드는 본문에 넣는다.
const FILES = import.meta.env.VITE_MOTION_FILES === '1';
const fromFile = (name: string) => fetch(`sumsum/${name}.html`).then(r => { if (!r.ok) throw new Error('motion file'); return r.text(); });

export const MOTIONS: Record<SumsumKind, { ratio: number; msg: boolean; label: string; load: () => Promise<string> }> = {
  melt: { ratio: 640 / 620, msg: true, label: '더위에 녹아내린 숨숨이가 "으아악!! 이제 진짜 켜야 해요!!" 하고 말해요', load: () => FILES ? fromFile('melt-msg') : import('../assets/sumsum/melt-msg.html?motion').then(m => m.default) },
  fan: { ratio: 640 / 860, msg: true, label: '선풍기를 쐬는 숨숨이가 "슬슬 에어컨 켤 때가 된 것 같아요" 하고 말해요', load: () => FILES ? fromFile('fan-msg') : import('../assets/sumsum/fan-msg.html?motion').then(m => m.default) },
  window: { ratio: 640 / 600, msg: true, label: '창문을 열고 바람을 쐬는 숨숨이가 환기를 권해요', load: () => FILES ? fromFile('window-msg') : import('../assets/sumsum/window-msg.html?motion').then(m => m.default) },
  curtain: { ratio: 640 / 720, msg: true, label: '커튼을 쳐서 열기를 막는 숨숨이', load: () => FILES ? fromFile('curtain-msg') : import('../assets/sumsum/curtain-msg.html?motion').then(m => m.default) },
  noinfo: { ratio: 640 / 760, msg: false, label: '집 안 정보가 없어 고개를 갸웃하는 숨숨이', load: () => FILES ? fromFile('noinfo') : import('../assets/sumsum/noinfo.html?motion').then(m => m.default) },
  storm: { ratio: 640 / 800, msg: false, label: '강풍과 호우 속의 숨숨이', load: () => FILES ? fromFile('storm') : import('../assets/sumsum/storm.html?motion').then(m => m.default) },
  rain: { ratio: 640 / 800, msg: false, label: '우산을 쓰고 비를 맞는 숨숨이', load: () => FILES ? fromFile('rain') : import('../assets/sumsum/rain.html?motion').then(m => m.default) },
  wave: { ratio: 640 / 660, msg: false, label: '손을 흔들며 인사하는 숨숨이', load: () => FILES ? fromFile('wave') : import('../assets/sumsum/wave.html?motion').then(m => m.default) },
  talk: { ratio: 640 / 740, msg: false, label: '말하는 숨숨이', load: () => FILES ? fromFile('talk') : import('../assets/sumsum/talk.html?motion').then(m => m.default) },
};

/** 모션 파일 안의 문구 설정(주소의 ?mode=)을 srcDoc 에서도 쓰도록 박아 넣는다. 환기 모션은 이용 모드에 따라 멘트가 다르다. */
export function withMode(html: string, mode: 'comfort' | 'saving'): string {
  const q = `?mode=${mode}&bubble=off`; // 말풍선은 작은 자리에서 글씨가 안 읽혀서 앱이 따로 그린다(Sumsum.tsx)
  return html.split('location.search').join(JSON.stringify(q)).replace('name="ss-search" content=""', `name="ss-search" content="${q.replace('&', '&amp;')}"`); // 인라인 스크립트(미리보기·개발)는 바로 바꾸고, 따로 뺀 스크립트(운영)는 문서 머리의 meta 값을 읽는다
}

const STRONG_WIND_MS = 9; // 비와 함께 이만큼 바람이 불면 강풍·호우 모션

export function sumsumFor(home: HomeResponse): SumsumKind | null {
  if (heatAlert(home)) return 'melt'; // 폭염 위험
  if (coolingAdvised(home) && home.recommendation.action_code !== 'BLOCK_HEAT') return 'fan'; // 더위 주의: 냉방 권고. 지금 할 일이 열기 차단이면 커튼 숨숨이가 먼저다(안내 문구와 그림을 맞춘다)
  const { pty, wind_ms } = home.outdoor.values;
  if (usable(pty) && pty.value > 0 && pty.value !== 3 && pty.value !== 7) return usable(wind_ms) && wind_ms.value >= STRONG_WIND_MS ? 'storm' : 'rain';
  if (home.recommendation.action_code === 'BLOCK_HEAT') return 'curtain'; // 열기 차단
  if (home.recommendation.action_code === 'VENTILATE') return 'window'; // 환기 골든타임
  const r = home.recommendation;
  if (r.action_code === 'CHECK_COMFORT' || r.reason_codes.includes('REQUIRED_DATA_MISSING')) return 'noinfo'; // 집 안 정보가 없어 판단하지 못할 때
  return null;
}

/** 말풍선 멘트. 모션 파일 안의 문구와 같다. 환기는 이용 모드(쾌적함 우선/비용 절감)에 따라 다르다. */
export function bubbleLines(kind: SumsumKind, mode: 'comfort' | 'saving'): string[] | null {
  if (kind === 'melt') return ['으아악!! 이제', '진짜 켜야 해요!!'];
  if (kind === 'fan') return ['슬슬 에어컨 켤 때가', '된 것 같아요'];
  if (kind === 'curtain') return mode === 'saving' ? ['커튼만 쳐도', '냉방비를 아낄 수 있어요'] : ['커튼을 쳐서', '열기부터 막아요'];
  if (kind === 'window') return mode === 'saving' ? ['지금은 창문만 열어도', '냉방비를 아낄 수 있어요!'] : ['지금은 창문 열고', '바람 좀 쐬어볼까요?'];
  return null;
}

const cache = new Map<SumsumKind, Promise<string>>();
/** 모션 파일 받기. 한 번 받은 것은 기억해 두어, 같은 상황이 다시 와도 곧바로 보인다. */
export function loadMotion(kind: SumsumKind): Promise<string> {
  let p = cache.get(kind);
  if (!p) { p = MOTIONS[kind].load(); cache.set(kind, p); p.catch(() => cache.delete(kind)); }
  return p;
}
/** 홈이 그려진 직후 쉬는 틈에 모든 모션을 미리 받아 둔다. 상황이 바뀔 때 정지 그림이 비치지 않게 한다. */
export function preloadMotions() {
  for (const k of Object.keys(MOTIONS) as SumsumKind[]) void loadMotion(k).catch(() => undefined);
}
