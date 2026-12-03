import { describe, expect, it } from 'vitest';
import { checkPassword, kindsOf } from './password';

describe('비밀번호 작성 규칙(쉬운 것만 막는다)', () => {
  it('문자 종류를 센다(영문·숫자·특수문자)', () => {
    expect(kindsOf('dddd')).toBe(1); expect(kindsOf('dddD')).toBe(1); expect(kindsOf('dD1')).toBe(2); expect(kindsOf('dD1!')).toBe(3);
  });
  it('ddd처럼 쉬운 비밀번호는 통과하지 못한다', () => {
    expect(checkPassword('ddd').ok).toBe(false);
    expect(checkPassword('dddddddd').problems).toEqual(expect.arrayContaining(['kinds', 'repeat']));
    expect(checkPassword('11111111').ok).toBe(false);
    expect(checkPassword('abcdefgh').ok).toBe(false); // 영문만
  });
  it('영문+숫자를 섞은 8자면 통과한다(까다롭지 않게)', () => {
    expect(checkPassword('sion2026').ok).toBe(false); // 아주 흔한 단어(숫자만 붙인 것)는 안 된다
    expect(checkPassword('tg7kqzmp').ok).toBe(true);
    expect(checkPassword('Tg7!kqz9').ok).toBe(true);
    expect(checkPassword('tg7kqz').problems).toContain('length'); // 8자 미만
  });
  it('4번 이상 같은 글자, 5글자 이상 이어진 글자, 키보드 나열은 안 된다', () => {
    expect(checkPassword('Tg7dddd9').problems).toContain('repeat');
    expect(checkPassword('Tg7ddd91').ok).toBe(true); // 3번까지는 괜찮다
    expect(checkPassword('Tg712345x').problems).toContain('sequence');
    expect(checkPassword('Tg7abcde1').problems).toContain('sequence');
    expect(checkPassword('Tg7ab1234').ok).toBe(true); // 4글자 연속은 괜찮다
    expect(checkPassword('Tg7qwerty1').problems).toContain('keyboard');
  });
  it('아이디가 들어가거나 흔한 비밀번호면 안 된다', () => {
    expect(checkPassword('seoyoung7x', 'seoyoung').problems).toContain('id');
    expect(checkPassword('Password1').problems).toContain('common');
    expect(checkPassword('1q2w3e4r').problems).toContain('common');
    expect(checkPassword('Tg7kqz9x', 'ab').ok).toBe(true); // 아이디가 너무 짧으면(4자 미만) 비교하지 않는다
  });
});
