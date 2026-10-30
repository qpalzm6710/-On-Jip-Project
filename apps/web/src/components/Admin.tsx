// 09 담당자: AdminStatStrip(통계 띠 하나), AdminTable(표 하나, 768px 미만은 줄 목록)
import { ko } from '../copy/ko';

export type Stat = { label: string; value: number; detail: string[]; caution?: boolean };
export function AdminStatStrip({ stats }: { stats: Stat[] }) {
  return <dl className="panel stat-strip">
    {stats.map(s => <div key={s.label} className="stat">
      <dt className="type-label text-sub">{s.label}</dt>
      <dd className={`type-stat${s.caution ? ' text-caution' : ''}`}>{s.value}</dd>
      {s.detail.map(d => <dd key={d} className="type-caption text-sub">{d}</dd>)}
    </div>)}
  </dl>;
}

/** 표 한 줄. 빈 값은 null이며 흐린 '–'로 그린다(이상 신호가 아님). */
export type AdminRow = { household: string; dong: string | null; last: string | null; response: string | null; difficult: boolean; reason: string | null; feeling: string | null; at: string };

/** [QA D2] 필터는 서버에서 거른다(onlyDifficult가 바뀌면 호출 쪽이 다시 불러온다). 받은 행도 한 번 더 거른다. */
export function AdminTable({ rows, onlyDifficult, onFilter, busy }: { rows: AdminRow[]; onlyDifficult: boolean; onFilter: (only: boolean) => void; busy?: boolean }) {
  const shown = onlyDifficult ? rows.filter(r => r.difficult) : rows;
  const cell = (v: string | null, extra = '') => v === null ? <td className="is-empty">{ko.common.unknownDash}</td> : <td className={extra}>{v}</td>;
  const [, , c2, c3, c4, c5, c6] = ko.admin.columns;
  return <section className="panel" aria-labelledby="admin-table-title">
    <div className="panel__head">
      <h2 id="admin-table-title" className="type-heading">{ko.admin.tableTitle}</h2>
      <div className="segmented type-label" role="group" aria-label={ko.admin.tableTitle}>
        <button type="button" aria-pressed={!onlyDifficult} disabled={busy} onClick={() => onFilter(false)}>{ko.admin.filterAll}</button>
        <button type="button" aria-pressed={onlyDifficult} disabled={busy} onClick={() => onFilter(true)}>{ko.admin.filterDifficult}</button>
      </div>
    </div>
    {!shown.length ? <p className="admin-table__empty">{onlyDifficult ? ko.admin.tableEmptyFiltered : ko.admin.tableEmpty}</p> : <>
      <table className="admin-table">
        <thead><tr>{ko.admin.columns.map(c => <th key={c} scope="col">{c}</th>)}</tr></thead>
        <tbody>{shown.map(r => <tr key={r.household + r.at}>
          <th scope="row">{r.household}</th>
          {cell(r.dong)}{cell(r.last)}{cell(r.response, r.difficult ? 'is-difficult' : '')}{cell(r.reason)}{cell(r.feeling)}{cell(r.at)}
        </tr>)}</tbody>
      </table>
      <ul className="admin-list">{shown.map(r => <li key={r.household + r.at}>
        <span className="type-body-strong">{r.household}{r.dong ? `, ${r.dong}` : ''}</span>
        <span className="type-caption text-sub">{c2} {r.last ?? ko.common.unknownDash}, {c3} <span className={r.difficult ? 'text-caution' : undefined}>{r.response ?? ko.common.unknownDash}</span></span>
        {(r.reason || r.feeling) && <span className="type-caption text-sub">{r.reason && `${c4} ${r.reason}`}{r.reason && r.feeling ? ', ' : ''}{r.feeling && `${c5} ${r.feeling}`}</span>}
        <span className="type-caption text-sub">{c6} {r.at}</span>
      </li>)}</ul>
    </>}
  </section>;
}
