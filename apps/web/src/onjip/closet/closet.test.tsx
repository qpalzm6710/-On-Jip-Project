import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ClosetPage } from './ClosetPage';
import { ITEMS, SITUATIONS, SITUATION_OF_KIND, itemKey, type Situation } from './items';
import { GiftSheet } from './GiftSheet';
import { bumpActivity, checkIn, debugAddDay, isOwned, propsFor, readCloset, resetCloset, resetUse, setUse, streaks, untold, usedIn } from './store';

const meta = { mode: 'demo' } as never;
const run = (n: number, from = 1) => { for (let i = 0; i < n; i++) checkIn(`2026-07-${String(from + i).padStart(2, '0')}`); };
const has = (id: string) => isOwned(readCloset(), { slot: id.split(':')[0] as never, id: id.split(':')[1] });
const item = (id: string) => ITEMS.find(i => i.id === id)!;
beforeEach(() => { vi.stubEnv('VITE_CLOSET', 'on'); cleanup(); window.localStorage.clear(); resetCloset(); }); // 꾸미기는 기본으로 꺼 두므로 이 시험에서는 켠다
afterEach(() => vi.unstubAllEnvs());

describe('보상표', () => {
  it('소품은 8개이고, 모두 서비스와 이어진 설명과 나오는 상황이 있다', () => {
    expect(ITEMS.map(i => i.id)).toEqual(['sprout', 'awning', 'ice', 'parasol', 'aircon', 'chime', 'sparrow', 'snail']);
    for (const i of ITEMS) { expect(i.meaning.length).toBeGreaterThan(8); expect(i.show.length).toBeGreaterThan(4); expect(i.when.length).toBeGreaterThan(0); }
    expect(new Set(ITEMS.map(itemKey)).size).toBe(ITEMS.length);
  });
  it('상황은 여섯 가지(평상시·환기·열기 차단·필수 냉방·폭염 주의·비)이고, 홈 모션은 모두 어느 한 상황으로 이어진다', () => {
    expect(SITUATIONS.map(s => s.id)).toEqual(['normal', 'vent', 'block', 'cooling', 'heat', 'rain']);
    expect(SITUATION_OF_KIND).toMatchObject({ window: 'vent', curtain: 'block', fan: 'cooling', melt: 'heat', rain: 'rain', storm: 'rain', noinfo: 'normal' });
  });
  it('더운 세 상황은 소품이 서로 다르다: 열기 차단=차양, 필수 냉방=눈송이 에어컨, 폭염 주의=얼음 조각+수박 파라솔', () => {
    expect(item('awning').when).toEqual(['block']); expect(item('aircon').when).toEqual(['cooling']);
    expect(item('ice').when).toEqual(['heat']); expect(item('parasol').when).toEqual(['heat']);
    for (const s of ['block', 'cooling', 'heat'] as Situation[]) expect(ITEMS.filter(i => i.when.includes(s) && i.id !== 'sprout').length).toBeGreaterThan(0);
  });
  it('기본 상황: 풍경=환기, 달팽이=비, 참새=평상시, 새싹=모든 상황', () => {
    expect(item('chime').when).toEqual(['vent']); expect(item('snail').when).toEqual(['rain']);
    expect(item('sparrow').when).toEqual(['normal']); expect(item('sprout').when).toEqual(['normal', 'vent', 'block', 'cooling', 'heat', 'rain']);
  });
  it('모든 소품은 출석만으로 얻고, 7·14·21일 여정이 끝나는 날이 특별 보상이다', () => {
    expect(ITEMS.filter(i => i.cond.type === 'activity')).toEqual([]);
    expect(ITEMS.filter(i => i.special).map(i => (i.cond as { n: number }).n)).toEqual([7, 14, 21]);
  });
  it('누적 3·4·5·7·8·10·14·21일에 정해 둔 소품이 열린다', () => {
    run(2); expect(has('top:sprout')).toBe(false);
    run(1, 3); expect(has('top:sprout')).toBe(true); expect(has('eave:awning')).toBe(false);
    run(1, 4); expect(has('eave:awning')).toBe(true);
    run(1, 5); expect(has('roof:ice')).toBe(true);
    run(2, 6); expect(has('shade:parasol')).toBe(true); // 7일: 숨숨이네 집 도착 특별 보상
    run(1, 8); expect(has('unit:aircon')).toBe(true);
    run(2, 9); expect(has('eave:chime')).toBe(true);
    run(4, 11); expect(has('chimney:sparrow')).toBe(true);
    run(7, 15); expect(has('roof:snail')).toBe(true);
  });
});

describe('출석과 해금', () => {
  it('처음엔 가진 소품이 없고, 3일째에 지붕 새싹을 받는다', () => {
    expect(readCloset().owned).toEqual([]);
    checkIn('2026-07-01'); checkIn('2026-07-02');
    expect(checkIn('2026-07-03').fresh.map(i => i.id)).toEqual(['sprout']);
  });
  it('연속이 끊겨도 받은 소품은 남고, 누적 출석으로도 받는다', () => {
    run(3);
    const r = checkIn('2026-08-20'); // 한참 쉬었다 옴
    expect(streaks(readCloset().days, '2026-08-20')).toEqual({ current: 1, longest: 3 });
    expect(isOwned(r.state, item('sprout'))).toBe(true);
    checkIn('2026-08-21'); expect(has('eave:awning')).toBe(true);
  });
  it('같은 날 다시 열어도 두 번 세지 않는다', () => {
    checkIn('2026-07-01'); checkIn('2026-07-01');
    expect(readCloset().days).toEqual(['2026-07-01']);
  });
  it('활동 횟수를 채워도 보상표에 없는 건 열리지 않는다', () => {
    for (let i = 0; i < 12; i++) bumpActivity('feel', '2026-07-01');
    expect(readCloset().owned).toEqual([]);
  });
  it('이전 보상표로 저장된 값은 출석한 날만 남기고 사라진 소품·끼운 상태는 걸러 낸다', () => {
    window.localStorage.setItem('sumsum.closet.v2', JSON.stringify({ days: ['2026-07-01', '2026-07-02'], owned: ['roof:green', 'gauge:thermo', 'top:sprout'], told: ['gauge:thermo'], use: { 'gauge:thermo': ['rain'], 'top:sprout': ['heat', 'foo'] }, equipped: { roof: 'green' }, activity: {} }));
    const s = readCloset();
    expect(s.days).toHaveLength(2);
    expect(s.owned).toEqual(['top:sprout']);
    expect(s.told).toEqual([]);
    expect(s.use).toEqual({ 'top:sprout': ['heat'] });
    expect(s).not.toHaveProperty('equipped');
  });
  it('액세서리 방식이던 첫 저장(v1)에서는 출석한 날만 가져오고, 소품은 새 보상표대로 다시 계산한다', () => {
    window.localStorage.setItem('sumsum.closet.v1', JSON.stringify({ days: ['2026-07-01', '2026-07-02', '2026-07-03'], owned: ['deco:flower'], equipped: { deco: 'flower' } }));
    expect(readCloset().owned).toEqual(['top:sprout']);
  });
  it('시험용 출석 +1일은 가장 최근 출석 다음 날을 더한다', () => {
    checkIn('2026-07-01'); debugAddDay();
    expect(readCloset().days).toEqual(['2026-07-01', '2026-07-02']);
  });
});

describe('상황별 자동 적용', () => {
  const show = (sit: Situation) => propsFor(readCloset(), sit);
  it('소품을 받기 전에는 어떤 상황에서도 아무것도 나오지 않는다(기본 모습)', () => {
    for (const s of SITUATIONS) expect(show(s.id)).toEqual({});
    run(2);
    for (const s of SITUATIONS) expect(show(s.id)).toEqual({});
  });
  it('소품을 받으면 끼우지 않아도 그 소품의 기본 상황에서만 저절로 나온다', () => {
    run(5); // 새싹 + 차양 + 얼음 조각
    expect(show('normal')).toEqual({ top: 'sprout' });
    expect(show('block')).toEqual({ top: 'sprout', eave: 'awning' });
    expect(show('cooling')).toEqual({ top: 'sprout' });
    expect(show('heat')).toEqual({ top: 'sprout', roof: 'ice' });
    expect(show('vent')).toEqual({ top: 'sprout' });
  });
  it('받지 않은 소품은 어떤 상황에도 나오지 않는다', () => {
    run(5);
    const all = SITUATIONS.flatMap(s => Object.values(show(s.id)));
    for (const id of ['sparrow', 'snail', 'parasol', 'aircon', 'chime']) expect(all).not.toContain(id);
  });
  it('여러 소품을 받으면 상황마다 알맞은 소품이 자동으로 나온다(열기 차단=차양, 필수 냉방=에어컨, 폭염 주의=얼음+파라솔, 환기=풍경, 비=달팽이)', () => {
    run(21);
    expect(show('block')).toEqual({ top: 'sprout', eave: 'awning' });
    expect(show('cooling')).toEqual({ top: 'sprout', unit: 'aircon' });
    expect(show('heat')).toEqual({ top: 'sprout', roof: 'ice', shade: 'parasol' });
    expect(show('vent')).toEqual({ top: 'sprout', eave: 'chime' });
    expect(show('rain')).toEqual({ top: 'sprout', roof: 'snail' });
    expect(show('normal')).toEqual({ top: 'sprout', chimney: 'sparrow' });
  });
  it('소품을 쓸 상황을 바꾸면 저장되고, 새로고침 뒤에도 남는다. 기본값으로 되돌릴 수 있다', () => {
    run(5);
    setUse(item('awning'), 'heat', true);
    expect(show('heat')).toEqual({ top: 'sprout', roof: 'ice', eave: 'awning' });
    setUse(item('sprout'), 'rain', false);
    expect(show('rain')).toEqual({});
    expect(JSON.parse(window.localStorage.getItem('sumsum.closet.v2')!).use['eave:awning']).toEqual(['block', 'heat']);
    expect(usedIn(readCloset(), item('awning'))).toEqual(['block', 'heat']);
    resetUse();
    expect(show('rain')).toEqual({ top: 'sprout' });
    expect(show('heat')).toEqual({ top: 'sprout', roof: 'ice' });
  });
  it('못 가진 소품은 설정할 수 없다', () => {
    run(5);
    expect(setUse(item('snail'), 'rain', true).use).toEqual({});
  });
  it('같은 자리를 쓰는 소품이 겹치면 한 상황에는 하나만 나온다(지붕 위: 폭염에 달팽이를 쓰면 얼음 조각이 빠진다)', () => {
    run(21);
    setUse(item('snail'), 'heat', true);
    expect(show('heat').roof).toBe('snail');
    expect(usedIn(readCloset(), item('ice'))).toEqual([]);
    expect(show('heat').shade).toBe('parasol'); // 파라솔은 다른 자리라 그대로
  });
});

describe('숨숨이 꾸미기 화면', () => {
  const show = () => render(<MemoryRouter><ClosetPage meta={meta}/></MemoryRouter>);
  it('방·가구 없이 숨숨이·상황 고르기·소품 목록만 있고, 잠긴 소품은 받는 조건이 보이며 쓸 수 없다', () => {
    const { container } = show();
    expect(screen.getByRole('heading', { name: '숨숨이 꾸미기' })).toBeInTheDocument();
    expect(container.querySelector('.dh-room, .dh-rug, .dh-shelf, .dh-win')).toBeNull();
    expect(screen.getAllByRole('radio').map(r => r.textContent)).toEqual(['평상시', '환기', '열기 차단', '필수 냉방', '폭염 주의', '비']);
    expect(container.querySelectorAll('.cl-item')).toHaveLength(8);
    expect(screen.getByText('누적 7일째에 받아요')).toBeInTheDocument();
    expect(screen.queryAllByRole('switch')).toHaveLength(0);
    expect(screen.getAllByText('잠김')).toHaveLength(8);
    expect(screen.getByText(/이때 나오는 소품은 아직 없어요/)).toBeInTheDocument();
  });
  it('받은 소품은 끼우는 버튼이 아니라, 선택한 상황에서 쓸지 정하는 스위치로 설정한다', () => {
    run(5);
    show();
    expect(screen.getByText(/이때 지붕 새싹이\(가\) 나와요/)).toBeInTheDocument(); // 평상시에 자동으로 나온다
    fireEvent.click(screen.getByRole('radio', { name: '폭염 주의' }));
    const sw = screen.getByRole('switch', { name: '지붕 새싹 폭염 주의에 쓰기' });
    expect(sw).toHaveAttribute('aria-checked', 'true'); // 새싹은 모든 상황에서 기본으로 나온다
    fireEvent.click(sw);
    expect(readCloset().use['top:sprout']).toEqual(['normal', 'vent', 'block', 'cooling', 'rain']);
    expect(screen.getByRole('switch', { name: '지붕 새싹 폭염 주의에 쓰기' })).toHaveAttribute('aria-checked', 'false');
  });
  it('상황을 바꾸면 그 상황에 나오는 소품을 알려 준다', () => {
    run(21);
    show();
    fireEvent.click(screen.getByRole('radio', { name: '열기 차단' }));
    expect(screen.getByText(/이때 지붕 새싹, 줄무늬 차양이\(가\) 나와요/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: '필수 냉방' }));
    expect(screen.getByText(/이때 지붕 새싹, 눈송이 에어컨이\(가\) 나와요/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: '폭염 주의' }));
    expect(screen.getByText(/이때 지붕 새싹, 얼음 조각, 수박 파라솔이\(가\) 나와요/)).toBeInTheDocument();
  });
});

describe('보상 안내(선물 상자)', () => {
  it('상자를 열면 소품 이름·어떻게 움직이는지·서비스와의 연결이 보이고, 숨숨이 꾸미기로 가는 선택지를 준다', () => {
    run(10);
    const items = untold(readCloset()).filter(i => i.id === 'chime');
    render(<MemoryRouter><GiftSheet items={items} onClose={() => undefined}/></MemoryRouter>);
    expect(screen.queryByRole('button', { name: '숨숨이 꾸미기' })).toBeNull(); // 상자를 열기 전에는 안 보인다
    fireEvent.click(screen.getByRole('button', { name: '선물 상자 열기' }));
    expect(screen.getByText('물고기 풍경')).toBeInTheDocument();
    expect(screen.getByText('바람이 부는 환기 때 딸랑딸랑 흔들려요')).toBeInTheDocument();
    expect(screen.getByText(/환기 타이밍을 귀로/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '숨숨이 꾸미기' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '나중에 할래' })).toBeInTheDocument();
  });
  it('7일째 특별 보상은 집에 도착한 안내와 함께 나온다', () => {
    run(7);
    const items = untold(readCloset()).filter(i => i.special);
    render(<MemoryRouter><GiftSheet items={items} onClose={() => undefined}/></MemoryRouter>);
    expect(screen.getByText('숨숨이네 집에 도착했어요')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '선물 상자 열기' }));
    expect(screen.getByText('특별 보상')).toBeInTheDocument();
    expect(screen.getByText('수박 파라솔')).toBeInTheDocument();
  });
});

describe('꾸미기를 꺼 둔 상태(기본)', () => {
  it('소품·선물이 나오지 않는다. 출석 기록과 받은 소품은 그대로 저장되어 켜면 이어진다', () => {
    vi.stubEnv('VITE_CLOSET', '');
    for (let i = 1; i <= 7; i++) checkIn('2026-07-0' + i);
    expect(readCloset().owned.length).toBeGreaterThan(0); // 소품은 조용히 쌓인다
    expect(propsFor(readCloset(), 'heat')).toEqual({}); // 숨숨이에게 소품이 붙지 않는다
    expect(untold(readCloset())).toEqual([]); // 선물 안내도 없다
    vi.stubEnv('VITE_CLOSET', 'on');
    expect(Object.keys(propsFor(readCloset(), 'heat')).length).toBeGreaterThan(0); // 켜면 이어서 나온다
  });
});
