// [D-035] 우리 집 위치(선택). 집 주변의 더위 강도를 따로 보여 주는 데만 쓴다.
// 브라우저가 준 좌표를 서버가 약 100m 단위로 뭉개 저장한다. 화면은 좌표를 보여 주지도, 보관하지도 않는다.
import { useState } from 'react';
import { api, messageOf } from '../api';
import type { HouseholdLocationIn, HouseholdOut } from '../contracts';
import { ko } from '../copy/ko';
import { Button } from './basics';
import { Sheet, SheetActions } from './DifficultySheet';

export class LocationDenied extends Error {}
export class LocationUnsupported extends Error {}
/** 지금 위치를 한 번 읽는다. 시험에서는 바꿔 끼운다. */
export type Locate = () => Promise<HouseholdLocationIn>;
export const browserLocate: Locate = () => new Promise((resolve, reject) => {
  if (!('geolocation' in navigator)) { reject(new LocationUnsupported()); return; }
  navigator.geolocation.getCurrentPosition(
    p => resolve({ lat: p.coords.latitude, lon: p.coords.longitude }),
    e => reject(e.code === e.PERMISSION_DENIED ? new LocationDenied() : new Error('unavailable')),
    { timeout: 15000, maximumAge: 60000 },
  );
});

export function LocationSheet({ household, locate = browserLocate, onSaved, onError, onClose }: { household: HouseholdOut; locate?: Locate; onSaved: (h: HouseholdOut) => void; onError: (e: unknown) => void; onClose: () => void }) {
  const t = ko.location;
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  async function run(work: () => Promise<string>) {
    if (busy) return;
    setBusy(true); setNote(''); setError('');
    try { setNote(await work()); }
    catch (e) {
      // 위치를 읽지 못한 것과 서버가 거절한 것(동네와 맞지 않음 등)을 구분해 알린다.
      if (e instanceof LocationDenied) setError(t.denied);
      else if (e instanceof LocationUnsupported) setError(t.unsupported);
      else if (e instanceof Error && e.message === 'unavailable') setError(t.unavailable);
      else { onError(e); setError(messageOf(e)); }
    }
    setBusy(false);
  }
  const use = () => run(async () => {
    const position = await locate();
    onSaved(await api<HouseholdOut>('/api/v1/households/current/location', 'PUT', position));
    return t.saved;
  });
  const clear = () => run(async () => {
    onSaved(await api<HouseholdOut>('/api/v1/households/current/location', 'DELETE'));
    return t.cleared;
  });
  const hasDong = !!household.dong_code;
  return <Sheet title={t.sheetTitle} lead={t.lead} onClose={onClose}>
    <div className="stack">
      <ul className="type-caption text-sub push-notes">{t.points.map(p => <li key={p}>{p}</li>)}</ul>
      <p className="type-body-medium">{household.location_set ? t.statusSet : t.statusUnset}</p>
      {!hasDong && <p className="type-caption text-sub">{t.needDong}</p>}
      {hasDong && !household.location_set && <p className="type-caption text-sub">{t.hintHome}</p>}
      {note && <p role="status" className="type-caption text-sub">{note}</p>}
      {error && <p role="alert" className="status-error">{error}</p>}
      {household.location_set && <Button variant="secondary" disabled={busy} onClick={() => void clear()}>{t.clear}</Button>}
      <SheetActions>
        <Button variant="secondary" className="sheet__close" onClick={onClose}>{t.close}</Button>
        <Button disabled={busy || !hasDong} onClick={() => void use()}>{busy ? t.working : household.location_set ? t.update : t.use}</Button>
      </SheetActions>
    </div>
  </Sheet>;
}
