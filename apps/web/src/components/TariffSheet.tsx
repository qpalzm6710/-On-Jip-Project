// [D-030] 전기요금 계산 기준 입력. 세 칸 모두 선택이다. 비워 두면 null로 보내 '모름'으로 되돌리고,
// 그때는 평균적인 가구 가정값으로 계산한다(모르는 값을 0이나 임의 값으로 채우지 않음).
import { useId, useState, type FormEvent } from 'react';
import { api } from '../api';
import type { HouseholdOut, HouseholdPatch } from '../contracts';

type TariffContract = NonNullable<HouseholdOut['contract_type']>;
import { ko } from '../copy/ko';
import { Button, ChoiceList, type Choice } from './basics';
import { Sheet, SheetActions } from './DifficultySheet';

type ContractChoice = TariffContract | 'unknown';
const contractChoices: Choice<ContractChoice>[] = (Object.entries(ko.tariff.contract) as [ContractChoice, string][])
  .map(([value, title]) => ({ value, title, hint: ko.tariff.contractHint[value] }));

const numberOrNull = (text: string) => text.trim() ? Number(text) : null;

export function TariffSheet({ household, disabled, onSaved, onError, onClose }: { household: HouseholdOut; disabled?: boolean; onSaved: (h: HouseholdOut) => void; onError: (e: unknown) => void; onClose: () => void }) {
  const t = ko.tariff;
  const [usage, setUsage] = useState(household.monthly_usage_kwh == null ? '' : String(household.monthly_usage_kwh));
  const [power, setPower] = useState(household.cooling_power_w == null ? '' : String(household.cooling_power_w));
  const [contract, setContract] = useState<ContractChoice>(household.contract_type ?? 'unknown');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const usageId = useId(), usageHintId = useId(), powerId = useId(), powerHintId = useId();
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setError(false);
    const body: HouseholdPatch = { monthly_usage_kwh: numberOrNull(usage), cooling_power_w: numberOrNull(power), contract_type: contract === 'unknown' ? null : contract };
    try { onSaved(await api<HouseholdOut>('/api/v1/households/current', 'PATCH', body)); onClose(); }
    catch (err) { onError(err); setError(true); setBusy(false); }
  }
  return <Sheet title={t.sheetTitle} lead={t.sheetLead} onClose={onClose}>
    <form className="stack" onSubmit={e => void submit(e)}>
      <label htmlFor={usageId} className="type-body-medium">{t.usageLabel}</label>
      <div className="field"><input id={usageId} type="number" inputMode="decimal" min={1} max={3000} step={1} value={usage} onChange={e => setUsage(e.target.value)} disabled={busy} aria-describedby={usageHintId}/></div>
      <p id={usageHintId} className="type-caption text-sub">{t.usageHint}</p>
      <label htmlFor={powerId} className="type-body-medium">{t.powerLabel}</label>
      <div className="field"><input id={powerId} type="number" inputMode="decimal" min={1} max={10000} step={1} value={power} onChange={e => setPower(e.target.value)} disabled={busy} aria-describedby={powerHintId}/></div>
      <p id={powerHintId} className="type-caption text-sub">{t.powerHint}</p>
      <p className="type-body-medium">{t.contractLabel}</p>
      <ChoiceList name="contract_type" legend={t.contractLabel} choices={contractChoices} value={contract} onChange={setContract} disabled={busy}/>
      {error && <p role="alert" className="status-error">{ko.common.saveFailed}</p>}
      <SheetActions>
        <Button variant="secondary" className="sheet__close" onClick={onClose}>{t.cancel}</Button>
        <Button type="submit" disabled={busy || disabled}>{busy ? ko.common.saving : error ? ko.common.retry : t.save}</Button>
      </SheetActions>
    </form>
  </Sheet>;
}

/** '우리 집' 줄에 보이는 요약. 입력한 값만 보여 주고, 하나도 없으면 '입력 안 함'. */
export function tariffSummary(h: HouseholdOut): string {
  const t = ko.tariff;
  const parts = [
    h.monthly_usage_kwh != null && t.usageValue(h.monthly_usage_kwh),
    h.cooling_power_w != null && t.powerValue(h.cooling_power_w),
    h.contract_type != null && t.contract[h.contract_type],
  ].filter((p): p is string => Boolean(p));
  return parts.length ? parts.join(' · ') : t.none;
}
