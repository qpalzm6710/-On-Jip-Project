// /start: 01 시작. 로고·소개 두 줄 아래에 참여 코드 시트를 올린다(참여 코드 로그인 디자인 v1).
// [QA X2] 유효한 가구 세션이 있으면 /home으로 보낸다. 세션이 만료되어 돌아와도 같은 시트를 보인다.
import { useEffect, useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { api } from '../api';
import { ModePill } from '../components/basics';
import { LoginSheet } from '../components/LoginSheet';
import { SKYLINE } from '../components/SceneCard';
import type { MetaOut } from '../contracts';
import { ko } from '../copy/ko';

export function StartPage({ meta }: { meta: MetaOut }) {
  const expired = !!(useLocation().state as { expired?: boolean } | null)?.expired;
  const [session, setSession] = useState<'checking' | 'none' | 'valid'>(expired ? 'none' : 'checking');
  useEffect(() => { if (!expired) api('/api/v1/households/current').then(() => setSession('valid'), () => setSession('none')); }, [expired]);
  if (session === 'valid') return <Navigate to="/home" replace/>;
  return <div className="start">
    <ModePill mode={meta.mode} tone="start"/>
    <main id="main" tabIndex={-1} className="start__main">
      <div className="start__brand">
        <h1 className="start__wordmark"><span className="logo" aria-hidden="true"/><span className="type-display">{ko.brand}</span></h1>
        <p className="type-subhead start__intro">{ko.start.intro[0]}<br/>{ko.start.intro[1]}</p>
      </div>
      {/* 스카이라인은 시트 바로 위에 붙여 하늘 그림이 시트에 가려지지 않게 한다 */}
      <div className="start__art" aria-hidden="true">
        <svg className="start__skyline" viewBox="0 0 300 120" preserveAspectRatio="none" focusable="false">
          <path d={SKYLINE}/>
        </svg>
        {/* Figma 19:5~19:8 창문 불빛: 가로 %, 아래에서 px */}
        {[[22, 112], [38, 136], [67, 124], [82, 98]].map(([x, b]) => <span key={x} className="start__light" style={{ left: `${x}%`, bottom: b }}/>)}
      </div>
      {session === 'checking'
        ? <section className="login login--checking"><p role="status" className="type-body text-sub">{ko.common.loading}</p></section>
        : <LoginSheet mode={meta.mode}/>}
    </main>
  </div>;
}
