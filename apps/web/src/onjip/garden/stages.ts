// 7일 출석 여정(/garden)의 칸 계산. 한 여정은 7칸이고, 누적 출석일로 채운다.
// 연속 출석이 끊겨도 이미 찍은 도장은 그대로이고, 소품 보상(closet/items.ts)과는 따로 움직인다.

export const WEEK = 7; // 한 여정의 도장 수. 일곱 칸을 채우면 숨숨이네 집에 도착한다.

/** 이번 여정에서 채운 도장 수. 오늘 이미 다녀왔으면 오늘까지, 아니면 지난 여정이 끝났으면 새 여정(0)부터 센다. */
export function weekFilled(total: number, doneToday: boolean): number {
  if (total <= 0) return 0;
  return doneToday ? ((total - 1) % WEEK) + 1 : total % WEEK;
}
