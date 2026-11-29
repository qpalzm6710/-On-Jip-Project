// 가입 아이디 칸: 소문자로 바꾸고 공백만 지운다. 글자 's' 같은 일반 글자는 지우지 않는다(정규식 \s 가 s 로 잘못 적혔던 일).
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AccountStep } from './Account';
import { oc } from './connect-copy';

describe('가입 아이디 칸', () => {
  it('대문자는 소문자로, 공백은 지우고, 글자 s는 남긴다', () => {
    render(<AccountStep onSignedIn={() => undefined}/>);
    const input = screen.getByLabelText(oc.account.loginId) as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'Seoul Sion 1' } });
    expect(input.value).toBe('seoulsion1');
  });
});
