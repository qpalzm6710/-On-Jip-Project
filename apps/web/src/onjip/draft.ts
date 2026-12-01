// 작성 중인 내용 임시 보관. 로그인이 만료돼 시작 화면으로 갔다가 다시 들어와도 입력하던 값을 되살린다.
//  - 이 기기에만 저장한다(서버에 올리지 않는다). 비밀번호·이메일 같은 비밀 값은 맡기지 않는다.
//  - 30분이 지나면 버린다. 다른 아이디로 로그인했거나 로그아웃·탈퇴하면 지운다. 한 번 되살린 뒤 저장이 끝나면 지운다.
const PREFIX = 'onjip.draft.v1:';
const OWNER_KEY = 'onjip.draft.owner.v1';
export const DRAFT_RESTORED = '이전에 작성하던 내용을 불러왔어요.';
export const DRAFT_TTL_MS = 30 * 60 * 1000;

type Stored<T> = { at: number; owner: string | null; data: T };
const store = () => { try { return window.localStorage; } catch { return null; } };

function getOwner(): string | null { try { return store()?.getItem(OWNER_KEY) ?? null; } catch { return null; } }
function draftKeys(): string[] {
  const s = store(); if (!s) return [];
  const keys: string[] = [];
  try { for (let i = 0; i < s.length; i++) { const k = s.key(i); if (k && k.startsWith(PREFIX)) keys.push(k); } } catch { /* 저장소를 못 읽으면 건너뜀 */ }
  return keys;
}

export function saveDraft<T>(kind: string, data: T, now = Date.now()) {
  try { store()?.setItem(PREFIX + kind, JSON.stringify({ at: now, owner: getOwner(), data } satisfies Stored<T>)); } catch { /* 저장 실패해도 입력은 계속된다 */ }
}

/** 보관해 둔 내용. 30분이 지났거나 다른 아이디의 것이면 지우고 null. */
export function readDraft<T>(kind: string, now = Date.now()): T | null {
  try {
    const s = store(); const raw = s?.getItem(PREFIX + kind);
    if (!s || !raw) return null;
    const d = JSON.parse(raw) as Stored<T>;
    if (typeof d?.at !== 'number' || now - d.at > DRAFT_TTL_MS || (d.owner ?? null) !== getOwner()) { s.removeItem(PREFIX + kind); return null; }
    return d.data;
  } catch { return null; }
}

export function clearDraft(kind: string) { try { store()?.removeItem(PREFIX + kind); } catch { /* 무시 */ } }
export function clearAllDrafts() { const s = store(); if (!s) return; for (const k of draftKeys()) { try { s.removeItem(k); } catch { /* 무시 */ } } }

/** 로그인·가입에 성공했을 때 부른다. 아이디가 바뀌었으면 이전 사람의 보관 내용을 지우고, 아직 주인이 없던 내용은 이 아이디로 이어받는다. */
export function setDraftOwner(loginId: string) {
  const s = store(); if (!s) return;
  const prev = getOwner();
  if (prev && prev !== loginId) clearAllDrafts();
  else if (!prev) {
    for (const k of draftKeys()) {
      try { const d = JSON.parse(s.getItem(k) ?? 'null') as Stored<unknown> | null; if (d) s.setItem(k, JSON.stringify({ ...d, owner: loginId })); } catch { s.removeItem(k); }
    }
  }
  try { s.setItem(OWNER_KEY, loginId); } catch { /* 무시 */ }
}
