import { t } from '../i18n'
import { loadScript } from './auth'
import { GOOGLE } from './config'

const API_SCRIPT = 'https://apis.google.com/js/api.js'

export type PickedItem = { id: string; name: string; mimeType?: string }

type DocsView = {
  setMimeTypes: (mimeTypes: string) => DocsView
  setSelectFolderEnabled: (enabled: boolean) => DocsView
  setIncludeFolders: (enabled: boolean) => DocsView
  setOwnedByMe: (owned: boolean) => DocsView
  setLabel: (label: string) => DocsView
}
type PickerBuilder = {
  addView: (view: DocsView) => PickerBuilder
  setOAuthToken: (token: string) => PickerBuilder
  setDeveloperKey: (key: string) => PickerBuilder
  setAppId: (appId: string) => PickerBuilder
  setTitle: (title: string) => PickerBuilder
  enableFeature: (feature: string) => PickerBuilder
  setCallback: (callback: (data: { action: string; docs?: PickedItem[] }) => void) => PickerBuilder
  build: () => { setVisible: (visible: boolean) => void }
}
type PickerApi = {
  ViewId: { DOCS: string; FOLDERS: string }
  Action: { PICKED: string; CANCEL: string }
  Feature: { MULTISELECT_ENABLED: string }
  DocsView: new (view: string) => DocsView
  PickerBuilder: new () => PickerBuilder
}
type GoogleWindow = {
  gapi?: { load: (library: string, options: { callback: () => void; onerror?: () => void }) => void }
  google?: { picker?: PickerApi }
}

let picker: Promise<PickerApi> | null = null

async function pickerApi(): Promise<PickerApi> {
  if (!picker) {
    picker = (async () => {
      await loadScript(API_SCRIPT)
      const win = window as unknown as GoogleWindow
      const gapi = win.gapi
      if (!gapi) throw new Error(t('Google Picker did not load.'))
      await new Promise<void>((resolve, reject) => gapi.load('picker', { callback: () => resolve(), onerror: () => reject(new Error(t('Google Picker did not load.'))) }))
      const api = win.google?.picker
      if (!api) throw new Error(t('Google Picker did not load.'))
      return api
    })().catch((error: unknown) => {
      picker = null
      throw error
    })
  }
  return picker
}

type Chooser = { views: (api: PickerApi) => DocsView[]; multi: boolean; title: string }

/** Opens the chooser and resolves with what was picked, or an empty list when the user closes it. */
async function choose(token: string, chooser: Chooser): Promise<PickedItem[]> {
  const api = await pickerApi()
  return new Promise((resolve) => {
    const builder = new api.PickerBuilder().setOAuthToken(token).setDeveloperKey(GOOGLE.apiKey).setAppId(GOOGLE.appId).setTitle(chooser.title)
    for (const view of chooser.views(api)) builder.addView(view)
    if (chooser.multi) builder.enableFeature(api.Feature.MULTISELECT_ENABLED)
    builder
      .setCallback((data) => {
        if (data.action === api.Action.PICKED) resolve(data.docs ?? [])
        else if (data.action === api.Action.CANCEL) resolve([])
      })
      .build()
      .setVisible(true)
  })
}

/**
 * Google's own file or folder chooser. Only what the user picks becomes visible to the app.
 * Resolves with `null` when the user closes the chooser.
 */
export async function pickDrive(token: string, options: { mode: 'file' | 'folder'; mimeType?: string; title: string }): Promise<PickedItem | null> {
  const [picked] = await choose(token, {
    title: options.title,
    multi: false,
    views: (api) => {
      const view = new api.DocsView(options.mode === 'folder' ? api.ViewId.FOLDERS : api.ViewId.DOCS)
      if (options.mode === 'folder') view.setSelectFolderEnabled(true).setIncludeFolders(true)
      else if (options.mimeType) view.setMimeTypes(options.mimeType)
      return [view]
    },
  })
  return picked ?? null
}

const fileViews = (api: PickerApi): DocsView[] => [
  new api.DocsView(api.ViewId.DOCS).setIncludeFolders(true).setLabel(t('My Drive')),
  new api.DocsView(api.ViewId.DOCS).setIncludeFolders(true).setOwnedByMe(false).setLabel(t('Shared with me')),
]

/** Phones: the Picker cannot tick several files there (a Google limit), so it is opened once per file. */
function touchOnly(): boolean {
  return window.matchMedia('(pointer: coarse)').matches
}

/**
 * Chooser for the files of a profile: several can be ticked at once, in My Drive or in Shared with me.
 * Under the `drive.file` scope a picked folder gives no access to what it holds, so the files themselves are picked.
 * On a phone the chooser opens for the profile file, then asks whether to open it again for the archive.
 * Resolves with an empty list when the user closes the chooser.
 */
export async function pickDriveFiles(token: string, title: string): Promise<PickedItem[]> {
  if (!touchOnly()) return choose(token, { title, multi: true, views: fileViews })
  const picked: PickedItem[] = []
  while (picked.length < 2) {
    const [next] = await choose(token, { title, multi: false, views: fileViews })
    if (!next || picked.some((item) => item.id === next.id)) break
    picked.push(next)
    if (picked.length === 2) break
    if (!window.confirm(t('"{name}" is picked. Pick the other file now (profile or archive)?', { name: next.name }))) break
  }
  return picked
}
