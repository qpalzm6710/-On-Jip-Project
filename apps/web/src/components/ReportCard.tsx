// 체감형 '안심·절약 기록' 리포트 (D-026). 확정본 0.7절의 세 가지 체감 지표.
// 모든 값은 거주자의 자기보고에 기반한 예상값이다. 요금 환산 근거가 확정되기 전에는
// 금액 대신 '요금 환산 기준 확인 중'을 보여 준다(더위 강도 등급의 '기준 확인 중'과 같은 방식).
import type { ReportOut } from '../contracts';
import { ko } from '../copy/ko';

export function durationText(minutes: number) {
  const safe = Math.max(0, Math.round(minutes));
  return ko.history.report.hours(Math.floor(safe / 60), safe % 60);
}

export function ReportCard({ report, onEditTariff }: { report: ReportOut; onEditTariff?: () => void }) {
  const r = ko.history.report;
  // [D-030] 금액의 근거를 밝힌다. 서버가 근거를 알려 주지 않으면(이전 응답) 가정값으로 본다.
  const basisNote = report.tariff_basis === 'household' ? r.basisHousehold : report.tariff_basis === 'partial' ? r.basisPartial : r.assumption;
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
            {report.saved_won != null ? r.savedWon(report.saved_won) : r.savedWonPending}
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
      {report.saved_won != null && <p className="type-caption text-sub">{basisNote}</p>}
      {report.saved_won != null && report.tariff_basis !== 'household' && onEditTariff &&
        <button type="button" className="btn btn--secondary" onClick={onEditTariff}>{r.editTariff}</button>}
    </>}
  </section>;
}
