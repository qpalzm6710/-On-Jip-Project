// [참여 코드 로그인 디자인 v1] 01 시작 아래 흰 시트. 실제 입력은 보이지 않는 칸 하나가 받고,
// 6칸은 보여 주기만 한다(붙여넣기·one-time-code 자동 완성이 그대로 된다).
import { useId, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ApiError, api, authRequired, messageOf } from '../api';
import type { Mode } from '../contracts';
import { ko } from '../copy/ko';

export const CODE_LENGTH = 6;
/** 소문자는 대문자로, 공백·하이픈 등 영문·숫자 밖의 글자는 지운다. */
export const normalizeCode = (raw: string) => raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CODE_LENGTH);

type Problem = null | 'wrong' | 'locked' | { message: string };

export function LoginSheet({ mode }: { mode: Mode }) {
  const navigate = useNavigate();
  const [code, setCode] = useState('');
  const [focused, setFocused] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const id = useId();
  const full = code.length === CODE_LENGTH;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!full || busy) return;
    setBusy(true); setProblem(null);
    try {
      await api('/api/v1/session', 'POST', { code });
    } catch (err) {
      setProblem(err instanceof ApiError && err.status === 429 ? 'locked' : authRequired(err) ? 'wrong' : { message: messageOf(err) });
      setBusy(false);
      return;
    }
    // 코드가 맞으면: 등록된 가구는 홈, 아직 등록 전이면 설정 4단계
    try { await api('/api/v1/households/current'); navigate('/home', { replace: true }); }
    catch (err) { if (authRequired(err)) navigate('/setup'); else { setProblem({ message: messageOf(err) }); setBusy(false); } }
  }

  const error = problem !== null;
  const message = problem === 'wrong' ? ko.login.wrong : problem === 'locked' ? ko.login.locked : problem ? problem.message : ko.login.hint;
  const next = focused ? Math.min(code.length, CODE_LENGTH - 1) : -1;
  return <section className="login" aria-labelledby={`${id}-title`}>
    <h2 id={`${id}-title`} className="login__title">{ko.login.title}</h2>
    <p className="login__lead">{ko.login.lead}</p>
    <form onSubmit={e => void submit(e)}>
      <div className={`login__code${error ? ' is-error' : ''}`}>
        <div className="login__cells" aria-hidden="true">
          {Array.from({ length: CODE_LENGTH }, (_, i) => <span key={i} className={`login__cell${i === next ? ' is-next' : ''}${i === next && !full ? ' has-caret' : ''}`}>{code[i] ?? ''}</span>)}
        </div>
        <input className="login__input" type="text" inputMode="text" autoComplete="one-time-code" autoCapitalize="characters" autoCorrect="off" spellCheck={false}
          aria-label={ko.login.inputLabel} aria-describedby={`${id}-msg`} aria-invalid={error || undefined} value={code} disabled={busy}
          onChange={e => { setCode(normalizeCode(e.target.value)); setProblem(null); }}
          onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}/>
      </div>
      <p id={`${id}-msg`} className={`login__msg${error ? ' is-error' : ''}`} aria-live="polite">{message}</p>
      <button className="login__submit" type="submit" disabled={!full || busy}>{busy ? ko.login.submitting : ko.login.submit}</button>
    </form>
    <div className="login__links">
      <button className="login__link" type="button" aria-expanded={helpOpen} aria-controls={`${id}-help`} onClick={() => setHelpOpen(!helpOpen)}>{ko.login.lost}</button>
      {mode === 'demo' && <Link className="login__link" to="/setup">{ko.login.demo}</Link>}
    </div>
    <div id={`${id}-help`} className="login__help" hidden={!helpOpen}><b>{ko.login.lostTitle}</b><br/>{ko.login.lostText}</div>
    <p className="login__foot">{ko.login.foot}</p>
  </section>;
}
