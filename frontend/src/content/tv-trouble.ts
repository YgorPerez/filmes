// What went wrong on the page of a TV or on a Chromecast, which has nobody to
// read its console (spec #4020). The page says one of these kinds and why; the
// server puts them in its log, and takes nothing that is not listed here.

export const TV_TROUBLES = [
  /** The selected source could not be resolved or opened. */
  'source',
  'subtitle',
  /** A file played and then failed. */
  'file_stopped',
  /** The debrid gave no converted version. */
  'conversion',
  'metadata',
  /** What plays a converted version did not load. */
  'converted_part',
  /** A converted version gave nothing more. */
  'converted_film',
  /** The converter refused a piece. */
  'converter',
  /** A piece ended before it brought anything. */
  'piece',
  'first_byte',
  'fragment',
  'playback',
  /** The count of a conversion broke; the film went on (#4758). */
  'conversion_count',
  /** Nobody knows the original she asks for: what the voice was chosen by
   * (#6140). */
  'original_unknown',
] as const
export const TV_REASONS = [
  'no_answer',
  /** None in the time for it. */
  'late',
  'empty',
  'subtitle_missing',
  'source_changed',
  'source_unsupported',
  'voice_unavailable',
  /** The language of the title's country. */
  'country',
  'nothing',
  'media_stalled',
  'media_first_frame',
  'media_silent',
  'media_seek',
  'media_decoding',
  'media_decoder',
  'media_error',
  /** It arrived slower than it plays (#5001). */
  'slow',
  /** It is not as long as the film it was to go on with. */
  'wrong_length',
  /** The connection dropped. */
  'media_error_2',
  'abort_error',
  'error',
  'invalid_state_error',
  'not_supported_error',
  'quota_exceeded_error',
  'range_error',
  'syntax_error',
  'type_error',
] as const

export type TvTrouble = {
  trouble: (typeof TV_TROUBLES)[number]
  reason?: string
  status?: number
}
