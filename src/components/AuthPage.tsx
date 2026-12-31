import { lazy, Suspense, useEffect, useRef, useState, type FormEvent } from 'react'
import { useSync } from '../lib/server/SyncProvider'
import { useT, type Key } from '../lib/i18n'
import { Brand } from './Brand'
import { LanguageSwitch } from './LanguageSwitch'
import { SkyPillSubtabs } from './SkyPillSubtabs'
import { BTN_PRIMARY, INPUT, LABEL } from './ui'

/** Canvas loads after the form paints. Until then the gradient behind it is the whole page. */
const SportBackdrop = lazy(() => import('./SportBackdrop').then((module) => ({ default: module.SportBackdrop })))

/** Time the success burst plays before the app appears. */
const LAUNCH_MS = 400
const PAUSE_KEY = 'asphaltburner.backdropPaused'

/** Server error text (English, from the backend) to a translated message. */
const AUTH_ERRORS: Record<string, Key> = {
  'Bad credentials': 'Wrong username or password.',
  'Too many attempts. Try again later.': 'Too many attempts. Try again later.',
  'Unknown invite': 'This invite code does not exist.',
  'Invite already used': 'This invite code was already used.',
  'Username taken': 'This username is already taken.',
  'Invalid username': 'Use 3 to 32 letters, digits, dots, dashes or underscores.',
  'Password too short': 'The password needs at least 8 characters.',
}

function isNetworkError(raw: string): boolean {
  return /failed to fetch|networkerror|load failed/i.test(raw)
}

function loadPaused(): boolean {
  try {
    return localStorage.getItem(PAUSE_KEY) === '1'
  } catch {
    return false
  }
}

function savePaused(paused: boolean) {
  try {
    localStorage.setItem(PAUSE_KEY, paused ? '1' : '0')
  } catch {
    /* the choice still applies for this visit */
  }
}

type Props = {
  online: boolean | null
  onRetry: () => void
  /** True while the success animation runs; the gate keeps the app hidden until it is false. */
  onLaunching: (on: boolean) => void
}

/** Sign in or create an account. The only screen an anonymous visitor can reach. */
export function AuthPage({ online, onRetry, onLaunching }: Props) {
  const t = useT()
  const sync = useSync()
  const energy = useRef(0)
  const usernameRef = useRef<HTMLInputElement>(null)
  const inviteRef = useRef<HTMLInputElement>(null)
  const [paused, setPaused] = useState(loadPaused)
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [invite, setInvite] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    // Desktop only: on a touch screen focusing a field would open the keyboard over the card.
    if (!window.matchMedia('(pointer: fine)').matches) return
    ;(mode === 'register' ? inviteRef : usernameRef).current?.focus()
  }, [mode, online])

  /** Typing gives the backdrop a little energy: the scene speeds up, then settles. */
  const boost = () => {
    energy.current = Math.min(1.2, energy.current + 0.25)
  }

  const switchMode = (next: 'login' | 'register') => {
    setMode(next)
    setError(null)
  }

  const togglePause = () => {
    const next = !paused
    setPaused(next)
    savePaused(next)
  }

  const authError = (cause: unknown): string => {
    const raw = cause instanceof Error ? cause.message : ''
    if (isNetworkError(raw)) return t('Could not reach the server. Check your connection and try again.')
    const key = AUTH_ERRORS[raw]
    return key ? t(key) : t('Something went wrong. Try again.')
  }

  const canSubmit = !busy && username.trim() !== '' && password !== '' && (mode === 'login' || invite.trim() !== '')

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!canSubmit) return
    const name = username.trim()
    setBusy(true)
    setError(null)
    onLaunching(true)
    try {
      if (mode === 'register') await sync.register(invite.trim(), name, password)
      else await sync.login(name, password)
      energy.current = 2
      await new Promise((resolve) => setTimeout(resolve, LAUNCH_MS))
      onLaunching(false)
    } catch (cause) {
      onLaunching(false)
      setError(authError(cause))
      setPassword('')
    } finally {
      setBusy(false)
    }
  }

  const expired = sync.status === 'signin' && !error

  return (
    <div className="relative min-h-dvh overflow-hidden bg-gradient-to-b from-breeze via-canvas to-sky-100">
      <Suspense fallback={null}>
        <SportBackdrop energy={energy} paused={paused} />
      </Suspense>
      {/* On phones the card covers most of the screen: soften the scene behind it. */}
      <div className="pointer-events-none absolute inset-0 bg-white/50 sm:hidden" aria-hidden="true" />

      <div className="pointer-events-none relative z-10 flex min-h-dvh flex-col items-center justify-center px-4 pb-[calc(3.5rem+env(safe-area-inset-bottom))] pt-[calc(4.5rem+env(safe-area-inset-top))]">
        <div data-auth-ui className="pointer-events-auto absolute right-4 top-[calc(1rem+env(safe-area-inset-top))] sm:right-6">
          <LanguageSwitch />
        </div>

        <section
          data-auth-ui
          className="arrive pointer-events-auto w-full max-w-sm rounded-[22px] border border-white/90 bg-white/90 p-6 shadow-sky backdrop-blur-xl sm:p-7"
        >
          <div className="mb-5 flex justify-center">
            <Brand />
          </div>
          <SkyPillSubtabs
            label={t('Account')}
            value={mode}
            onChange={switchMode}
            options={[
              { id: 'login', label: t('Sign in') },
              { id: 'register', label: t('Create account') },
            ]}
            className="mb-5 w-full justify-center"
          />

          {online === null ? (
            <p role="status" className="py-6 text-center text-sm text-slate-500">
              {t('Checking the server…')}
            </p>
          ) : null}

          {online === false ? (
            <div className="space-y-4 text-center">
              <p role="alert" className="text-sm leading-relaxed text-rose-600">
                {t('The server is unreachable. Check your connection, then try again.')}
              </p>
              <button type="button" onClick={onRetry} className={`${BTN_PRIMARY} w-full`}>
                {t('Retry')}
              </button>
            </div>
          ) : null}

          {online === true ? (
            <form onSubmit={(event) => void submit(event)} className="space-y-3.5" noValidate>
              {mode === 'register' ? (
                <div>
                  <label htmlFor="auth-invite" className={LABEL}>
                    {t('Invite code')}
                  </label>
                  <input
                    id="auth-invite"
                    ref={inviteRef}
                    name="invite"
                    className={INPUT}
                    value={invite}
                    onChange={(event) => {
                      setInvite(event.target.value)
                      boost()
                    }}
                    autoComplete="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    enterKeyHint="next"
                  />
                  <p className="mt-1.5 text-xs text-slate-400">{t('Ask a friend already on AsphaltBurner for a code')}</p>
                </div>
              ) : null}

              <div>
                <label htmlFor="auth-username" className={LABEL}>
                  {t('Username')}
                </label>
                <input
                  id="auth-username"
                  ref={usernameRef}
                  name="username"
                  className={INPUT}
                  value={username}
                  onChange={(event) => {
                    setUsername(event.target.value)
                    boost()
                  }}
                  autoComplete="username"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  enterKeyHint="next"
                />
              </div>

              <div>
                <label htmlFor="auth-password" className={LABEL}>
                  {t('Password')}
                </label>
                <div className="relative">
                  <input
                    id="auth-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    className={`${INPUT} pr-12`}
                    value={password}
                    onChange={(event) => {
                      setPassword(event.target.value)
                      boost()
                    }}
                    autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                    enterKeyHint="go"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((on) => !on)}
                    aria-label={showPassword ? t('Hide password') : t('Show password')}
                    aria-pressed={showPassword}
                    className="absolute right-1 top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-lg text-slate-400 transition-colors hover:text-sky-700"
                  >
                    <EyeIcon off={showPassword} />
                  </button>
                </div>
              </div>

              <p aria-live="polite" className="min-h-5 text-sm text-rose-600">
                {error ?? (expired ? t('Your session has expired. Sign in again.') : '')}
              </p>

              <button type="submit" disabled={!canSubmit} className={`${BTN_PRIMARY} w-full disabled:opacity-50`}>
                {busy ? <span aria-hidden="true" className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" /> : null}
                {busy ? (mode === 'register' ? t('Creating account…') : t('Signing in…')) : mode === 'register' ? t('Create account') : t('Sign in')}
              </button>
            </form>
          ) : null}
        </section>

        <div data-auth-ui className="pointer-events-auto absolute bottom-[calc(1rem+env(safe-area-inset-bottom))] right-4 sm:right-6">
          <button
            type="button"
            onClick={togglePause}
            aria-pressed={paused}
            aria-label={paused ? t('Play animation') : t('Pause animation')}
            title={paused ? t('Play animation') : t('Pause animation')}
            className="grid h-9 w-9 place-items-center rounded-lg text-slate-400 transition-colors hover:bg-white/70 hover:text-sky-700"
          >
            <MotionIcon paused={paused} />
          </button>
        </div>
      </div>
    </div>
  )
}

function EyeIcon({ off }: { off: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2.5 10s2.7-5 7.5-5 7.5 5 7.5 5-2.7 5-7.5 5-7.5-5-7.5-5Z" />
      <circle cx="10" cy="10" r="2.4" />
      {off ? <path d="m3 3 14 14" /> : null}
    </svg>
  )
}

function MotionIcon({ paused }: { paused: boolean }) {
  return paused ? (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M4.5 3.2v9.6L12.5 8z" />
    </svg>
  ) : (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <rect x="4" y="3" width="2.6" height="10" rx="0.8" />
      <rect x="9.4" y="3" width="2.6" height="10" rx="0.8" />
    </svg>
  )
}
