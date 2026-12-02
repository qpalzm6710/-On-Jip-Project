// 숨숨이의 방: 시나리오 분기·저장 형식, 대화 흐름 전체(선택→반응→다음 질문→저장→홈), 뒤로 가기, 높은 목표 확인, 직접 입력.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { clearLocal, readLocal } from '../store';
import { RoomOnboarding } from './RoomOnboarding';
import { activeSteps, currentStep, resultOf, roomStage, type Answers } from './scenario';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('시나리오 데이터', () => {
  it('에어컨을 자주 쓴다고 하면 에어컨 유무는 묻지 않는다', () => {
    const ids = (a: Answers) => activeSteps(a).map(s => s.id);
    expect(ids({ habit: 'ac' })).not.toContain('cooling');
    expect(ids({ habit: 'fan' })).toContain('cooling');
  });
  it('목표는 정하겠다고 해야 지난달 요금·이번 달 목표를 묻고, 지난달 요금을 안다고 해야 요금을 입력받는다', () => {
    const ids = (a: Answers) => activeSteps(a).map(s => s.id);
    expect(ids({})).toContain('goalAsk'); expect(ids({})).not.toContain('goal'); expect(ids({})).not.toContain('knowsBill');
    expect(ids({ goalAsk: 'none' })).not.toEqual(expect.arrayContaining(['knowsBill'])); expect(ids({ goalAsk: 'none' })).not.toContain('goal');
    expect(ids({ goalAsk: 'set' })).toEqual(expect.arrayContaining(['knowsBill', 'goal'])); expect(ids({ goalAsk: 'set' })).not.toContain('bill');
    expect(ids({ goalAsk: 'set', knowsBill: 'no' })).not.toContain('bill');
    expect(ids({ goalAsk: 'set', knowsBill: 'yes' })).toEqual(expect.arrayContaining(['bill', 'goal']));
  });
  it('답을 기존 가구 저장 형식으로 바꾼다: 모르는 값은 모른다고 두고, 목표가 있으면 비용 절감 모드', () => {
    const none = resultOf({ housing: 'apartment', dong: 'unknown', era: 'unknown', floor: { top: 'unknown', n: null }, dir: 'unknown', habit: 'fan', cooling: 'unknown', elec: 'unknown', goalAsk: 'none' });
    expect(none.household).toEqual({ dong_code: null, housing_type: 'apartment', has_cooling: 'unknown', heating_type: 'unknown', pays_electricity_separately: 'unknown', floor: null, window_direction: null, building_id: null, built_year: null, built_era: null, is_top_floor: 'unknown' });
    expect(none).toMatchObject({ era: null, top: 'unknown', mode: 'comfort', goal: null, bill: null, kind: null });
    const full = resultOf({ housing: 'officetel', era: 'D', floor: { top: 'yes', n: 12 }, dir: 'W', habit: 'ac', elec: 'yes', goalAsk: 'set', knowsBill: 'yes', bill: 52000, goal: 40000, help: 'save' });
    expect(full.household).toMatchObject({ housing_type: 'officetel', has_cooling: 'yes', floor: 12, window_direction: 'W', pays_electricity_separately: 'yes' });
    expect(full).toMatchObject({ era: 'D', top: 'yes', mode: 'saving', goal: 40000, bill: 52000, kind: 'save', onboard: { worry: null, help: 'save', habit: 'ac' } });
    expect(resultOf({ goalAsk: 'set', knowsBill: 'no', goal: 30000 })).toMatchObject({ mode: 'saving', goal: 30000, bill: null, kind: 'limit' }); // 지난달 요금을 모르면 금액만
  });
  it('방은 대사마다가 아니라 구간이 끝날 때만 한 단계씩 꾸며지고, 뒤로 가면 한 단계 내려간다', () => {
    const housing: Answers = { intro: 'go', help: 'all', dong: 'unknown', housing: 'apartment', era: 'D', floor: { top: 'no', n: null } };
    expect(roomStage({})).toBe(0);
    expect(roomStage(housing)).toBe(0); // 주거 정보 중간(창문 방향 전)에는 그대로
    expect(roomStage({ ...housing, dir: 'W' })).toBe(1); // 주거 정보 완료
    const life: Answers = { ...housing, dir: 'W', habit: 'ac' };
    expect(roomStage(life)).toBe(1); // 생활 습관 중간
    expect(roomStage({ ...life, elec: 'yes' })).toBe(2); // 생활 습관 완료
    const goalSet: Answers = { ...life, elec: 'yes', goalAsk: 'set', knowsBill: 'no' };
    expect(roomStage(goalSet)).toBe(2); // 목표 정하는 중에는 그대로
    expect(roomStage({ ...goalSet, goal: 30000 })).toBe(3); // 목표 설정 완료
    expect(roomStage({ ...life, elec: 'yes', goalAsk: 'none' })).toBe(3); // 목표 없이 시작도 한 구간을 마친 것
    expect(roomStage({ ...life, elec: 'yes', goalAsk: 'none', notify: 'no' })).toBe(4); // 온보딩 완료
    expect(currentStep({ ...life, elec: 'yes', goalAsk: 'none' })!.id).toBe('notify');
  });
});

function stubServer() {
  const calls: { path: string; method: string; body: unknown }[] = [];
  vi.stubGlobal('fetch', vi.fn((p: string, init?: RequestInit) => {
    calls.push({ path: p, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(init.body as string) : undefined });
    const data = p.includes('/consents') ? { created_at: '2026-08-03T00:00:00Z' } : p.includes('/regions') ? { items: [] } : {};
    return Promise.resolve({ ok: true, status: 200, json: async () => data } as Response);
  }));
  return calls;
}
const click = (name: string | RegExp, role: 'button' | 'radio' = 'button') => fireEvent.click(screen.getByRole(role, { name }));
const say = () => document.querySelector('.rm-dialog [role=status]')?.textContent ?? '';
function renderRoom() {
  const onDone = vi.fn(), onClassic = vi.fn(), onError = vi.fn();
  render(<MemoryRouter><RoomOnboarding onError={onError} onClassic={onClassic} onDone={onDone}/></MemoryRouter>);
  return { onDone, onClassic, onError };
}

describe('숨숨이의 방 대화', () => {
  it('처음부터 끝까지 선택하면 가구·알림이 저장되고 홈으로 이어진다(목표 없이 시작)', async () => {
    clearLocal();
    const calls = stubServer(); const { onDone } = renderRoom();
    expect(say()).toContain('나는 숨숨이야'); expect(say()).toContain('도와줄게');
    click('어떤 도움을 받을 수 있어?'); // 설명을 듣고 나서 도움 질문으로 간다
    expect(say()).toContain('전기요금 절약'); expect(say()).toContain('먼저, 어떤 도움이 가장 필요해?');
    click('전부 궁금해!');
    expect(say()).toContain('네가 원하는 걸 기억해 둘게'); expect(say()).toContain('어느 동네');
    click(/잘 모르겠어요/, 'radio'); click('알려 줄게'); // 동네: 모름을 다른 동네로 바꾸지 않는다
    expect(say()).toContain('동네는 나중에 알려 줘도 돼'); expect(say()).not.toContain('날씨를 살펴볼게'); // 모른다고 했는데 그 동네 날씨를 본다고 하지 않는다
    click('아파트'); click('2010~2017년');
    click('최상층', 'radio'); fireEvent.change(screen.getByRole('textbox', { name: /몇 층/ }), { target: { value: '12' } }); click('알려 줄게');
    click('서향');
    click('에어컨'); // 에어컨 유무 질문은 건너뛴다
    click('따로 내요');
    click('일단 목표 없이 시작하기');
    click('나중에 설정할래'); // 알림 선택은 서버에 기록한 뒤에 다음으로 간다
    await screen.findByRole('button', { name: /숨숨이와 함께 시작하기/ });
    expect(say()).toContain('우와! 이제 네 집에 대해 조금 알게 됐어');
    click(/숨숨이와 함께 시작하기/);
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    const post = calls.find(c => c.path.endsWith('/households') && c.method === 'POST')!;
    expect(post.body).toEqual({ dong_code: null, housing_type: 'apartment', has_cooling: 'yes', heating_type: 'unknown', pays_electricity_separately: 'yes', floor: 12, window_direction: 'W', building_id: null, built_year: null, built_era: 'D', is_top_floor: 'yes' }); // 준공 시기 구간·최상층 여부도 서버로 보낸다(D-068)
    expect(calls.find(c => c.path.endsWith('/consents'))?.body).toMatchObject({ kind: 'notify', agreed: false });
    expect(calls.some(c => c.method === 'PATCH')).toBe(false); // 목표가 없으면 목표를 서버에 보내지 않는다
    expect(readLocal()).toMatchObject({ eraCode: 'D', topFloor: 'yes', useMode: 'comfort', notify: 'no', onboard: { worry: null, help: 'all', habit: 'ac' } });
  });

  it('직접 입력하기: 쓴 글이 이 기기에만 저장된다. 서버에 정해진 값을 묻는 질문에는 없다', () => {
    clearLocal(); stubServer(); renderRoom();
    click('좋아! 같이 알아보자');
    click('직접 입력하기');
    expect(screen.getByRole('button', { name: '알려 줄게' })).toBeDisabled(); // 빈 글은 보내지 못한다
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '  밤에 잠을 못 자요  ' } }); click('알려 줄게');
    expect(say()).toContain('네가 원하는 걸 기억해 둘게');
    click(/잘 모르겠어요/, 'radio'); click('알려 줄게');
    expect(screen.queryByRole('button', { name: '직접 입력하기' })).toBeNull(); // 집 유형은 서버가 정한 선택지만 받는다
    expect(resultOf({ help: { custom: ' 밤에 잠을 못 자요 ' } }).onboard).toEqual({ worry: null, help: 'custom', habit: null, notes: { help: '밤에 잠을 못 자요' } });
  });

  it('뒤로 가면 마지막 답이 지워지고 그 질문부터 다시 묻는다. 앞 답을 바꾸면 뒤 단계가 달라진다', () => {
    clearLocal(); stubServer(); renderRoom();
    expect(screen.getByRole('button', { name: '이전 질문으로 돌아가기' })).toBeDisabled();
    click('좋아! 같이 알아보자'); click('전기요금 아끼기');
    expect(screen.getByRole('progressbar', { name: '진행' })).toHaveAttribute('aria-valuenow', '2');
    click('이전 질문으로 돌아가기');
    expect(screen.getByRole('progressbar', { name: '진행' })).toHaveAttribute('aria-valuenow', '1');
    expect(say()).toContain('어떤 도움이 가장 필요해'); // 도움 질문을 다시 묻는다
    click('더 시원하게');
    expect(say()).toContain('어느 동네');
  });

  it('목표를 정하면 지난달 요금을 묻고, 지난달보다 같거나 높은 목표는 막지 않고 확인을 받는다. 숫자가 아니면 보내지 못한다', async () => {
    clearLocal(); const calls = stubServer(); const { onDone } = renderRoom();
    click('좋아! 같이 알아보자'); click('전부 궁금해!');
    click(/잘 모르겠어요/, 'radio'); click('알려 줄게');
    click('잘 모르겠어'); click('잘 모르겠어'); // 집 유형·준공연도(둘 다 모름)
    click('잘 모르겠어', 'radio'); click('알려 줄게'); // 층: 최상층 여부 모름
    click('모르겠어'); // 창문 방향
    click('선풍기'); click('없어요'); click('관리비 포함');
    click('목표 금액 정하기');
    expect(say()).toContain('지난달 요금을 알고 있다면'); click('지난달 요금을 알고 있어');
    expect(say()).toContain('지난달에는 전기요금이 얼마 나왔어?');
    const input = () => screen.getByRole('textbox', { name: /전기요금|목표 금액/ });
    fireEvent.change(input(), { target: { value: '52000' } }); click('알려 줄게');
    expect(say()).toContain('얼마까지 줄여보고 싶어?');
    fireEvent.change(input(), { target: { value: '0' } }); expect(screen.getByRole('button', { name: '알려 줄게' })).toBeDisabled(); // 0원은 보내지 못한다
    fireEvent.change(input(), { target: { value: '60000' } }); click('알려 줄게');
    expect(screen.getByRole('alert')).toHaveTextContent('지난달(52,000원)과 같거나 더 높은'); // 확인을 받는다
    click('다시 정하기'); fireEvent.change(input(), { target: { value: '40000' } }); click('알려 줄게');
    expect(say()).toContain('우리 목표를 향해 함께 노력해 보자');
    click('알림 받을래!');
    fireEvent.click(await screen.findByRole('button', { name: /숨숨이와 함께 시작하기/ }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(calls.find(c => c.method === 'PATCH')?.body).toEqual({ monthly_budget_won: 40000, last_bill_won: 52000 });
    expect(readLocal()).toMatchObject({ useMode: 'saving', savingGoalWon: 40000, lastMonthBillWon: 52000, goalKind: 'save', notify: 'yes' });
  });

  it('지난달 요금을 모르면 금액만 정하고 지난달 대비는 만들지 않는다', async () => {
    clearLocal(); const calls = stubServer(); const { onDone } = renderRoom();
    click('좋아! 같이 알아보자'); click('더 시원하게');
    click(/잘 모르겠어요/, 'radio'); click('알려 줄게');
    click('잘 모르겠어'); click('잘 모르겠어');
    click('잘 모르겠어', 'radio'); click('알려 줄게');
    click('모르겠어');
    click('에어컨'); click('모르겠어요');
    click('목표 금액 정하기'); click('지난달 요금을 몰라');
    expect(say()).toContain('지난달 요금을 몰라도 목표를 정할 수 있어'); expect(say()).toContain('원하는 금액을 목표로 설정해 봐');
    fireEvent.change(screen.getByRole('textbox', { name: /목표 금액/ }), { target: { value: '30000' } }); click('알려 줄게');
    expect(say()).toContain('이 금액을 목표로 함께 관리해 보자');
    click('나중에 설정할래');
    fireEvent.click(await screen.findByRole('button', { name: /숨숨이와 함께 시작하기/ }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(calls.find(c => c.method === 'PATCH')?.body).toEqual({ monthly_budget_won: 30000, last_bill_won: null });
    expect(readLocal()).toMatchObject({ useMode: 'saving', savingGoalWon: 30000, lastMonthBillWon: null, goalKind: 'limit' });
  });
});
