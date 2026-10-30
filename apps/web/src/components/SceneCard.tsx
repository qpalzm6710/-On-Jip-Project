// SceneCard(03 카드, 04 큰 카드) + FrostPanel(카드 위 반투명 정보 상자).
// 그림은 직접 그린다: 하늘 그라데이션(CSS) + 지붕 실루엣(인라인 SVG, viewBox 0 0 300 120 하나를 늘려 씀) + 해·달·구름 원 + 창문 불빛.
// 사진·외부 이미지·스톡 일러스트를 쓰지 않는다. 모든 그림 요소는 장식이라 aria-hidden.
import type { ReactNode } from 'react';
import type { SceneVariant } from '../home-model';

// Figma 03 실루엣(262×132.72)을 300×120으로 옮긴 경로. 오른쪽 끝을 카드 끝까지 늘렸다.
export const SKYLINE = 'M0 120V72l22-16 22 16V62h28V42l25-20 25 20v38h18V58l20-14 20 14v18h20V36h30v40h14V52l26-19 26 19 4 3v65z';
// 창문 불빛 5개 (카드 폭·높이에 대한 %, Figma 03 좌표)
const LIGHTS = [[18, 74], [40, 70], [66, 72], [88, 76], [52, 78]] as const;
// 한파 눈 점 18개 (Figma 05 좌표, %와 지름 px)
const SNOW = [[21, 14, 4], [3, 49, 3], [81, 38, 2], [63, 26, 4], [45, 14, 3], [27, 50, 2], [9, 38, 4], [86, 27, 3], [68, 15, 2], [50, 51, 4], [32, 39, 3], [15, 27, 2], [92, 16, 4], [74, 51, 3], [56, 40, 2], [38, 28, 4], [20, 16, 3], [2, 4, 2]] as const;
// 창문 닫기 빗줄기 (%)
const RAIN = [[12, 10], [30, 22], [48, 8], [66, 18], [84, 6], [22, 38], [58, 34], [76, 42], [40, 48], [90, 30]] as const;

const withLights: SceneVariant[] = ['ventilate', 'close', 'heating', 'keep', 'preview'];

export function SceneArt({ variant }: { variant: SceneVariant }) {
  return <div className="scene__art" aria-hidden="true">
    {(variant === 'ventilate' || variant === 'cooling') && <span className="scene__orb scene__orb--sun"/>}
    {variant === 'heating' && <span className="scene__orb scene__orb--moon"/>}
    {(variant === 'keep' || variant === 'preview') && <span className="scene__orb scene__orb--cloud"/>}
    {variant === 'heating' && SNOW.map(([x, y, d], i) => <span key={i} className="scene__snow" style={{ left: `${x}%`, top: `${y}%`, width: d, height: d }}/>)}
    {variant === 'close' && RAIN.map(([x, y], i) => <span key={i} className="scene__rain" style={{ left: `${x}%`, top: `${y}%` }}/>)}
    {variant === 'cooling' && [30, 40, 50].map(y => <span key={y} className="scene__haze" style={{ top: `${y}%` }}/>)}
    <svg className="scene__skyline" viewBox="0 0 300 120" preserveAspectRatio="none" focusable="false"><path d={SKYLINE}/></svg>
    {withLights.includes(variant) && LIGHTS.map(([x, y]) => <span key={x} className="scene__light" style={{ left: `${x}%`, top: `${y}%` }}/>)}
  </div>;
}

/** 카드 위 반투명 정보 상자. 흐림을 지원하지 않거나 투명도 줄이기 설정이면 더 짙은 바탕(app.css). */
export function FrostPanel({ children }: { children: ReactNode }) {
  return <div className="frost">{children}</div>;
}

export function SceneCard({ variant, size = 'card', top, children }: { variant: SceneVariant; size?: 'card' | 'hero'; top?: ReactNode; children: ReactNode }) {
  return <div className={`scene scene--${variant} scene--${size}`}>
    <SceneArt variant={variant}/>
    {top && <div className="scene__top">{top}</div>}
    <FrostPanel>{children}</FrostPanel>
  </div>;
}
