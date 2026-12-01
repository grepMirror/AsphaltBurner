import type { ArchiveInfo } from '../lib/drive/appArchive'
import { useDrive, type PromptChoice, type PromptView } from '../lib/drive/DriveProvider'
import { DriveIcon } from './icons'
import { Modal } from './Modal'

type Option = { choice: PromptChoice; title: string; text: string; primary?: boolean }

function count(value: number, noun: string): string {
  return `${value} ${noun}${value === 1 ? '' : 's'}`
}

/** What an archive holds: where its activities come from, how many and over which dates. */
function archiveSummary(info: ArchiveInfo): string {
  const source =
    info.source === 'strava' ? 'Strava' : info.source === 'garmin' ? 'Garmin' : info.source === 'coros' ? 'COROS' : 'mixed sources'
  const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
  const range = info.from && info.to ? `, from ${day(info.from)} to ${day(info.to)}` : ''
  return `${source} activities: ${count(info.sessions, 'session')}${range}`
}

/** What each choice does, written for the question that is open. */
function describe(prompt: PromptView): { title: string; intro: string; options: Option[] } {
  if (prompt.kind === 'loaded') {
    const where = prompt.folderName ? ` from "${prompt.folderName}"` : ' from Drive'
    return prompt.archive
      ? {
          title: 'Profile loaded with its archive',
          intro: `"${prompt.profileName}" was loaded${where} together with its activity archive.`,
          options: [{ choice: 'cancel', primary: true, title: 'OK', text: '' }],
        }
      : {
          title: 'Profile loaded without an archive',
          intro: `"${prompt.profileName}" was loaded${where}, but no archive was found next to it, so no activities came with it. To add them, import your Strava or Garmin zip on this device (Import zip), then come back to the Google Drive card and click Back up archive.`,
          options: [{ choice: 'cancel', primary: true, title: 'OK', text: '' }],
        }
  }
  if (prompt.kind === 'profileOnly') {
    return {
      title: 'Profile without an archive',
      intro: `You picked only the profile file "${prompt.profileName}". This loads your profile history: ${count(prompt.sessions, 'planned session')}, ${count(prompt.plans, 'plan')}, week blocks and heart-rate settings. No activities come with it.`,
      options: [
        {
          choice: 'load',
          primary: true,
          title: 'Load the profile',
          text: 'Links the profile file and loads its plans, sessions, week blocks and settings. The activities on this device are kept, and the archive is created in Drive by the first backup.',
        },
        { choice: 'again', title: 'Choose both files', text: 'Opens the Drive chooser again, to pick the profile file and the archive together.' },
        { choice: 'cancel', title: 'Cancel', text: 'Nothing is linked and nothing changes.' },
      ],
    }
  }
  if (prompt.kind === 'archiveOnly') {
    const both: Option = { choice: 'again', primary: !prompt.canCreate, title: 'Choose both files', text: 'Opens the Drive chooser again, to pick the profile file and the archive together.' }
    return {
      title: 'Archive without a profile',
      intro: `You picked only the archive. ${archiveSummary(prompt.info)}. An archive holds activities only: no profile, plans or settings.${prompt.canCreate ? '' : ' This device already has a profile, so pick its profile file together with the archive.'}`,
      options: [
        ...(prompt.canCreate
          ? [
              {
                choice: 'create' as const,
                primary: true,
                title: 'Load the history and create the profile file',
                text: 'Loads the activities, then asks for a folder and creates a new profile file there, with the settings of this device, linked to this archive.',
              },
            ]
          : []),
        both,
        { choice: 'cancel', title: 'Cancel', text: 'Nothing is linked and nothing changes.' },
      ],
    }
  }
  if (prompt.kind === 'other') {
    return {
      title: 'Another profile is in this folder',
      intro: `"${prompt.folderName}" holds the profile "${prompt.remoteName}", not "${prompt.localName}". Do you want to load it?`,
      options: [
        {
          choice: 'replace',
          primary: true,
          title: `Load "${prompt.remoteName}"`,
          text: prompt.archive
            ? `Replaces everything on this device with "${prompt.remoteName}" and its archive: sessions, plans, week blocks, heart-rate settings and activities. This cannot be undone.`
            : `Replaces the sessions, plans, week blocks and heart-rate settings of this device with those of "${prompt.remoteName}". The folder has no archive, so the activities on this device are kept. This cannot be undone.`,
        },
        { choice: 'cancel', title: 'Cancel', text: 'Nothing is linked and nothing changes.' },
      ],
    }
  }
  if (prompt.kind === 'missing') {
    return {
      title: 'This folder has no profile yet',
      intro: `"${prompt.folderName}" holds no profile file, so "${prompt.localName}" is not in Drive yet. What do you want to do?`,
      options: [
        {
          choice: 'sync',
          primary: true,
          title: `Sync "${prompt.localName}" to Drive`,
          text: 'Saves this profile in the folder, with its archive if this device has one. Nothing else in the folder is changed.',
        },
        {
          choice: 'new',
          title: 'Start over with an empty profile',
          text: `Erases everything on this device: "${prompt.localName}" with its sessions, plans, week blocks and heart-rate settings, the activities and the Garmin connection. An empty profile is then saved in the folder, ready for you to create plans or import a zip. This cannot be undone.`,
        },
        { choice: 'cancel', title: 'Cancel', text: 'Nothing changes.' },
      ],
    }
  }
  if (prompt.kind === 'fresh') {
    return {
      title: 'Empty profile saved',
      intro: `An empty profile was saved in "${prompt.folderName}". Open your profile (top right) and drop your Strava or Garmin archive in the Activities zone to see your whole history. You can also change the profile name there.`,
      options: [{ choice: 'cancel', primary: true, title: 'OK', text: '' }],
    }
  }
  return {
    title: 'This folder already has your profile',
    intro: `"${prompt.folderName}" holds a profile file for this profile, and this device has planner data too. This device: ${count(prompt.local.sessions, 'session')}, ${count(prompt.local.plans, 'plan')}. In Drive: ${count(prompt.remote.sessions, 'session')}, ${count(prompt.remote.plans, 'plan')}.`,
    options: [
      {
        choice: 'merge',
        primary: true,
        title: 'Merge',
        text: 'Keeps the sessions, plans and week blocks of both. When the same item is in both, the copy edited most recently wins. The merged result is saved to the file in Drive.',
      },
      {
        choice: 'replace',
        title: "Replace this device's data",
        text: "Deletes this device's sessions, plans and week blocks and loads those of the Drive file instead. Heart-rate settings come from the file too. This cannot be undone.",
      },
      { choice: 'cancel', title: 'Cancel', text: 'Nothing is linked and nothing changes.' },
    ],
  }
}

/** Window asking what to do when Drive and this device both have data. Closing it counts as cancel. */
export function DrivePrompt() {
  const drive = useDrive()
  if (!drive.prompt) return null
  const { title, intro, options } = describe(drive.prompt)

  return (
    <Modal title={title} icon={<DriveIcon size={22} />} onClose={() => void drive.answer('cancel')}>
      <p className="mb-4 text-sm leading-relaxed text-[#C5CAD3]">{intro}</p>
      <div className="flex flex-col gap-2.5">
        {options.map((option) => (
          <button
            key={option.choice}
            type="button"
            onClick={() => void drive.answer(option.choice)}
            className={`rounded-xl border px-4 py-3 text-left hover:border-[#4A5264] ${option.primary ? 'border-sky-300/40 bg-sky-400/10' : 'border-[#262C3B] bg-[#12161E]'}`}
          >
            <span className="block text-sm font-semibold text-[#E8EAF0]">{option.title}</span>
            {option.text ? <span className="mt-1 block text-xs leading-relaxed text-[#9AA3B5]">{option.text}</span> : null}
          </button>
        ))}
      </div>
    </Modal>
  )
}
