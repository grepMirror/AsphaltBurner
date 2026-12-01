import { frCalendar } from './fr-calendar'
import { frData } from './fr-data'
import { frLoad } from './fr-load'
import { frPlanner } from './fr-planner'
import { frShell } from './fr'

/** Every French entry. Each area has its own file, so areas can be edited without touching the others. */
export const fr = { ...frShell, ...frCalendar, ...frLoad, ...frPlanner, ...frData } as const
