// '추천 이유 보기' 바텀시트. 핵심만 보여 준다: 바깥 기온 ↔ 우리 집 온도 비교 → 한 줄 결론 → 지금 할 행동.
// 우리 집 온도는 직접 입력한 값만 쓰고(없으면 서버의 열환경 수준을 '추정'으로만 표시), 없는 값으로 줄을 만들지 않는다.
import { Button } from '../components/basics';
import { Sheet, SheetActions } from '../components/DifficultySheet';
import type { HomeResponse } from '../contracts';
import { clockShort } from '../format';
import { headline } from '../home-model';
import { oj } from './copy';
import { reasonOf } from './reason';
import type { SeqItem } from './sequence';
import { thermalView } from './thermal';
import { activePredictor, usableHours } from './predict';

// 받침이 있으면 '을', 없으면 '를'
const obj = (w: string) => { const c = w.charCodeAt(w.length - 1); return c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 !== 0 ? '을' : '를'; };
const deg = (v: number) => `${Math.round(v)}℃`;

export function WhySheet({ home, tag, out, indoor, seq, onClose }: { home: HomeResponse; tag: string | null; out: number | null; indoor: number | null; seq: SeqItem[]; onClose: () => void }) {
  const { title } = headline(home), reason = reasonOf(home);
  const level = thermalView(home, activePredictor({ home, hours: usableHours(home), mode: home.mode })).current;
  const levelText = level ? oj.dash.thermal.levels[level] ?? '' : '';
  const enteredAt = indoor !== null ? clockShort(home.indoor?.entered_at) : null;
  // 결론 한 줄: 둘 다 숫자가 있을 때만 차이를 말한다. 없으면 서버가 준 이유 문장.
  const diff = out !== null && indoor !== null ? Math.round(indoor) - Math.round(out) : null;
  const verdict = diff !== null && diff !== 0 ? `바깥이 ${Math.abs(diff)}℃ 더 ${diff > 0 ? '시원해요' : '더워요'}.` : reason ? `${reason}.` : null;
  const lead = indoor !== null ? '현재 입력된 우리 집 온도와 바깥 기온을 비교했어요.' : '오늘의 날씨와 우리 집 정보를 함께 고려했어요.';
  const good = diff !== null && diff > 0;
  return <Sheet title={tag ? `왜 지금 ${tag}${obj(tag)} 추천하나요?` : '왜 이 안내가 나왔나요?'} lead={lead} onClose={onClose}>
    <div className="why">
      <div className="why__cmp">
        {out !== null && <div><span>바깥 기온</span><b className={good ? 'why__n why__n--good' : 'why__n'}>{deg(out)}</b></div>}
        {indoor !== null ? <div><span>내가 입력한 우리 집 온도</span><b className="why__n">{deg(indoor)}</b></div>
          : levelText ? <div><span>우리 집 열환경</span><b className="why__n">{levelText}<small>추정</small></b></div> : null}
      </div>
      <div className="why__sum">
        {verdict && <p className="why__v">{verdict}</p>}
        {seq.length <= 1 && <p className="why__a">{title}</p>}
      </div>
      {seq.length > 1 && <div className="why__tl"><h3>오늘 우리 집에 필요한 행동</h3><ol>{seq.map((q, i) => <li key={q.key}><span className="why__no">{i + 1}</span><div><div className="why__row"><em className={`why__tag why__tag--${q.key}`}>{q.label}</em><small>{q.when}</small></div><b>{q.title}</b>{q.body && <p>{q.body}</p>}</div></li>)}</ol>{seq.some(q => q.key === 'ventilate') && <p className="why__tlnote">시간은 기상청 예보를 바탕으로 한 어림이에요.</p>}</div>}
      {enteredAt && <p className="why__meta">우리 집 온도 입력: {enteredAt}</p>}
      <SheetActions><Button variant="secondary" className="sheet__close" onClick={onClose}>닫기</Button></SheetActions>
    </div>
  </Sheet>;
}
