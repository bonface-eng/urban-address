'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Backspace, Loader2, LockKeyhole, ShieldCheck } from 'lucide-react';
import { useUser } from '@/lib/data';

const PIN_LENGTH = 4;

export default function StaffPinLoginPage() {
  const router = useRouter();
  const { user, loading: authLoading, refreshAuth } = useUser();
  const [identifier, setIdentifier] = useState('');
  const [pin, setPin] = useState('');
  const [deviceId, setDeviceId] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    try {
      let id = localStorage.getItem('uax_terminal_device_id');
      if (!id) {
        id = typeof crypto !== 'undefined' && 'randomUUID' in crypto
          ? crypto.randomUUID()
          : `uax-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
        localStorage.setItem('uax_terminal_device_id', id);
      }
      setDeviceId(id);
    } catch {
      // A missing local device ID only disables legacy device-scoped lookup.
      setDeviceId('');
    }
  }, []);

  useEffect(() => {
    if (!authLoading && user) router.replace('/');
  }, [authLoading, user, router]);

  const appendDigit = (digit: string) => {
    if (submitting || pin.length >= PIN_LENGTH) return;
    setError('');
    setPin((current) => (current + digit).slice(0, PIN_LENGTH));
  };

  const submitPin = async (event?: FormEvent) => {
    event?.preventDefault();
    if (submitting) return;
    if (!identifier.trim() || !/^\d{4}$/.test(pin)) {
      setError('Enter your staff email or staff ID and all four PIN digits.');
      return;
    }

    setSubmitting(true);
    setError('');
    try {
      const response = await fetch('/api/auth/pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        credentials: 'same-origin',
        body: JSON.stringify({ identifier: identifier.trim(), pin, deviceId }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        setPin('');
        setError(payload.error || 'PIN sign-in could not be completed. Please try again.');
        return;
      }

      // The Route Handler has set the HttpOnly Supabase session cookies.
      // Refresh the browser auth observer before navigating into protected pages.
      await refreshAuth();
      router.replace(payload.redirectTo || '/dashboard');
      router.refresh();
    } catch {
      setPin('');
      setError('A network error interrupted PIN sign-in. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="relative min-h-[100dvh] overflow-hidden bg-zinc-950 text-white">
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-cover bg-center opacity-55"
        style={{ backgroundImage: "linear-gradient(110deg, rgba(0,0,0,.78), rgba(0,0,0,.55)), url('/assets/hero3.png')" }}
      />
      <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-b from-black/15 via-black/25 to-black/75" />

      <Link
        href="/login"
        className="absolute left-4 top-4 z-20 inline-flex min-h-10 items-center gap-2 rounded-xl border border-white/15 bg-black/35 px-4 text-[10px] font-black uppercase tracking-[0.2em] text-white/80 backdrop-blur-xl transition hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to login
      </Link>

      <div className="relative z-10 mx-auto flex min-h-[100dvh] w-full max-w-5xl flex-col items-center justify-center gap-8 px-4 py-20 md:flex-row md:gap-14 md:px-10">
        <section className="w-full max-w-lg space-y-5 text-center md:text-left">
          <div className="mx-auto inline-flex rounded-[1.6rem] bg-white px-5 py-4 shadow-2xl md:mx-0">
            <img src="/assets/logo.png" alt="Urban Auto Express" className="h-12 w-auto object-contain" />
          </div>
          <p className="text-[10px] font-black uppercase tracking-[0.45em] text-orange-400">Secure staff access</p>
          <h1 className="text-4xl font-black uppercase leading-[0.95] tracking-tight sm:text-6xl">Enter your PIN.</h1>
          <p className="max-w-md text-xs font-semibold uppercase leading-6 tracking-[0.2em] text-white/55">
            Sign in to your staff workspace using your registered staff identity and four-digit PIN.
          </p>
        </section>

        <section className="w-full max-w-sm rounded-[2rem] border border-white/10 bg-zinc-950/65 p-5 shadow-[0_25px_90px_rgba(0,0,0,.55)] backdrop-blur-2xl sm:p-7">
          <div className="mb-6 flex items-center justify-center gap-2 text-[10px] font-black uppercase tracking-[0.3em] text-white/60">
            <LockKeyhole className="h-4 w-4 text-orange-400" aria-hidden="true" /> Staff PIN login
          </div>

          <form onSubmit={submitPin} className="space-y-5">
            <div className="space-y-2">
              <label htmlFor="staff-pin-identifier" className="text-[9px] font-black uppercase tracking-[0.2em] text-white/55">
                Staff email or staff ID
              </label>
              <input
                id="staff-pin-identifier"
                type="text"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                maxLength={180}
                value={identifier}
                onChange={(event) => { setIdentifier(event.target.value); setError(''); }}
                placeholder="Enter staff email or ID"
                disabled={submitting}
                className="h-12 w-full rounded-xl border border-white/15 bg-white/5 px-4 text-sm font-semibold text-white outline-none transition placeholder:text-white/30 focus:border-orange-400 focus:ring-2 focus:ring-orange-400/20 disabled:opacity-60"
              />
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <label htmlFor="staff-pin-value" className="text-[9px] font-black uppercase tracking-[0.2em] text-white/55">
                  Four-digit PIN
                </label>
                <span className="text-[9px] font-bold uppercase tracking-widest text-white/35">{pin.length}/{PIN_LENGTH}</span>
              </div>
              <input
                id="staff-pin-value"
                type="password"
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete="current-password"
                maxLength={PIN_LENGTH}
                value={pin}
                onChange={(event) => { setPin(event.target.value.replace(/[^0-9]/g, '').slice(0, PIN_LENGTH)); setError(''); }}
                placeholder="••••"
                disabled={submitting}
                aria-label="Four-digit PIN"
                className="h-14 w-full rounded-xl border border-white/15 bg-white/5 text-center text-2xl font-black tracking-[0.8em] text-white outline-none transition placeholder:text-white/25 focus:border-orange-400 focus:ring-2 focus:ring-orange-400/20 disabled:opacity-60"
              />
            </div>

            <div className="grid grid-cols-3 gap-2" aria-label="PIN keypad">
              {['1','2','3','4','5','6','7','8','9'].map((digit) => (
                <button
                  key={digit}
                  type="button"
                  onClick={() => appendDigit(digit)}
                  disabled={submitting || pin.length >= PIN_LENGTH}
                  className="h-12 rounded-xl border border-white/10 bg-white/5 text-lg font-black text-white transition hover:border-orange-400/50 hover:bg-orange-500/10 active:scale-95 disabled:opacity-35"
                  aria-label={`Enter ${digit}`}
                >
                  {digit}
                </button>
              ))}
              <span aria-hidden="true" />
              <button
                type="button"
                onClick={() => appendDigit('0')}
                disabled={submitting || pin.length >= PIN_LENGTH}
                className="h-12 rounded-xl border border-white/10 bg-white/5 text-lg font-black text-white transition hover:border-orange-400/50 hover:bg-orange-500/10 active:scale-95 disabled:opacity-35"
                aria-label="Enter 0"
              >
                0
              </button>
              <button
                type="button"
                onClick={() => { if (!submitting) { setPin((current) => current.slice(0, -1)); setError(''); } }}
                disabled={submitting || pin.length === 0}
                className="flex h-12 items-center justify-center rounded-xl border border-orange-400/25 bg-orange-500/10 text-orange-300 transition hover:bg-orange-500/20 active:scale-95 disabled:opacity-35"
                aria-label="Delete last PIN digit"
              >
                <Backspace className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            {error && (
              <p role="alert" aria-live="polite" className="rounded-xl border border-red-400/25 bg-red-500/10 px-3 py-2.5 text-center text-xs font-semibold text-red-200">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting || !deviceId && typeof window === 'undefined'}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-orange-500 text-[10px] font-black uppercase tracking-[0.25em] text-white shadow-lg shadow-orange-950/30 transition hover:bg-orange-400 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <LockKeyhole className="h-4 w-4" aria-hidden="true" />}
              {submitting ? 'Verifying securely…' : 'Sign in with PIN'}
            </button>
          </form>

          <div className="mt-5 flex items-center justify-center gap-2 text-[8px] font-black uppercase tracking-[0.2em] text-white/35">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
            Protected staff authentication
          </div>
        </section>
      </div>
    </main>
  );
}
