import { useState, type FormEvent } from 'react';
import { ApiError, loginRequest, signupRequest } from '../lib/api';
import type { AuthResponse } from '../types/cricket';

interface AuthViewProps {
  mode: 'signin' | 'signup';
  notice: string | null;
  onSuccess: (auth: AuthResponse) => void;
  onSwitchMode: (mode: 'signin' | 'signup') => void;
  onCancel: () => void;
}

export function AuthView({ mode, notice, onSuccess, onSwitchMode, onCancel }: AuthViewProps) {
  const isSignup = mode === 'signup';
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  function validateLocally(): boolean {
    const nextErrors: Record<string, string> = {};
    const trimmedEmail = email.trim();

    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      nextErrors.email = 'Enter a valid email address.';
    }
    if (isSignup) {
      if (name.trim().length < 2) {
        nextErrors.name = 'Name must be at least 2 characters.';
      }
      if (password.length < 8) {
        nextErrors.password = 'Password must be at least 8 characters.';
      } else if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
        nextErrors.password = 'Include at least one letter and one number.';
      }
    } else if (password.length === 0) {
      nextErrors.password = 'Enter your password.';
    }

    setFieldErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (!validateLocally()) {
      return;
    }

    setSubmitting(true);
    try {
      const response = isSignup
        ? await signupRequest({
            name: name.trim(),
            email: email.trim(),
            password,
          })
        : await loginRequest({
            email: email.trim(),
            password,
          });
      onSuccess(response);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.details && err.details.length > 0) {
          const mapped: Record<string, string> = {};
          for (const detail of err.details) {
            if (detail.path) {
              mapped[detail.path] = detail.message;
            }
          }
          setFieldErrors(mapped);
        }
        setError(err.message);
      } else {
        setError(err instanceof Error ? err.message : 'Authentication request failed.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section
      aria-labelledby="auth-heading"
      className="mx-auto w-full max-w-md rounded-lg border border-[#24324d] bg-[#111b2e] p-6 sm:p-8"
    >
      <div className="mb-6">
        <h1 id="auth-heading" className="text-xl font-semibold text-white">
          {isSignup ? 'Create a fan account' : 'Sign in to Krikbuzz Live'}
        </h1>
        <p className="mt-1.5 text-sm text-slate-400">
          {isSignup
            ? 'New accounts are registered with the fan role.'
            : 'Sign in with your fan or admin credentials.'}
        </p>
      </div>

      {notice && (
        <div
          role="alert"
          className="mb-4 rounded-md border border-amber-500/40 bg-amber-500/12 px-3.5 py-2.5 text-xs text-amber-200"
        >
          {notice}
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mb-4 rounded-md border border-red-500/40 bg-red-500/12 px-3.5 py-2.5 text-xs text-red-200"
        >
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        {isSignup && (
          <div>
            <label htmlFor="auth-name" className="block text-xs font-medium text-slate-200">
              Full name
            </label>
            <input
              id="auth-name"
              name="name"
              type="text"
              autoComplete="name"
              required
              value={name}
              onChange={(event) => setName(event.target.value)}
              aria-invalid={Boolean(fieldErrors.name)}
              aria-describedby={fieldErrors.name ? 'auth-name-error' : undefined}
              className="mt-1.5 block min-h-[42px] w-full rounded-md border border-[#2f4060] bg-[#0b1220] px-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
              placeholder="Aarav Sharma"
            />
            {fieldErrors.name && (
              <p id="auth-name-error" className="mt-1 text-xs text-red-300">
                {fieldErrors.name}
              </p>
            )}
          </div>
        )}

        <div>
          <label htmlFor="auth-email" className="block text-xs font-medium text-slate-200">
            Email address
          </label>
          <input
            id="auth-email"
            name="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            aria-invalid={Boolean(fieldErrors.email)}
            aria-describedby={fieldErrors.email ? 'auth-email-error' : undefined}
            className="mt-1.5 block min-h-[42px] w-full rounded-md border border-[#2f4060] bg-[#0b1220] px-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
            placeholder="you@example.com"
          />
          {fieldErrors.email && (
            <p id="auth-email-error" className="mt-1 text-xs text-red-300">
              {fieldErrors.email}
            </p>
          )}
        </div>

        <div>
          <div className="flex items-center justify-between">
            <label htmlFor="auth-password" className="block text-xs font-medium text-slate-200">
              Password
            </label>
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              className="text-xs font-medium text-slate-400 hover:text-slate-200"
            >
              {showPassword ? 'Hide' : 'Show'}
            </button>
          </div>
          <input
            id="auth-password"
            name="password"
            type={showPassword ? 'text' : 'password'}
            autoComplete={isSignup ? 'new-password' : 'current-password'}
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            aria-invalid={Boolean(fieldErrors.password)}
            aria-describedby={fieldErrors.password ? 'auth-password-error' : undefined}
            className="mt-1.5 block min-h-[42px] w-full rounded-md border border-[#2f4060] bg-[#0b1220] px-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
            placeholder={isSignup ? 'Min 8 chars, letter + number' : 'Enter password'}
          />
          {fieldErrors.password && (
            <p id="auth-password-error" className="mt-1 text-xs text-red-300">
              {fieldErrors.password}
            </p>
          )}
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="min-h-[44px] w-full rounded-md bg-emerald-500 px-4 text-sm font-semibold text-slate-950 transition-colors hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {submitting ? 'Please wait…' : isSignup ? 'Create account' : 'Sign in'}
        </button>
      </form>

      <div className="mt-6 flex items-center justify-between border-t border-[#1e2c45] pt-4 text-xs text-slate-400">
        <button
          type="button"
          onClick={() => {
            setError(null);
            setFieldErrors({});
            onSwitchMode(isSignup ? 'signin' : 'signup');
          }}
          className="font-medium text-emerald-400 hover:text-emerald-300"
        >
          {isSignup ? 'Already have an account? Sign in' : 'Need an account? Sign up'}
        </button>
        <button type="button" onClick={onCancel} className="hover:text-slate-200">
          Back to match
        </button>
      </div>
    </section>
  );
}
