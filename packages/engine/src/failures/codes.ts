// The names a failure may have (#5282), one list for the clients, which write them, and the server, which keeps them.
// `reportFailure` (`packages/finder/failure-report.ts`) takes no other, so a name that is not here does not compile; one
// that arrives all the same is kept as `error`, and the server's log says which it was. It imports nothing: the clients
// load only its types.
//
// To add one, write it in the list of its operation. Each `#` at the end stands for one digit at most: `refused_###` is
// `refused_403`. The app's Kotlin cannot read these types: a code of its own goes here too, and in
// `test/failures/codes.test.ts`.

/** The kinds of error there are, as `errorCode` of the client writes them. */
const ERRORS = [
  'error',
  'type_error',
  'reference_error',
  'range_error',
  'syntax_error',
  'eval_error',
  'uri_error',
  'aggregate_error',
  'internal_error',
  'security_error',
  'not_allowed_error',
  'not_found_error',
  'invalid_state_error',
  'invalid_access_error',
  'quota_exceeded_error',
  'not_supported_error',
  'data_clone_error',
  'timeout_error',
  'network_error',
  'constraint_error',
  'encoding_error',
  'operation_error',
  'not_readable_error',
  'transaction_inactive_error',
  'version_error',
  'data_error',
  'unknown_error',
  'hierarchy_request_error',
  'sqlite_error',
  'engine_error',
  'server_error',
] as const

/** What an error that is no playback may be. */
const MET = [
  ...ERRORS,
  'react_####',
  'refused',
  'refused_###',
  'chunk_missing',
  'reported',
] as const

/** A screen that took too long to open (#3167). */
export const SLOW = 'slow'
/** A screen whose UI dropped frames during active interaction (#4420). */
export const LOW_FPS = 'low_fps'

const PAGE = [
  ...MET,
  /** A read that took a page's whole time. */
  'network_timeout',
  SLOW,
  LOW_FPS,
  'missing_episode',
  'translation_provider',
  'translation_timeout',
  // Pictures.
  'image_load_failed',
  'picture_prefetch',
  'picture_display',
  'logo_canvas',
  'logo_pixels',
  'logo_load',
  'logo_decode',
  'motion_unavailable',
  // A part of the page that loads only when she opens it.
  'parts_dialog_load',
  'tv_remote_load',
  'tv_sending_connect',
  // A video on the TV (#4521): YouTube's own number, or a cause of ours.
  'video_refused_###',
  'video_no_web_view',
  'video_web_view_gone',
  'video_no_answer',
  'video_failed',
] as const

const ACTION = [
  ...MET,
  // Cinemas: the seat maps, the address search and the browser's own number
  // for a place it did not find.
  'cinema_seats_network',
  'cinema_seats_failed',
  'photon_###',
  'photon_timeout',
  'photon_network',
  'photon_response',
  'geolocation_#',
  // A list file she picked to import.
  'picker',
  'file',
  'anime_json',
  'anime_json_syntax',
  'anime_gzip',
  'anime_xml',
  'anime_large',
  'anime_entities',
  'anime_empty',
  'anime_manga',
  'anime_scale',
  // Transmitir (#4020): what did not go; Google's own reason is in the step.
  'cast_script',
  'cast_connect',
  'cast_message',
  'cast_volume',
  'cast_code',
  'cast_grant',
] as const

/** Why a play failed (`web-player.ts`, `playback-recovery.ts` and the app's
 * PlaybackRecovery.kt): what the resolver or the network answered, and what
 * the player saw. */
const PLAY = [
  'no_source',
  'preparing',
  'provider_unavailable',
  'provider_denied',
  'addon_unavailable',
  'addon_throttled',
  'invalid_key',
  'invalid_request',
  'file_restricted',
  'age_rating',
  'unauthorized',
  'locked',
  'playback_off',
  'playback_terms',
  'busy',
  'unavailable',
  'gateway_error',
  'http_error',
  'app_error',
  'network_error',
  'network_timeout',
  'network_offline',
  'forbidden',
  'not_found',
  'torrent_only',
  'torrent_unavailable',
  'preview_incompatible',
  'preview_unconfirmed',
  'media_error',
  'media_error_1',
  'media_error_2',
  'media_error_3',
  'media_error_4',
  'media_stalled',
  'media_first_frame',
  'media_silent',
  'media_paused',
  'media_too_far',
  'picture_stutter',
  'missed_quality',
  'missed_audio',
  'original_unknown',
  'slow_start',
  'converter_failed',
  'seek_elsewhere',
  'wrong_audio',
  'wrong_subtitle',
  'reported',
  'camera_only',
  'engine_unavailable',
  'source_changed',
  'http_###',
  'media_wrong_language',
  'media_wrong_length',
  'media_cannot_resume',
] as const

/** Media3's `PlaybackException`, as the app's `mediaCode` writes it. */
const MEDIA3 = [
  'media_invalid_state',
  'media_invalid_error_code',
  'media_custom_error_code',
  'media_bad_value',
  'media_permission_denied',
  'media_not_supported',
  'media_disconnected',
  'media_authentication_expired',
  'media_premium_account_required',
  'media_concurrent_stream_limit',
  'media_parental_control_restricted',
  'media_not_available_in_region',
  'media_skip_limit_reached',
  'media_setup_required',
  'media_end_of_playlist',
  'media_content_already_playing',
  'media_unspecified',
  'media_remote_error',
  'media_behind_live_window',
  'media_timeout',
  'media_failed_runtime_check',
  'media_io_unspecified',
  'media_io_network_connection_failed',
  'media_io_network_connection_timeout',
  'media_io_invalid_http_content_type',
  'media_io_bad_http_status',
  'media_io_file_not_found',
  'media_io_no_permission',
  'media_io_cleartext_not_permitted',
  'media_io_read_position_out_of_range',
  'media_parsing_container_malformed',
  'media_parsing_container_unsupported',
  'media_parsing_manifest_malformed',
  'media_parsing_manifest_unsupported',
  'media_decoder_init_failed',
  'media_decoder_query_failed',
  'media_decoding_failed',
  'media_decoding_format_exceeds_capabilities',
  'media_decoding_format_unsupported',
  'media_decoding_resources_reclaimed',
  'media_audio_track_offload_init_failed',
  'media_audio_track_offload_write_failed',
  'media_audio_track_init_failed',
  'media_audio_track_write_failed',
  'media_drm_unspecified',
  'media_drm_scheme_unsupported',
  'media_drm_provisioning_failed',
  'media_drm_content_error',
  'media_drm_license_acquisition_failed',
  'media_drm_license_expired',
  'media_drm_disallowed_operation',
  'media_drm_system_error',
  'media_drm_device_revoked',
  'media_video_frame_processor_init_failed',
  'media_video_frame_processing_failed',
] as const

/** Why a Download did not end (PhoneDownloads.kt), besides what a play's
 * request may answer. */
const DOWNLOAD = [
  'download_queue',
  'download_failed',
  'unsupported_video',
  'file_refused',
] as const

/** What closed the app (#2935), which only Kotlin says: the errors of Kotlin
 * and Java, a library of the app's and an app that stopped answering. */
const CRASHES =
  /^(?:native_crash|not_responding|(?:(?:null_pointer|illegal_(?:state|argument)|(?:array_|string_)?index_out_of_bounds|class_(?:cast|not_found)|concurrent_modification|unsupported_operation|number_format|arithmetic|no_such_element|uninitialized_property_access|runtime|security|interrupted|execution|cancellation|rejected_execution|timeout|io|file_not_found|socket|json|sq_?lite\w{0,30}|bad_token|dead_object|dead_system|transaction_too_large|remote|activity_not_found|resources_not_found|not_found|inflate|key_store|codec|playback)_)?exception|(?:out_of_memory|stack_overflow|no_such_(?:method|field)|no_class_def_found|unsatisfied_link|exception_in_initializer|assertion|linkage|verify|abstract_method|not_implemented)_error)$/

const CODES = {
  playback: [...PLAY, ...MEDIA3, ...ERRORS],
  page: PAGE,
  action: ACTION,
  request: MET,
  download: [...PLAY, ...MEDIA3, ...DOWNLOAD],
  crash: MET,
} as const
type Operation = keyof typeof CODES

/** `refused_###` as what a client writes, `refused_403`. */
type Numbered<T extends string> = T extends `${infer Name}_#${string}`
  ? `${Name}_${number}`
  : T
export type ErrorCode = (typeof ERRORS)[number]
/** What a failure of `O` may be called. */
export type FailureCode<O extends Operation> =
  | Numbered<(typeof CODES)[O][number]>
  /** Why the browser's database did not take the offline edits (#3491), which
   * then wait in its simple storage. */
  | (O extends 'page' ? `edits_${ErrorCode}` : never)

/** Whether `code` is a name `operation` may give a failure. */
export function isFailureCode(operation: Operation, code: string): boolean {
  const listed: readonly string[] = CODES[operation]
  const kinds: readonly string[] = ERRORS
  if (listed.includes(code)) return true
  if (operation === 'crash' && CRASHES.test(code)) return true
  if (operation === 'page' && code.startsWith('edits_'))
    return kinds.includes(code.slice('edits_'.length))
  const [digits] = /\d+$/.exec(code) ?? []
  if (digits === undefined) return false
  const name = code.slice(0, -digits.length) + '#'.repeat(digits.length)
  return listed.some(
    (one) => one.startsWith(name) && /^#*$/.test(one.slice(name.length)),
  )
}
