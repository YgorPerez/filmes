// What of a Relatório de falha the agent reads (#2933). Anyone can send one, with no login, so nothing in it that a
// person could have worded goes in the prompt: each field here is a number, one of a fixed list, or something this
// repository has (a route, a file, a function). The person's text and image,
// the title, the Conta, the device's model and the file's name have no field here; of the name go the formats read
// from it. What is not known is `other`, and a field that is not named here does not go.

import type { FailureReport } from '@filmes/engine'
import { failureReportOf } from '@filmes/engine/failure-fields'
import { releaseInfo } from '../../server/addons/release.ts'
import { languageBase } from '../failure-case.ts'

type Git = (...args: string[]) => Promise<string>
type Step = NonNullable<FailureReport['steps']>[number]
type Frame = NonNullable<FailureReport['stack']>[number]
type File = NonNullable<FailureReport['file']>

/** What the repository says at one commit. */
type Known = {
  routes: ReadonlySet<string>
  /** The text of each file of the stack that is there. */
  files: ReadonlyMap<string, string>
}

const BROWSERS = 'samsung edge opera firefox chrome safari brave'
const SYSTEMS = 'android ios windows chromeos macos linux'
const CONTAINERS = 'mkv mp4 m4v avi webm mov ts m2ts wmv direct'
const CODECS = 'av1 hevc h.264 h264 h265 vp9 mpeg2 xvid'
const AUDIO_CODECS = 'aac ac-3 ac3 e-ac-3 eac3 dts truehd opus flac mp3 vorbis'
const PROVIDERS = 'torrentio mediafusion comet brazuca'
const TYPES =
  'video/mp4 video/webm video/x-matroska video/quicktime video/mp2t application/octet-stream application/json text/html text/plain'
/** The steps of a play and how each went, as the players write them
 * (`note` and `media` in the players of `packages/finder`). */
const STEPS =
  'start replacement retry selection media first_frame progress seek slow track source recovery conversion link link_test cache torrent read_ahead preview cache_metadata file_change embedded_text thumbnails engine_speed place report play to_tv to_app motor_tvs motor_ask from_tv tv_kind cast_script cast_connect cast_message cast_volume cast_code cast_grant pick checkpoint next_day left_file network request renew_shelves better picture episode_remux'
const REASONS =
  'success malformed network_timeout none preparing provider account rules session profile playback server network request app file unknown silent stalled error asked landed elsewhere audio subtitle audio_failed subtitle_failed manual kept replacement automatic new_search next_file same_file playing readable unreadable opened unavailable left_out given started failed resting available format connection converter memory video conversion slow after_jump no_jump refused no_frame no_range io_exception ioexception parser_exception eofexception http_data_source_exception invalid_response_code_exception socket_exception socket_timeout_exception connect_exception unknown_host_exception nobody busy declined away changed no_tv no_handoff no_answer no_picture not_saved late no_chrome not_allowed_error type_error timeout_error refusal http_400 http_401 http_403 http_404 http_409 http_429 http_500 http_502 http_503 http_504 no_session timeout api_not_initialized invalid_parameter extension_not_compatible extension_missing receiver_unavailable session_error channel_error load_media_failed data_stopped unplayable another_file wrong_file wrong_length closed found down no_room media_stalled media_wrong_language media_decoding_failed media_decoder_init_failed torrent_only cancelled provider_unavailable provider_denied invalid_key unanswered offline pair locked missing fits too_heavy next_asked only_peers too_large media_too_far missed_quality episode_unavailable episode_session episode_proof episode_renew episode_renew_network episode_close episode_close_network edition scene captions renderer stale output rescued illegal_state_exception illegal_argument_exception codec_exception file_unread kept_link sound_restarted incompatible_backup same_file_unopened'
const FORMATS = `json unreadable none device server download torrent direct`
const ORIGIN =
  /^(?:media_error_\d+|(?:add|info|select|link)\/(?:rejected|malformed|timeout|transport|local)|(?:converter|proxy)\/(?:silent|slow|unreachable|connection|refused|empty|decode|format))$/
const LANGUAGES =
  'ar bg cs da de el en es et fa fi fr he hi hr hu id it ja ko lt lv ms nl no off pl pt ro ru sk sl sr sv ta te th tr uk vi zh'

const oneOf = (words: string, said: string | undefined) =>
  said === undefined
    ? undefined
    : words.split(' ').includes(said)
      ? said
      : 'other'
const language = (said: string | undefined) =>
  said === undefined ? undefined : oneOf(LANGUAGES, languageBase(said))
const languages = (said: readonly string[] | undefined) =>
  said && [...new Set(said.map((one) => language(one)!))]

async function knownAt(git: Git, commit: string, stack: readonly Frame[]) {
  const tree = await git('show', `${commit}:frontend/src/routeTree.gen.ts`)
  const routes = new Set(
    [...tree.matchAll(/^  id: '([^']+)'/gm)].map(([, route]) => route!),
  )
  const files = new Map<string, string>()
  await Promise.all(
    [...new Set(stack.map(({ file }) => file))].map(async (file) => {
      if (file === undefined || !/^(frontend|packages)\//.test(file)) return
      const text = await git('show', `${commit}:${file}`).catch(() => null)
      if (text !== null) files.set(file, text)
    }),
  )
  return { routes, files }
}

const stepOf = (step: Step): Step => ({
  step: oneOf(STEPS, step.step),
  ago: step.ago,
  duration: step.duration,
  status: step.status,
  reason: oneOf(REASONS, step.reason),
  format: oneOf(
    step.step === 'first_frame'
      ? 'direct proxy conversion remux unknown'
      : `${FORMATS} ${CONTAINERS} ${TYPES}`,
    step.format,
  ),
  origin:
    step.origin === undefined || ORIGIN.test(step.origin)
      ? step.origin
      : oneOf(REASONS, step.origin),
  language: language(step.language),
  position: step.position,
})

/** A line of ours, and the function when the file has one of that name. */
function frameOf({ files }: Known, { file, line, column, name }: Frame): Frame {
  const text = file === undefined ? undefined : files.get(file)
  if (text === undefined) return { file: 'other' }
  const has =
    name !== undefined && text.split(/[^\w$]+/).some((word) => word === name)
  return { file, line, column, name: has ? name : undefined }
}

const fileOf = (file: File): File => ({
  container: oneOf(CONTAINERS, file.container),
  codec: oneOf(CODECS, file.codec),
  audioCodec: oneOf(AUDIO_CODECS, file.audioCodec),
  resolution: file.resolution,
  audio: languages(file.audio),
  subtitles: languages(file.subtitles),
  provider: oneOf(PROVIDERS, file.provider),
  route: file.route,
  link: file.link && { ...file.link, type: oneOf(TYPES, file.link.type) },
})

/** The version, as the site and the app write theirs. */
const versionOf = (said: string | undefined) =>
  said === undefined || /^(20\d{6}\.\d{6}-[\da-f]{9}|\d{1,7})$/.test(said)
    ? said
    : 'other'

const known = (report: FailureReport, at: Known): FailureReport => ({
  client: report.client,
  operation: report.operation,
  // Of our list: `evidenceOf` reads the report by `fields.ts` first.
  code: report.code,
  reason: report.reason,
  status: report.status,
  route:
    report.route === undefined || at.routes.has(report.route)
      ? report.route
      : 'other',
  stack: report.stack?.map((frame) => frameOf(at, frame)),
  hidden: report.hidden,
  offline: report.offline,
  waited: report.waited,
  times: report.times,
  took: report.took,
  ending: report.ending,
  // Of our list, as the code.
  playEnd: report.playEnd,
  redirect: report.redirect,
  answer: report.answer,
  serverWait: report.serverWait,
  server: report.server,
  after: report.after,
  fps: report.fps,
  stutter: report.stutter,
  missed: report.missed && {
    ...report.missed,
    heard: language(report.missed.heard),
  },
  version: versionOf(report.version),
  file: report.file && fileOf(report.file),
  position: report.position,
  audio: language(report.audio),
  subtitle: language(report.subtitle),
  device: report.device && {
    kind: report.device.kind,
    network: report.device.network,
    browser: oneOf(BROWSERS, report.device.browser),
    browserVersion: report.device.browserVersion,
    engine: oneOf('blink webkit gecko', report.device.engine) as 'blink',
    system: oneOf(SYSTEMS, report.device.system),
    systemVersion: report.device.systemVersion,
    test: report.device.test,
  },
  steps: report.steps?.map(stepOf),
})

/** The report as the agent, the PR and its title may have it, with the
 * formats that the file's name says. The site's own check of the report is
 * not relied on: this one runs from the owner's checkout. */
export async function evidenceOf(sent: unknown, git: Git, commit: string) {
  const report = failureReportOf(sent)
  if (report === undefined) throw new Error('the report is not in the form')
  const at = await knownAt(git, commit, report.stack ?? [])
  const { codec, hdr, channels, audioCodec } = releaseInfo(
    '',
    '',
    report.file?.name,
  )
  return {
    report: known(report, at),
    named: { codec, hdr, channels, audioCodec },
  }
}
