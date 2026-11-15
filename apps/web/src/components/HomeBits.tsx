// 03 홈·04 상세가 함께 쓰는 조각: 저장 상태, 서버 공지 원문, 연결 상태, 유효 시간 지남.
import type { HomeResponse } from '../contracts';
import { ko } from '../copy/ko';
import type { HomeShared } from '../pages/HomePage';
import type { KindStatus } from '../useResponses';
import { Button, DataStatus } from './basics';

export function SaveStatus({ status, savedText, onRetry }: { status: KindStatus; savedText: string | null; onRetry: () => void }) {
  // 같은 live 영역을 유지하고, 보일 내용이 없으면 sr-only로 두어 간격을 만들지 않는다.
  const visible = status.busy || !!savedText || !!status.error;
  return <div className={visible ? 'save-status type-caption' : 'sr-only'} aria-live="polite">
    {status.busy && <span className="text-sub">{ko.common.saving}</span>}
    {!status.busy && savedText && <span className="text-sub">{savedText}</span>}
    {!status.busy && status.error && <span role="alert" className="status-error">{ko.common.saveFailed}</span>}
    {!status.busy && status.error && <Button variant="secondary" onClick={onRetry}>{ko.common.retry}</Button>}
  </div>;
}

/** 서버 공지 원문. live에서는 특보 미연결·시범 운영 문구가 빠져도 보완한다(AGENTS 7항). */
export function ServerNotices({ home }: { home: HomeResponse }) {
  const msgs = home.notices.map(n => n.message);
  const alerts = '기상청 폭염·한파 특보는 아직 연결되지 않았어요';
  if (home.mode === 'live' && !msgs.some(m => m.includes(alerts))) msgs.push(alerts);
  if (!msgs.some(m => m.includes('4단계 기준'))) msgs.push('하절기 폭염 대응 4단계 기준');
  return <div className="notices">
    <h2 className="sr-only">{ko.home.noticesTitle}</h2>
    {msgs.map((m, i) => <p key={i} className="type-caption text-sub">{m}</p>)}
    <p className="type-caption text-sub">{ko.home.ruleVersion(home.rule_version)}</p>
  </div>;
}

/** [4단계] 냉방 가동이 어려운 가구에 보여 주는 인근 무더위쉼터 (D-024·D-025). */
export function ShelterList({ home }: { home: HomeResponse }) {
  const shelters = home.shelters ?? [];
  // 쉼터 안내가 필요한 상황인데 목록이 비면 '준비 중'을 밝힌다. 조용히 숨기지 않는다.
  if (shelters.length === 0) {
    if (home.recommendation.action_code !== 'GO_SHELTER') return null;
    return <section className="shelters" aria-labelledby="shelters-title">
      <h2 id="shelters-title" className="type-heading">{ko.shelters.title}</h2>
      <p className="type-body text-body">{ko.shelters.pending}</p>
    </section>;
  }
  return <section className="shelters" aria-labelledby="shelters-title">
    <h2 id="shelters-title" className="type-heading">{ko.shelters.title}</h2>
    <p className="type-body text-body">{ko.shelters.lead}</p>
    <ul className="shelters__list">
      {shelters.map((s, i) => <li key={`${s.name}-${i}`} className="shelters__item">
        <p className="type-body-medium text-body">
          {s.name}
          {s.distance_km != null && <span className="text-sub"> · {ko.shelters.distance(s.distance_km)}</span>}
        </p>
        {(s.road_address ?? s.lotno_address) && <p className="type-caption text-sub">{s.road_address ?? s.lotno_address}</p>}
        <p className="type-caption text-sub">{[
          s.aircon_count != null && ko.shelters.aircon(s.aircon_count),
          s.night_open === true && ko.shelters.night,
          s.holiday_open === true && ko.shelters.holiday,
        ].filter(Boolean).join(' · ')}</p>
        {s.manager_tel && <a className="text-link type-body" href={`tel:${s.manager_tel}`} aria-label={ko.shelters.callLabel(s.name)}>{s.manager_tel}</a>}
      </li>)}
    </ul>
  </section>;
}

/** [D-037] 4단계 안전 안내 중에만 서버가 붙이는 제도 안내(경기 기후보험 청구). */
export function SafetyBenefit({ home }: { home: HomeResponse }) {
  const b = home.safety_benefit;
  if (!b) return null;
  const link = b.links[0];
  return <section className="safety-benefit" aria-labelledby="safety-benefit-title">
    <h2 id="safety-benefit-title" className="type-caption text-sub">{ko.safetyBenefit.label}</h2>
    <p className="type-body-medium text-body">{b.safety_notice ?? b.summary}</p>
    <p className="type-caption text-sub">{ko.safetyBenefit.contact(b.contact)}</p>
    {link && <a className="text-link type-body" href={link.url} target="_blank" rel="noopener noreferrer">{link.label}</a>}
  </section>;
}

/** 오프라인·새로 고침 실패 알림 (03·04 공통) */
export function ConnectionStatus({ v }: { v: HomeShared }) {
  if (!v.online) return <DataStatus kind="offline" title={ko.common.offlineTitle} text={ko.common.offlineText}/>;
  if (v.refreshError) return <DataStatus kind="stale" title={ko.common.serverError} text={v.refreshError}><Button variant="secondary" disabled={v.refreshing} onClick={() => void v.refresh()}>{ko.common.retry}</Button></DataStatus>;
  return null;
}

/** 유효 시간이 지났으면 알리고 새 안내를 불러온다 */
export function ExpiredStatus({ v }: { v: HomeShared }) {
  if (!v.expired) return null;
  return <div className="stack">
    <p className="type-caption text-sub" role="status">{ko.home.expired}</p>
    <Button variant="secondary" disabled={v.refreshing || !v.online} onClick={() => void v.refresh()}>{ko.home.reload}</Button>
  </div>;
}

