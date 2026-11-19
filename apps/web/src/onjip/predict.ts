// 시간대별 실내 온도 예측의 연결 지점. 나중에 EnergyPlus 시뮬레이션 결과(서버 API)를 이 인터페이스 뒤에 꽂는다.
// 화면은 이 모듈의 결과 종류(kind)만 보고 그린다. 실제 예측이 없으면 숫자를 만들지 않는다.
import type { ForecastHourOut, HomeResponse, Mode } from '../contracts';

// tempC는 내부 계산용이다. 추정 실내 온도는 화면에 숫자로 보여 주지 않고, thermal.ts가 수준(낮음·보통·높음)으로 바꿔 보여 준다.
// level: 예측 모델이 수준을 직접 줄 때 쓰는 자리(검증된 시뮬레이션 결과 연결 시).
export type IndoorPoint = { validAt: string; tempC: number; level?: 'low' | 'mid' | 'high' };
export type IndoorPrediction =
  | { kind: 'unavailable' }                                  // 예측 모델 미연결: 숫자 없음
  | { kind: 'sample'; points: IndoorPoint[] }                // 데모 전용 예시. '예시 데이터' 표시 필수
  | { kind: 'model'; points: IndoorPoint[]; modelVersion: string }; // 실제 예측(추후)

export type IndoorPredictor = (input: { home: HomeResponse; hours: ForecastHourOut[]; mode: Mode }) => IndoorPrediction;

/** 기본값: 예측 모델이 아직 없다. live에서는 항상 이것을 쓴다. */
export const noPrediction: IndoorPredictor = () => ({ kind: 'unavailable' });

/** 데모 전용 예시. 바깥 예보 기온에 고정 값을 더한 것일 뿐, 건물 특성을 반영한 예측이 아니다. */
export const demoSample: IndoorPredictor = ({ hours, mode }) => {
  if (mode !== 'demo') return { kind: 'unavailable' };
  const points = hours.filter(h => typeof h.temp_c === 'number').map(h => ({ validAt: h.valid_at, tempC: Math.round(((h.temp_c as number) + 1.5) * 10) / 10 }));
  return points.length ? { kind: 'sample', points } : { kind: 'unavailable' };
};

// TODO(EnergyPlus): 서버가 /api/v1/indoor-forecast 같은 경로로 모델 결과를 주면
//   여기에서 { kind: 'model', ... }을 돌려주는 predictor를 만들어 `activePredictor`만 바꾼다.
export const activePredictor: IndoorPredictor = (input) => (input.mode === 'demo' ? demoSample(input) : noPrediction(input));

/** 예보에서 쓸 수 있는 시간만. 서버 forecast.quality가 valid가 아니면 비운다(결측을 값으로 채우지 않는다). */
export function usableHours(home: HomeResponse): ForecastHourOut[] {
  const f = home.outdoor.forecast;
  if (!f || f.quality !== 'valid') return [];
  return (f.hours ?? []).filter(h => typeof h.temp_c === 'number');
}

/** 가장 더운 시간대(예보 기온 최댓값, 동률이면 가장 이른 시각). 기준 숫자 없이 상대 비교만 한다. */
export function hottestHour(hours: ForecastHourOut[]): ForecastHourOut | null {
  let best: ForecastHourOut | null = null;
  for (const h of hours) if (best === null || (h.temp_c as number) > (best.temp_c as number)) best = h;
  return best;
}
