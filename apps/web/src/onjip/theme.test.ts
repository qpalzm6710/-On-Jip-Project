import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getMode, setMode } from './theme';

const system = (dark: boolean) => vi.stubGlobal('matchMedia', (q: string) => ({ matches: dark && q.includes('dark'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined }));
beforeEach(() => { window.localStorage.clear(); document.documentElement.removeAttribute('data-mode'); });

describe('화면 모드(라이트·다크)', () => {
  it('직접 고르지 않았으면 기기 설정을 따르고, 시간대로 바뀌지 않는다', () => {
    system(true); expect(getMode()).toBe('dark');
    system(false); expect(getMode()).toBe('light');
    vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 6, 15, 23, 30));
    expect(getMode()).toBe('light'); // 밤 11시여도 기기 설정이 라이트면 라이트
    vi.useRealTimers();
  });
  it('고른 모드는 저장되고 화면(html)에 반영되며, 기기 설정보다 우선한다', () => {
    system(false);
    setMode('dark');
    expect(document.documentElement.dataset.mode).toBe('dark');
    expect(window.localStorage.getItem('onjip.mode.v1')).toBe('dark');
    system(true); setMode('light');
    expect(getMode()).toBe('light');
    expect(document.documentElement.dataset.mode).toBe('light');
  });
});
