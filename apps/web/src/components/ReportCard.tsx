// 체감형 '안심·절약 기록' 리포트 (D-026). 확정본 0.7절의 세 가지 체감 지표.
// 모든 값은 거주자의 자기보고에 기반한 예상값이다. 금액(원)은 '우리 집 값'(지난달 사용량·에어컨 소비전력)을 입력했을 때만 계산해 보여 준다.
// 평균적인 가구 기준 같은 다른 집 기준으로는 금액을 만들지 않는다. 입력이 없으면 입력을 권한다.
import type { ReportOut } from '../contracts';
import { ko } from '../copy/ko';

/** 우리 집 값으로 계산된 금액만 돌려준다. 입력이 없거나 일부뿐(평균 가구 기준이 섞임)이면 null. */
export function ownHouseWon(report: ReportOut): number | null {
  return report.tariff_basis === 'household' && report.saved_won != null ? report.saved_won : null;
}

export function durationText(minutes: number) {
  const safe = Math.max(0, Math.round(minutes));
  return ko.history.report.hours(Math.floor(safe / 60), safe % 60);
}

export function ReportCard({ report, onEditTariff }: { report: ReportOut; onEditTariff?: () => void }) {
  const r = ko.history.report;
  const ownWon = ownHouseWon(report);
  const nothing = report.ventilation_done_count === 0
    && report.protective_done_count === 0
    && report.comfort_total === 0;
  return <section className="report" aria-labelledby="report-title">
    <h2 id="report-title" className="type-heading">{r.title(report.period_days)}</h2>
    {nothing ? <p className="type-body text-sub">{r.empty}</p> : <>
      <ul className="report__list">
        <li className="report__item">
          <p className="type-caption text-sub">{r.savedTitle}</p>
          <p className="type-title">{durationText(report.saved_cooling_minutes ?? 0)}</p>
          <p className="type-caption text-sub">{r.savedCount(report.ventilation_done_count ?? 0)}</p>
          <p className="type-caption text-sub">
            {ownWon !== null ? r.savedWon(ownWon) : r.savedWonNeedsInput}
          </p>
          {report.saved_kwh != null && report.saved_kwh > 0 &&
            <p className="type-caption text-sub">{r.savedKwh(report.saved_kwh)}</p>}
        </li>
        <li className="report__item">
          <p className="type-caption text-sub">{r.protectedTitle}</p>
          <p className="type-title">{durationText(report.protected_minutes ?? 0)}</p>
          <p className="type-caption text-sub">{r.protectedCount(report.protective_done_count ?? 0)}</p>
        </li>
        <li className="report__item">
          <p className="type-caption text-sub">{r.comfortTitle}</p>
          <p className="type-title">
            {report.comfort_ok_rate != null ? r.comfortRate(Math.round(report.comfort_ok_rate * 100)) : ko.common.unknownDash}
          </p>
          <p className="type-caption text-sub">
            {report.comfort_total === 0 ? r.comfortNone : r.hotToOk(report.hot_to_ok_count ?? 0)}
          </p>
        </li>
      </ul>
      <p className="type-caption text-sub">{r.note}</p>
      {ownWon !== null && <p className="type-caption text-sub">{r.basisHousehold}</p>}
      {ownWon === null && onEditTariff &&
        <button type="button" className="btn btn--secondary" onClick={onEditTariff}>{r.editTariff}</button>}
    </>}
  </section>;
}
