import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { oj } from '../onjip/copy';
import { GuidePage } from './GuidePage';

const mount = () => render(<MemoryRouter initialEntries={['/guide']}><Routes><Route path="/guide" element={<GuidePage/>}/><Route path="/settings" element={<p>설정 화면</p>}/></Routes></MemoryRouter>);

describe('앱 안내서', () => {
  it('한 장씩 넘기고, 첫 장에서는 이전이 막히고, 마지막 장에서 완료하면 설정으로 돌아간다', () => {
    const steps = oj.guide.steps;
    mount();
    expect(screen.getByRole('heading', { name: steps[0]!.title })).toBeTruthy();
    expect((screen.getByRole('button', { name: '이전' }) as HTMLButtonElement).disabled).toBe(true);
    for (let i = 1; i < steps.length; i++) {
      fireEvent.click(screen.getByRole('button', { name: '다음' }));
      expect(screen.getByRole('heading', { name: steps[i]!.title })).toBeTruthy();
    }
    expect(screen.queryByRole('button', { name: '건너뛰기' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '완료' }));
    expect(screen.getByText('설정 화면')).toBeTruthy();
  });
  it('건너뛰기는 설정으로 돌아간다', () => {
    mount();
    fireEvent.click(screen.getByRole('button', { name: '건너뛰기' }));
    expect(screen.getByText('설정 화면')).toBeTruthy();
  });
});
