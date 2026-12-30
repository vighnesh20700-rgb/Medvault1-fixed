import { UserCircle2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { UserProfile } from '../types';
import { decodeJwtPayload } from '../utils/guides';

interface GoogleAccountsId {
  initialize: (opts: {
    client_id: string;
    callback: (resp: { credential: string }) => void;
  }) => void;
  renderButton: (el: HTMLElement, opts: Record<string, unknown>) => void;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: GoogleAccountsId;
      };
    };
  }
}

interface AccountModalProps {
  open: boolean;
  googleClientId: string;
  onClose: () => void;
  onSignIn: (user: UserProfile) => void;
}

export function AccountModal({ open, googleClientId, onClose, onSignIn }: AccountModalProps) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [showNote, setShowNote] = useState(false);
  const gsiTargetRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const cid = googleClientId.trim();
    if (!cid) {
      setShowNote(true);
      return;
    }
    setShowNote(false);
    let cancelled = false;

    const renderBtn = () => {
      if (cancelled) return;
      const api = window.google?.accounts?.id;
      if (!api || !gsiTargetRef.current) return;
      try {
        api.initialize({
          client_id: cid,
          callback: (resp) => {
            const payload = decodeJwtPayload(resp.credential);
            if (!payload || !payload.sub) return;
            onSignIn({
              id: `g_${payload.sub}`,
              name: payload.name || payload.email || 'Google User',
              email: payload.email || '',
              picture: payload.picture || '',
              provider: 'google',
            });
          },
        });
        gsiTargetRef.current.innerHTML = '';
        api.renderButton(gsiTargetRef.current, {
          theme: 'outline',
          size: 'large',
          width: 280,
          shape: 'pill',
        });
      } catch {
        if (!cancelled) setShowNote(true);
      }
    };

    const handleError = () => {
      if (!cancelled) setShowNote(true);
    };

    if (window.google?.accounts?.id) {
      renderBtn();
      return () => {
        cancelled = true;
      };
    }

    const existing = document.querySelector<HTMLScriptElement>('script[data-gsi="true"]');
    if (existing) {
      existing.addEventListener('load', renderBtn);
      existing.addEventListener('error', handleError);
      return () => {
        cancelled = true;
        existing.removeEventListener('load', renderBtn);
        existing.removeEventListener('error', handleError);
      };
    }

    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.dataset.gsi = 'true';
    script.addEventListener('load', renderBtn);
    script.addEventListener('error', handleError);
    document.head.appendChild(script);
    return () => {
      cancelled = true;
      script.removeEventListener('load', renderBtn);
      script.removeEventListener('error', handleError);
    };
  }, [open, googleClientId, onSignIn]);

  if (!open) return null;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanName || !cleanEmail) return;
    onSignIn({
      id: `u_${cleanEmail}`,
      name: cleanName,
      email: cleanEmail,
      picture: '',
      provider: 'local',
    });
    setName('');
    setEmail('');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/55 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-labelledby="account-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="glass-modal rounded-2xl border w-full max-w-md overflow-hidden animate-up">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-teal-50 dark:bg-teal-950 text-teal-600 dark:text-teal-400 flex items-center justify-center">
              <UserCircle2 className="w-4 h-4" aria-hidden="true" />
            </div>
            <h2
              id="account-modal-title"
              className="font-display text-base font-bold text-slate-900 dark:text-white"
            >
              Sign in to MedVault
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sign-in modal"
            className="p-1.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            Sign in to keep your personal preferences and saved guides tied to your profile.
          </p>

          <div className="space-y-2">
            <div ref={gsiTargetRef} className="flex justify-center min-h-[16px]" />
            {showNote && (
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                To enable live Google OAuth sign-in on your hosted site, paste your{' '}
                <strong>Google OAuth Client ID</strong> inside{' '}
                <strong>Sync &amp; Edit → 3. Google Sign-In</strong>. You can also sign in
                immediately below with your profile.
              </div>
            )}
          </div>

          <div className="relative flex items-center justify-center gap-3">
            <div className="flex-1 border-t border-slate-200 dark:border-slate-700" />
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Or continue with profile
            </span>
            <div className="flex-1 border-t border-slate-200 dark:border-slate-700" />
          </div>

          <form onSubmit={handleSubmit} className="space-y-2.5">
            <div>
              <label htmlFor="loginName" className="sr-only">
                Your name
              </label>
              <input
                id="loginName"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Your name (e.g., Dr. Vighnesh)"
                className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>
            <div>
              <label htmlFor="loginEmail" className="sr-only">
                Email address
              </label>
              <input
                id="loginEmail"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Email address (e.g., you@gmail.com)"
                className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>
            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-xs font-bold transition cursor-pointer"
            >
              Continue &amp; Save Preferences
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
