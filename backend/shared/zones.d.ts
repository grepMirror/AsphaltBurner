export type ZoneEdges = readonly [number, number, number, number]
export type HrMethod = 'max' | 'karvonen'
export type HrBasis = { restHr: number; method: HrMethod }
export type ZoneStyle = '5' | '3'
export type Intensity = 'easy' | 'medium' | 'hard'

/** The parts of an activity the zone rules read. */
export type ZoneSource = {
  stream?: { t: number; hr: number | null }[] | null
  avgHr?: number | null
}

export declare const DEFAULT_ZONES: ZoneEdges
export declare const DEFAULT_REST_HR: number
export declare const REST_HR_MIN: number
export declare const REST_HR_MAX: number

export declare function clampRestHr(value: number): number
export declare function reserveRest(maxHr: number, restHr: number): number
export declare function heartRateZone(hr: number, maxHr: number, zones?: ZoneEdges, basis?: HrBasis): number
export declare function intensityFromHeartRate(hr: number, maxHr: number | null, zones?: ZoneEdges, basis?: HrBasis): Intensity | null
export declare function zoneFractions(activity: ZoneSource, maxHr: number, style?: ZoneStyle, zones?: ZoneEdges, basis?: HrBasis): number[] | null
