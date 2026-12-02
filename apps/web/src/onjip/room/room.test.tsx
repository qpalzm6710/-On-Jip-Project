// 숨숨이의 방: 시나리오 분기·저장 형식, 대화 흐름 전체(선택→반응→다음 질문→저장→홈), 묶은 질문, 장(챕터) 표시, 뒤로 가기, 높은 목표 확인, 직접 입력.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { clearLocal, readLocal } from '../store';
import { RoomOnboarding } from './RoomOnboarding';
import { activeSteps, CHAPTERS, currentStep, prune, resultOf, roomStage, type Answers } from './scenario';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('시나리오 데이터', () => {
  it('같은 종류의 질문은 한 화면으로 묶여 있고, 모든 단계는 네 장 중 하나에 속한다', () => {
    const steps = activeSteps({});
    expect(steps.map(s => s.id)).toEqual(['help', 'dong', 'housing', 'floor', 'habit', 'goalAsk', 'notify']);
    expect(steps.find(s => s.id === 'housing')!.keys).toEqual(['housing', 'era']); // 집 유형 + 준공연도
    expect(steps.find(s => s.id === 'floor')!.keys).toEqual(['floor', 'dir']); // 층 + 창문 방향
    expect(steps.find(s => s.id === 'habit')!.keys).toEqual(['habit', 'cooling', 'elec']); // 냉방 습관 + 에어컨 + 전기요금 납부
    expect(steps.find(s => s.id === 'goalAsk')!.keys).toEqual(['goalAsk', 'knowsBill', 'bill', 'goal']); // 목표
    expect(CHAPTERS).toHaveLength(4);
    expect(new Set(steps.map(s => s.chapter))).toEqual(new Set([0, 1, 2, 3]));
  });
  it('묶은 질문은 일부만 답한 상태로는 마친 것으로 보지 않는다(옛 임시 저장에서 이어 온 경우도 같다)', () => {
    expect(currentStep({ help: 'all', dong: 'unknown', housing: 'apartment' })!.id).toBe('housing'); // 준공연도가 빠짐
    expect(prune({ help: 'all', dong: 'unknown', housing: 'apartment' })).toEqual({ help: 'all', dong: 'unknown' });
    expect(currentStep({ help: 'all', dong: 'unknown', housing: 'apartment', era: 'D', floor: { top: 'no', n: null } })!.id).toBe('floor'); // 창문 방향이 빠짐
    expect(currentStep({ help: 'all', dong: 'unknown', housing: 'apartment', era: 'D', floor: { top: 'no', n: null }, dir: 'S', habit: 'ac', elec: 'yes' })!.id).toBe('goalAsk');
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
    const housing: Answers = { help: 'all', dong: 'unknown', housing: 'apartment', era: 'D' };
    expect(roomStage({})).toBe(0);
    expect(roomStage(housing)).toBe(0); // 주거 정보 중간(층·창문 방향 전)에는 그대로
    const placed: Answers = { ...housing, floor: { top: 'no', n: null }, dir: 'W' };
    expect(roomStage(placed)).toBe(1); // 주거 정보 완료
    expect(roomStage({ ...placed, habit: 'ac' })).toBe(1); // 생활 습관 중간(전기요금 납부 전)
    const life: Answers = { ...placed, habit: 'ac', elec: 'yes' };
    expect(roomStage(life)).toBe(2); // 생활 습관 완료
    expect(roomStage({ ...life, goalAsk: 'set', knowsBill: 'no' })).toBe(2); // 목표를 정하는 중에는 그대로
    expect(roomStage({ ...life, goalAsk: 'set', knowsBill: 'no', goal: 30000 })).toBe(3); // 목표 설정 완료
    expect(roomStage({ ...life, goalAsk: 'none' })).toBe(3); // 목표 없이 시작도 한 구간을 마친 것
    expect(roomStage({ ...life, goalAsk: 'none', notify: 'no' })).toBe(4); // 온보딩 완료
    expect(currentStep({ ...life, goalAsk: 'none' })!.id).toBe('notify');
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
/** 묶은 질문의 선택 칩: 같은 이름의 칩('잘 모르겠어요' 등)이 여러 질문에 있어서 질문 제목으로 범위를 좁힌다. */
const pick = (group: string, name: string | RegExp) => fireEvent.click(within(screen.getByRole('radiogroup', { name: group })).getByRole('radio', { name }));
const say = () => document.querySelector('.rm-thread [role=status]')?.textContent ?? '';
const chapter = () => document.querySelector('.rm-chap__t')?.textContent ?? '';
function renderRoom() {
  const onDone = vi.fn(), onClassic = vi.fn(), onError = vi.fn();
  render(<MemoryRouter><RoomOnboarding onError={onError} onClassic={onClassic} onDone={onDone}/></MemoryRouter>);
  return { onDone, onClassic, onError };
}
/** 도움 질문과 동네(모름)를 지나 집 유형·준공연도 화면까지 온다. */
function toHouse(help = '전부 궁금해요!') { click(help); click(/잘 모르겠어요/, 'radio'); click('알려 드릴게요'); }
/** 집 유형·준공연도(모름) → 층·창문 방향(모름)까지 지나 생활 화면까지 온다. */
function toLife() {
  toHouse(); pick('집 유형', '잘 모르겠어요'); pick('지어진 시기', '잘 모르겠어요'); click('알려 드릴게요');
  pick('최상층 여부', '잘 모르겠어요'); pick('창문 방향', '모르겠어요'); click('알려 드릴게요');
}

describe('숨숨이의 방 대화', () => {
  it('처음부터 끝까지 선택하면 가구·알림이 저장되고 홈으로 이어진다(목표 없이 시작)', async () => {
    clearLocal();
    const calls = stubServer(); const { onDone } = renderRoom();
    expect(document.querySelector('.rm-thread')?.textContent).not.toContain('저는 숨숨이예요'); /* 인사는 옆 말풍선에만 있고 대화방에는 넣지 않는다 */ expect(document.querySelector('.rm-thread')?.textContent).toContain('쾌적한 집을 만들어볼까요'); expect(say()).toContain('먼저, 어떤 도움이 가장 필요하세요?'); // 인사와 첫 질문이 한 화면에서 이어진다
    expect(chapter()).toBe('1/4장 · 시작');
    click('전부 궁금해요!');
    expect(say()).toContain('원하시는 걸 기억해 둘게요'); expect(say()).toContain('어느 동네'); expect(chapter()).toBe('2/4장 · 우리 집');
    click(/잘 모르겠어요/, 'radio'); click('알려 드릴게요'); // 동네: 모름을 다른 동네로 바꾸지 않는다
    expect(say()).toContain('동네는 나중에 알려 주셔도 돼요'); expect(say()).not.toContain('날씨를 살펴볼게');
    expect(screen.getByRole('button', { name: '알려 드릴게요' })).toBeDisabled(); // 집 유형·준공연도를 둘 다 골라야 한다
    pick('집 유형', '아파트'); expect(screen.getByRole('button', { name: '알려 드릴게요' })).toBeDisabled();
    pick('지어진 시기', '2010~2017년'); click('알려 드릴게요');
    expect(say()).toContain('집의 특징을 하나씩'); // 두 질문을 한 번에 답했다
    pick('최상층 여부', '최상층'); fireEvent.change(screen.getByRole('textbox', { name: /몇 층/ }), { target: { value: '12' } });
    expect(screen.getByRole('button', { name: '알려 드릴게요' })).toBeDisabled(); // 창문 방향도 골라야 한다
    pick('창문 방향', '서향'); click('알려 드릴게요');
    expect(chapter()).toBe('3/4장 · 생활과 요금');
    pick('평소 더위를 식히는 방법', '에어컨'); // 에어컨 유무 질문은 나오지 않는다
    expect(screen.queryByRole('radiogroup', { name: '집에 에어컨이 있나요?' })).toBeNull();
    pick('전기요금은 따로 내시나요?', '따로 내요'); click('알려 드릴게요');
    pick('이번 달 전기요금 목표', '일단 목표 없이 시작하기'); click('알려 드릴게요');
    expect(chapter()).toBe('4/4장 · 알림');
    click('나중에 설정할게요'); // 알림 선택은 서버에 기록한 뒤에 다음으로 간다
    await screen.findByRole('button', { name: /숨숨이와 함께 시작하기/ });
    expect(say()).toContain('우와! 이제 집에 대해 조금 알게 됐어요');
    click(/숨숨이와 함께 시작하기/);
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    const post = calls.find(c => c.path.endsWith('/households') && c.method === 'POST')!;
    expect(post.body).toEqual({ dong_code: null, housing_type: 'apartment', has_cooling: 'yes', heating_type: 'unknown', pays_electricity_separately: 'yes', floor: 12, window_direction: 'W', building_id: null, built_year: null, built_era: 'D', is_top_floor: 'yes' }); // 준공 시기 구간·최상층 여부도 서버로 보낸다(D-068)
    expect(calls.find(c => c.path.endsWith('/consents'))?.body).toMatchObject({ kind: 'notify', agreed: false });
    expect(calls.some(c => c.method === 'PATCH')).toBe(false); // 목표가 없으면 목표를 서버에 보내지 않는다
    expect(readLocal()).toMatchObject({ eraCode: 'D', topFloor: 'yes', useMode: 'comfort', notify: 'no', onboard: { worry: null, help: 'all', habit: 'ac' } });
  });

  it('에어컨이 아닌 방법을 고르면 에어컨 유무를 같은 화면에서 묻는다. 직접 쓴 습관은 이 기기에만 저장된다', () => {
    clearLocal(); stubServer(); renderRoom();
    toHouse(); pick('집 유형', '잘 모르겠어요'); pick('지어진 시기', '잘 모르겠어요'); click('알려 드릴게요');
    pick('최상층 여부', '잘 모르겠어요'); pick('창문 방향', '모르겠어요'); click('알려 드릴게요');
    pick('평소 더위를 식히는 방법', '선풍기');
    expect(screen.getByRole('radiogroup', { name: '집에 에어컨이 있나요?' })).toBeInTheDocument();
    pick('전기요금은 따로 내시나요?', '관리비 포함');
    expect(screen.getByRole('button', { name: '알려 드릴게요' })).toBeDisabled(); // 에어컨 유무를 아직 안 골랐다
    pick('집에 에어컨이 있나요?', '없어요'); expect(screen.getByRole('button', { name: '알려 드릴게요' })).not.toBeDisabled();
    pick('평소 더위를 식히는 방법', '직접 쓰기'); expect(screen.getByRole('button', { name: '알려 드릴게요' })).toBeDisabled(); // 빈 글은 보내지 못한다
    fireEvent.change(screen.getByRole('textbox', { name: /평소 어떻게/ }), { target: { value: '  찬물로 샤워해요  ' } }); click('알려 드릴게요');
    expect(currentStep({ help: 'all', dong: 'unknown', housing: 'unknown', era: 'unknown', floor: { top: 'unknown', n: null }, dir: 'unknown', habit: { custom: '찬물로 샤워해요' }, elec: 'no', cooling: 'no' })!.id).toBe('goalAsk');
    expect(resultOf({ habit: { custom: ' 찬물로 샤워해요 ' } }).onboard).toEqual({ worry: null, help: null, habit: 'custom', notes: { habit: '찬물로 샤워해요' } });
  });

  it('직접 입력하기: 쓴 글이 이 기기에만 저장된다. 서버에 정해진 값을 묻는 질문에는 없다', () => {
    clearLocal(); stubServer(); renderRoom();
    click('직접 입력하기');
    expect(screen.getByRole('button', { name: '알려 드릴게요' })).toBeDisabled(); // 빈 글은 보내지 못한다
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '  밤에 잠을 못 자요  ' } }); click('알려 드릴게요');
    expect(say()).toContain('원하시는 걸 기억해 둘게요');
    click(/잘 모르겠어요/, 'radio'); click('알려 드릴게요');
    expect(screen.queryByRole('button', { name: '직접 입력하기' })).toBeNull(); // 집 유형은 서버가 정한 선택지만 받는다
    expect(resultOf({ help: { custom: ' 밤에 잠을 못 자요 ' } }).onboard).toEqual({ worry: null, help: 'custom', habit: null, notes: { help: '밤에 잠을 못 자요' } });
  });

  it('뒤로 가면 마지막 답이 지워지고 그 질문부터 다시 묻는다. 묶은 질문은 한 번에 지워진다', () => {
    clearLocal(); stubServer(); renderRoom();
    expect(screen.getByRole('button', { name: '이전 질문으로 돌아가기' })).toBeDisabled();
    click('전기요금 아끼기');
    expect(screen.getByRole('progressbar', { name: '진행' })).toHaveAttribute('aria-valuenow', '1');
    click('이전 질문으로 돌아가기');
    expect(screen.getByRole('progressbar', { name: '진행' })).toHaveAttribute('aria-valuenow', '0');
    expect(say()).toContain('어떤 도움이 가장 필요하세요'); // 도움 질문을 다시 묻는다
    click('더 시원하게');
    expect(say()).toContain('어느 동네');
    click(/잘 모르겠어요/, 'radio'); click('알려 드릴게요');
    pick('집 유형', '단독주택'); pick('지어진 시기', '2001~2009년'); click('알려 드릴게요');
    expect(screen.getByRole('progressbar', { name: '진행' })).toHaveAttribute('aria-valuenow', '3');
    click('이전 질문으로 돌아가기'); // 집 유형과 준공연도가 함께 지워지고 다시 묻는다
    expect(screen.getByRole('progressbar', { name: '진행' })).toHaveAttribute('aria-valuenow', '2');
    expect(within(screen.getByRole('radiogroup', { name: '집 유형' })).getByRole('radio', { name: '단독주택' })).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByRole('button', { name: '알려 드릴게요' })).toBeDisabled();
  });

  it('목표를 정하면 지난달 요금(선택)과 이번 달 목표를 한 화면에서 받고, 지난달보다 같거나 높은 목표는 막지 않고 확인을 받는다. 숫자가 아니면 보내지 못한다', async () => {
    clearLocal(); const calls = stubServer(); const { onDone } = renderRoom();
    toLife();
    pick('평소 더위를 식히는 방법', '선풍기'); pick('집에 에어컨이 있나요?', '없어요'); pick('전기요금은 따로 내시나요?', '관리비 포함'); click('알려 드릴게요');
    expect(screen.getByRole('button', { name: '알려 드릴게요' })).toBeDisabled(); // 목표를 정할지부터 고른다
    pick('이번 달 전기요금 목표', '목표 금액 정하기');
    expect(screen.getByRole('button', { name: '알려 드릴게요' })).toBeDisabled(); // 이번 달 목표 금액이 있어야 한다
    const bill = () => screen.getByRole('textbox', { name: /지난달 전기요금/ }), goal = () => screen.getByRole('textbox', { name: /이번 달 목표 금액/ });
    fireEvent.change(bill(), { target: { value: '52000' } });
    fireEvent.change(goal(), { target: { value: '0' } }); expect(screen.getByRole('button', { name: '알려 드릴게요' })).toBeDisabled(); // 0원은 보내지 못한다
    fireEvent.change(goal(), { target: { value: '60000' } }); click('알려 드릴게요');
    expect(screen.getByRole('alert')).toHaveTextContent('지난달(52,000원)과 같거나 더 높은'); // 확인을 받는다
    click('다시 정하기'); fireEvent.change(goal(), { target: { value: '40000' } }); click('알려 드릴게요');
    expect(say()).toContain('우리 목표를 향해 함께 노력해 봐요');
    click('알림 받을게요!');
    fireEvent.click(await screen.findByRole('button', { name: /숨숨이와 함께 시작하기/ }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(calls.find(c => c.method === 'PATCH')?.body).toEqual({ monthly_budget_won: 40000, last_bill_won: 52000 });
    expect(readLocal()).toMatchObject({ useMode: 'saving', savingGoalWon: 40000, lastMonthBillWon: 52000, goalKind: 'save', notify: 'yes' });
  });

  it('지난달 요금을 비워 두면 금액만 정하고 지난달 대비는 만들지 않는다', async () => {
    clearLocal(); const calls = stubServer(); const { onDone } = renderRoom();
    toLife();
    pick('평소 더위를 식히는 방법', '에어컨'); pick('전기요금은 따로 내시나요?', '모르겠어요'); click('알려 드릴게요');
    pick('이번 달 전기요금 목표', '목표 금액 정하기');
    fireEvent.change(screen.getByRole('textbox', { name: /이번 달 목표 금액/ }), { target: { value: '30000' } }); click('알려 드릴게요');
    expect(say()).toContain('이 금액을 목표로 함께 관리해 봐요');
    click('나중에 설정할게요');
    fireEvent.click(await screen.findByRole('button', { name: /숨숨이와 함께 시작하기/ }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(calls.find(c => c.method === 'PATCH')?.body).toEqual({ monthly_budget_won: 30000, last_bill_won: null });
    expect(readLocal()).toMatchObject({ useMode: 'saving', savingGoalWon: 30000, lastMonthBillWon: null, goalKind: 'limit' });
  });
});
