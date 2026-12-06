import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import { clearAllDrafts } from './onjip/draft';
import { resetTour } from './onjip/tour/tourStore';
import { CONSENT_VERSION, clearLocal, writeLocal } from './onjip/store';
// 기본값: 동의·알림 선택을 마친 기기. 시작 흐름을 시험하는 테스트는 clearLocal()로 비운다.
beforeEach(() => { window.scrollTo = vi.fn() as typeof window.scrollTo; window.scrollBy = vi.fn() as typeof window.scrollBy; resetTour(); clearLocal(); clearAllDrafts(); writeLocal({ consentVersion: CONSENT_VERSION, consentAt: '2026-11-17T00:00:00Z', notify: 'no', notifyAt: '2026-11-17T00:00:00Z', tour: 'done', useMode: 'saving', savingGoalWon: 50000, goalMonth: new Date().toISOString().slice(0, 7), lastMonthBillWon: null }); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
