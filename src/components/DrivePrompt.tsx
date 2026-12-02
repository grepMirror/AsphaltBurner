import type { ArchiveInfo } from '../lib/drive/appArchive'
import { useDrive, type PromptChoice, type PromptView } from '../lib/drive/DriveProvider'
import { fmtDate, plural, t, useT } from '../lib/i18n'
import { DriveIcon } from './icons'
import { Modal } from './Modal'

type Option = { choice: PromptChoice; title: string; text: string; primary?: boolean }

const session = (value: number) => plural(value, '{count} session', '{count} sessions', { count: value })
const planCount = (value: number) => plural(value, '{count} plan', '{count} plans', { count: value })

/** What an archive holds: where its activities come from, how many and over which dates. */
function archiveSummary(info: ArchiveInfo): string {
  const source =
    info.source === 'strava' ? 'Strava' : info.source === 'garmin' ? 'Garmin' : info.source === 'coros' ? 'COROS' : 'mixed sources'
  const day = (iso: string) => fmtDate(iso, { day: 'numeric', month: 'short', year: 'numeric' })
  const range = info.from && info.to ? t(', from {from} to {to}', { from: day(info.from), to: day(info.to) }) : ''
  return `${t('{source} activities: {count}', { source: t(source), count: session(info.sessions) })}${range}`
}

/** What each choice does, written for the question that is open. */
function describe(prompt: PromptView): { title: string; intro: string; options: Option[] } {
  if (prompt.kind === 'loaded') {
    const where = prompt.folderName ? t(' from "{folder}"', { folder: prompt.folderName }) : t(' from Drive')
    return prompt.archive
      ? {
          title: t('Profile loaded with its archive'),
          intro: t('"{name}" was loaded{where} together with its activity archive.', { name: prompt.profileName, where }),
          options: [{ choice: 'cancel', primary: true, title: 'OK', text: '' }],
        }
      : {
          title: t('Profile loaded without an archive'),
          intro: t(
            '"{name}" was loaded{where}, but no archive was found next to it, so no activities came with it. To add them, import your Strava or Garmin zip on this device (Import zip), then come back to the Google Drive card and click Back up archive.',
            { name: prompt.profileName, where },
          ),
          options: [{ choice: 'cancel', primary: true, title: 'OK', text: '' }],
        }
  }
  if (prompt.kind === 'profileOnly') {
    return {
      title: t('Profile without an archive'),
      intro: t(
        'You picked only the profile file "{name}". This loads your profile history: {sessions}, {plans}, week blocks and heart-rate settings. No activities come with it.',
        { name: prompt.profileName, sessions: plural(prompt.sessions, '{count} planned session', '{count} planned sessions', { count: prompt.sessions }), plans: planCount(prompt.plans) },
      ),
      options: [
        {
          choice: 'load',
          primary: true,
          title: t('Load the profile'),
          text: t(
            'Links the profile file and loads its plans, sessions, week blocks and settings. The activities on this device are kept, and the archive is created in Drive by the first backup.',
          ),
        },
        { choice: 'again', title: t('Choose both files'), text: t('Opens the Drive chooser again, to pick the profile file and the archive together.') },
        { choice: 'cancel', title: t('Cancel'), text: t('Nothing is linked and nothing changes.') },
      ],
    }
  }
  if (prompt.kind === 'archiveOnly') {
    const both: Option = {
      choice: 'again',
      primary: !prompt.canCreate,
      title: t('Choose both files'),
      text: t('Opens the Drive chooser again, to pick the profile file and the archive together.'),
    }
    return {
      title: t('Archive without a profile'),
      intro: prompt.canCreate
        ? t('You picked only the archive. {summary}. An archive holds activities only: no profile, plans or settings.', { summary: archiveSummary(prompt.info) })
        : t(
            'You picked only the archive. {summary}. An archive holds activities only: no profile, plans or settings. This device already has a profile, so pick its profile file together with the archive.',
            { summary: archiveSummary(prompt.info) },
          ),
      options: [
        ...(prompt.canCreate
          ? [
              {
                choice: 'create' as const,
                primary: true,
                title: t('Load the history and create the profile file'),
                text: t(
                  'Loads the activities, then asks for a folder and creates a new profile file there, with the settings of this device, linked to this archive.',
                ),
              },
            ]
          : []),
        both,
        { choice: 'cancel', title: t('Cancel'), text: t('Nothing is linked and nothing changes.') },
      ],
    }
  }
  if (prompt.kind === 'other') {
    return {
      title: t('Another profile is in this folder'),
      intro: t('"{folder}" holds the profile "{remote}", not "{local}". Do you want to load it?', {
        folder: prompt.folderName,
        remote: prompt.remoteName,
        local: prompt.localName,
      }),
      options: [
        {
          choice: 'replace',
          primary: true,
          title: t('Load "{name}"', { name: prompt.remoteName }),
          text: prompt.archive
            ? t('Replaces everything on this device with "{name}" and its archive: sessions, plans, week blocks, heart-rate settings and activities. This cannot be undone.', {
                name: prompt.remoteName,
              })
            : t(
                'Replaces the sessions, plans, week blocks and heart-rate settings of this device with those of "{name}". The folder has no archive, so the activities on this device are kept. This cannot be undone.',
                { name: prompt.remoteName },
              ),
        },
        { choice: 'cancel', title: t('Cancel'), text: t('Nothing is linked and nothing changes.') },
      ],
    }
  }
  if (prompt.kind === 'missing') {
    return {
      title: t('This folder has no profile yet'),
      intro: t('"{folder}" holds no profile file, so "{local}" is not in Drive yet. What do you want to do?', {
        folder: prompt.folderName,
        local: prompt.localName,
      }),
      options: [
        {
          choice: 'sync',
          primary: true,
          title: t('Sync "{name}" to Drive', { name: prompt.localName }),
          text: t('Saves this profile in the folder, with its archive if this device has one. Nothing else in the folder is changed.'),
        },
        {
          choice: 'new',
          title: t('Start over with an empty profile'),
          text: t(
            'Erases everything on this device: "{name}" with its sessions, plans, week blocks and heart-rate settings, the activities and the Garmin connection. An empty profile is then saved in the folder, ready for you to create plans or import a zip. This cannot be undone.',
            { name: prompt.localName },
          ),
        },
        { choice: 'cancel', title: t('Cancel'), text: t('Nothing changes.') },
      ],
    }
  }
  if (prompt.kind === 'fresh') {
    return {
      title: t('Empty profile saved'),
      intro: t(
        'An empty profile was saved in "{folder}". Open your profile (top right) and drop your Strava or Garmin archive in the Activities zone to see your whole history. You can also change the profile name there.',
        { folder: prompt.folderName },
      ),
      options: [{ choice: 'cancel', primary: true, title: 'OK', text: '' }],
    }
  }
  return {
    title: t('This folder already has your profile'),
    intro: t(
      '"{folder}" holds a profile file for this profile, and this device has planner data too. This device: {localSessions}, {localPlans}. In Drive: {remoteSessions}, {remotePlans}.',
      {
        folder: prompt.folderName,
        localSessions: session(prompt.local.sessions),
        localPlans: planCount(prompt.local.plans),
        remoteSessions: session(prompt.remote.sessions),
        remotePlans: planCount(prompt.remote.plans),
      },
    ),
    options: [
      {
        choice: 'merge',
        primary: true,
        title: t('Merge'),
        text: t(
          'Keeps the sessions, plans and week blocks of both. When the same item is in both, the copy edited most recently wins. The merged result is saved to the file in Drive.',
        ),
      },
      {
        choice: 'replace',
        title: t("Replace this device's data"),
        text: t(
          "Deletes this device's sessions, plans and week blocks and loads those of the Drive file instead. Heart-rate settings come from the file too. This cannot be undone.",
        ),
      },
      { choice: 'cancel', title: t('Cancel'), text: t('Nothing is linked and nothing changes.') },
    ],
  }
}

/** Window asking what to do when Drive and this device both have data. Closing it counts as cancel. */
export function DrivePrompt() {
  const drive = useDrive()
  useT()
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
