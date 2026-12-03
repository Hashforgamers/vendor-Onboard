'use client';

import { Suspense, useEffect, useState } from 'react';
import Image from 'next/image';
import { useSearchParams } from 'next/navigation';
import { ArrowRight, Lock, ShieldCheck } from 'lucide-react';

const LOGO = 'https://res.cloudinary.com/dxjjigepf/image/upload/v1774472024/hash_for_gamer_logo_d1v4wc.png';

function safeNext(raw: string | null) {
  // Only same-site paths, never another origin.
  if (!raw || !raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/login')) return '/';
  return raw;
}

function LoginForm() {
  const params = useSearchParams();
  const next = safeNext(params.get('next'));
  const [mode, setMode] = useState<'checking' | 'login' | 'bootstrap'>('checking');
  const [form, setForm] = useState({ email: '', password: '', name: '', confirm: '', setup_username: '', setup_password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch('/api/auth/status', { cache: 'no-store' }).then((r) => r.json()).then((d) => setMode(d.needs_bootstrap ? 'bootstrap' : 'login')).catch(() => setMode('login'));
  }, []);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    if (mode === 'bootstrap' && form.password !== form.confirm) { setError('The passwords do not match.'); return; }
    setBusy(true);
    try {
      const response = await fetch(mode === 'bootstrap' ? '/api/auth/bootstrap' : '/api/auth/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || 'Sign-in failed.');
      window.location.href = next;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Sign-in failed.');
      setBusy(false);
    }
  };
  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [key]: e.target.value });

  return (
    <div className="cx-login">
      <div className="cx-login-art" aria-hidden="true">
        <div className="cx-login-glow" />
        <div className="cx-login-copy">
          <span className="cx-eyebrow">Hash for Gamers</span>
          <h2>The control room for every cafe on Hash.</h2>
          <ul>
            <li>Onboard cafes and verify documents</li>
            <li>Chase follow-ups with templated emails</li>
            <li>Pay cafes and invoice fees at day end</li>
          </ul>
        </div>
      </div>
      <main className="cx-login-panel">
        <form className="cx-login-card" onSubmit={submit}>
          <div className="cx-login-brand"><Image src={LOGO} alt="" width={40} height={40} unoptimized priority /><div><strong>Hash</strong><span>Super admin</span></div></div>
          {mode === 'bootstrap' ? (
            <>
              <h1>Create the owner account</h1>
              <p>No one has a console account yet. Confirm with the shared setup login from this deployment, then create your own.</p>
            </>
          ) : (
            <>
              <h1>Sign in</h1>
              <p>Use your Hash team account.</p>
            </>
          )}
          {error ? <div className="cx-notice tone-bad" role="alert">{error}</div> : null}
          {mode === 'checking' ? <div className="cx-skeleton" style={{ height: 160 }} /> : null}
          {mode === 'bootstrap' ? (
            <fieldset className="cx-login-setup">
              <legend><Lock size={13} /> Shared setup login</legend>
              <label className="cx-field">Setup username<input autoComplete="off" required value={form.setup_username} onChange={set('setup_username')} /></label>
              <label className="cx-field">Setup password<input type="password" autoComplete="off" required value={form.setup_password} onChange={set('setup_password')} /></label>
            </fieldset>
          ) : null}
          {mode !== 'checking' ? (
            <>
              {mode === 'bootstrap' ? <label className="cx-field">Your name<input required minLength={2} autoComplete="name" value={form.name} onChange={set('name')} /></label> : null}
              <label className="cx-field">Work email<input type="email" required autoComplete="username" autoFocus value={form.email} onChange={set('email')} /></label>
              <label className="cx-field">Password<input type="password" required autoComplete={mode === 'bootstrap' ? 'new-password' : 'current-password'} minLength={mode === 'bootstrap' ? 10 : undefined} value={form.password} onChange={set('password')} /></label>
              {mode === 'bootstrap' ? <label className="cx-field">Confirm password<input type="password" required autoComplete="new-password" value={form.confirm} onChange={set('confirm')} /></label> : null}
              <button className="cx-button primary wide" disabled={busy}>{busy ? 'Please wait…' : mode === 'bootstrap' ? 'Create owner and sign in' : 'Sign in'} <ArrowRight size={15} /></button>
            </>
          ) : null}
          <small className="cx-login-foot"><ShieldCheck size={13} /> Sessions last 12 hours. Five wrong passwords lock the account for 15 minutes. Forgot your password? Ask an owner or admin to reset it.</small>
        </form>
      </main>
    </div>
  );
}

export default function LoginPage() {
  return <Suspense fallback={null}><LoginForm /></Suspense>;
}
