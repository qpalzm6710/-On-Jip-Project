// 켜고 끄는 토글. 줄 하나(제목 + 설명 + 스위치)로 쓴다. role="switch"와 aria-checked를 쓰고, 키보드(스페이스·엔터)로도 바꿀 수 있다.
// 저장이 필요한 값은 부모가 저장에 성공한 뒤에만 checked를 바꿔서 내려 준다(저장되지 않았는데 켜진 것처럼 보이지 않게).
import { useId, type ReactNode } from 'react';

export function Switch({ checked, onChange, disabled, label, describedBy }: { checked: boolean; onChange: (next: boolean) => void; disabled?: boolean; label: string; describedBy?: string }) {
  return <button type="button" role="switch" aria-checked={checked} aria-label={label} aria-describedby={describedBy} disabled={disabled} className="sw" onClick={() => onChange(!checked)}><span className="sw__thumb" aria-hidden="true"/></button>;
}

export function SwitchRow({ label, text, checked, onChange, disabled, children }: { label: string; text?: string; checked: boolean; onChange: (next: boolean) => void; disabled?: boolean; children?: ReactNode }) {
  const id = useId();
  return <div className="sw-row">
    <span className="sw-row__text"><span id={`${id}-l`} className="type-body-medium">{label}</span>{text && <span id={`${id}-t`} className="type-caption text-sub">{text}</span>}{children}</span>
    <Switch checked={checked} onChange={onChange} disabled={disabled} label={label} describedBy={text ? `${id}-t` : undefined}/>
  </div>;
}
