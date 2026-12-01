// /demo/compare: 시연 전용 "같은 날씨, 다른 처방" 비교 화면 (D-076).
// 2026-08-08 수원 기상 기록의 같은 시각에, A집(노후·최상층·남향)과 B집(신축·중간층·북향)에
// 시온이 실제로 내는 안내를 나란히 보여 준다. 판단은 서버가 홈 화면과 같은 엔진·기준으로 낸다
// (이 화면은 판단을 정하지 않는다). APP_MODE=demo에서만 동작한다.
import { useCallback, useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { api, messageOf } from '../api';
import { Button, DataStatus, ModePill } from '../components/basics';
import { Logo } from '../components/Logo';
import type { DemoCompareOut, MetaOut } from '../contracts';
import { ko } from '../copy/ko';
import { oj } from '../onjip/copy';

const LEVEL_LABEL: Record<string, string> = { low: '낮음', mid: '보통', high: '높음' };
const hourLabel = (h: number) => `${h < 12 ? '오전' : '오후'} ${h % 12 === 0 ? 12 : h % 12}시`;
const HOUR_HINT: Record<number, string> = { 14: '한낮', 17: '해 질 무렵', 21: '밤' };

export function DemoComparePage({ meta }: { meta: MetaOut }) {
  const [hour, setHour] = useState<number>(17);
  const [data, setData] = useState<DemoCompareOut>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (targetHour: number) => {
    setLoading(true);
    setError('');
    try {
      setData(await api<DemoCompareOut>(`/api/v1/demo/compare?hour=${targetHour}`));
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (meta.mode === 'demo') void load(hour);
  }, [meta.mode, hour, load]);

  if (meta.mode !== 'demo') return <Navigate to="/home" replace/>;

  return <div className="v3-page warm demo-compare">
    <ModePill mode={meta.mode}/>
    <main id="main" tabIndex={-1} className="home__main warm__main">
      <header className="wm-top">
        <span className="wm-logo"><Logo size="sm"/></span>
        <Link to="/home" className="wm-link">홈으로 돌아가기</Link>
      </header>

      <section className="dc-hero" aria-labelledby="dc-title">
        <p className="dc-kicker">공공데이터 라스트마일 · 비교 시연</p>
        <h1 id="dc-title" className="wm-title">같은 날씨, 다른 처방</h1>
        <p className="wm-note">
          기존 날씨 앱은 같은 동네의 모든 집에 똑같은 바깥 기온만 보여줍니다. 시온은 별도 센서 없이
          준공연대·층수·창문 향을 반영해 우리 집에 맞는 행동을 다르게 제안합니다.
        </p>
      </section>

      {error && <DataStatus title={ko.common.serverError} text={error}><Button variant="secondary" onClick={() => void load(hour)}>{ko.common.retry}</Button></DataStatus>}
      {loading && !data && <p role="status" className="wm-loading">{oj.home.loading}</p>}

      {data && <>
        <section className="dc-weather-box" aria-label="기존 날씨 앱 기준">
          <div className="dc-weather-box__head">
            <span className="dc-badge">기존 날씨 앱 (동일 외기)</span>
            <span className="dc-date">{data.region_label} · {data.date_label}</span>
          </div>
          <div className="dc-weather-box__body">
            <p className="dc-temp">{data.weather_app_temp_c.toFixed(1)}°C</p>
            <p className="dc-temp-sub">{hourLabel(data.hour_kst)} 기준 · A집과 B집에 같은 바깥 기온만 표시</p>
          </div>
          <div className="dc-hours" role="group" aria-label="시연 시각 선택">
            {data.available_hours.map(h => (
              <button
                key={h}
                type="button"
                className={`wm-chip${hour === h ? ' is-active' : ''}`}
                aria-pressed={hour === h}
                disabled={loading}
                onClick={() => setHour(h)}
              >
                {hourLabel(h)}{HOUR_HINT[h] ? ` (${HOUR_HINT[h]})` : ''}
              </button>
            ))}
          </div>
        </section>

        <section className="dc-grid" aria-label="A집과 B집 시온 권고 비교">
          {data.houses.map(house => {
            // 카드 색은 집 이름이 아니라 실제 판단으로 정한다(환기 = 시원한 색, 열기 차단 = 경고, 그 밖 = 중립).
            const tone = house.action_code === 'VENTILATE' ? 'vent' : house.action_code === 'BLOCK_HEAT' ? 'warn' : 'neutral';
            return (
              <article key={house.key} className={`dc-card dc-card--${tone}`}>
                <div className="dc-card__top">
                  <span className="dc-card__key">{house.name}</span>
                  <span className="dc-card__level">열환경 {LEVEL_LABEL[house.thermal_level] ?? house.thermal_level}(추정)</span>
                </div>
                <p className="dc-card__profile">{house.profile_label}</p>
                <p className="dc-card__action">{house.action_label}</p>
                <p className="dc-card__headline">{house.headline}</p>
                <p className="dc-card__basis">{house.temperature_basis}</p>
                <p className="dc-card__reason">{house.reason_summary}</p>
                {house.measure_suggested && (
                  <p className="dc-card__safety">집 안 온도를 한 번 재 주세요. 냉방·위험 판단은 직접 잰 온도와 체감 응답으로만 해요.</p>
                )}
                {house.relative_cooler_than_a_c !== null && house.relative_cooler_than_a_c !== undefined && (
                  <p className="dc-card__diff">모델 추정으로는 A집보다 약 {house.relative_cooler_than_a_c}°C 덜 더워요</p>
                )}
              </article>
            );
          })}
        </section>

        <section className="dc-principles" aria-label="시온의 기술 및 안전 설계 원칙">
          <div className="dc-principle">
            <h2>센서 없이 추정해요</h2>
            <p>{data.zero_hardware_note}</p>
          </div>
          <div className="dc-principle">
            <h2>틀리더라도 권하지 않는 쪽으로</h2>
            <p>{data.safety_principle_note}</p>
          </div>
          <div className="dc-principle">
            <h2>시연 자료에 대해</h2>
            <p>{data.assumption_note}</p>
            <p className="dc-rule">판단 기준 {data.rule_version}</p>
          </div>
        </section>
      </>}
    </main>
  </div>;
}
