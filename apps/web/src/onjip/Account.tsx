// 시작 흐름의 계정 단계: 회원가입 · 로그인 · 비밀번호 다시 정하기 (D-050, D-059).
// 받는 것은 아이디·비밀번호·이메일뿐이다. 오류 문구는 서버가 준 것을 그대로 보여 준다.
import { useId, useState, type FormEvent } from 'react';
import { api, messageOf } from '../api';
import { Button } from '../components/basics';
import { Logo } from '../components/Logo';
import type { AccountOut } from '../contracts';
import { oc } from './connect-copy';
import { checkPassword } from './password';

type View = 'signup' | 'login' | 'reset';

function Field({ label, hint, ...input }: { label: string; hint?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  return <div className="gl-field">
    <label htmlFor={id} className="gl-field__label">{label}</label>
    <div className="gl-field__row"><input id={id} aria-describedby={hint ? `${id}-hint` : undefined} {...input}/></div>
    {hint && <p id={`${id}-hint`} className="gl-hint">{hint}</p>}
  </div>;
}

/** 걸린 규칙 하나를 문장으로 */
function pwMessage(table: Record<string, string | ((n: number) => string)>, problem: string, minLength: number): string {
  const m = table[problem];
  return typeof m === 'function' ? m(minLength) : (m ?? '');
}

export function AccountStep({ onSignedIn, resetAvailable = false }: { onSignedIn: (account: AccountOut) => void; resetAvailable?: boolean }) {
  const t = oc.account;
  const [view, setView] = useState<View>('login'); // 카카오톡처럼 아이디·로그인이 먼저, 계정 만들기는 그 아래 버튼
  const [age14, setAge14] = useState(false); // 만 14세 이상 확인(D-066). 서버가 다시 확인하고 확인 시각을 계정에 남긴다
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [pwTouched, setPwTouched] = useState(false);
  const [keep, setKeep] = useState(true); // 로그인 유지. 지금 서버는 늘 오래 유지한다(30일). 끄면 'remember: false'를 함께 보내고, 서버가 받으면 브라우저를 닫을 때까지만 유지한다
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError('');
    try {
      const account = view === 'signup'
        ? await api<AccountOut>('/api/v1/accounts', 'POST', { login_id: loginId, password, email, age_over_14: age14 })
        : await api<AccountOut>('/api/v1/login', 'POST', { login_id: loginId, password, remember: keep });
      onSignedIn(account);
    } catch (e) { setError(messageOf(e)); }
    finally { setBusy(false); }
  }

  if (view === 'reset') return <ResetForm initialId={loginId} onDone={message => { setNotice(message); setPassword(''); setView('login'); }} onBack={() => setView('login')}/>;

  const signup = view === 'signup';
  const pw = signup ? checkPassword(password, loginId) : null;
  const ready = loginId.trim().length >= 4 && (signup ? !!pw?.ok : password.length >= 1) && (!signup || (email.includes('@') && age14));
  return <main id="main" tabIndex={-1} className="setup__main">
    {signup
      ? <>
        <button type="button" className="acc__back" onClick={() => { setView('login'); setError(''); }}>{t.backToLogin}</button>
        <div className="page-title"><h1 className="type-title">{t.signupTitle}</h1><p className="type-body text-sub">{t.lead}</p></div>
      </>
      : <div className="acc__logo"><h1 className="sr-only">{t.loginTitle}</h1><Logo size="lg"/></div>}
    {notice && <p role="status" className="type-caption">{notice}</p>}
    <form className="stack-lg" onSubmit={e => void submit(e)} noValidate>
      <Field label={t.loginId} hint={signup ? t.loginIdHint : undefined} type="text" autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={20} value={loginId} onChange={e => setLoginId(e.target.value.toLowerCase().replace(/\s/g, ''))} disabled={busy}/>
      <Field label={t.password} hint={signup ? t.passwordHint : undefined} type="password" autoComplete={signup ? 'new-password' : 'current-password'} maxLength={72} value={password} onChange={e => setPassword(e.target.value)} onBlur={() => setPwTouched(true)} disabled={busy}/>
      {signup && pwTouched && password.length > 0 && pw && !pw.ok && <p className="gl-hint" role="status">{pwMessage(t.pwProblems, pw.problems[0]!, pw.minLength)}</p>}
      {signup && <Field label={t.email} hint={t.emailHint} type="email" autoComplete="email" inputMode="email" maxLength={254} value={email} onChange={e => setEmail(e.target.value)} disabled={busy}/>}
      {signup && <label className="acc-age"><input type="checkbox" checked={age14} onChange={e => setAge14(e.target.checked)} disabled={busy}/><span>{t.age14}</span></label>}
      {signup && <p className="gl-hint">{t.age14Hint}</p>}
      {!signup && <label className="acc-age acc-keep"><input type="checkbox" checked={keep} onChange={e => setKeep(e.target.checked)} disabled={busy}/><span>{t.keepLogin}</span></label>}
      {error && <p role="alert" className="status-error">{error}</p>}
      <div className="stack">
        {signup && !ready && <ul className="acc-need" aria-label={t.needTitle}>
          <li data-ok={loginId.trim().length >= 4}>{t.needId}</li><li data-ok={!!pw?.ok}>{t.needPassword}</li><li data-ok={email.includes('@')}>{t.needEmail}</li><li data-ok={age14}>{t.needAge14}</li>
        </ul>}
        <Button type="submit" disabled={!ready || busy}>{busy ? t.busy : signup ? t.signup : t.login}</Button>
        {/* D-069: 재설정 메일을 보낼 수 없는 동안에는 '보냈어요'라고 하지 않고 준비 중임을 알린다 */}
        {!signup && <Button variant="secondary" onClick={() => { setView('signup'); setError(''); setNotice(''); }}>{t.signup}</Button>}
        {!signup && <Button variant="text" onClick={() => { setError(''); if (resetAvailable) setView('reset'); else setNotice(t.resetUnavailable); }}>{t.forgot}</Button>}
        {signup && <p className="type-caption text-sub" style={{ textAlign: 'center' }}>{t.notCollected}</p>}
      </div>
    </form>
  </main>;
}

function ResetForm({ initialId, onDone, onBack }: { initialId: string; onDone: (message: string) => void; onBack: () => void }) {
  const t = oc.reset, a = oc.account;
  const [loginId, setLoginId] = useState(initialId);
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [token, setToken] = useState('');
  const [password, setPassword] = useState('');
  const [pwTouched, setPwTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function run(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError('');
    try {
      if (!sent) { await api('/api/v1/password-reset', 'POST', { login_id: loginId, email }); setSent(true); }
      else { await api('/api/v1/password-reset/confirm', 'POST', { token: token.trim(), new_password: password }); onDone(t.done); }
    } catch (e) { setError(messageOf(e)); }
    finally { setBusy(false); }
  }
  const ready = sent ? token.trim().length > 0 && checkPassword(password, loginId).ok : loginId.trim().length >= 4 && email.includes('@');
  return <main id="main" tabIndex={-1} className="setup__main">
    <div className="page-title"><h1 className="type-title">{t.title}</h1><p className="type-body text-sub">{sent ? t.sent : t.lead}</p></div>
    <form className="stack-lg" onSubmit={e => void run(e)} noValidate>
      {!sent ? <>
        <Field label={a.loginId} type="text" autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={20} value={loginId} onChange={e => setLoginId(e.target.value)} disabled={busy}/>
        <Field label={a.email} type="email" autoComplete="email" inputMode="email" maxLength={254} value={email} onChange={e => setEmail(e.target.value)} disabled={busy}/>
      </> : <>
        <Field label={t.code} type="text" autoComplete="one-time-code" spellCheck={false} maxLength={128} value={token} onChange={e => setToken(e.target.value)} disabled={busy}/>
        <Field label={t.newPassword} hint={a.passwordHint} type="password" autoComplete="new-password" maxLength={72} value={password} onChange={e => setPassword(e.target.value)} onBlur={() => setPwTouched(true)} disabled={busy}/>
        {pwTouched && password.length > 0 && !checkPassword(password, loginId).ok && <p className="gl-hint" role="status">{pwMessage(a.pwProblems, checkPassword(password, loginId).problems[0]!, checkPassword(password, loginId).minLength)}</p>}
      </>}
      {error && <p role="alert" className="status-error">{error}</p>}
      <div className="stack">
        <Button type="submit" disabled={!ready || busy}>{busy ? a.busy : sent ? t.confirm : t.request}</Button>
        <Button variant="text" onClick={onBack}>{t.back}</Button>
      </div>
    </form>
  </main>;
}
