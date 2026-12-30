// The Fire Stick side of #4407: presses the keys of one launch on Início,
// records the screen with the recorder's clock overlay and reads the app
// layer's presentations, then judges each trial with tv-latency.ts. The
// procedure, and how to read what it prints, is in
// docs/research/2026-12-27-tv-keydown-baseline.md.
//
//   node packages/finder/tv-latency-run.ts record <folder> [--no-video] --serial <serial>
//   For -PfinderRingTiming=true, record with --ring-timing --no-video
//   --expected <apk-sha256> (also --aftmm on Fire Stick 2). Then run
//   node packages/finder/tv-latency-run.ts ring-report <folder>
//   node packages/finder/tv-latency-run.ts analyze <folder>
//   node packages/finder/tv-latency-run.ts report <folder>...
//   node packages/finder/tv-latency-run.ts trace <folder>
//   node packages/finder/tv-latency-run.ts trace-report <folder>...
//
// Any other screen (#4418), with a route of tv-routes.ts and tv-screen.ts's
// judge; the batch is in
// docs/research/2026-12-28-tv-firestick-flows-baseline.md:
//
//   node packages/finder/tv-latency-run.ts screen-record <flow> <folder> [--no-video] --serial <serial>
//   node packages/finder/tv-latency-run.ts screen-analyze <folder>
//   node packages/finder/tv-latency-run.ts screen-report <folder>...
//
// `profile <folder>` writes the TV's Baseline Profile from the same route, for
// `plugins/baseline-profile/tv.txt` (#4703).
//
// Before `record`, `trace` and `profile`, open the app on the profile picker
// with the profile focused. All that press keys from there also take
// `--picker <png> --profile <png>`: good screenshots of that picker and of the
// profile's Início with the menu closed, 1920x1080. On any other screen the
// presser stops before its next key. The folder keeps the video, which shows private titles: keep it
// on this machine, outside the repository.
import { createHash } from 'node:crypto'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import {
  closeSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readSync,
  rmSync,
  writeFileSync,
  writeSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import {
  CARD,
  earliestPresent,
  frameTimes,
  guardedPlan,
  judgeTrial,
  launchPlan,
  matchPresents,
  OVERLAY,
  pickerStrips,
  PROFILE_STRIP,
  posterBeside,
  readOverlay,
  readRun,
  ringTimings,
  regionDistances,
  ringedInSpot,
  ROW,
  SAME,
  settledAt,
  stoppedAt,
  summarize,
  type Look,
  type Moment,
  type Trial,
} from './tv-latency.ts'
import { profileRules } from './tv-profile.ts'
import { PLAYER_ROUTES, ROUTES } from './tv-routes.ts'
import {
  FRAME,
  commandDistance,
  frameBudget,
  judgeScreen,
  readFrameStats,
  regionDistance,
  screenPlan,
  type ScreenLook,
  type ScreenTrial,
} from './tv-screen.ts'
import {
  costSummary,
  frameCosts,
  readTrace,
  tapStages,
  tracePlan,
} from './tv-trace.ts'

const app = option('--package') ?? 'cloud.temestudo.finder.debug'
const aftmm = process.argv.includes('--aftmm')
const LAYER = `${app}/cloud.temestudo.finder.MainActivity${aftmm ? '' : '#0'}`
/** The player is an activity of its own; the film is another layer. */
const PLAYER = 'cloud.temestudo.finder.ViewingActivity'
const DEVICE = '/data/local/tmp'
const VIDEO = '/sdcard/tv-latency.mp4'

/** The device, always named: this machine sees other people's too. */
function serial() {
  const named = option('--serial')
  if (!named) throw new Error('Say which device: --serial <serial>')
  return named
}

function option(name: string) {
  const at = process.argv.indexOf(name)
  return at > 0 ? process.argv[at + 1] : undefined
}

function adb(...args: string[]) {
  return execFileSync('adb', ['-s', serial(), ...args], {
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 64 << 20,
  })
}

/** The key presser: KeyEvents through InputManager, as `input keyevent`
 * sends them, but with the hold, the repeats and the times under control. It
 * writes each key's monotonic time, the clocks, and what it runs. */
const PRESSER = String.raw`
import android.hardware.input.InputManager;
import android.os.SystemClock;
import android.view.InputDevice;
import android.view.InputEvent;
import android.view.KeyCharacterMap;
import android.view.KeyEvent;
import java.io.BufferedReader;
import java.io.FileReader;
import java.io.InputStream;
import java.lang.reflect.Method;
import java.util.TimeZone;

public class TvKeys {
  static Object manager;
  static Method inject;
  static long downAt;

  static void key(int action, int code, int repeat) throws Exception {
    long now = SystemClock.uptimeMillis();
    if (action == KeyEvent.ACTION_DOWN && repeat == 0) downAt = now;
    long nano = System.nanoTime();
    KeyEvent event = new KeyEvent(downAt, now, action, code, repeat, 0,
        KeyCharacterMap.VIRTUAL_KEYBOARD, 0, KeyEvent.FLAG_FROM_SYSTEM, InputDevice.SOURCE_DPAD);
    inject.invoke(manager, event, 0);
    System.out.println("key " + (action == KeyEvent.ACTION_DOWN ? "down" : "up") + " " + code + " " + repeat + " " + nano + " " + now);
  }

  static void until(long nano) throws InterruptedException {
    long left;
    while ((left = nano - System.nanoTime()) > 2000000L) Thread.sleep((left - 1000000L) / 1000000L);
    while (System.nanoTime() < nano) { }
  }

  public static void main(String[] args) throws Exception {
    if (args.length == 2 && args[0].equals("digest")) {
      java.security.MessageDigest digest = java.security.MessageDigest.getInstance("SHA-256");
      try (InputStream in = new java.io.FileInputStream(args[1])) {
        byte[] block = new byte[65536];
        int n;
        while ((n = in.read(block)) >= 0) digest.update(block, 0, n);
      }
      for (byte b : digest.digest()) System.out.printf("%02x", b & 255);
      System.out.println();
      return;
    }
    manager = InputManager.class.getMethod("getInstance").invoke(null);
    inject = InputManager.class.getMethod("injectInputEvent", InputEvent.class, int.class);
    BufferedReader plan = new BufferedReader(new FileReader(args[0]));
    String line;
    // Each wait counts from where the last one ended, so repeats keep their
    // pace; a dump starts the count again.
    long due = System.nanoTime();
    while ((line = plan.readLine()) != null) {
      String[] p = line.trim().split(" ", 2);
      if (p[0].isEmpty()) continue;
      String rest = p.length > 1 ? p[1] : "";
      if (p[0].equals("wait")) {
        due += Long.parseLong(rest) * 1000000L;
        until(due);
      }
      else if (p[0].equals("down")) key(KeyEvent.ACTION_DOWN, Integer.parseInt(rest), 0);
      else if (p[0].equals("repeat")) {
        String[] q = rest.split(" ");
        key(KeyEvent.ACTION_DOWN, Integer.parseInt(q[0]), Integer.parseInt(q[1]));
      } else if (p[0].equals("up")) key(KeyEvent.ACTION_UP, Integer.parseInt(rest), 0);
      else if (p[0].equals("clock")) {
        long wall = System.currentTimeMillis();
        System.out.println("clock " + wall + " " + System.nanoTime() + " " + TimeZone.getDefault().getOffset(wall) + " " + SystemClock.elapsedRealtimeNanos());
      } else if (p[0].equals("mark")) System.out.println("mark " + rest + " " + System.nanoTime());
      else if (p[0].equals("expect")) {
        String[] q = rest.split(" ", 3);
        Process proc = new ProcessBuilder("sh", "-c", q[2]).start();
        String sum = new BufferedReader(new java.io.InputStreamReader(proc.getInputStream())).readLine();
        if (sum == null || !sum.startsWith(q[1])) {
          System.out.println("stopped " + q[0] + " " + sum);
          return;
        }
        System.out.println("expected " + q[0]);
        due = System.nanoTime();
      }
      else if (p[0].equals("exec")) {
        System.out.println("exec-begin " + System.nanoTime());
        Process proc = new ProcessBuilder("sh", "-c", rest).redirectErrorStream(true).start();
        InputStream out = proc.getInputStream();
        byte[] buffer = new byte[65536];
        int n;
        while ((n = out.read(buffer)) > 0) System.out.write(buffer, 0, n);
        proc.waitFor();
        due = System.nanoTime();
        System.out.println("exec-end " + due);
      } else throw new IllegalArgumentException(line);
      System.out.flush();
    }
  }
}
`

/** Compiles the key presser with the Android SDK's javac and d8. */
function buildPresser() {
  const sdk =
    process.env.ANDROID_HOME ??
    join(process.env.LOCALAPPDATA ?? '', 'Android', 'Sdk')
  const platform = join(sdk, 'platforms', 'android-36', 'android.jar')
  const tools = join(sdk, 'build-tools', '36.0.0')
  const work = mkdtempSync(join(tmpdir(), 'tv-latency-'))
  try {
    writeFileSync(join(work, 'TvKeys.java'), PRESSER)
    const run = (command: string, args: string[]) =>
      execFileSync(command, args, {
        cwd: work,
        windowsHide: true,
        shell: process.platform === 'win32',
        stdio: 'inherit',
      })
    run('javac', [
      '--release',
      '8',
      '-cp',
      platform,
      '-d',
      'out',
      'TvKeys.java',
    ])
    run(join(tools, process.platform === 'win32' ? 'd8.bat' : 'd8'), [
      '--min-api',
      '24',
      '--output',
      '.',
      join('out', 'TvKeys.class'),
    ])
    adb('push', join(work, 'classes.dex'), `${DEVICE}/tvkeys.dex`)
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

/** What identifies the build, the device and the screen mode of a run. */
function setup() {
  const shell = (command: string) => adb('shell', command).trim()
  const apk = shell(`pm path ${app}`).split('\n')[0]?.replace('package:', '')
  const apkSha256 = aftmm
    ? shell(
        `CLASSPATH=${DEVICE}/tvkeys.dex app_process /system/bin TvKeys digest ${apk}`,
      )
    : shell(`sha256sum ${apk}`).split(' ')[0]
  if (
    (aftmm || option('--expected')) &&
    (!apkSha256 || apkSha256 !== option('--expected'))
  )
    throw new Error('Unexpected installed APK')
  return {
    date: new Date().toISOString(),
    model: shell('getprop ro.product.model'),
    os: shell('getprop ro.build.version.release'),
    fireOs: shell('getprop ro.build.version.name'),
    app,
    version: shell(
      `dumpsys package ${app} | grep -m2 -E "versionName|versionCode"`,
    ),
    apkSha256,
    display: shell('dumpsys display | grep -m1 -o "mActiveModeId=[0-9]*"'),
    refresh: shell(
      'dumpsys SurfaceFlinger | grep -m1 -o "refresh-rate *: *[0-9.]* fps"',
    ),
    animations: shell('settings get global animator_duration_scale'),
  }
}

/** The plan with its looks at the picker and at the open profile, from two good
 * screenshots of this household, which stay out of the repository. */
function guarded(plan: string) {
  const pixels = (name: string) => {
    const file = option(name)
    if (!file)
      throw new Error(`Give a good screenshot: ${name} <png>, 1920x1080`)
    return execFileSync(
      'ffmpeg',
      ['-v', 'error', '-i', file, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'],
      { windowsHide: true, maxBuffer: 16 << 20 },
    )
  }
  const look = (all: Buffer, strip: typeof PROFILE_STRIP) => ({
    ...strip,
    sum: createHash('md5')
      .update(all.subarray(strip.from, strip.from + strip.bytes))
      .digest('hex'),
  })
  const good = pixels('--picker')
  const { ring, picker } = pickerStrips(good, aftmm ? 1 : 0)
  return guardedPlan(
    plan,
    {
      ring: look(good, ring),
      picker: look(good, picker),
      profile: look(pixels('--profile'), PROFILE_STRIP),
    },
    aftmm,
  )
}

/** Fails a run that stopped at the wrong screen. */
function unstopped(log: string) {
  const look = stoppedAt(log)
  if (look)
    throw new Error(
      `Stopped: the ${look} is not the expected one. No key after.`,
    )
}

async function record(folder: string, video: boolean, script: string) {
  mkdirSync(folder, { recursive: true })
  buildPresser()
  const plan = join(folder, 'plan.txt')
  writeFileSync(plan, script)
  adb('push', plan, `${DEVICE}/tvplan.txt`)
  writeFileSync(
    join(folder, 'setup.json'),
    JSON.stringify({ ...setup(), video }, null, 2),
  )
  let recorder: ReturnType<typeof spawn> | undefined
  if (video) {
    adb('shell', `rm -f ${VIDEO}`)
    recorder = spawn(
      'adb',
      [
        '-s',
        serial(),
        'shell',
        `screenrecord --bugreport --size 960x540 --time-limit 180 ${VIDEO} & echo $! > ${DEVICE}/tvrec.pid; wait`,
      ],
      { windowsHide: true, stdio: 'ignore' },
    )
    await new Promise((done) => setTimeout(done, 1500))
  }
  const log = adb(
    'shell',
    `CLASSPATH=${DEVICE}/tvkeys.dex app_process /system/bin TvKeys ${DEVICE}/tvplan.txt`,
  )
  writeFileSync(join(folder, 'run.txt'), log)
  if (recorder) {
    adb('shell', `kill -INT $(cat ${DEVICE}/tvrec.pid)`)
    await new Promise((done) => recorder?.on('exit', done))
    await new Promise((done) => setTimeout(done, 1000))
    adb('pull', VIDEO, join(folder, 'screen.mp4'))
    adb('shell', `rm -f ${VIDEO}`)
  }
  unstopped(log)
}

/** What ART saw run in one launch of the TV's route, added to the launches
 * before it since the install, as the rules the build compiles from
 * (`plugins/baseline-profile/tv.txt`, #4703). */
async function profile(folder: string) {
  await record(folder, false, guarded(launchPlan(LAYER)))
  const pid = () => adb('shell', `pidof ${app}`).trim()
  const walked = pid()
  adb(
    'shell',
    `am broadcast -a androidx.profileinstaller.action.SAVE_PROFILE ${app}/androidx.profileinstaller.ProfileInstallReceiver`,
  )
  await new Promise((done) => setTimeout(done, 4000))
  // With the app closed, the broadcast starts it, and saves one that did nothing.
  if (!walked || pid() !== walked)
    throw new Error('The app that walked the route is gone: nothing to save')
  adb('shell', `cmd package dump-profiles ${app}`)
  const dump = adb('shell', `cat /data/misc/profman/${app}-primary.prof.txt`)
  const rules = profileRules(dump.replaceAll('\r', ''))
  const file = join(folder, 'tv.txt')
  writeFileSync(file, `${rules.join('\n')}\n`)
  console.log(`${rules.length} rules in ${file}`)
}

/** One launch under a system trace (#4409): the keys of `tracePlan`, with the
 * scheduler, the frames, the input and the app's own sections, into
 * `trace.txt`. The trace's clock is the boot one; the presser's `clock` lines
 * give it next to the monotonic one. */
function trace(folder: string, options: { shelf?: number }) {
  mkdirSync(folder, { recursive: true })
  buildPresser()
  const plan = join(folder, 'plan.txt')
  writeFileSync(plan, guarded(tracePlan(options)))
  adb('push', plan, `${DEVICE}/tvplan.txt`)
  writeFileSync(
    join(folder, 'setup.json'),
    JSON.stringify({ ...setup(), video: false, trace: true }, null, 2),
  )
  const categories = 'sched gfx view input dalvik'
  adb('shell', `atrace --async_start -c -b 16384 -a ${app} ${categories}`)
  try {
    const log = adb(
      'shell',
      `CLASSPATH=${DEVICE}/tvkeys.dex app_process /system/bin TvKeys ${DEVICE}/tvplan.txt`,
    )
    writeFileSync(join(folder, 'run.txt'), log)
  } finally {
    adb('shell', `atrace --async_stop -o ${DEVICE}/tv.trace`)
  }
  adb('pull', `${DEVICE}/tv.trace`, join(folder, 'trace.txt'))
  adb('shell', `rm -f ${DEVICE}/tv.trace`)
  unstopped(readFileSync(join(folder, 'run.txt'), 'utf8'))
}

/** Each traced trial's stages and the frames' CPU, in `stages.json`. The
 * presser's clock lines give the trace's boot clock from its monotonic one. */
function traceStages(folder: string) {
  const log = readFileSync(join(folder, 'run.txt'), 'utf8')
  const run = readRun(log)
  const clock = log
    .split('\n')
    .find((line) => line.startsWith('clock '))
    ?.trim()
    .split(' ')
  if (!clock?.[4]) throw new Error('the run has no boot clock')
  const boot = (Number(clock[4]) - Number(clock[2])) / 1e6
  const trace = readTrace(readFileSync(join(folder, 'trace.txt'), 'utf8'))
  const pid = [...trace.slices.keys()].find((tid) =>
    trace.slices
      .get(tid)
      ?.some((each) => each.name.startsWith('MountItemDispatcher')),
  )
  if (pid === undefined) throw new Error('no React Native mount in the trace')
  const trials = run.marks.flatMap((mark, index) => {
    const [, , kind = '', key = ''] = mark.name.split(' ')
    const down = run.keys.find(
      (each) => each.at >= mark.at && each.action === 'down',
    )
    if (!down) return []
    const at = down.at + boot
    const until = (run.marks[index + 1]?.at ?? down.at + 1500) + boot
    return [
      { index, kind, key, at, until, ...tapStages(trace, pid, { at, until }) },
    ]
  })
  const windows = trials
    .filter((each) => each.kind !== 'startup')
    .map(({ at, until }) => ({ at, until }))
  const result = {
    setup: JSON.parse(readFileSync(join(folder, 'setup.json'), 'utf8')),
    trials,
    frames: costSummary(frameCosts(trace, pid, windows)),
  }
  writeFileSync(join(folder, 'stages.json'), JSON.stringify(result, null, 2))
  return result
}

function traceReport(folders: string[]) {
  const all = folders.map(traceStages)
  const median = (values: (number | undefined)[]) => {
    const sorted = values
      .filter((each): each is number => each !== undefined)
      .sort((a, b) => a - b)
    return sorted.length === 0
      ? '—'
      : sorted[Math.floor((sorted.length - 1) / 2)]!.toFixed(1)
  }
  const lines = [
    '| Trials | n | Native ring frame | Focus to JS | Mount | Mount frame | Its UI CPU | Drawn | JS on CPU | JS waiting for CPU | JS blocked | JIT CPU | Longest gap |',
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
  ]
  const kinds = ['first', 'tap', 'vertical', 'slow', 'quick', 'rapid']
  for (const kind of kinds) {
    const trials = all.flatMap((each) =>
      each.trials.filter((t) => t.kind === kind),
    )
    if (trials.length === 0) continue
    lines.push(
      `| ${kind} | ${trials.length} | ${[
        median(trials.map((t) => t.nativeFrame)),
        median(trials.map((t) => t.focusEvent)),
        median(trials.map((t) => t.mount)),
        median(trials.map((t) => t.mountFrame?.length)),
        median(trials.map((t) => t.mountFrame?.uiCpu)),
        median(trials.map((t) => t.drawn)),
        median(trials.map((t) => t.js?.running)),
        median(trials.map((t) => t.js?.runnable)),
        median(trials.map((t) => t.js?.blocked)),
        median(trials.map((t) => t.jit)),
        median(trials.map((t) => t.longestGap)),
      ].join(' | ')} |`,
    )
  }
  lines.push(
    '',
    ...all.map(
      (each, index) =>
        `${folders[index]}: ${each.frames.frames} frames, mean ${each.frames.mean} ms, slowest ${each.frames.tail} mean ${each.frames.tailMean} ms; mounts missing in ${each.trials.filter((t) => t.kind !== 'startup' && t.mount === undefined).length} trials.`,
    ),
  )
  return lines.join('\n')
}

/** The video's frames, each as raw gray bytes of one crop. */
function crops(
  video: string,
  crop: string,
  out: string,
  filter = `crop=${crop}`,
) {
  const file = openSync(out, 'w')
  try {
    const done = spawnSync(
      'ffmpeg',
      // One timestamp a frame, or the raw muxer drops the frames the recorder
      // stamped alike.
      [
        '-v',
        'error',
        '-i',
        video,
        '-fps_mode',
        'passthrough',
        '-enc_time_base',
        '1',
        '-vf',
        `setpts=N/TB,${filter},format=gray`,
        '-f',
        'rawvideo',
        '-',
      ],
      { stdio: ['ignore', file, 'inherit'], windowsHide: true },
    )
    if (done.status !== 0) throw new Error(`ffmpeg ended with ${done.status}`)
  } finally {
    closeSync(file)
  }
}

type Judged = Trial & {
  index: number
  kind: string
  key: string
  target: string
  /** Key down, monotonic ms. */
  down: number
  up?: number
  lastRepeat?: number
  /** The first app layer presentation after the key, from SurfaceFlinger
   * alone: what a run without video can measure. */
  firstPresent?: number
  /** The soonest an unrecorded presentation can have put the ring on the
   * title: the latency's lower bound. */
  focusEarliest?: number
  /** The screen at the end of the trial looked as it did before the key. */
  unchanged?: boolean
  settled?: Moment
  /** The ring is on the right title in the fixed spot, its card open or not
   * yet (#5023). None where no frame showed that title's poster before. */
  ringed?: Moment
  knownPoster?: boolean
  /** The ring, the words and the picture of the burst's last title match
   * the title a single tap left there. */
  countedOnce?: boolean
  startFrame?: number
  endFrame?: number
}

function analyze(folder: string) {
  const run = readRun(readFileSync(join(folder, 'run.txt'), 'utf8'))
  const clock = run.clocks[0]
  if (!clock) throw new Error('the run has no clock')
  const trials = run.marks.flatMap((mark, at) => {
    const [, number, kind = '', key = '', target = '-'] = mark.name.split(' ')
    const next = run.marks[at + 1]?.at ?? Infinity
    const keys = run.keys.filter((each) => each.at >= mark.at && each.at < next)
    const down = keys.find(
      (each) => each.action === 'down' && each.repeat === 0,
    )
    if (!down) return []
    const repeats = keys.filter((each) => each.repeat > 0)
    return [
      {
        index: Number(number),
        kind,
        key,
        target,
        down: down.at,
        up: keys.find((each) => each.action === 'up' && each.code === down.code)
          ?.at,
        lastRepeat: repeats.at(-1)?.at,
        firstPresent: run.presents.find((present) => present > down.at),
        next,
      },
    ]
  })
  const video = join(folder, 'screen.mp4')
  let judged: Judged[]
  let clockSpread: number | undefined
  /** App presentations in the trials' first 1.2 s, and how many of them no
   * recorded frame showed: what the recorder missed. */
  const missed = { presents: 0, unmatched: 0 }
  if (!existsSync(video)) {
    judged = trials.map((trial) => ({ ...trial, verdict: 'missing' as const }))
  } else {
    const pts = execFileSync(
      'ffprobe',
      [
        '-v',
        'error',
        '-select_streams',
        'v',
        '-show_entries',
        'frame=pts_time',
        '-of',
        'csv=p=0',
        video,
      ],
      { encoding: 'utf8', windowsHide: true, maxBuffer: 64 << 20 },
    )
      .trim()
      .split('\n')
      .map(Number)
    const overlayFile = join(folder, 'overlay.gray')
    const cardFile = join(folder, 'card.gray')
    crops(video, `${OVERLAY.width}:${OVERLAY.height}:0:0`, overlayFile)
    crops(
      video,
      `${CARD.width}:${CARD.height}:${CARD.left}:${CARD.top}`,
      cardFile,
    )
    const rowFile = join(folder, 'row.gray')
    crops(video, `${ROW.width}:${ROW.height}:${ROW.left}:${ROW.top}`, rowFile)
    const overlays = readFileSync(overlayFile)
    const strip = OVERLAY.width * OVERLAY.height
    if (overlays.length !== pts.length * strip)
      throw new Error(
        `ffmpeg gave ${overlays.length / strip} frames of ${pts.length}`,
      )
    const placed = frameTimes(
      pts.map((each, at) => ({
        pts: each,
        overlay: readOverlay(overlays.subarray(at * strip, (at + 1) * strip)),
      })),
      clock,
    )
    if (!placed) throw new Error('no overlay could be read')
    clockSpread = placed.spread
    const times = placed.times
    const presents = matchPresents(times, run.presents)
    const shown = new Set(presents)
    for (const present of run.presents)
      if (
        trials.some(
          (trial) => present > trial.down && present < trial.down + 1200,
        )
      ) {
        missed.presents++
        if (!shown.has(present)) missed.unmatched++
      }
    const size = CARD.width * CARD.height
    const cards = openSync(cardFile, 'r')
    const card = (frame: number) => {
      const bytes = new Uint8Array(size)
      readSync(cards, bytes, 0, size, frame * size)
      return bytes
    }
    const rowSize = ROW.width * ROW.height
    const rows = openSync(rowFile, 'r')
    const rowOf = (frame: number) => {
      const bytes = new Uint8Array(rowSize)
      readSync(rows, bytes, 0, rowSize, frame * rowSize)
      return bytes
    }
    const posters = new Map<string, Uint8Array>()
    const lastBefore = (time: number) => {
      let found = -1
      times.forEach((each, at) => {
        if (each < time) found = at
      })
      return found
    }
    const looksOf = (
      from: number,
      to: number,
      start: Uint8Array,
      end: Uint8Array,
    ): Look[] => {
      const looks: Look[] = []
      for (let frame = Math.max(from, 0); frame <= to; frame++) {
        const crop = card(frame)
        const toStart = regionDistances(crop, start)
        const toEnd = regionDistances(crop, end)
        looks.push({
          at: times[frame] ?? 0,
          present: presents[frame],
          ring: toEnd.ring,
          words: { start: toStart.words, end: toEnd.words },
          picture: { start: toStart.picture, end: toEnd.picture },
        })
      }
      return looks
    }
    // Where a single tap left each poster of the second row.
    const library = new Map<string, Uint8Array>()
    judged = trials.map(({ next, ...trial }, at) => {
      const startFrame = lastBefore(trial.down)
      const endFrame = lastBefore(next)
      // A quick tap can answer after the next one went down: look to the end
      // of its burst, which the dump closes.
      const burstEnd =
        trial.kind === 'rapid'
          ? lastBefore(
              trials.slice(at).find((each) => each.next - each.down > 1000)
                ?.next ?? next,
            )
          : endFrame
      const start = card(startFrame)
      const settledEnd = card(endFrame)
      if (
        trial.kind === 'tap' &&
        trial.target !== '-' &&
        !library.has(trial.target)
      )
        library.set(trial.target, settledEnd)
      const intended =
        trial.kind === 'rapid' ? library.get(trial.target) : settledEnd
      if (!intended)
        return {
          ...trial,
          verdict: 'unclassifiable' as const,
          startFrame,
          endFrame,
        }
      const looks = looksOf(startFrame, burstEnd, start, intended)
      const result: Judged = {
        ...trial,
        ...judgeTrial(trial.down, looks),
        startFrame,
        endFrame,
      }
      if (
        (trial.kind === 'tap' || trial.kind === 'first') &&
        trial.key === 'right'
      )
        posters.set(
          trial.target === '-' ? 'first' : trial.target,
          posterBeside(rowOf(startFrame)),
        )
      const poster =
        trial.key === 'left' || trial.key === 'right'
          ? posters.get(trial.kind === 'first' ? 'first' : trial.target)
          : undefined
      if (poster) {
        result.knownPoster = true
        const closed = looks.findIndex(
          (each, step) =>
            each.at >= trial.down &&
            ringedInSpot(rowOf(Math.max(startFrame, 0) + step), poster),
        )
        const look = looks[closed]
        const open = result.verdict === 'answered' ? result.focus : undefined
        result.ringed =
          look && !(open && open.composed <= look.at)
            ? { composed: look.at, presented: look.present }
            : open
      }
      // Every arrow on the route moves the focus: a screen that looks as it
      // did is a response that never came.
      if (result.verdict === 'unclassifiable' && trial.kind !== 'ok') {
        result.verdict = 'missing'
        result.unchanged = true
      }
      const focusAt = looks.findIndex(
        (each) => each.at === result.focus?.composed,
      )
      const before = looks[focusAt - 1]
      if (result.focus?.presented !== undefined && before)
        result.focusEarliest = earliestPresent(
          run.presents,
          before.present ?? before.at,
          result.focus.presented,
        )
      if (
        trial.kind === 'hold' ||
        trial.kind === 'startup' ||
        trial.kind === 'ok'
      ) {
        result.settled = settledAt(
          trial.lastRepeat ?? trial.down,
          looksOf(startFrame, endFrame, start, settledEnd),
        )
      }
      // The last tap of a burst: the next trial waits for the dump.
      if (trial.kind === 'rapid' && next - trial.down > 1000) {
        const distance = regionDistances(settledEnd, intended)
        result.countedOnce =
          distance.words <= SAME &&
          distance.picture <= SAME &&
          distance.ring <= SAME
      }
      return result
    })
    closeSync(cards)
    rmSync(overlayFile)
    rmSync(cardFile)
    closeSync(rows)
    rmSync(rowFile)
  }
  const results = {
    setup: JSON.parse(readFileSync(join(folder, 'setup.json'), 'utf8')),
    clockSpread,
    missed,
    period: run.period,
    trials: judged,
  }
  writeFileSync(join(folder, 'results.json'), JSON.stringify(results, null, 2))
  return results
}

const after = (moment: Moment | undefined, from: number, composed = false) =>
  moment === undefined
    ? undefined
    : (composed ? moment.composed : (moment.presented ?? moment.composed)) -
      from

function report(folders: string[]) {
  const all = folders.map(
    (folder) =>
      JSON.parse(
        readFileSync(join(folder, 'results.json'), 'utf8'),
      ) as ReturnType<typeof analyze>,
  )
  const pick = (test: (trial: Judged) => boolean) =>
    all.flatMap((each) => each.trials.filter(test))
  const row = (name: string, values: (number | undefined)[]) => {
    const s = summarize(values)
    const fmt = (value: number | undefined) =>
      value === undefined ? '—' : value.toFixed(1)
    return `| ${name} | ${s.samples} | ${s.failures} | ${fmt(s.p50)} | ${fmt(s.p95)} | ${fmt(s.max)} | ${(s.within100 * 100).toFixed(1)}% |`
  }
  const video = (trial: Judged) => trial.startFrame !== undefined
  const lines = [
    '| Measure (ms) | Samples | Failures | p50 | p95 | Max | ≤ 100 ms |',
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: |',
  ]
  const focus = (trial: Judged) =>
    trial.verdict === 'answered' ? after(trial.focus, trial.down) : undefined
  const groups: [string, (trial: Judged) => boolean][] = [
    [
      'First tap after launch, key down → focus presented',
      (t) => t.kind === 'first',
    ],
    [
      'Taps right, key down → focus presented',
      (t) => t.kind === 'tap' && t.key === 'right',
    ],
    [
      'Taps left, key down → focus presented',
      (t) => t.kind === 'tap' && t.key === 'left',
    ],
    [
      'All single horizontal taps (first included)',
      (t) => t.kind === 'tap' || t.kind === 'first',
    ],
    [
      'Rapid taps (150 ms apart), key down → focus presented',
      (t) => t.kind === 'rapid',
    ],
    ['Vertical, key down → focus presented', (t) => t.kind === 'vertical'],
  ]
  for (const [name, test] of groups) {
    const trials = pick(
      (t) => test(t) && video(t) && t.verdict !== 'unclassifiable',
    )
    lines.push(row(name, trials.map(focus)))
  }
  for (const [name, kinds] of [
    ['First tap', ['first']],
    ['Single taps', ['tap']],
    ['Rapid taps', ['rapid']],
  ] as const)
    lines.push(
      row(
        `${name}, key down → ring on the right title in the spot, open or closed`,
        pick(
          (t) =>
            kinds.some((kind) => kind === t.kind) && t.knownPoster === true,
        ).map((t) => after(t.ringed, t.down)),
      ),
    )
  const singles = pick(
    (t) => (t.kind === 'tap' || t.kind === 'first') && video(t),
  )
  lines.push(
    row(
      'Single taps, key down → focus composed (no presentation match)',
      singles.map((t) =>
        t.verdict === 'answered' ? after(t.focus, t.down, true) : undefined,
      ),
    ),
    row(
      'Single taps, key down → focus, earliest an unrecorded frame allows',
      singles.map((t) =>
        t.verdict === 'answered'
          ? (t.focusEarliest ??
              t.focus?.presented ??
              t.focus?.composed ??
              Infinity) - t.down
          : undefined,
      ),
    ),
    row(
      'Single taps, key down → picture ready',
      singles.map((t) =>
        t.verdict === 'answered' ? after(t.picture, t.down) : undefined,
      ),
    ),
    row(
      'Single taps, key down → first app presentation (SurfaceFlinger only)',
      singles.map((t) =>
        t.firstPresent === undefined ? undefined : t.firstPresent - t.down,
      ),
    ),
  )
  const holds = pick((t) => t.kind === 'hold' && video(t))
  lines.push(
    row(
      'Holds, key down → first change',
      holds.map((t) => after(t.firstChange, t.down)),
    ),
    row(
      'Holds, last repeat → settled with picture',
      holds.map((t) => after(t.settled, t.lastRepeat ?? t.down)),
    ),
    row(
      'Holds, release → settled with picture',
      holds.map((t) => after(t.settled, t.up ?? t.down)),
    ),
  )
  const startup = pick((t) => t.kind === 'startup' && video(t))
  lines.push(
    row(
      'Startup, profile OK → Início settled',
      startup.map((t) => after(t.settled, t.down)),
    ),
  )
  const noVideo = all.filter((each) => !each.setup.video)
  if (noVideo.length > 0) {
    const plain = noVideo.flatMap((each) =>
      each.trials.filter((t) => t.kind === 'tap' || t.kind === 'first'),
    )
    lines.push(
      row(
        'Without recording: single taps, key down → first app presentation',
        plain.map((t) =>
          t.firstPresent === undefined ? undefined : t.firstPresent - t.down,
        ),
      ),
    )
  }
  const answered = singles.filter((t) => t.verdict === 'answered')
  const rapidLast = pick((t) => t.countedOnce !== undefined)
  lines.push(
    '',
    `First tap per launch, then the second (ms, presented): ${all
      .filter((each) => each.setup.video)
      .map((each) =>
        each.trials
          .filter((t) => t.kind === 'first' || t.index === 2)
          .map((t) =>
            t.verdict === 'answered'
              ? (after(t.focus, t.down)?.toFixed(0) ?? '—')
              : t.verdict,
          )
          .join(' then '),
      )
      .join('; ')}.`,
    `Trials with no visible change in their window, counted as failures: ${
      pick((t) => t.unchanged === true)
        .map((t) => `${t.kind} ${t.key} #${t.index}`)
        .join(', ') || 'none'
    }.`,
    `Unclassifiable trials: ${
      pick((t) => t.verdict === 'unclassifiable' && video(t))
        .map((t) => `${t.kind} ${t.key} #${t.index}`)
        .join(', ') || 'none'
    }.`,
    `Single taps whose ring left the fixed spot before the new title arrived: ${answered.filter((t) => t.ringAwayFirst).length} of ${answered.length}; new words over the previous picture: ${answered.filter((t) => t.stalePicture).length} of ${answered.length}.`,
    `Bursts ending on the title single taps left there: ${rapidLast.filter((t) => t.countedOnce).length} of ${rapidLast.length}.`,
    `App presentations in the trials' first 1.2 s that no recorded frame showed: ${all.reduce((sum, each) => sum + (each.missed?.unmatched ?? 0), 0)} of ${all.filter((each) => each.setup.video).reduce((sum, each) => sum + (each.missed?.presents ?? 0), 0)}.`,
    `Largest overlay offset from the median, per launch (ms): ${all.map((each) => each.clockSpread?.toFixed(1) ?? '—').join(', ')}.`,
  )
  return lines.join('\n')
}

type ScreenJudged = Omit<ScreenTrial, 'response'> & {
  index: number
  kind: string
  key: string
  response?: Moment | undefined
  /** Key down (or the command's start), monotonic ms. */
  down: number
  /** For a burst, the first key's down. */
  burstDown?: number | undefined
  up?: number | undefined
  lastRepeat?: number | undefined
  firstPresent?: number | undefined
  /** The longest the app layer went without a presentation from the key to
   * the response, in ms: a stall with no frames. */
  longestGap?: number | undefined
  /** The trial's key came after the recording ended. */
  unrecorded?: boolean
}

/** The frames of every trial of a `screen-record` run, judged by
 * tv-screen.ts against the trial's settled frames before and after. */
function screenAnalyze(folder: string) {
  const text = readFileSync(join(folder, 'run.txt'), 'utf8')
  const run = readRun(text)
  const clock = run.clocks[0]
  if (!clock) throw new Error('the run has no clock')
  const marks = run.marks.map((mark, at) => {
    const [, number, kind = '', key = '', boxes = '-'] = mark.name.split(' ')
    const [response = 'screen', ready = 'screen'] = boxes.split('/')
    return {
      index: Number(number),
      kind,
      key,
      response,
      ready,
      at: mark.at,
      next: run.marks[at + 1]?.at ?? Infinity,
    }
  })
  const measured = marks.filter((mark) => mark.kind !== 'setup')
  // A burst: consecutive marks of one kind with no dump between them, less
  // than a second apart. Only its last key is judged, from its first.
  const trials = measured.flatMap((mark) => {
    const keys = run.keys.filter(
      (each) => each.at >= mark.at && each.at < mark.next,
    )
    const down =
      mark.key === 'exec'
        ? { at: mark.at, code: -1 }
        : keys.find((each) => each.action === 'down' && each.repeat === 0)
    if (!down) return []
    const inBurst = mark.next - mark.at < 1000
    if (inBurst) return []
    let first = mark
    for (let at = marks.indexOf(mark) - 1; at >= 0; at--) {
      const before = marks[at]!
      if (before.kind !== mark.kind || before.next - before.at >= 1000) break
      first = before
    }
    const repeats = keys.filter((each) => each.repeat > 0)
    return [
      {
        ...mark,
        down: down.at,
        burstDown: first === mark ? undefined : first.at,
        up: keys.find((each) => each.action === 'up' && each.code === down.code)
          ?.at,
        lastRepeat: repeats.at(-1)?.at,
        firstPresent: run.presents.find((present) => present > down.at),
      },
    ]
  })
  const video = join(folder, 'screen.mp4')
  const pts = execFileSync(
    'ffprobe',
    [
      '-v',
      'error',
      '-select_streams',
      'v',
      '-show_entries',
      'frame=pts_time',
      '-of',
      'csv=p=0',
      video,
    ],
    { encoding: 'utf8', windowsHide: true, maxBuffer: 64 << 20 },
  )
    .trim()
    .split('\n')
    .map(Number)
  const overlayFile = join(folder, 'overlay.gray')
  const frameFile = join(folder, 'frame.gray')
  crops(video, `${OVERLAY.width}:${OVERLAY.height}:0:0`, overlayFile)
  crops(video, '', frameFile, `scale=${FRAME.width}:${FRAME.height}:flags=area`)
  const overlays = readFileSync(overlayFile)
  const strip = OVERLAY.width * OVERLAY.height
  const placed = frameTimes(
    pts.map((each, at) => ({
      pts: each,
      overlay: readOverlay(overlays.subarray(at * strip, (at + 1) * strip)),
    })),
    clock,
  )
  if (!placed) throw new Error('no overlay could be read')
  const times = placed.times
  const presents = matchPresents(times, run.presents)
  const size = FRAME.width * FRAME.height
  const frames = openSync(frameFile, 'r')
  const frame = (at: number) => {
    const bytes = new Uint8Array(size)
    readSync(frames, bytes, 0, size, at * size)
    return bytes
  }
  const lastBefore = (time: number) => {
    let found = -1
    times.forEach((each, at) => {
      if (each < time) found = at
    })
    return found
  }
  // For the eye: each trial before the key, at the response and at the end,
  // two trials a row, in the order of the results. Private: never committed.
  const stillsFile = join(folder, 'stills.gray')
  const stills = openSync(stillsFile, 'w')
  const judged: ScreenJudged[] = trials.map((trial) => {
    const from = trial.burstDown ?? trial.down
    const startFrame = lastBefore(from)
    const endFrame = lastBefore(trial.next)
    const {
      next: _next,
      at: _at,
      response: responseBox,
      ready,
      ...rest
    } = trial
    if (startFrame < 0 || trial.down > (times.at(-1) ?? 0))
      return { ...rest, verdict: 'missing', unrecorded: true }
    const start = frame(startFrame)
    const end = frame(endFrame)
    const looks: ScreenLook[] = []
    for (let at = startFrame; at <= endFrame; at++) {
      const each = frame(at)
      looks.push({
        at: times[at] ?? 0,
        present: presents[at],
        start: regionDistance(each, start, ready),
        end: regionDistance(each, end, ready),
        response: commandDistance(each, start, end, responseBox),
      })
    }
    const result = judgeScreen(from, looks, trial.down)
    const answeredAt = looks.findIndex(
      (each) => each.at === result.response?.composed,
    )
    for (const still of [
      start,
      answeredAt < 0 ? new Uint8Array(size) : frame(startFrame + answeredAt),
      end,
    ])
      writeSync(stills, still)
    const until = result.response?.presented ?? result.response?.composed
    let longestGap: number | undefined
    if (until !== undefined) {
      const inside = run.presents.filter((each) => each > from && each <= until)
      let previous = from
      longestGap = 0
      for (const each of [...inside, until]) {
        longestGap = Math.max(longestGap, each - previous)
        previous = each
      }
    }
    return { ...rest, ...result, longestGap }
  })
  closeSync(frames)
  closeSync(stills)
  execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-y',
      '-f',
      'rawvideo',
      '-pix_fmt',
      'gray',
      '-s',
      `${FRAME.width}x${FRAME.height}`,
      '-i',
      stillsFile,
      '-vf',
      'scale=320:180,pad=324:184:2:2:white,tile=6x6',
      join(folder, 'stills-%d.png'),
    ],
    { windowsHide: true },
  )
  rmSync(stillsFile)
  rmSync(overlayFile)
  rmSync(frameFile)
  // Frame costs of the frames drawn while a measured trial was on.
  const windows = trials.map((trial) => [
    trial.burstDown ?? trial.down,
    trial.next,
  ])
  const costs = readFrameStats(text)
    .filter(({ vsync }) =>
      windows.some(([from, to]) => vsync >= from! && vsync < to!),
    )
    .map(({ cost }) => cost)
  const results = {
    setup: JSON.parse(readFileSync(join(folder, 'setup.json'), 'utf8')),
    clockSpread: placed.spread,
    period: run.period,
    costs,
    trials: judged,
  }
  writeFileSync(join(folder, 'results.json'), JSON.stringify(results, null, 2))
  return results
}

function screenReport(folders: string[]) {
  const all = folders.map(
    (folder) =>
      JSON.parse(
        readFileSync(join(folder, 'results.json'), 'utf8'),
      ) as ReturnType<typeof screenAnalyze>,
  )
  const trials = all.flatMap((each) => each.trials.filter((t) => !t.unrecorded))
  const fmt = (value: number | undefined) =>
    value === undefined ? '—' : value.toFixed(1)
  const row = (name: string, values: (number | undefined)[]) => {
    const s = summarize(values)
    return `| ${name} | ${s.samples} | ${s.failures} | ${fmt(s.p50)} | ${fmt(s.p95)} | ${fmt(s.max)} | ${(s.within100 * 100).toFixed(1)}% |`
  }
  const since = (moment: Moment | undefined, from: number) =>
    moment === undefined
      ? undefined
      : (moment.presented ?? moment.composed) - from
  const lines = [
    '| Measure (ms) | Samples | Failures | p50 | p95 | Max | ≤ 100 ms |',
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: |',
  ]
  const firsts = all.map((each) =>
    each.trials.find(
      (t) => !t.unrecorded && t.kind !== 'cold' && t.kind !== 'warm',
    ),
  )
  lines.push(
    row(
      'First measured command of each run, → response',
      firsts.map((t) =>
        t && t.verdict === 'answered' ? since(t.response, t.down) : undefined,
      ),
    ),
  )
  const kinds = [...new Set(trials.map((t) => t.kind))]
  for (const kind of kinds) {
    const of = trials.filter((t) => t.kind === kind)
    const ok = (t: ScreenJudged) => t.verdict === 'answered'
    const from = (t: ScreenJudged) => t.burstDown ?? t.down
    lines.push(
      row(
        `${kind}, → first change`,
        of.map((t) => (ok(t) ? since(t.firstChange, from(t)) : undefined)),
      ),
      row(
        `${kind}, → response`,
        of.map((t) => (ok(t) ? since(t.response, t.down) : undefined)),
      ),
      row(
        `${kind}, → settled`,
        of.map((t) => (ok(t) ? since(t.settled, t.down) : undefined)),
      ),
    )
    if (of.some((t) => t.lastRepeat !== undefined))
      lines.push(
        row(
          `${kind}, release → settled`,
          of.map((t) =>
            ok(t) && t.up !== undefined ? since(t.settled, t.up) : undefined,
          ),
        ),
      )
    lines.push(
      row(
        `${kind}, key → first app presentation`,
        of.map((t) =>
          t.firstPresent === undefined ? undefined : t.firstPresent - t.down,
        ),
      ),
      row(
        `${kind}, longest gap with no frame before the response`,
        of.map((t) => (ok(t) ? t.longestGap : undefined)),
      ),
    )
  }
  const budget = frameBudget(all.flatMap((each) => each.costs))
  lines.push(
    '',
    `Frame cost proxy (UI thread start → RenderThread done, gfxinfo): ${budget.frames} frames, mean ${fmt(budget.mean)} ms (budget 6.06), slowest ${budget.tail} mean ${fmt(budget.tailMean)} ms (budget 16.67).`,
    `Failures: ${
      trials
        .filter((t) => t.verdict !== 'answered')
        .map((t) => `${t.kind} ${t.key} #${t.index} (${t.verdict})`)
        .join(', ') || 'none'
    }.`,
    `Largest overlay offset from the median, per run (ms): ${all.map((each) => fmt(each.clockSpread)).join(', ')}.`,
  )
  return lines.join('\n')
}

const [command, ...rest] = process.argv.slice(2)
const folders = rest.filter(
  (arg, at) =>
    !arg.startsWith('--') &&
    !rest[at - 1]?.startsWith('--s') &&
    !rest[at - 1]?.startsWith('--p'),
)
/** Which shelf the arrows go to, and how far: `--shelf=6 --far=10`, after the
 * folder (#4408). */
const walk = Object.fromEntries(
  rest.flatMap((arg) => {
    const [, name, value] = /^--(shelf|far)=(\d+)$/.exec(arg) ?? []
    return name ? [[name, Number(value)]] : []
  }),
)
if (command === 'ring-report') {
  const log = readFileSync(join(resolve(folders[0] ?? ''), 'run.txt'), 'utf8')
  console.log(JSON.stringify(ringTimings(log), null, 2))
} else if (command === 'record')
  await record(
    resolve(folders[0] ?? ''),
    !rest.includes('--no-video'),
    guarded(
      launchPlan(LAYER, walk, rest.includes('--ring-timing') ? app : undefined),
    ),
  )
else if (command === 'screen-record') {
  const route = ROUTES[folders[0] ?? '']
  if (!route)
    throw new Error(`no route ${folders[0]}: ${Object.keys(ROUTES).join(', ')}`)
  const player = PLAYER_ROUTES.includes(folders[0] ?? '')
  // These routes start inside the player: on another screen, OK acts on
  // whatever has the focus.
  if (
    player &&
    !adb(
      'shell',
      'dumpsys activity activities | grep mResumedActivity',
    ).includes(PLAYER)
  )
    throw new Error('open the test film first: the player is not on screen')
  await record(
    resolve(folders[1] ?? ''),
    !rest.includes('--no-video'),
    player
      ? screenPlan(`${app}/${PLAYER}#0`, app, route)
      : guarded(screenPlan(LAYER, app, route)),
  )
} else if (command === 'screen-analyze')
  console.log(
    JSON.stringify(
      screenAnalyze(resolve(folders[0] ?? '')).trials.map((t) => [
        t.index,
        t.kind,
        t.key,
        t.verdict,
        t.response === undefined
          ? undefined
          : ((t.response.presented ?? t.response.composed) - t.down).toFixed(0),
      ]),
    ),
  )
else if (command === 'screen-report')
  console.log(screenReport(folders.map((folder) => resolve(folder))))
else if (command === 'trace') trace(resolve(folders[0] ?? ''), walk)
else if (command === 'profile') await profile(resolve(folders[0] ?? ''))
else if (command === 'trace-report')
  console.log(traceReport(folders.map((folder) => resolve(folder))))
else if (command === 'analyze')
  console.log(
    JSON.stringify(
      analyze(resolve(folders[0] ?? '')).trials.map((t) => [
        t.index,
        t.kind,
        t.key,
        t.verdict,
        after(t.focus, t.down)?.toFixed(1),
      ]),
    ),
  )
else if (command === 'report')
  console.log(report(folders.map((folder) => resolve(folder))))
else {
  console.error(
    'node packages/finder/tv-latency-run.ts record|analyze|report <folder>...',
  )
  process.exitCode = 2
}
