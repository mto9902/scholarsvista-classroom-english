import { useState, type FormEvent } from 'react';
import { tileBg } from '../audio/sound';
import { HeaderBar } from './HeaderBar';

interface LoginScreenProps {
  onLogin: (username: string, password: string) => Promise<void>;
}

export function LoginScreen({ onLogin }: LoginScreenProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submitCredentials(u: string, p: string) {
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      await onLogin(u, p);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not sign in.');
    } finally {
      setBusy(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void submitCredentials(username, password);
  }

  function quickLogin(u: string, p: string) {
    setUsername(u);
    setPassword(p);
    void submitCredentials(u, p);
  }

  return (
    <>
      <HeaderBar
        left={<span className="brand">Classroom English</span>}
        center="ScholarsVista"
      />
      <main>
        <section className="loginWrap" aria-label="Sign in">
          <div className="loginBrand">
            <div className="scene compact" aria-hidden="true">
              <div className="board" style={tileBg(1)} />
            </div>
            <div>
              <h1>Sign in</h1>
              <p lang="ko">학생 또는 관리자 계정으로 로그인하세요.</p>
            </div>
          </div>

          <form className="loginCard" onSubmit={handleSubmit} noValidate>
            <label className="field">
              <span>Username</span>
              <input
                type="text"
                name="username"
                autoComplete="username"
                value={username}
                onChange={e => setUsername(e.target.value)}
                placeholder="student or admin"
                disabled={busy}
              />
            </label>
            <label className="field">
              <span>Password</span>
              <input
                type="password"
                name="password"
                autoComplete="current-password"
                value={password}
                onChange={e => setPassword(e.target.value)}
                placeholder="Enter password"
                disabled={busy}
              />
            </label>
            {error && <p className="formError" role="alert">{error}</p>}
            <button type="submit" className="choice dark loginSubmit" disabled={busy}>
              {busy ? 'Signing in…' : 'Sign in'}
            </button>
          </form>

          <div className="demoRow">
            <button
              type="button"
              className="demoBtn"
              disabled={busy}
              onClick={() => quickLogin('student', 'student123')}
            >
              Student demo
            </button>
            <button
              type="button"
              className="demoBtn"
              disabled={busy}
              onClick={() => quickLogin('admin', 'admin123')}
            >
              Admin demo
            </button>
          </div>
          <p className="demoHint">student / student123 &nbsp;·&nbsp; admin / admin123</p>
          <a className="guideLink" href="/how-it-works">How the app works</a>
        </section>
      </main>
    </>
  );
}
