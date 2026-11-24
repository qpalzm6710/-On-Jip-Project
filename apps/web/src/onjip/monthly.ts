// 매월 목표 다시 정하기: 지난 목표와 실제 요금을 견줘 보여 주고 이번 달 목표를 사용자가 고르게 한다.
// 데이터 정직성: 실제 사용 금액은 사용자가 직접 입력한 값(actualWon)뿐이다. 서버에는 월별 실제 요금이 아직 없다. 없으면 비교·절감액·절감률을 만들지 않는다.
// 월별 목표는 monthKey별로 따로 저장하고(goalHistory), 새 달 목표를 확정해도 이전 달의 목표와 실제 금액은 지우지 않는다.
import { readLocal, writeLocal, type GoalSource, type OnjipLocal } from './store';

export const thisMonthKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
export const monthNumber = (key: string) => Number(key.slice(5, 7));

/** 목표와 비슷하다고 보는 범위(목표의 ±2%). 임시 기준이며 확정되면 바꾼다. */
export const SIMILAR_RATIO = 0.02;

/** 새 달이 시작돼 이번 달 목표를 다시 정해야 하는가. 목표가 없는 신규 사용자, 이미 이번 달 목표를 확정한 사용자, 이번 달에 '나중에'를 고른 사용자는 아니다. */
export function needsMonthlyReset(l: OnjipLocal = readLocal(), now = new Date()): boolean {
  const cur = thisMonthKey(now);
  return l.useMode === 'saving' && l.savingGoalWon !== null && l.goalMonth !== null && l.goalMonth < cur && l.resetSkipMonth !== cur;
}

export type Outcome = 'none' | 'lower' | 'similar' | 'higher';
export type Compare = { outcome: Outcome; diffWon: number };
/** 지난 목표와 실제 사용 금액의 관계. 실제 금액이 없으면 'none'이며 차이도 계산하지 않는다. */
export function compareResult(goal: number, actual: number | null): Compare {
  if (actual === null) return { outcome: 'none', diffWon: 0 };
  const diff = goal - actual;
  if (Math.abs(diff) <= goal * SIMILAR_RATIO) return { outcome: 'similar', diffWon: diff };
  return { outcome: diff > 0 ? 'lower' : 'higher', diffWon: Math.abs(diff) };
}

/** '조금 더 절약해 보기' 제안: 실제 사용 금액을 5,000원 단위로 올린 값. 기존 목표 이상이면 목표의 95%를 1,000원 단위로 내린 값. 사용자가 고칠 수 있다. */
export function saveSuggestion(goal: number, actual: number): number {
  const byActual = Math.ceil(actual / 5000) * 5000;
  return byActual < goal ? byActual : Math.floor((goal * 0.95) / 1000) * 1000;
}
/** 실제 사용이 목표보다 높았을 때의 '현실적인 조정' 제안: 실제 사용 금액을 1,000원 단위로 올린 값. */
export function realisticSuggestion(actual: number): number { return Math.ceil(actual / 1000) * 1000; }

/** 지난 목표 달에 사용자가 알려 준 실제 요금을 보관한다(null = 모름). 이전 달의 목표는 그대로 둔다. */
export function saveActual(monthKey: string, goal: number, actualWon: number | null): OnjipLocal {
  const prev = readLocal().goalHistory[monthKey];
  return writeLocal({ goalHistory: { ...readLocal().goalHistory, [monthKey]: { goal: prev?.goal ?? goal, source: prev?.source ?? 'initial', actualWon, confirmedAt: prev?.confirmedAt ?? new Date().toISOString() } } });
}

/** 이번 달 목표 확정. 이번 달 기록만 새로 쓰고 이전 달 기록은 보존한다. */
export function confirmMonthGoal(goalWon: number, source: GoalSource, now = new Date()): OnjipLocal {
  const cur = thisMonthKey(now);
  const l = readLocal();
  return writeLocal({
    savingGoalWon: goalWon, goalMonth: cur, useMode: 'saving', resetSkipMonth: null,
    goalHistory: { ...l.goalHistory, [cur]: { goal: goalWon, source, actualWon: l.goalHistory[cur]?.actualWon ?? null, confirmedAt: now.toISOString() } },
  });
}
export const skipMonthlyReset = (now = new Date()) => writeLocal({ resetSkipMonth: thisMonthKey(now) });
