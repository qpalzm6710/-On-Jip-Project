// 관심 정보 고르기: 큰 가로 행 5개, 선택하면 짙은 녹색 + 체크. 모두 선택 사항이다.
import { Icon } from '../components/basics';
import { INFO, type InfoKey } from './info';

export function InterestsPicker({ value, onChange }: { value: InfoKey[]; onChange: (v: InfoKey[]) => void }) {
  return <fieldset className="picks">
    <legend className="sr-only">궁금한 정보</legend>
    {INFO.map(i => {
      const on = value.includes(i.key);
      return <label key={i.key} className={`pick${on ? ' is-on' : ''}`}>
        <input type="checkbox" checked={on} onChange={() => onChange(on ? value.filter(k => k !== i.key) : [...value, i.key])}/>
        <span className="pick__icon"><Icon name={i.icon} size={22}/></span>
        <span className="pick__text"><b>{i.title}</b><span>{i.desc}</span></span>
        <span className="pick__check" aria-hidden="true">{on && <Icon name="check" size={16}/>}</span>
      </label>;
    })}
  </fieldset>;
}
