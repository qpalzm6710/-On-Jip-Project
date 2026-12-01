import { beforeEach, describe, expect, it } from 'vitest';
import { clearAllDrafts, clearDraft, DRAFT_TTL_MS, readDraft, saveDraft, setDraftOwner } from './draft';

describe('작성 중인 내용 임시 보관', () => {
  beforeEach(() => { window.localStorage.clear(); });

  it('저장한 내용을 같은 기기에서 다시 읽는다', () => {
    saveDraft('mode', { goal: '50000' });
    expect(readDraft('mode')).toEqual({ goal: '50000' });
  });
  it('30분이 지나면 버린다', () => {
    const t0 = 1_000_000;
    saveDraft('mode', { goal: '50000' }, t0);
    expect(readDraft('mode', t0 + DRAFT_TTL_MS)).toEqual({ goal: '50000' });
    expect(readDraft('mode', t0 + DRAFT_TTL_MS + 1)).toBeNull();
    expect(readDraft('mode', t0)).toBeNull(); // 만료되면 지워진다
  });
  it('다른 아이디로 로그인하면 이전 사람의 내용은 지운다', () => {
    setDraftOwner('hyunji_01');
    saveDraft('setup:flow', { i: 3 });
    setDraftOwner('hyunji_01');
    expect(readDraft('setup:flow')).toEqual({ i: 3 }); // 같은 아이디로 다시 들어오면 되살린다
    setDraftOwner('other_02');
    expect(readDraft('setup:flow')).toBeNull();
  });
  it('주인이 없던 내용은 처음 로그인한 아이디가 이어받는다', () => {
    saveDraft('mode', { goal: '40000' });
    setDraftOwner('hyunji_01');
    expect(readDraft('mode')).toEqual({ goal: '40000' });
  });
  it('하나씩 또는 전부 지울 수 있다', () => {
    saveDraft('mode', 1); saveDraft('setup:flow', 2);
    clearDraft('mode');
    expect(readDraft('mode')).toBeNull();
    expect(readDraft('setup:flow')).toBe(2);
    clearAllDrafts();
    expect(readDraft('setup:flow')).toBeNull();
  });
  it('깨진 저장값은 무시한다', () => {
    window.localStorage.setItem('onjip.draft.v1:mode', '{not json');
    expect(readDraft('mode')).toBeNull();
  });
});
