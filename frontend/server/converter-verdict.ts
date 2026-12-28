// What a check of a debrid's converter says, and what a client whose service
// converts may check (#4917, #4918).

/** Whether a service's converter gives film, when a check could tell. */
export type ConverterVerdict = 'up' | 'down' | 'unknown'

/** Neither ever throws: what kept it from telling is in the log. */
export interface ConverterChecks {
  /** Whether the converter gives film now, by files of the account (#4917). */
  checkConverter?(): Promise<ConverterVerdict>
  /** Whether it gives film of this one download (#4918): `down` only when the
   * service answered with none. */
  checkConverted?(download: string): Promise<ConverterVerdict>
}
