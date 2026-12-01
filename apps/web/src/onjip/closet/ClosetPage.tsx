// /closet: 숨숨이 꾸미기. 출석으로 받은 소품은 직접 끼우지 않는다. 날씨·상황(평상시·환기·폭염·비)이 되면 가진 소품이 저절로 나타나 그 상황에 맞게 움직인다.
// 이 화면에서는 상황을 골라 숨숨이가 어떻게 보이는지 미리 보고, 소품마다 '이 상황에서 쓸지'만 정한다(기본값은 소품마다 정해져 있다). 방·가구는 꾸미지 않는다.
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { BottomNav } from '../../components/BottomNav';
import { IconButton, ModePill } from '../../components/basics';
import type { MetaOut } from '../../contracts';
import { ko } from '../../copy/ko';
import { ITEMS, SITUATIONS, condText, itemKey, type Item, type Situation } from './items';
import { Miniature } from './Miniature';
import { SumsumStage } from './SumsumStage';
import { isOwned, propsFor, resetUse, setUse, usedIn } from './store';
import { useCloset } from './useCloset';

const LABEL = Object.fromEntries(SITUATIONS.map(s => [s.id, s.label])) as Record<Situation, string>;

export function ClosetPage({ meta }: { meta: MetaOut }) {
  const navigate = useNavigate();
  const s = useCloset();
  const [sit, setSit] = useState<Situation>('normal');
  const [msg, setMsg] = useState('');
  const cur = SITUATIONS.find(x => x.id === sit)!;
  const got = ITEMS.filter(i => isOwned(s, i)).length;
  const set = propsFor(s, sit);
  const shown = ITEMS.filter(i => set[i.slot] === i.id);
  const changed = Object.keys(s.use).length > 0;
  const toggle = (it: Item, on: boolean) => { setUse(it, sit, !on); setMsg(`${it.name}을 ${LABEL[sit]}에 ${on ? '쓰지 않아요' : '써요'}`); };
  return <div className="v3-page has-nav warm cl">
    <ModePill mode={meta.mode}/>
    <header className="cl-top">
      <IconButton icon="back" label={ko.common.back} onClick={() => navigate('/home')}/>
      <h1 className="cl-title">숨숨이 꾸미기</h1>
      <span className="cl-count" aria-label={`모은 소품 ${got}개, 전체 ${ITEMS.length}개`}><b>{got}</b> / {ITEMS.length}</span>
    </header>
    <main id="main" tabIndex={-1} className="cl-main">
      <section className="cl-stage" aria-label="숨숨이">
        <div className="cl-doll" key={sit} data-situation={sit}>
          <SumsumStage situation={sit} set={set} label={`${cur.label} 상황의 숨숨이`}/>
        </div>
      </section>
      <div className="cl-poses" role="radiogroup" aria-label="상황">
        {SITUATIONS.map(p => <button key={p.id} type="button" role="radio" aria-checked={p.id === sit} className="cl-chip" onClick={() => setSit(p.id)}>{p.label}</button>)}
      </div>
      <p className="cl-note">{cur.note} {shown.length ? `이때 ${shown.map(i => i.name).join(', ')}이(가) 나와요.` : '이때 나오는 소품은 아직 없어요.'}</p>

      <section className="cl-list" aria-labelledby="cl-h">
        <h2 id="cl-h" className="cl-h">소품 <small>상황이 되면 저절로 나와요</small></h2>
        <ul>
          {ITEMS.map(it => {
            const own = isOwned(s, it), used = usedIn(s, it), on = used.includes(sit), custom = itemKey(it) in s.use;
            return <li key={itemKey(it)} className={`cl-item${own ? '' : ' is-locked'}`}>
              <span className="cl-item__img"><Miniature slot={it.slot} id={it.id}/></span>
              <span className="cl-item__txt">
                <b>{it.name}{it.special && <i>특별 보상</i>}</b>
                <span>{own ? it.show : it.meaning}</span>
                <small>{own ? `나오는 상황: ${used.length ? used.map(x => LABEL[x]).join(' · ') : '없음'}${custom ? '' : ' (기본)'}` : condText(it.cond)}</small>
              </span>
              {own
                ? <button type="button" role="switch" aria-checked={on} className={`cl-switch${on ? ' is-on' : ''}`} aria-label={`${it.name} ${LABEL[sit]}에 쓰기`} onClick={() => toggle(it, on)}><i/><span>{LABEL[sit]}</span></button>
                : <span className="cl-lock">잠김</span>}
            </li>;
          })}
        </ul>
        <button type="button" className="cl-reset" onClick={() => { resetUse(); setMsg('기본 설정으로 되돌렸어요'); }} disabled={!changed}>기본 설정으로 되돌리기</button>
        <p className="cl-small">소품은 직접 끼우지 않아도 돼요. 같은 자리(지붕 위 등)에 두 소품이 겹치면 한 상황에는 하나만 나와요. 연속 출석이 끊겨도 받은 소품은 사라지지 않고, 기록은 이 기기에만 저장돼요.</p>
        <p className="sr-only" role="status">{msg}</p>
        <Link to="/garden" className="cl-link">출석하러 가기</Link>
      </section>
    </main>
    <BottomNav current="home"/>
  </div>;
}
