import type { Activity } from '../../types'
import { encodeArchive } from '../drive/appArchive'
import { applyDoc, buildDoc, mergeDocs, sameDoc, type ProfileDoc } from '../drive/profileDoc'
import { t } from '../i18n'
import type { Profile } from '../profiles'
import type { SavedBundle } from '../store'
import * as api from './api'
import { loadActivitiesWatermark, loadProfileVersion, saveActivitiesWatermark, saveProfileVersion } from './session'

/** Small batches: real Garmin streams make 25 full activities too heavy for a 1 GB box / browser fetch. */
const BATCH = 5

export type SyncOutcome = {
  profileChanged: boolean
  activitiesPulled: number
  activitiesPushed: number
  meta: api.ServerMeta
}

/** Pull remote profile/activities into local storage, then push local changes. */
export async function syncWithServer(opts: {
  profileId: string
  profile: Profile
  bundle: SavedBundle
  replaceLocalActivities: (activities: Activity[], report: SavedBundle['report']) => Promise<void>
  onBookSettings: (settings: ProfileDoc['settings']) => void
  /** When set, profile display name is forced to this account username. */
  accountUsername?: string | null
}): Promise<SyncOutcome> {
  const meta = await api.fetchMeta()
  let profileChanged = false
  const now = new Date().toISOString()
  const withAccountName = (doc: ProfileDoc): ProfileDoc =>
    opts.accountUsername ? { ...doc, settings: { ...doc.settings, name: opts.accountUsername } } : doc
  let localDoc = withAccountName(buildDoc(opts.profileId, opts.profile, now))

  // Always read the server profile when it exists. Blind put on equal versions used to overwrite
  // saved HR with a local default after login renamed the profile and bumped settingsAt.
  const freshSession = loadProfileVersion() === 0
  const remote = await api.fetchProfile()
  if (remote.doc) {
    let merged = withAccountName(mergeDocs(localDoc, remote.doc, now))
    // After logout the sync cursor is cleared. Prefer the account's saved HR/settings so a
    // stale local default cannot win just because login touched the display name.
    if (freshSession) {
      merged = withAccountName({ ...merged, settings: { ...remote.doc.settings } })
    }
    applyDoc(opts.profileId, merged)
    opts.onBookSettings(merged.settings)
    localDoc = merged
    profileChanged = !sameDoc(buildDoc(opts.profileId, opts.profile, now), merged)
    if (!sameDoc(merged, withAccountName(remote.doc))) {
      const saved = await api.putProfile(merged)
      saveProfileVersion(saved.meta.profileVersion)
    } else {
      saveProfileVersion(remote.meta.profileVersion)
    }
  } else {
    const saved = await api.putProfile(localDoc)
    saveProfileVersion(saved.meta.profileVersion)
    profileChanged = true
  }

  let activitiesPulled = 0
  const watermark = loadActivitiesWatermark()
  // Full pull when there is no cursor yet, or the local cache is empty (logout wipe / new device
  // with a leftover cursor would otherwise pull 0 rows and stay blank).
  const firstSync = !watermark || opts.bundle.activities.length === 0
  let offset = 0
  const pulled: Activity[] = []
  for (;;) {
    const page = await api.fetchActivities({
      full: true,
      limit: BATCH,
      offset,
      updatedSince: firstSync ? undefined : watermark || undefined,
    })
    if (page.items.length === 0) break
    pulled.push(...page.items)
    activitiesPulled += page.items.length
    offset += page.items.length
    if (page.items.length < BATCH) break
    if (!firstSync && offset > 10_000) break
  }

  if (pulled.length) {
    if (firstSync) {
      await opts.replaceLocalActivities(pulled, opts.bundle.report)
    } else {
      const byId = new Map(opts.bundle.activities.map((activity) => [activity.id, activity]))
      for (const activity of pulled) byId.set(activity.id, activity)
      await opts.replaceLocalActivities([...byId.values()], opts.bundle.report)
    }
  } else if (firstSync && meta.activitiesCount > 0) {
    // Server has data but the pull returned nothing — do not keep a stale empty cache.
    await opts.replaceLocalActivities([], opts.bundle.report)
  }

  // Seed empty server from this device once. Later: only rows stamped newer than the watermark
  // (Garmin/COROS set updatedAt). Never re-upload the whole history just because ids were missing from the pull.
  const seedServer = meta.activitiesCount === 0 && opts.bundle.activities.length > 0
  const pushSource = seedServer
    ? opts.bundle.activities
    : opts.bundle.activities.filter((activity) => {
        const updated = (activity as Activity & { updatedAt?: string }).updatedAt
        return Boolean(updated && updated > watermark)
      })

  const pushRows = pushSource.map((activity) => ({
    ...activity,
    updatedAt: (activity as Activity & { updatedAt?: string }).updatedAt || now,
    force: seedServer,
  }))

  let activitiesPushed = 0
  for (let i = 0; i < pushRows.length; i += BATCH) {
    const chunk = pushRows.slice(i, i + BATCH)
    if (!chunk.length) continue
    const result = await api.putActivities(chunk as Activity[])
    activitiesPushed += result.written
    saveActivitiesWatermark(result.meta.activitiesWatermark)
  }

  const finalMeta = await api.fetchMeta()
  if (finalMeta.activitiesWatermark) saveActivitiesWatermark(finalMeta.activitiesWatermark)
  return { profileChanged, activitiesPulled, activitiesPushed, meta: finalMeta }
}

type Stamped = { id: string; updatedAt?: string }

/** Local activities the server misses, or holds an older copy of. */
export function unsavedActivities<T extends Stamped>(local: T[], remote: Stamped[]): T[] {
  const onServer = new Map(remote.map((row) => [row.id, row.updatedAt ?? '']))
  return local.filter((activity) => {
    const at = onServer.get(activity.id)
    return at === undefined || Boolean(activity.updatedAt && activity.updatedAt > at)
  })
}

/**
 * Before a logout wipe: uploads every local activity the server does not hold yet, including zip
 * imports kept only in this browser, then checks the server has them all. Throws when it does not.
 */
export async function saveAllActivities(bundle: SavedBundle): Promise<number> {
  const local = bundle.activities as (Activity & { updatedAt?: string })[]
  const missing = unsavedActivities(local, (await api.fetchActivityIds()).items)
  const now = new Date().toISOString()
  for (let i = 0; i < missing.length; i += BATCH) {
    const chunk = missing.slice(i, i + BATCH).map((activity) => ({ ...activity, updatedAt: activity.updatedAt || now }))
    await api.putActivities(chunk)
  }
  const saved = new Set((await api.fetchActivityIds()).items.map((row) => row.id))
  const lost = local.filter((activity) => !saved.has(activity.id)).length
  if (lost) throw new Error(t('{count} activities are not on the server yet.', { count: lost }))
  return missing.length
}

export async function migrateLocalArchive(bundle: SavedBundle) {
  const blob = await encodeArchive(bundle)
  return api.importArchiveGzip(blob)
}
