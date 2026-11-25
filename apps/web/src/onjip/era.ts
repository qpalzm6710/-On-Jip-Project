// 준공연도 → 연식 구간(era_code). 서버의 실내 추정 모델(services/api/app/indoor_model.py `era_code`)이 쓰는 구간과 똑같다. 새 구간을 만들지 않는다.
//  A 1990년 이전 · B 1991~2000 · C 2001~2009 · D 2010~2017 · E 2018년 이후   (모델 계수 model.json 에 A~E 다섯 구간이 모두 있다)
// 이 화면의 분류는 안내용이다. 서버는 사용자가 입력한 연도를 받지 않고, 연결한 건물의 사용승인연도로 구간을 정한다(그래서 건물을 연결해야 예측에 쓰인다).
// 같은 구간이라도 리모델링·창호 교체에 따라 실제 단열 성능은 다를 수 있어서, 구간만으로 성능이나 실내 온도를 단정하지 않는다.
export type EraCode = 'A' | 'B' | 'C' | 'D' | 'E';
export const ERAS: { code: EraCode; label: string; to: number }[] = [
  { code: 'A', label: '1990년 이전', to: 1990 },
  { code: 'B', label: '1991~2000년', to: 2000 },
  { code: 'C', label: '2001~2009년', to: 2009 },
  { code: 'D', label: '2010~2017년', to: 2017 },
  { code: 'E', label: '2018년 이후', to: Infinity },
];
export const eraOf = (year: number): EraCode => ERAS.find(e => year <= e.to)!.code;
export const eraLabel = (code: EraCode) => ERAS.find(e => e.code === code)!.label;
