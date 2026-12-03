/** Backend base URL. Browser talks to this host (local docker or remote Caddy). */
export const BACKEND_URL = (import.meta.env.VITE_BACKEND_URL || 'http://127.0.0.1:3011').replace(/\/$/, '')

export async function backendOnline(): Promise<boolean> {
  try {
    const response = await fetch(`${BACKEND_URL}/health`)
    return response.ok
  } catch {
    return false
  }
}
