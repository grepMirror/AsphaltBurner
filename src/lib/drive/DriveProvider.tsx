import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { useActivities } from '../activities'
import { CHANGE_EVENT, removePlannerData } from '../profileData'
import { activeProfile, applySettings, resetProfile, setDriveLink, stampSettings, type DriveLink, type Profile, type ProfileBook } from '../profiles'
import { moveGarminSession } from '../garmin'
import { migrateConnectors } from '../store'
import { clearSession, getAccessToken, hasSession, resetWelcome, signInNote, SignInError } from '../google/auth'
import { googleConfigured } from '../google/config'
import { accountEmail, downloadFile, DriveError, findFiles, folderOf, getFile, moveFile, parentsOf, uploadFile, type DriveFile } from '../google/drive'
import { pickDrive, pickDriveFiles } from '../google/picker'
import { emptyBlocks, loadBlocks } from '../blocks'
import { loadPlan } from '../plan'
import { loadBook } from '../plans'
import { stableJson } from '../stamp'
import { t, useT, type Key } from '../i18n'
import { describeArchive, encodeArchive, readArchive, type AppArchive, type ArchiveInfo } from './appArchive'
import { applyDoc, ARCHIVE_FILE, classifyPicked, LEGACY_ARCHIVE_FILE, PROFILE_FILE, type ProfileDoc } from './profileDoc'
import { createProfileFile, readRemote, syncWithDrive } from './driveSync'

type Counts = { sessions: number; plans: number }
/** The archive file a link points to, with the Drive version this device last saw. */
type ArchiveRef = { id: string | null; version: string | null }

/** A question for the athlete, asked in a window. The profile one comes first, when the folder already holds this profile and this device has data. */
type Pending =
  | { kind: 'profile'; profileId: string; file: DriveFile; doc: ProfileDoc; folder: { id: string; name: string }; archiveId: string | null; archiveVersion: string | null; local: Counts; remote: Counts }
  | { kind: 'other'; profileId: string; file: DriveFile; doc: ProfileDoc; folder: { id: string; name: string }; archiveId: string | null; archiveVersion: string | null; localName: string }
  | { kind: 'missing'; profileId: string; folder: { id: string; name: string }; archiveId: string | null; archiveVersion: string | null; localName: string }
  | { kind: 'profileOnly'; profileId: string; file: DriveFile; doc: ProfileDoc; folder: { id: string; name: string } }
  | { kind: 'archiveOnly'; profileId: string; file: DriveFile; archive: AppArchive; canCreate: boolean }
  | { kind: 'loaded'; profileName: string; folderName: string | null; archive: boolean }
  | { kind: 'fresh'; folderName: string }

/**
 * `sync` saves the local profile to the folder and `new` erases this device and saves an empty profile there. Both answer the question of a folder without this profile.
 * `load` accepts the file that was picked alone, `create` loads the activities of an archive picked alone and creates the profile file, `again` opens the chooser anew.
 */
export type PromptChoice = 'merge' | 'replace' | 'cancel' | 'sync' | 'new' | 'load' | 'create' | 'again'
/** What the window needs to explain the choice. `loaded` only informs: it has no choice to make. */
export type PromptView =
  | { kind: 'profile'; folderName: string; local: Counts; remote: Counts }
  | { kind: 'other'; folderName: string; localName: string; remoteName: string; archive: boolean }
  | { kind: 'missing'; folderName: string; localName: string }
  | { kind: 'profileOnly'; profileName: string; sessions: number; plans: number }
  | { kind: 'archiveOnly'; info: ArchiveInfo; canCreate: boolean }
  | { kind: 'loaded'; profileName: string; folderName: string | null; archive: boolean }
  | { kind: 'fresh'; folderName: string }

function viewOf(pending: Pending): PromptView {
  // A file picked alone has no readable folder name: the window then speaks of "the chosen file's folder".
  const folderName = pending.kind === 'other' || pending.kind === 'profile' || pending.kind === 'missing' ? pending.folder.name || t('the folder of the chosen file') : ''
  if (pending.kind === 'other') return { kind: 'other', folderName, localName: pending.localName, remoteName: pending.doc.settings.name, archive: Boolean(pending.archiveId) }
  if (pending.kind === 'profile') return { kind: 'profile', folderName, local: pending.local, remote: pending.remote }
  if (pending.kind === 'missing') return { kind: 'missing', folderName, localName: pending.localName }
  if (pending.kind === 'profileOnly') return { kind: 'profileOnly', profileName: pending.doc.settings.name, sessions: pending.doc.sessions.length, plans: pending.doc.plans.length }
  if (pending.kind === 'archiveOnly') return { kind: 'archiveOnly', info: describeArchive(pending.archive), canCreate: pending.canCreate }
  if (pending.kind === 'fresh') return { kind: 'fresh', folderName: pending.folderName }
  return { kind: 'loaded', profileName: pending.profileName, folderName: pending.folderName, archive: pending.archive }
}

/** Shown when a profile has no archive in Drive and this device has no activities to save. */
const NO_ARCHIVE: Key = 'The archive is not in Drive, and this device has no activities. Import a Strava or Garmin zip (Import zip), come back here and click Back up archive.'
/** Shown when a profile has no archive in Drive but this device has activities. */
const ARCHIVE_TODO: Key = 'The archive is not in Drive yet. Click Back up archive to save it.'
const ARCHIVE_TYPE = 'application/gzip'
/** The archive is saved this long after the last change, so a Garmin sync that adds activities in batches writes it once. */
const ARCHIVE_DELAY_MS = 20_000

/** True when this device already has planner data for the profile: sessions, a second plan, or its own block kinds or tags. */
function hasLocalPlanner(profileId: string): boolean {
  return loadPlan(profileId).length > 0 || loadBook(profileId).plans.length > 1 || stableJson(loadBlocks(profileId)) !== stableJson(emptyBlocks())
}

function driveLinkOf(file: DriveFile, folder: { name: string }, archiveId: string | null, lastVersion: string | null, archiveVersion: string | null): DriveLink {
  return { fileId: file.id, lastVersion, lastSyncAt: new Date().toISOString(), canEdit: file.canEdit, archiveId, archiveVersion, folderName: folder.name || null }
}

/** Off: no file. Saved: the file matches this device. Readonly: viewer access only. Signin: Google must be asked again. */
export type DriveStatus = 'off' | 'syncing' | 'saved' | 'readonly' | 'signin' | 'error'

export type DriveValue = {
  configured: boolean
  status: DriveStatus
  /** Last result or error, shown under the card. */
  message: string | null
  /** The file the active profile is saved to. */
  linked: DriveLink | null
  signedIn: boolean
  /** Google account that signed in. */
  email: string | null
  signIn: () => Promise<void>
  /** Opens the file chooser. The profile file and the archive that are picked are linked; a window explains what is loaded when one of them is missing. */
  linkFiles: () => Promise<void>
  /** Picks a folder. Links to the profile file this app already saved there, or asks whether to save this profile to the folder. */
  saveToDrive: () => Promise<void>
  /** Set while the athlete has to choose between merge, replace and cancel. */
  prompt: PromptView | null
  answer: (choice: PromptChoice) => Promise<void>
  /** Shown on the card while the profile has no archive in Drive. Null when there is nothing to do. */
  archiveHint: string | null
  /** Moves the linked file, and its archive, into another folder the user picks. */
  changeFolder: () => Promise<void>
  syncNow: () => Promise<void>
  backupArchive: () => Promise<void>
  /** Signs out of Google and removes this profile's file link. Local data stays. */
  logOut: () => void
  /** Clears this device: planner data, name and heart rate, activities, the Garmin login and the Drive link. Drive files are not touched. */
  clearLocal: () => Promise<void>
}

const DriveContext = createContext<DriveValue | null>(null)
/** Edits are sent this long after the last one. */
const PUSH_DELAY_MS = 2500

export function useDrive(): DriveValue {
  const value = useContext(DriveContext)
  if (!value) throw new Error('useDrive must be used inside DriveProvider')
  return value
}

type Props = {
  book: ProfileBook
  /** `silent` marks a change that is not an edit: linking, or a copy that came from Drive. It is not sent back. */
  onBook: (next: ProfileBook, silent: boolean) => void
  /** The local data of the active profile changed under the screen. The pages reload. */
  onPulled: () => void
  children: ReactNode
}

/** A message followed by the note of the archive step, when there is one. */
function withNote(text: string, note: string | null): string {
  return note ? `${text} ${note}` : text
}

function megabytes(bytes: number): string {
  return t('{count} MB', { count: Math.max(1, Math.round(bytes / 1_000_000)) })
}

export function DriveProvider({ book, onBook, onPulled, children }: Props) {
  // Re-renders the provider when the language changes, so the texts it hands out follow it.
  useT()
  const { loadArchive, snapshot, revision, clear, disconnectGarmin, disconnectCoros, activities, ready } = useActivities()
  const profile = activeProfile(book)
  const linked = profile.drive ?? null
  const [status, setStatus] = useState<DriveStatus>('off')
  const [message, setMessage] = useState<string | null>(null)
  const [signedIn, setSignedIn] = useState(() => hasSession())
  const [email, setEmail] = useState<string | null>(null)
  const [pending, setPending] = useState<Pending | null>(null)

  // Async work reads the latest book and callbacks through refs, never through the render it started from.
  const bookRef = useRef(book)
  bookRef.current = book
  const callbacks = useRef({ onBook, onPulled, loadArchive, snapshot, clear, disconnectGarmin, disconnectCoros })
  callbacks.current = { onBook, onPulled, loadArchive, snapshot, clear, disconnectGarmin, disconnectCoros }
  // -1 while the saved activities are still loading, so a profile is never taken for empty before they are read.
  const activityCount = useRef(0)
  activityCount.current = ready ? activities.length : -1
  // Syncs run one after the other, so two of them never write the same file at once.
  const queue = useRef<Promise<void>>(Promise.resolve())
  // Local edits not yet confirmed by Drive. A failed push keeps this set, so the next sync sends them.
  const dirty = useRef(false)
  // Whether the last sync worked, for the actions that run one and then go on.
  const syncOk = useRef(true)

  const commit = (next: ProfileBook, silent: boolean) => {
    bookRef.current = next
    callbacks.current.onBook(next, silent)
  }

  const fail = (cause: unknown) => {
    if (cause instanceof SignInError || (cause instanceof DriveError && cause.status === 401)) {
      clearSession()
      setSignedIn(false)
      setStatus('signin')
    } else {
      setStatus('error')
    }
    setMessage(cause instanceof Error ? cause.message : t('Google Drive could not be reached.'))
  }

  /** Pulls the file of the active profile; pushes too when `force` or when the merge brings something the file lacks. */
  const runSync = (force: boolean, interactive: boolean): Promise<void> => {
    const task = async () => {
      const active = activeProfile(bookRef.current)
      const current = active.drive
      if (!current || !googleConfigured()) return
      setStatus('syncing')
      try {
        const token = await getAccessToken(interactive)
        setSignedIn(true)
        const result = await syncWithDrive(active.id, active, current, token, force || dirty.current)
        dirty.current = false
        // Read on every sync: a link saved from a picked file used to keep a file name as its folder, and a folder the app cannot see gives null.
        const folderName = (await folderOf(result.link.fileId, token).catch(() => null))?.name ?? null
        // The archive may have been written while this sync ran: its link fields come from the book as it is now.
        const archiveLink = activeProfile(bookRef.current).drive
        const link = { ...result.link, folderName, ...(archiveLink ? { archiveId: archiveLink.archiveId, archiveVersion: archiveLink.archiveVersion } : {}) }
        // Settings of the file are applied only when the file is newer than what is on screen now.
        const now = activeProfile(bookRef.current)
        let next = { ...bookRef.current, profiles: bookRef.current.profiles.map((item) => (item.id === active.id ? { ...item, drive: link } : item)) }
        if (result.doc.settings.settingsAt > (now.settingsAt ?? '')) {
          next = applySettings(next, active.id, result.doc.settings, result.doc.settings.settingsAt)
        }
        commit(next, true)
        setStatus(result.link.canEdit ? 'saved' : 'readonly')
        setMessage(null)
        syncOk.current = true
        if (result.changed) callbacks.current.onPulled()
      } catch (cause) {
        syncOk.current = false
        fail(cause)
      }
    }
    queue.current = queue.current.then(task, task)
    return queue.current
  }

  // A local edit is sent after a short pause, so typing is not a request per keystroke.
  useEffect(() => {
    let timer: number | undefined
    const onChange = (event: Event) => {
      const id = (event as CustomEvent<string>).detail
      const active = activeProfile(bookRef.current)
      if (id !== active.id || !active.drive || active.drive.canEdit === false) return
      dirty.current = true
      window.clearTimeout(timer)
      timer = window.setTimeout(() => void runSync(true, false), PUSH_DELAY_MS)
    }
    window.addEventListener(CHANGE_EVENT, onChange)
    return () => {
      window.removeEventListener(CHANGE_EVENT, onChange)
      window.clearTimeout(timer)
    }
    // runSync reads only refs, so one subscription is enough.
  }, [])

  // A message belongs to the profile it was shown for: switching profile clears it.
  useEffect(() => {
    setMessage(null)
  }, [profile.id])

  // Opening a linked profile pulls its latest copy.
  useEffect(() => {
    if (!linked) {
      setStatus('off')
      setPending(null)
      return
    }
    void runSync(false, false)
  }, [profile.id, linked?.fileId])

  // Sign-in leaves the page and comes back. When Google refused, the card says why. A linked profile gets it from its own sync.
  useEffect(() => {
    const note = signInNote()
    if (!note) return
    setStatus('error')
    setMessage(note)
  }, [])

  // Coming back to the tab pulls changes made on another device.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== 'visible' || !activeProfile(bookRef.current).drive || !hasSession()) return
      void runSync(false, false)
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [])

  // An import or a Garmin sync changed the activities: the archive is saved once they stop changing.
  // writeArchive reads only refs, so one timer per change is enough.
  useEffect(() => {
    if (revision === 0) return
    const timer = window.setTimeout(() => {
      const task = async () => {
        const link = activeProfile(bookRef.current).drive
        if (!link || !link.canEdit || !hasSession() || !googleConfigured()) return
        try {
          await writeArchive(await getAccessToken(false), false)
        } catch (cause) {
          fail(cause)
        }
      }
      queue.current = queue.current.then(task, task)
    }, ARCHIVE_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [revision])

  // The account shown on the card follows the sign-in.
  useEffect(() => {
    if (!signedIn) {
      setEmail(null)
      return
    }
    let cancelled = false
    void getAccessToken(false)
      .then(accountEmail)
      .then((value) => {
        if (!cancelled) setEmail(value)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [signedIn])

  const signIn = async () => {
    setMessage(null)
    try {
      await getAccessToken(true)
      setSignedIn(true)
      if (activeProfile(bookRef.current).drive) await runSync(false, false)
      else setStatus('off')
    } catch (cause) {
      fail(cause)
    }
  }

  /** Loads an archive from Drive into this device. `merge` adds the activities missing here; `replace` reloads them all. */
  const restoreFrom = async (archiveId: string, mode: 'merge' | 'replace', token: string) => {
    // The version is read first: if the file changes while it downloads, the next write sees a newer one and merges.
    const { version } = await getFile(archiveId, token)
    const archive = await readArchive(await downloadFile(archiveId, token))
    await callbacks.current.loadArchive(archive, mode)
    const latest = activeProfile(bookRef.current)
    if (latest.drive?.archiveId === archiveId) commit(setDriveLink(bookRef.current, latest.id, { ...latest.drive, archiveVersion: version }), true)
  }

  /** Creates the archive file next to the profile file. Where Drive refuses that folder, the athlete picks one, unless `interactive` is false. */
  const createArchiveFile = async (token: string, blob: Blob, link: DriveLink, interactive: boolean): Promise<DriveFile | null> => {
    const upload = (parentId: string | undefined) => uploadFile(token, blob, { name: ARCHIVE_FILE, mimeType: ARCHIVE_TYPE, parentId })
    const [parentId] = await parentsOf(link.fileId, token).catch(() => [])
    if (parentId) {
      try {
        return await upload(parentId)
      } catch (cause) {
        // A folder the athlete did not pick is invisible to the app: Drive answers "not found".
        if (!(cause instanceof DriveError) || cause.status !== 404) throw cause
      }
    }
    if (!interactive) return null
    const folder = await pickDrive(token, { mode: 'folder', title: t('Choose the folder for the archive') })
    return folder ? upload(folder.id) : null
  }

  /**
   * Writes the activities of this device to the archive in Drive. When the archive changed since this device last
   * read or wrote it, its activities are merged in first, so nothing another device saved is lost.
   * Null when there is nothing to write or nowhere to write it.
   */
  const writeArchive = async (token: string, interactive: boolean): Promise<string | null> => {
    const active = activeProfile(bookRef.current)
    const link = active.drive
    if (!link || callbacks.current.snapshot().activities.length === 0) return null
    let file: DriveFile | null = null
    if (link.archiveId) {
      const remote = await getFile(link.archiveId, token)
      if (!remote.canEdit) return t('The archive is view only for you, so it was not saved.')
      if (remote.version !== (link.archiveVersion ?? null)) {
        await callbacks.current.loadArchive(await readArchive(await downloadFile(link.archiveId, token)), 'merge')
      }
    }
    const blob = await encodeArchive(callbacks.current.snapshot())
    file = link.archiveId ? await uploadFile(token, blob, { name: ARCHIVE_FILE, mimeType: ARCHIVE_TYPE, fileId: link.archiveId }) : await createArchiveFile(token, blob, link, interactive)
    if (!file) return null
    const latest = activeProfile(bookRef.current)
    if (latest.drive) commit(setDriveLink(bookRef.current, latest.id, { ...latest.drive, archiveId: file.id, archiveVersion: file.version }), true)
    return t('Archive saved ({size}).', { size: megabytes(blob.size) })
  }

  /** Right after linking: load the archive when this device has no activities, or save this device's archive when there is none in Drive. */
  const settleArchive = async (token: string): Promise<string | null> => {
    const active = activeProfile(bookRef.current)
    const link = active.drive
    if (!link) return null
    if (link.archiveId) {
      if (activityCount.current === 0) {
        await restoreFrom(link.archiveId, 'replace', token)
        return t('Archive loaded from Drive.')
      }
      // Both sides have activities: the Drive ones this device lacks are added first, so the write below never drops them.
      await restoreFrom(link.archiveId, 'merge', token)
      if (!link.canEdit) return null
      return (await writeArchive(token, true)) ?? t(NO_ARCHIVE)
    }
    if (!link.canEdit) return null
    return (await writeArchive(token, true)) ?? t(NO_ARCHIVE)
  }

  /** Empties this device: planner data, name and heart rate, activities and the Garmin login. The profile keeps its id. */
  const eraseDevice = async (profileId: string) => {
    removePlannerData(profileId)
    await callbacks.current.disconnectGarmin()
    await callbacks.current.disconnectCoros()
    await callbacks.current.clear()
    commit(resetProfile(bookRef.current, profileId), true)
    callbacks.current.onPulled()
  }

  /** Saves the profile as a new file in the folder, with the archive of this device when there is one. */
  const saveNew = async (profileId: string, folder: { id: string; name: string }, archive: ArchiveRef, token: string) => {
    const stamped = stampSettings(bookRef.current, profileId, new Date().toISOString())
    const link = await createProfileFile(profileId, activeProfile(stamped), token, folder)
    // This device's data becomes that Drive file: move connector logins with it.
    await migrateConnectors(profileId, link.fileId)
    moveGarminSession(profileId, link.fileId)
    // Linking does not move the activities: a profile saved here keeps the bundle of this device.
    commit(setDriveLink(stamped, profileId, { ...link, archiveId: archive.id, archiveVersion: archive.version }), true)
    const note = await settleArchive(token)
    setStatus(link.canEdit ? 'saved' : 'readonly')
    setMessage(withNote(t('Saved to the folder "{folder}".', { folder: folder.name }), note))
  }

  /** The profile file is known. It is linked, or the athlete is asked first when linking could mix two profiles or lose data on this device. */
  const openProfile = async (active: Profile, remote: { file: DriveFile; doc: ProfileDoc }, folder: { id: string; name: string }, archive: ArchiveRef, token: string) => {
    // One folder, one profile: a profile with another name is never linked or merged without being asked.
    if (remote.doc.settings.name.trim().toLowerCase() !== active.name.trim().toLowerCase()) {
      setPending({ kind: 'other', profileId: active.id, file: remote.file, doc: remote.doc, folder, archiveId: archive.id, archiveVersion: archive.version, localName: active.name })
      setStatus('off')
      return
    }
    if (!hasLocalPlanner(active.id)) {
      // Nothing to lose here: link and merge, which loads the file's data into this profile.
      commit(setDriveLink(bookRef.current, active.id, driveLinkOf(remote.file, folder, archive.id, null, archive.version)), true)
      await runSync(true, true)
      if (!syncOk.current) return
      await settleArchive(token)
      // The profile came from Drive. The window says whether its archive came with it, since without one it has no activities.
      setMessage(null)
      setPending({ kind: 'loaded', profileName: remote.doc.settings.name, folderName: folder.name, archive: Boolean(activeProfile(bookRef.current).drive?.archiveId) })
      return
    }
    setPending({
      kind: 'profile',
      profileId: active.id,
      file: remote.file,
      doc: remote.doc,
      folder,
      archiveId: archive.id,
      archiveVersion: archive.version,
      local: { sessions: loadPlan(active.id).length, plans: loadBook(active.id).plans.length },
      remote: { sessions: remote.doc.sessions.length, plans: remote.doc.plans.length },
    })
    setStatus('off')
  }

  /** Starts a link: only a profile without a Drive file can begin one. Returns the token, or null when nothing can start. */
  const beginLink = async (): Promise<{ active: Profile; token: string } | null> => {
    const active = activeProfile(bookRef.current)
    if (active.drive) return null
    setStatus('syncing')
    setMessage(null)
    setPending(null)
    const token = await getAccessToken(true)
    setSignedIn(true)
    return { active, token }
  }

  /** Folder flow: the profile is saved in a folder the athlete picks. A profile this app already saved there is linked instead of copied. */
  const saveToDrive = async () => {
    try {
      const begun = await beginLink()
      if (!begun) return
      const { active, token } = begun
      const folder = await pickDrive(token, { mode: 'folder', title: t('Choose the folder for the profile') })
      if (!folder) {
        setStatus('off')
        return
      }
      // The app sees the files it saved in this folder, whatever device it did that from.
      const [existing] = await findFiles(token, folder.id, PROFILE_FILE)
      const [archive] = [...(await findFiles(token, folder.id, ARCHIVE_FILE)), ...(await findFiles(token, folder.id, LEGACY_ARCHIVE_FILE))]
      const archiveRef: ArchiveRef = { id: archive?.id ?? null, version: archive?.version ?? null }
      if (!existing) {
        // This profile is not in the folder yet. The window asks whether to save it there or to start a new profile.
        setPending({ kind: 'missing', profileId: active.id, folder, archiveId: archiveRef.id, archiveVersion: archiveRef.version, localName: active.name })
        setStatus('off')
        return
      }
      await openProfile(active, await readRemote(existing.id, token), folder, archiveRef, token)
    } catch (cause) {
      fail(cause)
    }
  }

  /**
   * File flow: the athlete ticks the profile file and the archive in the Drive chooser. Under `drive.file` only
   * what is picked can be read, so a folder is no use. A file that was picked alone gets a window that says what that loads.
   */
  const linkFiles = async () => {
    try {
      const begun = await beginLink()
      if (!begun) return
      const { active, token } = begun
      const picked = await pickDriveFiles(token, t('Choose the profile file and the archive'))
      if (picked.length === 0) {
        setStatus('off')
        return
      }
      const { profile: profileItem, archive: archiveItem } = classifyPicked(picked)
      if (!profileItem && !archiveItem) {
        setStatus('off')
        setMessage(t('None of the picked files is an AsphaltBurner file. Pick "{profile}" and "{archive}".', { profile: PROFILE_FILE, archive: ARCHIVE_FILE }))
        return
      }
      const archiveFile = archiveItem ? await getFile(archiveItem.id, token) : null
      if (!profileItem && archiveFile) {
        // Archive alone: it holds activities only. This device can take them and create its profile file, or the athlete picks both files.
        const archive = await readArchive(await downloadFile(archiveFile.id, token))
        setPending({ kind: 'archiveOnly', profileId: active.id, file: archiveFile, archive, canCreate: !hasLocalPlanner(active.id) })
        setStatus('off')
        return
      }
      const remote = await readRemote(profileItem!.id, token)
      // The folder of a file the athlete picked alone is usually invisible to the app: its name stays empty and the card shows "not shown".
      const folder = { id: '', name: (await folderOf(remote.file.id, token).catch(() => null))?.name ?? '' }
      const archiveRef: ArchiveRef = { id: archiveFile?.id ?? null, version: archiveFile?.version ?? null }
      if (!archiveFile) {
        // Profile alone: the window says that only the profile history is loaded.
        setPending({ kind: 'profileOnly', profileId: active.id, file: remote.file, doc: remote.doc, folder })
        setStatus('off')
        return
      }
      await openProfile(active, remote, folder, archiveRef, token)
    } catch (cause) {
      fail(cause)
    }
  }

  const answer = async (choice: PromptChoice) => {
    const current = pending
    setPending(null)
    if (!current || current.kind === 'loaded' || current.kind === 'fresh') return
    if (choice === 'cancel') {
      setStatus(activeProfile(bookRef.current).drive ? 'saved' : 'off')
      setMessage(t('Nothing was linked. This device keeps its data.'))
      return
    }
    if (choice === 'again') {
      await linkFiles()
      return
    }
    setStatus('syncing')
    try {
      const token = await getAccessToken(true)
      setSignedIn(true)
      if (current.kind === 'missing') {
        if (choice === 'new') await eraseDevice(current.profileId)
        await saveNew(current.profileId, current.folder, { id: current.archiveId, version: current.archiveVersion }, token)
        // The empty profile is saved: the window says how to bring the history back.
        if (choice === 'new') setPending({ kind: 'fresh', folderName: current.folder.name })
        return
      }
      if (current.kind === 'profileOnly') {
        // Only the profile history comes: plans, sessions, week blocks and settings. The archive is created on the first backup.
        await openProfile(activeProfile(bookRef.current), { file: current.file, doc: current.doc }, current.folder, { id: null, version: null }, token)
        return
      }
      if (current.kind === 'archiveOnly') {
        // Only the activities come. The profile file is created in a folder the athlete picks, and the archive is linked to it.
        const folder = await pickDrive(token, { mode: 'folder', title: t('Choose the folder for the profile file') })
        if (!folder) {
          setStatus('off')
          setMessage(t('Nothing was loaded. Pick a folder to create the profile file.'))
          return
        }
        // saveNew settles the archive: an empty device loads it, a device with activities merges it.
        await saveNew(current.profileId, folder, { id: current.file.id, version: current.file.version }, token)
        return
      }
      if (choice === 'replace') {
        // The file wins: this device's planner data is replaced by the file's.
        applyDoc(current.profileId, current.doc)
        const linkedBook = setDriveLink(bookRef.current, current.profileId, driveLinkOf(current.file, current.folder, current.archiveId, current.file.version, current.archiveVersion))
        commit(applySettings(linkedBook, current.profileId, current.doc.settings, current.doc.settings.settingsAt), true)
        callbacks.current.onPulled()
      } else {
        // Merge: link without a known version, so the sync pulls the file, merges by item, and pushes the result.
        commit(setDriveLink(bookRef.current, current.profileId, driveLinkOf(current.file, current.folder, current.archiveId, null, current.archiveVersion)), true)
        await runSync(true, true)
        if (!syncOk.current) return
      }
      if (current.kind === 'other') {
        // Load means all of it: the planner data above, and the archive, which replaces the activities on this device.
        if (current.archiveId) await restoreFrom(current.archiveId, 'replace', token)
        setStatus(current.file.canEdit ? 'saved' : 'readonly')
        setMessage(null)
        setPending({ kind: 'loaded', profileName: current.doc.settings.name, folderName: current.folder.name, archive: Boolean(current.archiveId) })
        return
      }
      const note = await settleArchive(token)
      setStatus(current.file.canEdit ? 'saved' : 'readonly')
      const done = choice === 'merge' ? t('Merged with the profile in "{folder}".', { folder: current.folder.name }) : t('Replaced the data of this device with the profile in "{folder}".', { folder: current.folder.name })
      setMessage(withNote(done, note))
    } catch (cause) {
      fail(cause)
    }
  }

  const changeFolder = async () => {
    const active = activeProfile(bookRef.current)
    const link = active.drive
    if (!link) return
    if (!link.canEdit) {
      setMessage(t('You have view access to this file, so it cannot be moved.'))
      return
    }
    setStatus('syncing')
    setMessage(null)
    try {
      const token = await getAccessToken(true)
      setSignedIn(true)
      const folder = await pickDrive(token, { mode: 'folder', title: t('Choose the folder for the profile') })
      if (!folder) {
        setStatus('saved')
        return
      }
      await moveFile(link.fileId, folder.id, token)
      if (link.archiveId) await moveFile(link.archiveId, folder.id, token)
      commit(setDriveLink(bookRef.current, active.id, { ...link, folderName: folder.name }), true)
      setStatus('saved')
      setMessage(t('Moved to the folder "{folder}".', { folder: folder.name }))
    } catch (cause) {
      fail(cause)
    }
  }

  const backupArchive = async () => {
    if (!activeProfile(bookRef.current).drive) return
    setStatus('syncing')
    setMessage(null)
    try {
      const token = await getAccessToken(true)
      setSignedIn(true)
      const note = await writeArchive(token, true)
      if (!note) throw new Error(callbacks.current.snapshot().activities.length === 0 ? t('This device has no activities to back up. Import a Strava or Garmin zip first.') : t('No folder was chosen, so the archive was not saved.'))
      setStatus('saved')
      setMessage(note)
    } catch (cause) {
      fail(cause)
    }
  }

  const clearLocal = async () => {
    const active = activeProfile(bookRef.current)
    await eraseDevice(active.id)
    dirty.current = false
    setPending(null)
    setStatus('off')
    setMessage(t('Data cleared on this device. Drive files were not changed.'))
  }

  /** Signs the Google account out of this tab and removes the file link of this profile, so the next account starts clean. Local data stays. */
  const logOut = () => {
    const active = activeProfile(bookRef.current)
    clearSession()
    resetWelcome()
    dirty.current = false
    setSignedIn(false)
    setEmail(null)
    setPending(null)
    commit(setDriveLink(bookRef.current, active.id, null), true)
    setStatus('off')
    setMessage(t('Logged out. Data stays in this browser.'))
  }

  const value: DriveValue = {
    configured: googleConfigured(),
    status,
    message,
    linked,
    signedIn,
    email,
    signIn,
    linkFiles,
    saveToDrive,
    changeFolder,
    prompt: pending ? viewOf(pending) : null,
    answer,
    archiveHint: linked && linked.canEdit && !linked.archiveId && ready ? (activities.length > 0 ? t(ARCHIVE_TODO) : t(NO_ARCHIVE)) : null,
    syncNow: () => runSync(true, true),
    backupArchive,
    logOut,
    clearLocal,
  }

  return <DriveContext.Provider value={value}>{children}</DriveContext.Provider>
}
