// 새 비밀번호 작성 규칙(가입·비밀번호 다시 정하기). 서버는 아직 길이(8자 이상)만 확인하므로, 같은 규칙을 서버에도 넣어야 우회되지 않는다.
//
// 너무 까다롭지 않게, 쉬운 비밀번호만 막는다.
//  - 8자 이상, 영문·숫자·특수문자 중 2종류 이상(예: 영문+숫자)
//  - 같은 글자 4번 이상 연속(dddd), 5글자 이상 이어진 숫자·글자(12345, abcde), 키보드 5글자 나열(qwert)은 안 된다.
//  - 아이디를 그대로 포함하거나, 아주 흔한 비밀번호(password, 1q2w3e4r 등)는 안 된다.
// 로그인에는 쓰지 않는다(예전에 정한 비밀번호로도 들어올 수 있어야 한다).
// (참고: 개인정보 안전성 확보조치 기준의 비밀번호 작성규칙은 3종류 8자·2종류 10자이지만, 사용성을 위해 더 단순하게 정했다. 팀 확정 필요.)

export type PasswordProblem = 'length' | 'kinds' | 'repeat' | 'sequence' | 'keyboard' | 'id' | 'common';
export type PasswordCheck = { ok: boolean; kinds: number; minLength: number; problems: PasswordProblem[] };

const KEYBOARD_ROWS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm', '1234567890'];
const COMMON_WORDS = ['password', 'passw0rd', 'qwerty', 'iloveyou', 'admin', 'welcome', 'letmein', 'sion', 'onjip'];
const COMMON_FULL = ['1q2w3e4r', '1qaz2wsx', 'qwer1234', 'asdf1234', 'abcd1234', 'a1234567', 'abc12345', 'zaq12wsx'];

/** 문자 종류 수: 영문, 숫자, 특수문자(공백 제외) */
export function kindsOf(pw: string): number {
  return [/[A-Za-z]/, /[0-9]/, /[^A-Za-z0-9\s]/].filter(r => r.test(pw)).length;
}

/** 5글자 이상 이어진 오름·내림차순(숫자·영문). 예: 12345, 98765, abcde */
function hasSequence(pw: string, run = 5): boolean {
  const s = pw.toLowerCase();
  let up = 1, down = 1;
  for (let i = 1; i < s.length; i++) {
    const d = s.charCodeAt(i) - s.charCodeAt(i - 1);
    const sameKind = /[a-z0-9]/.test(s[i]!) && /[a-z0-9]/.test(s[i - 1]!);
    up = sameKind && d === 1 ? up + 1 : 1;
    down = sameKind && d === -1 ? down + 1 : 1;
    if (up >= run || down >= run) return true;
  }
  return false;
}

/** 키보드 한 줄에서 5글자 이상 나란히(정방향·역방향). 예: qwert, asdfg */
function hasKeyboardRun(pw: string, run = 5): boolean {
  const s = pw.toLowerCase();
  for (const row of KEYBOARD_ROWS) {
    for (const r of [row, [...row].reverse().join('')]) {
      for (let i = 0; i + run <= r.length; i++) if (s.includes(r.slice(i, i + run))) return true;
    }
  }
  return false;
}

export function checkPassword(pw: string, loginId = ''): PasswordCheck {
  const kinds = kindsOf(pw);
  const minLength = 8;
  const problems: PasswordProblem[] = [];
  if (kinds < 2) problems.push('kinds');
  if (pw.length < minLength) problems.push('length');
  if (/(.)\1\1\1/.test(pw)) problems.push('repeat');
  if (hasSequence(pw)) problems.push('sequence');
  if (hasKeyboardRun(pw)) problems.push('keyboard');
  const id = loginId.trim().toLowerCase();
  if (id.length >= 4 && pw.toLowerCase().includes(id)) problems.push('id');
  const lower = pw.toLowerCase(), letters = lower.replace(/[^a-z]/g, '');
  if (COMMON_FULL.includes(lower) || COMMON_WORDS.includes(letters)) problems.push('common');
  return { ok: pw.length > 0 && problems.length === 0, kinds, minLength, problems };
}
