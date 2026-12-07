export type LogoutSteps = {
  /** Cancels the debounced pushes and keeps new background syncs from starting. */
  pause: () => void
  /** Undoes `pause` when the logout stops before the wipe. */
  resume: () => void
  /** Final push of activities, profile and connector logins. Throws when the server does not have everything. */
  save: () => Promise<void>
  /** Revokes the server session. Best effort. */
  endSession: () => Promise<void>
  /** Blocks local writes, then removes all account data of this device. */
  wipe: () => Promise<void>
  /** Restarts the page so no in-memory state of the old account is left. */
  reload: () => void
}

export type LogoutResult = { ok: true } | { ok: false; stage: 'save' | 'wipe'; error: string }

function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

/**
 * Logout: save first, wipe only when the save succeeded. `force` skips the save once the user
 * accepted to lose what is not on the server. The page reloads after the wipe, even a failed one,
 * because local writes stay blocked until then.
 */
export async function runLogout(steps: LogoutSteps, opts: { force?: boolean } = {}): Promise<LogoutResult> {
  steps.pause()
  if (!opts.force) {
    try {
      await steps.save()
    } catch (cause) {
      steps.resume()
      return { ok: false, stage: 'save', error: messageOf(cause) }
    }
  }
  await steps.endSession().catch(() => undefined)
  try {
    await steps.wipe()
  } catch (cause) {
    steps.reload()
    return { ok: false, stage: 'wipe', error: messageOf(cause) }
  }
  steps.reload()
  return { ok: true }
}
