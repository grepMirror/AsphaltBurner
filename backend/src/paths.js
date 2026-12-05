import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(process.env.DATA_DIR || path.join(process.cwd(), 'data'))

export function dataRoot() {
  return root
}

export function ensureRoot() {
  fs.mkdirSync(root, { recursive: true })
}

export function appDbPath() {
  return path.join(root, 'app.sqlite')
}

export function userDir(userId) {
  return path.join(root, 'users', userId)
}

export function ensureUserDir(userId) {
  const dir = userDir(userId)
  fs.mkdirSync(path.join(dir, 'tracks'), { recursive: true })
  return dir
}

export function userDbPath(userId) {
  return path.join(userDir(userId), 'user.sqlite')
}

export function profilePath(userId) {
  return path.join(userDir(userId), 'profile.json')
}

export function metaPath(userId) {
  return path.join(userDir(userId), 'meta.json')
}
