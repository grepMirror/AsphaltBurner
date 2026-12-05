/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Backend base URL (no trailing slash). Local docker: http://127.0.0.1:3011 */
  readonly VITE_BACKEND_URL?: string
}
