/** Fired when local activities changed and should be pushed to the account server (Garmin/COROS). */
export const BUNDLE_CHANGED = 'asphaltburner:bundle-changed'

export function notifyBundleChanged() {
  window.dispatchEvent(new Event(BUNDLE_CHANGED))
}
