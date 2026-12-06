// v3 공통 조각: Button, IconButton, ModePill, ChoiceList(02·06 줄), EvidenceRow·EvidenceGroup, DataStatus, StatItem, ListRow, Badge.
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { Mode } from '../contracts';
import { ko } from '../copy/ko';
import { demoClockLabel } from '../format';
import { Icon, type IconName } from './Icon';

export { Icon } from './Icon';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'light' | 'text' };
export function Button({ variant = 'primary', className, type = 'button', ...rest }: ButtonProps) {
  return <button type={type} className={`btn btn--${variant}${className ? ` ${className}` : ''}`} {...rest}/>;
}

/** 44px 동그라미 아이콘 버튼. 이름(aria-label)은 필수. tone: muted(흰 바탕 위) / glass(그림 위) / dark(알약 안 연필, 40px) */
export function IconButton({ icon, label, tone = 'muted', className, type = 'button', ...rest }: Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label'> & { icon: IconName; label: string; tone?: 'muted' | 'glass' | 'dark' }) {
  return <button type={type} aria-label={label} className={`icon-btn icon-btn--${tone}${className ? ` ${className}` : ''}`} {...rest}>
    <Icon name={icon} size={tone === 'dark' ? 18 : 22}/>
  </button>;
}
export function IconLink({ to, icon, label, tone = 'muted' }: { to: string; icon: IconName; label: string; tone?: 'muted' | 'glass' }) {
  return <Link to={to} aria-label={label} className={`icon-btn icon-btn--${tone}`}><Icon name={icon} size={22}/></Link>;
}

/** 화면 맨 위 모드 공지 알약. 문구는 서버 응답 mode로만 정한다. 닫기 없음.
 *  tone: light(흰 바탕, muted + 점) / glass(그림 카드 위) / start(시작 화면 그라데이션 위) */
export function ModePill({ mode, scenario, tone = 'light' }: { mode: Mode; scenario?: string | null; tone?: 'light' | 'glass' | 'start' }) {
  const copy = ko.notice[mode];
  const at = mode === 'demo' ? demoClockLabel() : null;
  const label = mode === 'demo' && scenario ? ko.notice.scenario(scenario) : copy.label;
  return <aside className={`mode-pill mode-pill--${tone}`} aria-label={copy.label}>
    {tone === 'light' && <span className="mode-pill__dot" aria-hidden="true"/>}
    {at
      ? <p className="type-caption"><span>{label} · 수원시 파장동</span>, <span>{copy.text}</span><br/><span className="pill-clock">{ko.notice.demoClock(at)}</span></p>
      : <p className="type-caption"><span>{label}</span> · <span>{copy.text}</span></p>}
  </aside>;
}

export function EvidenceRow({ label, value, muted, flag }: { label: string; value: string; muted?: boolean; flag?: string }) {
  return <div className="evidence-row">
    <dt>{label}</dt>
    <dd className={muted ? 'evidence-row__value--muted' : undefined}>{value}{flag && <span className="evidence-row__flag type-caption">{flag}</span>}</dd>
  </div>;
}

/** 근거 묶음 + 출처·관측 시각 한 줄 */
export function EvidenceGroup({ children, source }: { children: ReactNode; source: string }) {
  return <div className="evidence-group">
    <dl>{children}</dl>
    {source && <p className="type-caption text-sub">{source}</p>}
  </div>;
}

export function DataStatus({ title, text, kind = 'missing', children }: { title: string; text?: string; kind?: 'missing' | 'stale' | 'offline'; children?: ReactNode }) {
  return <div className={`data-status data-status--${kind}`} role={kind === 'offline' ? 'status' : undefined}>
    <p className="type-body-medium">{title}</p>
    {text && <p className="type-caption text-body">{text}</p>}
    {children && <div className="data-status__actions">{children}</div>}
  </div>;
}

export type Choice<T extends string> = { value: T; title: string; hint?: string; icon?: IconName };
/** 라디오 줄 목록. look=muted: 02 동네·설정 단계(고른 줄 검정 + 체크), look=outline: 06 시트(빈 동그라미, 고른 줄 검정 + 체크) */
export function ChoiceList<T extends string>({ name, legend, choices, value, onChange, disabled, look = 'muted' }: { name: string; legend: string; choices: Choice<T>[]; value: T | null; onChange: (v: T) => void; disabled?: boolean; look?: 'muted' | 'outline' }) {
  return <fieldset className={`choice-list choice-list--${look}`} disabled={disabled}>
    <legend className="sr-only">{legend}</legend>
    {choices.map(c => {
      const on = value === c.value;
      return <label key={c.value} className={`choice${on ? ' is-on' : ''}`}>
        <input type="radio" name={name} value={c.value} checked={on} onChange={() => onChange(c.value)}/>
        {c.icon && <Icon name={c.icon} size={22} className="choice__icon"/>}
        <span className="choice__text">
          <span className="type-body-medium">{c.title}</span>
          {c.hint && <span className="choice__hint type-caption">{c.hint}</span>}
        </span>
        {on ? <Icon name="check" size={look === 'outline' ? 20 : 22} className="choice__mark"/> : look === 'outline' && <span className="choice__circle" aria-hidden="true"/>}
      </label>;
    })}
  </fieldset>;
}

/** 04 아이콘 숫자 줄 한 칸 */
export function StatItem({ icon, children }: { icon: IconName; children: ReactNode }) {
  return <li className="stat-item"><span className="stat-item__icon"><Icon name={icon} size={20}/></span><span className="type-body-medium">{children}</span></li>;
}

/** 설정 목록 한 줄. to가 있으면 링크, 없으면 버튼 */
export function ListRow({ label, value, to, onClick, ...rest }: { label: string; value?: string; to?: string; onClick?: () => void } & Pick<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-haspopup' | 'disabled'>) {
  const body = <>
    <span className="list-row__text"><span className="type-body-medium">{label}</span>{value && <span className="type-caption text-sub">{value}</span>}</span>
    <Icon name="chevronRight" size={20} className="list-row__chevron"/>
  </>;
  return to ? <Link className="list-row" to={to}>{body}</Link> : <button type="button" className="list-row" onClick={onClick} {...rest}>{body}</button>;
}

export function Badge({ kind, children }: { kind: 'done' | 'difficult' | 'later'; children: ReactNode }) {
  return <span className={`badge badge--${kind} type-caption`}>{children}</span>;
}
