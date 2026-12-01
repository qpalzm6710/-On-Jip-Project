import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DRAFT_RESTORED, setDraftOwner } from './draft';
import { oj } from './copy';
import { ModeSetup } from './ModeSetup';

describe('로그인이 풀렸다 돌아와도 작성하던 목표 금액이 남는다', () => {
  it('금액을 적다가 나갔다 오면 불러와서 안내하고, 저장하면 더는 남기지 않는다', () => {
    setDraftOwner('hyunji_01');
    const first = render(<ModeSetup initialMode="saving" submitLabel="저장" onSubmit={vi.fn()}/>);
    expect(screen.queryByText(DRAFT_RESTORED)).toBeNull(); // 처음에는 안내가 없다
    fireEvent.change(screen.getByPlaceholderText(oj.goal.inputPlaceholder), { target: { value: '52000' } });
    first.unmount(); // 세션 만료로 시작 화면에 다녀온 것과 같다

    const onSubmit = vi.fn();
    render(<ModeSetup initialMode="saving" submitLabel="저장" onSubmit={onSubmit}/>);
    expect(screen.getByText(DRAFT_RESTORED)).toBeInTheDocument();
    expect((screen.getByPlaceholderText(oj.goal.inputPlaceholder) as HTMLInputElement).value).toBe('52,000');
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ goal: 52000 }));

    render(<ModeSetup initialMode="saving" submitLabel="저장" onSubmit={vi.fn()}/>);
    expect(screen.getAllByText(DRAFT_RESTORED)).toHaveLength(1); // 저장한 뒤에는 새로 불러오지 않는다
  });
});
