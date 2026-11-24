// /interests: 우리 집 설정에서 관심 정보를 바꾼다. 이 기기에만 저장한다.
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, IconButton, ModePill } from '../components/basics';
import type { MetaOut } from '../contracts';
import { ko } from '../copy/ko';
import { oj } from '../onjip/copy';
import { InterestsPicker } from '../onjip/InterestsPicker';
import { type InfoKey } from '../onjip/info';
import { readLocal, writeLocal } from '../onjip/store';

export function InterestsPage({ meta }: { meta: MetaOut }) {
  const navigate = useNavigate();
  const [picks, setPicks] = useState<InfoKey[]>(() => readLocal().interests ?? []);
  return <div className="v3-page setup">
    <ModePill mode={meta.mode}/>
    <header className="setup__head"><IconButton icon="back" label={ko.common.back} onClick={() => navigate('/settings')}/></header>
    <main id="main" tabIndex={-1} className="setup__main">
      <div className="page-title"><h1 className="oj-title">{oj.interests.title}</h1><p className="oj-lead">{oj.interests.lead}</p></div>
      <InterestsPicker value={picks} onChange={setPicks}/>
      <div className="setup__spacer"/>
      <Button onClick={() => { writeLocal({ interests: picks }); navigate('/settings'); }}>{oj.interests.save}</Button>
    </main>
  </div>;
}
