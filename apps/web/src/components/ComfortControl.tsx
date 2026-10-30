// 체감 칩 3개(04). 고를 때마다 서버에 저장되므로 방향키는 포커스만 옮기고 Space·Enter·클릭으로 고른다.
import type { ComfortFeeling } from '../contracts';
import { ko } from '../copy/ko';
import { ChipGroup } from './Chip';

const order: ComfortFeeling[] = ['hot', 'ok', 'cold'];

export function ComfortControl({ value, onSelect, disabled, labelledBy }: { value: ComfortFeeling | null | undefined; onSelect: (f: ComfortFeeling) => void; disabled?: boolean; labelledBy: string }) {
  return <ChipGroup options={order.map(f => ({ value: f, label: ko.feelings[f] }))} value={value} onSelect={onSelect} labelledBy={labelledBy} selectOnArrow={false} disabled={disabled}/>;
}
