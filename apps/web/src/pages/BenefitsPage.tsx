// /benefits: [D-037] 제도 안내. 시온은 포인트·쿠폰을 주지 않고, 경기도민이 이미 받을 수 있는 제도로 연결한다.
// 대상 여부는 판단하지 않는다(소득·수급 여부를 묻지 않는다). 항목·문구는 서버 설정에서 온다.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, messageOf } from '../api';
import { BottomNav } from '../components/BottomNav';
import { Button, DataStatus, ModePill } from '../components/basics';
import type { BenefitsOut, MetaOut } from '../contracts';
import { ko } from '../copy/ko';

export function BenefitsPage({ meta, onError }: { meta: MetaOut; onError: (e: unknown) => void }) {
  const [data, setData] = useState<BenefitsOut>();
  const [error, setError] = useState('');
  async function load() {
    setError('');
    try { setData(await api<BenefitsOut>('/api/v1/benefits')); }
    catch (e) { onError(e); setError(messageOf(e)); }
  }
  useEffect(() => { void load(); }, []); // 처음 한 번
  const t = ko.benefits;
  return <div className="v3-page has-nav">
    <ModePill mode={meta.mode}/>
    <main id="main" tabIndex={-1} className="page-main">
      <div className="page-title">
        <p className="type-caption text-sub">{t.pageLead}</p>
        <h1 className="type-title">{t.title}</h1>
      </div>
      {!data && !error && <p role="status" className="type-body text-sub">{ko.common.loading}</p>}
      {error && <DataStatus title={ko.common.serverError} text={error}><Button variant="secondary" onClick={() => void load()}>{ko.common.retry}</Button></DataStatus>}
      {data && <>
        <p className="type-body text-body">{data.lead}</p>
        <p className="type-caption text-sub">{t.notOurs}</p>
        {data.hidden_for_unanswered && <p className="type-caption text-sub benefits__hint">
          {t.hiddenHint} <Link className="text-link" to="/setup?edit=1&k=electricity">{t.hiddenAction}</Link>
        </p>}
        <ul className="benefits__list">
          {data.items.map(item => <li key={item.code} className="benefits__item">
            <h2 className="type-heading">{item.title}</h2>
            <p className="type-body text-body">{item.summary}</p>
            {item.details.length > 0 && <ul className="benefits__details">
              {item.details.map((d, i) => <li key={i} className="type-body text-body">{d}</li>)}
            </ul>}
            <p className="type-body-medium text-body">{t.contact(item.contact)}</p>
            {item.links.map(link => <a key={link.url} className="text-link type-body" href={link.url} target="_blank" rel="noopener noreferrer">{link.label}</a>)}
            <p className="type-caption text-sub">{t.until(item.show_until)}</p>
          </li>)}
        </ul>
        <p className="type-caption text-sub">{t.checked(data.checked_at)}</p>
      </>}
    </main>
    <BottomNav current="benefits"/>
  </div>;
}
