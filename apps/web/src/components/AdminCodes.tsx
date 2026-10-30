// [디자인 외] 담당자 참여 코드 발급·다시 발급. 코드는 발급 응답에서 한 번만 보이고 목록에는 나오지 않는다.
import { useEffect, useState } from 'react';
import { api, messageOf } from '../api';
import type { AdminCodeIn, AdminCodeIssued, AdminCodeList, AdminCodeRow } from '../contracts';
import { ko } from '../copy/ko';
import { dateTime } from '../format';
import { Button } from './basics';

const t = ko.admin.codes;
const rowKey = (r: AdminCodeRow) => r.household ?? r.code_id ?? '';

export function AdminCodes() {
  const [list, setList] = useState<AdminCodeList>();
  const [issued, setIssued] = useState<AdminCodeIssued>();
  const [confirming, setConfirming] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function load() {
    try { setList(await api<AdminCodeList>('/api/v1/admin/codes')); setError(''); }
    catch (e) { setError(messageOf(e)); }
  }
  useEffect(() => { void load(); }, []); // 처음 한 번
  async function issue(body: AdminCodeIn) {
    setBusy(true); setError(''); setConfirming(undefined);
    try { setIssued(await api<AdminCodeIssued>('/api/v1/admin/codes', 'POST', body)); await load(); }
    catch (e) { setError(messageOf(e)); }
    finally { setBusy(false); }
  }
  const target = (r: AdminCodeRow): AdminCodeIn => r.household ? { household: r.household } : { replaces: r.code_id };
  return <section className="panel admin-codes" aria-labelledby="admin-codes-title">
    <div className="panel__head">
      <h2 id="admin-codes-title" className="type-heading">{t.title}</h2>
      <Button variant="secondary" disabled={busy} onClick={() => void issue({})}>{t.issueNew}</Button>
    </div>
    <p className="admin-codes__lead type-caption text-sub">{t.lead}</p>
    {issued && <div className="admin-codes__issued" role="status">
      <p className="type-label">{t.issuedTitle}</p>
      <p className="admin-codes__code">{issued.code}</p>
      <p className="type-caption">{t.issuedFor(issued.household)}</p>
      {!!issued.sessions_ended && <p className="type-caption">{t.signedOut(issued.sessions_ended)}</p>}
      <p className="type-caption text-sub">{t.issuedNote}</p>
      <Button variant="secondary" onClick={() => setIssued(undefined)}>{t.close}</Button>
    </div>}
    {error && <p role="alert" className="status-error admin-codes__lead">{error}</p>}
    {list && (list.items.length === 0
      ? <p className="admin-table__empty">{t.empty}</p>
      : <ul className="admin-codes__list">
        {list.items.map(r => {
          const key = rowKey(r);
          const times = [r.issued_at && t.issuedAt(dateTime(r.issued_at) ?? ''), r.last_used_at && t.lastUsed(dateTime(r.last_used_at) ?? '')].filter(Boolean).join(' · ');
          return <li key={key} className="admin-codes__row">
            <div className="admin-codes__who">
              <p className="type-body-medium">{r.household ? [r.household, r.dong_label ?? '–'].join(' · ') : t.unusedLabel}</p>
              <p className="type-caption text-sub">{[t.status[r.status], times].filter(Boolean).join(' · ')}</p>
            </div>
            {confirming === key
              ? <div className="admin-codes__confirm">
                <p className="type-caption">{t.confirmText}</p>
                <Button variant="secondary" onClick={() => setConfirming(undefined)}>{t.cancel}</Button>
                <Button disabled={busy} onClick={() => void issue(target(r))}>{t.reissue}</Button>
              </div>
              : r.status === 'none'
                ? <Button variant="secondary" disabled={busy} onClick={() => void issue(target(r))}>{t.issueFor}</Button>
                : <Button variant="secondary" disabled={busy} onClick={() => setConfirming(key)}>{t.reissue}</Button>}
          </li>;
        })}
      </ul>)}
  </section>;
}
