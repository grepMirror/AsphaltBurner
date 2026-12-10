export type StreamSample = { t: number; d: number; hr: number | null; speed: number | null }

export type TimeHit = { seconds: number; hr: number | null }
export type SpanHit = { meters: number; hr: number | null }

export type BestTime = { meters: number; seconds: number; hr: number | null }

export declare const RECORD_DISTANCES_M: number[]

export declare function segments<T extends StreamSample>(stream: T[]): T[][]
export declare function toleranceM(meters: number): number
export declare function keptPace(seconds: number, meters: number): boolean
export declare function hrOf(segment: StreamSample[], t0: number, t1: number): number | null
export declare function fastestCovering(segment: StreamSample[], covered: number): { seconds: number; pace: number; hr: number | null } | null
export declare function fastest(segment: StreamSample[], meters: number): TimeHit | null
export declare function farthest(segment: StreamSample[], seconds: number): SpanHit | null
export declare function bestTimesOf(activity: { stream?: StreamSample[] | null }, distances?: number[]): BestTime[]
