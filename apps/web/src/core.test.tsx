import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { App } from './App';
import { ComfortControl } from './components/ComfortControl';
import { toEntries } from './components/HistoryList';
import { ScenarioSelect } from './components/ScenarioSelect';
import { CompareBar, rulerRange, separateDots } from './components/CompareBar';
import { ReportCard, durationText } from './components/ReportCard';
import type { EnvValueOut, HomeResponse } from './contracts';
import { ko } from './copy/ko';
import { clock, degrees } from './format';
import { dataStatuses, envRow, evidenceGroups, evidenceSummary, forecastGroup, headline } from './home-model';
import { makeMockHome, mockMeta } from './mock';
import { HomeView } from './pages/HomePage';

const value = (patch: Partial<EnvValueOut> = {}): EnvValueOut => ({ key: 'temp_c', value: 21, unit: '℃', source: 'kma.getUltraSrtNcst', observed_at: '2026-10-25T23:00:00Z', fetched_at: '2026-10-25T23:10:00Z', quality: 'valid', mode: 'live', ...patch });
function response(data: unknown, status = 200) { return { ok: status >= 200 && status < 300, status, json: async () => data } as Response; }
const renderHome = (home: HomeResponse, meta = { ...mockMeta, demo_scenarios_enabled: false }) => render(<MemoryRouter><HomeView home={home} meta={meta} refresh={async () => {}} onError={() => {}}/></MemoryRouter>);

describe('데이터 정직성', () => {
  it('missing은 값이 잘못 들어와도 자료 없음으로 표시한다', () => { expect(envRow('temp_c', value({ quality: 'missing', value: 0 }))).toMatchObject({ value: '자료 없음', muted: true }); });
  it('missing 등급을 좋음으로 바꾸지 않는다', () => { expect(envRow('pm10_grade', value({ key: 'pm10_grade', value: null, quality: 'missing' })).value).toBe('자료 없음'); });
  it('오래된 값은 값과 오래된 자료를 함께 둔다', () => { expect(envRow('temp_c', value({ quality: 'stale' }))).toMatchObject({ value: '21°', flag: '오래된 자료' }); });
  it('suspect는 확인 필요', () => { expect(envRow('temp_c', value({ quality: 'suspect' })).flag).toBe('확인 필요'); });
  it('PTY 코드 6은 쉬운 말로 표시한다', () => { expect(envRow('pty', value({ key: 'pty', value: 6 })).value).toBe('빗방울과 눈날림'); });
  it('시각은 한국 시각, 오전·오후로 표시한다', () => { expect(clock('2026-10-26T10:20:00Z')).toBe('오후 7:20'); expect(clock('2026-10-25T23:00:00Z')).toBe('오전 8:00'); });
  it('온도는 소수 첫째 자리까지', () => { expect(degrees(-9)).toBe('-9°'); expect(degrees(21.46)).toBe('21.5°'); });
  it('외기 묶음이 모두 결측이면 DataStatus로 알린다', () => {
    const home = makeMockHome('no_indoor'); home.household.dong_code = 'x';
    expect(dataStatuses(home)).toEqual([expect.objectContaining({ title: '미세먼지 자료 없음', kind: 'missing' })]);
  });
  it('근거 요약은 결측을 자료 없음으로 쓴다', () => { expect(evidenceSummary(makeMockHome('no_indoor'))).toBe('바깥 18°, 강수 없음, 미세먼지 자료 없음'); });
  it('행정동 모름이면 바깥 자료를 찾지 않았다고 쓰고 지역을 지어내지 않는다', () => { expect(dataStatuses(makeMockHome('ventilate_ok'))[0].text).toContain('동네를 고르지 않아'); });
});

// [D-032] 초단기예보
describe('앞으로 6시간 예보', () => {
  const hour = (h: number, patch = {}) => ({ valid_at: `2026-08-03T${String(h).padStart(2, '0')}:00:00Z`, temp_c: 27, humidity_pct: 60, pty: 0, wind_ms: 1, ...patch });
  const withForecast = (forecast: HomeResponse['outdoor']['forecast']) => { const home = makeMockHome('ventilate_ok'); home.outdoor.forecast = forecast; return home; };
  const base = { source: 'kma.getUltraSrtFcst', issued_at: '2026-08-03T01:30:00Z', fetched_at: '2026-08-03T01:46:00Z', quality: 'valid' as const, mode: 'live' as const };
  it('예보가 연결되지 않았으면 묶음을 만들지 않는다', () => { expect(forecastGroup(makeMockHome('ventilate_ok'))).toBeNull(); });
  it('시각·기온·강수를 한국 시각으로 쓰고 발표 시각을 밝힌다', () => {
    const group = forecastGroup(withForecast({ ...base, hours: [hour(3), hour(4, { temp_c: 28.4, pty: 1 })] }))!;
    expect(group.rows.map(r => [r.label, r.value])).toEqual([['오후 12시 예보', '27° · 습도 60% · 강수 없음'], ['오후 1시 예보', '28.4° · 습도 60% · 비']]);
    expect(group.source).toBe('기상청 초단기예보, 오전 10:30 발표');
  });
  it('빈 값은 0이나 강수 없음으로 바꾸지 않는다', () => {
    const group = forecastGroup(withForecast({ ...base, hours: [hour(3, { temp_c: null, humidity_pct: null }), hour(4, { temp_c: null, humidity_pct: null, pty: null })] }))!;
    expect(group.rows.map(r => r.value)).toEqual(['강수 없음', '자료 없음']);
    expect(group.rows[1].muted).toBe(true);
  });
  it.each(['missing', 'stale'] as const)('%s 예보는 값을 쓰지 않는다', quality => {
    const group = forecastGroup(withForecast({ ...base, quality, hours: [hour(3)] }))!;
    expect(group.rows).toEqual([{ key: 'forecast', label: '앞으로 6시간', value: '예보 자료 없음', muted: true }]);
  });
  it('시연 예보는 시연임을 밝히고, 근거 묶음의 끝은 그대로 집 안·동네다', () => {
    const home = withForecast({ ...base, source: 'demo', mode: 'demo', hours: [hour(3)] });
    expect(forecastGroup(home)!.source).toBe('시연 예보, 오전 10:30 발표');
    expect(evidenceGroups(home).at(-1)!.rows[0].key).toBe('indoor');
    expect(evidenceGroups(home).at(-2)!.rows[0].key).toMatch(/^forecast-/);
  });
});

// [v3] ThermalRuler → CompareBar(04 온도 비교). 같은 규칙을 새 컴포넌트에서 시험한다.
describe('CompareBar', () => {
  it('기본 범위는 10~30, 벗어나면 40° 폭', () => { expect(rulerRange([18, 21])).toEqual([10, 30]); expect(rulerRange([-9])).toEqual([-15, 25]); expect(rulerRange([34, 27])).toEqual([5, 45]); });
  it('집 안 값이 없으면 점을 하나만 그리고 집 안 온도 모름을 쓴다', () => {
    const { container } = render(<CompareBar outdoor={-9} indoor={null}/>);
    expect(container.querySelectorAll('.compare__dot')).toHaveLength(1);
    expect(screen.getByText('집 안 온도 모름')).toBeInTheDocument();
    expect(screen.getByText('바깥 -9도, 집 안 온도 모름')).toBeInTheDocument();
  });
  it('스크린리더 문장', () => { render(<CompareBar outdoor={18} indoor={21}/>); expect(screen.getByText('바깥 18도, 집 안 21도, 3도 차이')).toBeInTheDocument(); });
  it('1° 차이에서도 두 점이 겹치지 않는다(글자 줄은 낮은 값·차이·높은 값 순서로 양 끝 정렬)', () => {
    const x = (v: number) => ((v - 10) / 20) * 326;
    const [a, b] = separateDots(x(20), x(21), 326);
    expect(b - a).toBeGreaterThanOrEqual(14);
  });
  it('범위 밖 값은 막대 양 끝에 붙는다', () => {
    const [a, b] = separateDots(-40, 400, 320);
    expect(a).toBe(7); expect(b).toBe(313);
  });
});

describe('홈', () => {
  it('live에서는 시연 상황을 조회하거나 표시하지 않는다', () => {
    const fetcher = vi.fn(); vi.stubGlobal('fetch', fetcher);
    render(<ScenarioSelect meta={{ ...mockMeta, mode: 'live' }} current={null} onChanged={async () => {}} onError={() => {}}/>);
    expect(screen.queryByLabelText('시연 상황')).not.toBeInTheDocument(); expect(fetcher).not.toHaveBeenCalled();
  });
  it('live 공지 누락에도 특보 미연결과 4단계 기준을 표시한다', () => {
    const home = makeMockHome('ventilate_ok'); home.mode = 'live'; home.notices = [];
    renderHome(home, { ...mockMeta, mode: 'live' });
    expect(screen.getByText('기상청 폭염·한파 특보는 아직 연결되지 않았어요')).toBeInTheDocument();
    expect(screen.getByText('하절기 폭염 대응 4단계 기준')).toBeInTheDocument();
    expect(screen.getByText('시범 운영')).toBeInTheDocument();
  });
  it('실내 정보가 없으면 집 안 온도를 표시하지 않는다', () => {
    renderHome(makeMockHome('no_indoor'));
    expect(screen.getByRole('heading', { level: 1, name: '집 안은 지금 어떤가요?' })).toBeInTheDocument();
    expect(screen.getAllByText('집 안 온도 모름').length).toBeGreaterThan(0);
    expect(screen.queryByText(/집 안 -?\d/)).not.toBeInTheDocument();
  });
  it('환기 본문의 차이는 서버 값으로 계산한다', () => { expect(headline(makeMockHome('ventilate_ok')).body).toContain('3° 낮고'); });
  it('KEEP_SETTING 문구', () => { const h = makeMockHome('ventilate_ok'); h.recommendation.action_code = 'KEEP_SETTING'; expect(headline(h).title).toBe('지금은 특별히 바꿀 것이 없어요'); });
  // [v3] 근거는 홈의 접힘 행 대신 04 상세의 '판단 근거' 탭으로 옮겼다(qa-mapping.md).
  it('홈의 판단 근거는 상세 화면의 판단 근거 탭으로 간다', () => {
    renderHome(makeMockHome('dust_block'));
    expect(screen.getByRole('link', { name: '판단 근거' })).toHaveAttribute('href', '/home/now?tab=evidence');
    render(<MemoryRouter initialEntries={['/home/now?tab=evidence']}><HomeView view="now" home={makeMockHome('dust_block')} meta={{ ...mockMeta, demo_scenarios_enabled: false }} refresh={async () => {}} onError={() => {}}/></MemoryRouter>);
    expect(screen.getByRole('tab', { name: '판단 근거' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('바깥 값은 집 안 온도가 아니에요. 집 안 상태는 직접 입력한 값만 써요.')).toBeVisible();
  });
});

describe('응답 저장', () => {
  it('저장 중 중복 클릭을 막고 실패 재시도에는 같은 본문과 키를 사용한다', async () => {
    let reject!: (e: Error) => void;
    const fetcher = vi.fn().mockImplementationOnce(() => new Promise((_, no) => { reject = no; })).mockResolvedValueOnce(response({ response: 'done', reason: null })); vi.stubGlobal('fetch', fetcher);
    const home = makeMockHome('ventilate_ok'); home.recommendation.recommendation_id = 'recommendation-123';
    renderHome(home);
    fireEvent.click(screen.getByRole('button', { name: '했어요' }));
    expect(screen.getByRole('button', { name: '했어요' })).toBeDisabled(); expect(screen.getByRole('radio', { name: '더워요' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: '했어요' })); expect(fetcher).toHaveBeenCalledTimes(1);
    reject(new Error('connection lost'));
    fireEvent.click(await screen.findByRole('button', { name: '다시 시도' }));
    await waitFor(() => expect(screen.getByRole('button', { name: '했어요' })).toHaveAttribute('aria-pressed', 'true'));
    expect(screen.getByText('‘했어요’로 저장했어요')).toBeInTheDocument();
    const [first, second] = fetcher.mock.calls.map(c => c[1]);
    expect(first.body).toBe(second.body); expect(JSON.parse(first.body).idempotency_key).toBe('recommendation-123:action:done');
    expect(first.credentials).toBe('same-origin');
  });
  it('하기 어려워요 시트에서 이유를 골라 저장하고 시트를 닫는다', async () => {
    const fetcher = vi.fn().mockResolvedValue(response({ response: 'difficult', reason: 'cost_concern' })); vi.stubGlobal('fetch', fetcher);
    renderHome(makeMockHome('cold_alert'));
    const opener = screen.getByRole('button', { name: '하기 어려워요' });
    opener.focus(); fireEvent.click(opener);
    const dialog = screen.getByRole('dialog', { name: '어떤 점이 어려우세요?' });
    fireEvent.click(within(dialog).getByLabelText('요금이 걱정돼요'));
    fireEvent.click(within(dialog).getByRole('button', { name: '저장하기' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(JSON.parse(fetcher.mock.calls[0][1].body)).toMatchObject({ response: 'difficult', reason: 'cost_concern' });
    await waitFor(() => expect(opener).toHaveFocus());
  });
  it('다른 이유는 other로 저장한다(QA X6)', async () => {
    const fetcher = vi.fn().mockResolvedValue(response({ response: 'difficult', reason: 'other' })); vi.stubGlobal('fetch', fetcher);
    renderHome(makeMockHome('cold_alert'));
    fireEvent.click(screen.getByRole('button', { name: '하기 어려워요' }));
    fireEvent.click(screen.getByLabelText('다른 이유가 있어요'));
    fireEvent.click(screen.getByRole('button', { name: '저장하기' }));
    await waitFor(() => expect(fetcher).toHaveBeenCalled());
    expect(JSON.parse(fetcher.mock.calls[0][1].body).reason).toBe('other');
  });
  it('시트는 ESC로 닫힌다', () => {
    renderHome(makeMockHome('cold_alert'));
    fireEvent.click(screen.getByRole('button', { name: '하기 어려워요' }));
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
  it('서버가 반환한 내 응답을 복원한다', () => {
    const home = makeMockHome('cold_alert'); home.my_responses = { action: 'difficult', action_reason: 'cost_concern', comfort: 'cold' };
    renderHome(home);
    expect(screen.getByRole('button', { name: '하기 어려워요' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('radio', { name: '추워요' })).toHaveAttribute('aria-checked', 'true');
  });
});

describe('ComfortControl', () => {
  it('방향키로 포커스를 옮기고 Enter·클릭으로 고른다', () => {
    const onSelect = vi.fn();
    render(<><span id="l">체감</span><ComfortControl value={null} onSelect={onSelect} labelledBy="l"/></>);
    const hot = screen.getByRole('radio', { name: '더워요' });
    expect(screen.getByRole('radiogroup', { name: '체감' })).toBeInTheDocument();
    hot.focus(); fireEvent.keyDown(hot, { key: 'ArrowRight' });
    expect(screen.getByRole('radio', { name: '딱 좋아요' })).toHaveFocus();
    fireEvent.click(screen.getByRole('radio', { name: '딱 좋아요' }));
    expect(onSelect).toHaveBeenCalledWith('ok');
  });
});

describe('내 기록', () => {
  it('추천 단위로 응답·체감을 묶는다', () => {
    const entries = toEntries([
      { type: 'comfort', id: 'c1', occurred_at: '2026-10-26T10:25:00Z', recommendation_id: 'r1', feeling: 'ok' },
      { type: 'action', id: 'a1', occurred_at: '2026-10-26T10:22:00Z', recommendation_id: 'r1', response: 'done' },
      { type: 'recommendation', id: 'r1', occurred_at: '2026-10-26T10:20:00Z', recommendation_id: 'r1', action_code: 'VENTILATE' },
      { type: 'comfort', id: 'c0', occurred_at: '2026-10-25T12:00:00Z', feeling: 'cold' },
    ]);
    expect(entries).toEqual([
      expect.objectContaining({ title: '창문 열기 안내', summary: '했어요. 집 안은 딱 좋아요.' }),
      expect.objectContaining({ title: '집 안 상태 확인', summary: '추워요' }),
    ]);
  });
});

describe('세션과 설정', () => {
  it('home AUTH_REQUIRED면 시작 화면(참여 코드 시트)으로 이동한다', async () => {
    vi.stubGlobal('fetch', vi.fn((path: string) => Promise.resolve(path.endsWith('/meta') ? response(mockMeta) : response({ error: { code: 'AUTH_REQUIRED', message: '세션 만료' } }, 401))));
    render(<MemoryRouter initialEntries={['/home']}><App/></MemoryRouter>);
    // [참여 코드 로그인] 만료 문구 대신 이 화면으로 돌아오고, 같은 코드로 다시 들어가면 기록이 이어진다
    expect(await screen.findByRole('heading', { name: '참여 코드를 입력해 주세요' })).toBeInTheDocument();
  });
  it('관리자 AUTH_REQUIRED면 비밀번호 화면을 보여 준다', async () => {
    vi.stubGlobal('fetch', vi.fn((path: string) => Promise.resolve(path.endsWith('/meta') ? response(mockMeta) : response({ error: { code: 'AUTH_REQUIRED', message: '인증 필요' } }, 401))));
    render(<MemoryRouter initialEntries={['/admin']}><App/></MemoryRouter>);
    expect(await screen.findByLabelText('비밀번호')).toBeInTheDocument();
  });
  it('기존 가구를 불러와 5단계를 거쳐 PATCH로 저장한다 (5단계: 전기요금 따로 내는지)', async () => {
    const home = makeMockHome('ventilate_ok');
    const fetcher = vi.fn((path: string, init?: RequestInit) => Promise.resolve(path.endsWith('/meta') ? response({ ...mockMeta, mode: 'live' }) : path.endsWith('/home') ? response(home) : response(init && home.household)));
    vi.stubGlobal('fetch', fetcher);
    render(<MemoryRouter initialEntries={['/setup?edit=1']}><App/></MemoryRouter>);
    expect(await screen.findByLabelText(/^잘 모르겠어요/)).toBeChecked();
    for (let i = 0; i < 4; i++) fireEvent.click(screen.getByRole('button', { name: '다음' }));
    expect(screen.getByRole('heading', { name: ko.setup.electricity.title })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '저장하고 안내 보기' })).toBeDisabled();
    fireEvent.click(screen.getByLabelText(ko.options.pays_electricity_separately.yes));
    fireEvent.click(screen.getByRole('button', { name: '저장하고 안내 보기' }));
    await waitFor(() => expect(fetcher.mock.calls.some(([, init]) => init?.method === 'PATCH')).toBe(true));
    const call = fetcher.mock.calls.find(([, init]) => init?.method === 'PATCH')!;
    expect(JSON.parse(call[1]!.body as string)).toEqual({ dong_code: null, has_cooling: 'unknown', heating_type: 'unknown', housing_type: 'unknown', pays_electricity_separately: 'yes' });
  });
});

describe('AdminTable', () => {
  it('빈 값은 흐린 –, 하기 어려워요만 거르기', async () => {
    const { AdminTable } = await import('./components/Admin');
    const { useState } = await import('react');
    function Harness({ rows }: { rows: Parameters<typeof AdminTable>[0]['rows'] }) { const [only, setOnly] = useState(false); return <AdminTable rows={rows} onlyDifficult={only} onFilter={setOnly}/>; }
    render(<Harness rows={[
      { household: 'H-03', dong: '행궁동', last: '창문 열기', response: '했어요', difficult: false, reason: null, feeling: '딱 좋아요', at: '오후 7:22' },
      { household: 'H-07', dong: '행궁동', last: '창문 열기', response: '하기 어려워요', difficult: true, reason: '창문을 열기 어려워요', feeling: null, at: '오후 7:18' },
    ]}/>);
    expect(screen.getAllByRole('row')).toHaveLength(3);
    expect(screen.getAllByText('–', { selector: 'td' }).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: '하기 어려워요만' }));
    expect(screen.getAllByRole('row')).toHaveLength(2);
  });
});

// D-025: 경기기후플랫폼 더위 강도 등급과 [4단계] 무더위쉼터 안내
describe('지역 열환경과 무더위쉼터', () => {
  const withGrade = (patch = {}) => {
    const home = makeMockHome('ventilate_ok');
    home.household.dong_code = '4111574000';
    home.region_context = {
      status: '완료', display_text: '우리 동네 더위 강도', indicator: '폭염 시 더위 강도 등급',
      value: 7, unit: '등급(1~10)', direction: 'unconfirmed', source: 'ggclimate',
      sample_count: 21, nodata_count: 4, summary_method: 'median', value_min: 3, value_max: 9,
      ...patch,
    };
    return home;
  };

  it('등급 방향이 미확인이면 기준 확인 중 배지를 함께 보여 준다', () => {
    const rows = evidenceGroups(withGrade()).flatMap(g => g.rows);
    const region = rows.find(r => r.key === 'region');
    expect(region?.value).toBe('7등급(1~10)');
    expect(region?.flag).toBe('기준 확인 중');
  });

  it('[D-045] 등급이 높을수록 더운 것으로 확인되면 그 뜻을 배지로 보여 준다', () => {
    const rows = evidenceGroups(withGrade({ direction: 'higher_is_worse' })).flatMap(g => g.rows);
    expect(rows.find(r => r.key === 'region')?.flag).toBe('높을수록 더움');
  });

  it('한 점이 아니라 여러 지점 요약임을 밝히고, 실외 값임을 알린다', () => {
    const note = evidenceGroups(withGrade()).at(-1)?.source ?? '';
    expect(note).toContain('주변 25곳 중 21곳 중앙값');
    expect(note).toContain('자료 없음 4곳');
    expect(note).toContain('실외 더위 강도');
  });

  it('자료가 없으면 준비 중으로 두고 등급을 지어내지 않는다', () => {
    const rows = evidenceGroups(makeMockHome('ventilate_ok')).flatMap(r => r.rows);
    expect(rows.find(r => r.key === 'region')?.value).toBe('준비 중');
  });

  it('쉼터 목록이 있으면 이름·거리·에어컨 수·전화를 보여 준다', () => {
    const home = withGrade();
    home.recommendation.action_code = 'GO_SHELTER';
    home.shelters = [{ name: '행궁동 경로당', road_address: '정조로 1', aircon_count: 2, night_open: true, holiday_open: false, manager_tel: '031-000-0000', distance_km: 0.4 }];
    renderHome(home);
    expect(screen.getByText('가까운 무더위쉼터')).toBeInTheDocument();
    expect(screen.getByText(/행궁동 경로당/)).toBeInTheDocument();
    expect(screen.getByText(/0\.4km/)).toBeInTheDocument();
    expect(screen.getByText(/에어컨 2대/)).toBeInTheDocument();
    expect(screen.getByText(/야간 개방/)).toBeInTheDocument();
    expect(screen.queryByText(/휴일 개방/)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: '행궁동 경로당에 전화하기' })).toHaveAttribute('href', 'tel:031-000-0000');
  });

  it('쉼터가 없으면 그 자리를 비워 둔다', () => {
    renderHome(withGrade());
    expect(screen.queryByText('가까운 무더위쉼터')).not.toBeInTheDocument();
  });
});

// D-026: 체감형 '안심·절약 기록' 리포트
describe('안심·절약 기록 리포트', () => {
  const base = {
    report_version: 'report-test', period_days: 30,
    ventilation_done_count: 3, saved_cooling_minutes: 180, saved_won: null, tariff_confirmed: false,
    protected_minutes: 120, protective_done_count: 2,
    comfort_total: 6, comfort_ok_count: 3, comfort_ok_rate: 0.5, hot_to_ok_count: 2,
  };

  it('분을 시간으로 읽기 쉽게 바꾼다', () => {
    expect(durationText(180)).toBe('3시간');
    expect(durationText(95)).toBe('1시간 35분');
    expect(durationText(40)).toBe('40분');
    expect(durationText(0)).toBe('0분');
  });

  it('요금 환산 근거가 없으면 금액 대신 기준 확인 중을 보여 준다', () => {
    render(<ReportCard report={base}/>);
    expect(screen.getByText('요금 환산 기준 확인 중')).toBeInTheDocument();
    expect(screen.queryByText(/원 아낀/)).not.toBeInTheDocument();
    expect(screen.getByText('3시간')).toBeInTheDocument();  // 시간은 그대로 보여 준다
    expect(screen.getByText('환기 3번 실천')).toBeInTheDocument();
  });

  it('근거가 확정되면 금액을 보여 준다', () => {
    render(<ReportCard report={{ ...base, saved_won: 12345, tariff_confirmed: true }}/>);
    expect(screen.getByText('약 12,345원 아낀 것으로 보여요')).toBeInTheDocument();
  });

  it('[D-030] 금액의 근거를 밝히고, 가정값이면 우리 집 값으로 계산하기를 권한다', () => {
    const edit = vi.fn();
    const money = { ...base, saved_won: 12345, tariff_confirmed: true };
    const { rerender } = render(<ReportCard report={{ ...money, tariff_basis: 'assumed' }} onEditTariff={edit}/>);
    expect(screen.getByText(ko.history.report.assumption)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: ko.history.report.editTariff }));
    expect(edit).toHaveBeenCalledTimes(1);
    rerender(<ReportCard report={{ ...money, tariff_basis: 'partial' }} onEditTariff={edit}/>);
    expect(screen.getByText(ko.history.report.basisPartial)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: ko.history.report.editTariff })).toBeInTheDocument();
    rerender(<ReportCard report={{ ...money, tariff_basis: 'household' }} onEditTariff={edit}/>);
    expect(screen.getByText(ko.history.report.basisHousehold)).toBeInTheDocument();
    expect(screen.queryByText(ko.history.report.assumption)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: ko.history.report.editTariff })).not.toBeInTheDocument();
  });

  it('[D-030] 금액이 없으면 근거 문구도 계산하기 버튼도 보이지 않는다', () => {
    render(<ReportCard report={base} onEditTariff={() => {}}/>);
    expect(screen.queryByText(ko.history.report.assumption)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: ko.history.report.editTariff })).not.toBeInTheDocument();
  });

  it('건강 보호 시간과 쾌적 전환을 보여 준다', () => {
    render(<ReportCard report={base}/>);
    expect(screen.getByText('2시간')).toBeInTheDocument();
    expect(screen.getByText('50%')).toBeInTheDocument();
    expect(screen.getByText('더워요 → 딱 좋아요 2번')).toBeInTheDocument();
  });

  it('체감 응답이 없으면 0%로 단정하지 않는다', () => {
    render(<ReportCard report={{ ...base, comfort_total: 0, comfort_ok_count: 0, comfort_ok_rate: null, hot_to_ok_count: 0 }}/>);
    expect(screen.queryByText('0%')).not.toBeInTheDocument();
    expect(screen.getByText('아직 체감을 남기지 않으셨어요')).toBeInTheDocument();
  });

  it('기록이 하나도 없으면 빈 상태를 보여 준다', () => {
    render(<ReportCard report={{ ...base, ventilation_done_count: 0, protective_done_count: 0, comfort_total: 0, comfort_ok_rate: null }}/>);
    expect(screen.getByText('아직 계산할 기록이 없어요.')).toBeInTheDocument();
  });
});

// D-027: 쉼터 안내가 필요한데 목록이 비면 '준비 중'을 밝힌다 (조용히 숨기지 않는다)
describe('쉼터 목록이 없을 때', () => {
  it('GO_SHELTER 인데 목록이 비면 준비 중을 보여 준다', () => {
    const home = makeMockHome('ventilate_ok');
    home.household.dong_code = '4111574000';
    home.recommendation.action_code = 'GO_SHELTER';
    home.shelters = [];
    renderHome(home);
    expect(screen.getByText('가까운 무더위쉼터 안내는 준비 중이에요. 주변에 도움을 요청해 주세요.')).toBeInTheDocument();
  });

  it('쉼터 안내 상황이 아니면 그 자리를 비워 둔다', () => {
    const home = makeMockHome('ventilate_ok');
    home.shelters = [];
    renderHome(home);
    expect(screen.queryByText('가까운 무더위쉼터')).not.toBeInTheDocument();
  });
});
