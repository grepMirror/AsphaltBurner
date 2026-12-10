declare module 'fit-file-parser' {
  export type FitRecord = {
    position_lat?: number
    position_long?: number
    positionLat?: number
    positionLong?: number
    elapsed_time?: number
    distance?: number
    altitude?: number
    enhanced_altitude?: number
    speed?: number
    enhanced_speed?: number
    heart_rate?: number
    cadence?: number
    power?: number
  }

  export type FitLap = {
    start_time?: Date | string
    total_elapsed_time?: number
    total_timer_time?: number
    total_distance?: number
    total_cycles?: number
    total_strokes?: number
    avg_speed?: number
    enhanced_avg_speed?: number
    avg_heart_rate?: number
    max_heart_rate?: number
    avg_cadence?: number
    avg_fractional_cadence?: number
    total_ascent?: number
    avg_power?: number
    max_power?: number
    intensity?: string | number
    swim_stroke?: string | number
    num_lengths?: number
    num_active_lengths?: number
    first_length_index?: number
    sport?: string
    sub_sport?: string
  }

  export type FitLength = {
    start_time?: Date | string
    total_timer_time?: number
    total_strokes?: number
    swim_stroke?: string | number
    length_type?: string | number
  }

  /** One exercise set. Field names follow the FIT profile; the names are only read when the parser provides them. */
  export type FitSet = {
    start_time?: Date | string
    duration?: number
    repetitions?: number
    weight?: number
    set_type?: string | number
    category?: string | number
    category_subtype?: string | number
    wkt_step_index?: number
  }

  export type FitSession = {
    start_time?: Date | string
    sport?: string
    sub_sport?: string
    total_timer_time?: number
    total_elapsed_time?: number
    total_distance?: number
    total_ascent?: number
    avg_heart_rate?: number
    max_heart_rate?: number
    avg_cadence?: number
    avg_fractional_cadence?: number
    avg_power?: number
    max_power?: number
    normalized_power?: number
    total_work?: number
    intensity_factor?: number
    training_stress_score?: number
    total_training_effect?: number
    pool_length?: number
    pool_length_unit?: string | number
    avg_speed?: number
    enhanced_avg_speed?: number
  }

  export type FitData = {
    records?: FitRecord[]
    sessions?: FitSession[]
    laps?: FitLap[]
    lengths?: FitLength[]
    /** FIT `set` messages (strength). The bundled parser does not decode their fields yet, so this is empty on real files. */
    sets?: FitSet[]
  }

  export default class FitParser {
    constructor(options?: {
      force?: boolean
      mode?: 'list' | 'cascade' | 'both'
      lengthUnit?: string
      speedUnit?: string
      temperatureUnit?: string
      elapsedRecordField?: boolean
    })

    parse(content: ArrayBuffer | Uint8Array, callback: (error: string | null, data: FitData) => void): void
  }
}
