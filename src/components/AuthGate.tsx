import { useState, type ReactNode } from 'react'
import { useSync } from '../lib/server/SyncProvider'
import { AuthPage } from './AuthPage'
import { RestoreOverlay } from './RestoreOverlay'

/**
 * Nothing of the app mounts until the backend answers and an account is signed in. A signed-in
 * user with no backend gets the retry screen, not the app.
 */
export function AuthGate({ children }: { children: ReactNode }) {
  const sync = useSync()
  /** Held through the short success animation, so the card does not vanish the instant the request resolves. */
  const [launching, setLaunching] = useState(false)
  const showApp = sync.online === true && sync.signedIn && !launching

  if (!showApp) {
    return <AuthPage online={sync.online} onRetry={() => void sync.checkOnline()} onLaunching={setLaunching} />
  }
  return (
    <>
      {children}
      <RestoreOverlay />
    </>
  )
}
