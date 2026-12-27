// The phone side of #4425: launches Finder cold or warm, touches the screen
// on a fixed route, records it and reads the app layer's presentations, the
// frame stats and the threads' CPU, then judges each trial with
// phone-latency.ts. The procedure, and how to read what it prints, is in
// docs/research/2026-12-27-phone-launch-first-command.md.
//
//   node packages/finder/phone-latency-run.ts record <folder> cold|warm [--no-video] [--signed-out]
//   node packages/finder/phone-latency-run.ts analyze <folder>
//   node packages/finder/phone-latency-run.ts report <folder>...
//   node packages/finder/phone-latency-run.ts plan <script>
//
// Before `record`, sign in and leave the app on Início. The folder keeps the
// video, which shows private titles: keep it on this machine, outside the
// repository.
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
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import {
  frameTargets,
  judgeTap,
  launchSettled,
  longestGap,
  OVERLAY_CROP,
  phoneOverlay,
  phonePlan,
  readFrameStats,
  readThreads,
  readTouches,
  REGIONS,
  regionDistance,
  RECORDING,
  SCREEN,
  type Profile,
  type Region,
} from './phone-latency.ts'
import {
  earliestPresent,
  frameTimes,
  matchPresents,
  readRun,
  summarize,
} from './tv-latency.ts'

const serial = option('--serial') ?? 'GMWWRKHMBIWGC6JF'
const app = option('--package') ?? 'cloud.temestudo.finder'
const DEVICE = '/data/local/tmp'
const VIDEO = '/sdcard/phone-latency.mp4'
/** From an input to the readings that close its trial (phone-latency.ts). */
const TRIAL_WINDOW_MS = 1200

function option(name: string) {
  const at = process.argv.indexOf(name)
  return at > 0 ? process.argv[at + 1] : undefined
}

function adb(...args: string[]) {
  return execFileSync('adb', ['-s', serial, ...args], {
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 64 << 20,
  })
}

/** The toucher: MotionEvents through InputManager, as `input tap` sends
 * them, with the times under control. It writes each touch's monotonic time,
 * the clocks, and what it runs. */
const PRESSER = String.raw`
import android.os.SystemClock;
import android.view.InputDevice;
import android.view.InputEvent;
import android.view.KeyCharacterMap;
import android.view.KeyEvent;
import android.view.MotionEvent;
import java.io.BufferedReader;
import java.io.FileReader;
import java.io.InputStream;
import java.lang.reflect.Method;
import java.util.TimeZone;

public class PhoneTouch {
  static Object manager;
  static Method inject;
  static long downAt;

  static void motion(int action, float x, float y, String name) throws Exception {
    long now = SystemClock.uptimeMillis();
    if (action == MotionEvent.ACTION_DOWN) downAt = now;
    long nano = System.nanoTime();
    MotionEvent event = MotionEvent.obtain(downAt, now, action, x, y, 0);
    event.setSource(InputDevice.SOURCE_TOUCHSCREEN);
    inject.invoke(manager, event, 0);
    event.recycle();
    if (name != null) System.out.println("touch " + name + " " + (int) x + " " + (int) y + " " + nano);
  }

  static void key(int code) throws Exception {
    long now = SystemClock.uptimeMillis();
    long nano = System.nanoTime();
    for (int action : new int[] {KeyEvent.ACTION_DOWN, KeyEvent.ACTION_UP})
      inject.invoke(manager, new KeyEvent(now, now, action, code, 0, 0,
          KeyCharacterMap.VIRTUAL_KEYBOARD, 0, KeyEvent.FLAG_FROM_SYSTEM, InputDevice.SOURCE_KEYBOARD), 0);
    System.out.println("press " + code + " " + nano);
  }

  static void until(long nano) throws InterruptedException {
    long left;
    while ((left = nano - System.nanoTime()) > 2000000L) Thread.sleep((left - 1000000L) / 1000000L);
    while (System.nanoTime() < nano) { }
  }

  public static void main(String[] args) throws Exception {
    Class<?> global;
    try {
      global = Class.forName("android.hardware.input.InputManagerGlobal");
    } catch (ClassNotFoundException old) {
      global = Class.forName("android.hardware.input.InputManager");
    }
    manager = global.getMethod("getInstance").invoke(null);
    inject = global.getMethod("injectInputEvent", InputEvent.class, int.class);
    BufferedReader plan = new BufferedReader(new FileReader(args[0]));
    String line;
    long due = System.nanoTime();
    while ((line = plan.readLine()) != null) {
      String[] p = line.trim().split(" ", 2);
      if (p[0].isEmpty()) continue;
      String rest = p.length > 1 ? p[1] : "";
      String[] q = rest.split(" ");
      if (p[0].equals("wait")) {
        due += Long.parseLong(rest) * 1000000L;
        until(due);
      } else if (p[0].equals("down")) motion(MotionEvent.ACTION_DOWN, Float.parseFloat(q[0]), Float.parseFloat(q[1]), "down");
      else if (p[0].equals("move")) motion(MotionEvent.ACTION_MOVE, Float.parseFloat(q[0]), Float.parseFloat(q[1]), null);
      else if (p[0].equals("up")) motion(MotionEvent.ACTION_UP, Float.parseFloat(q[0]), Float.parseFloat(q[1]), "up");
      else if (p[0].equals("key")) key(Integer.parseInt(rest));
      else if (p[0].equals("clock")) {
        long wall = System.currentTimeMillis();
        System.out.println("clock " + wall + " " + System.nanoTime() + " " + TimeZone.getDefault().getOffset(wall));
      } else if (p[0].equals("mark")) System.out.println("mark " + rest + " " + System.nanoTime());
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

/** Compiles the toucher with the Android SDK's javac and d8. */
function buildPresser() {
  const sdk =
    process.env.ANDROID_HOME ??
    join(process.env.LOCALAPPDATA ?? '', 'Android', 'Sdk')
  const platform = join(sdk, 'platforms', 'android-36', 'android.jar')
  const tools = join(sdk, 'build-tools', '36.0.0')
  const work = mkdtempSync(join(tmpdir(), 'phone-latency-'))
  try {
    writeFileSync(join(work, 'PhoneTouch.java'), PRESSER)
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
      'PhoneTouch.java',
    ])
    run(join(tools, process.platform === 'win32' ? 'd8.bat' : 'd8'), [
      '--min-api',
      '24',
      '--output',
      '.',
      join('out', 'PhoneTouch.class'),
    ])
    adb('push', join(work, 'classes.dex'), `${DEVICE}/phonetouch.dex`)
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

/** What identifies the build, the device and the screen mode of a run. */
function setup() {
  const shell = (command: string) => adb('shell', command).trim()
  const apk = shell(`pm path ${app}`).split('\n')[0]?.replace('package:', '')
  return {
    date: new Date().toISOString(),
    model: shell('getprop ro.product.model'),
    os: shell('getprop ro.build.version.release'),
    build: shell('getprop ro.build.display.id'),
    app,
    version: shell(
      `dumpsys package ${app} | grep -m2 -E "versionName|versionCode"`,
    ),
    apkSha256: shell(`sha256sum ${apk}`).split(' ')[0],
    display: shell('wm size; wm density'),
    refreshModes: shell(
      'dumpsys display | grep -m1 -o "supportedRefreshRates [^,]*, [^]]*]"',
    ),
    peakRefresh: shell('settings get system peak_refresh_rate'),
    minRefresh: shell('settings get system min_refresh_rate'),
    animations: shell('settings get global animator_duration_scale'),
    network: shell(
      'dumpsys connectivity | grep -m1 -o "NetworkAgentInfo{[^ ]* [^ ]*"',
    ),
  }
}

async function record(
  folder: string,
  launch: 'cold' | 'warm',
  video: boolean,
  profile: Profile,
) {
  mkdirSync(folder, { recursive: true })
  buildPresser()
  const plan = join(folder, 'plan.txt')
  writeFileSync(plan, phonePlan(app, launch, profile))
  adb('push', plan, `${DEVICE}/phoneplan.txt`)
  writeFileSync(
    join(folder, 'setup.json'),
    JSON.stringify({ ...setup(), launch, video, profile }, null, 2),
  )
  let recorder: ReturnType<typeof spawn> | undefined
  if (video) {
    adb('shell', `rm -f ${VIDEO}`)
    recorder = spawn(
      'adb',
      [
        '-s',
        serial,
        'shell',
        `screenrecord --bugreport --size ${RECORDING.size}x${RECORDING.size} --time-limit 180 ${VIDEO} & echo $! > ${DEVICE}/phonerec.pid; wait`,
      ],
      { windowsHide: true, stdio: 'ignore' },
    )
    await new Promise((done) => setTimeout(done, 1500))
  }
  const log = adb(
    'shell',
    `CLASSPATH=${DEVICE}/phonetouch.dex app_process /system/bin PhoneTouch ${DEVICE}/phoneplan.txt`,
  )
  writeFileSync(join(folder, 'run.txt'), log)
  if (recorder) {
    adb('shell', `kill -INT $(cat ${DEVICE}/phonerec.pid)`)
    await new Promise((done) => recorder?.on('exit', done))
    await new Promise((done) => setTimeout(done, 1000))
    adb('pull', VIDEO, join(folder, 'screen.mp4'))
    adb('shell', `rm -f ${VIDEO}`)
  }
}

/** The video's frames as raw gray bytes, cropped to `crop` (ffmpeg's
 * w:h:x:y). */
function grayFrames(video: string, crop: string, out: string) {
  const file = openSync(out, 'w')
  try {
    const done = spawnSync(
      'ffmpeg',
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
        `setpts=N/TB,crop=${crop},format=gray`,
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

function analyze(folder: string) {
  const text = readFileSync(join(folder, 'run.txt'), 'utf8')
  const run = readRun(text)
  const touches = readTouches(text)
  const stats = readFrameStats(text)
  const threads = readThreads(text)
  const setupFile = JSON.parse(
    readFileSync(join(folder, 'setup.json'), 'utf8'),
  ) as { launch: 'cold' | 'warm'; video: boolean; profile?: Profile }
  const marks = run.marks.map((mark, at) => {
    const [, number, kind = '', target = '-'] = mark.name.split(' ')
    return {
      index: Number(number),
      kind,
      target,
      at: mark.at,
      next: run.marks[at + 1]?.at ?? Infinity,
    }
  })
  const presses = [...text.matchAll(/^press \d+ (\d+)/gm)].map(
    (match) => Number(match[1]) / 1e6,
  )
  const totalTime = Number(/TotalTime: (\d+)/.exec(text)?.[1] ?? NaN)
  const video = join(folder, 'screen.mp4')
  const trials = marks.flatMap((mark) => {
    // A touch going down, or a key (Back) pressed.
    const down =
      touches.find(
        (each) =>
          each.action === 'down' && each.at >= mark.at && each.at < mark.next,
      )?.at ?? presses.find((at) => at >= mark.at && at < mark.next)
    const from = down ?? mark.at
    // The readings bracketing the trial: the last before it, the first
    // after its window (each trial ends with one).
    const before = threads.filter((each) => each.at <= from).at(-1)
    const after = threads.find((each) => each.at > from)
    const js =
      before && after
        ? (after.threads.mqt_v_js ?? 0) - (before.threads.mqt_v_js ?? 0)
        : undefined
    return [
      {
        ...mark,
        down,
        firstPresent:
          down === undefined
            ? undefined
            : run.presents.find((present) => present > down),
        /** CPU the JS thread ran from the input to the next reading, ms. */
        js: js === undefined ? undefined : Math.round(js * 100) / 100,
        /** The frames gfxinfo drew from the input to the next trial. */
        costs: stats.frames
          .filter((frame) => frame.start >= from && frame.start < mark.next)
          .map((frame) => frame.cost),
      },
    ]
  })
  let judged: Record<string, unknown>[] = trials
  let alignment: { read: number; frames: number; spread: number } | undefined
  /** App presentations in the trials, and how many no recorded frame showed. */
  const missed = { presents: 0, unmatched: 0 }
  if (existsSync(video)) {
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
      .map((each) => Number(each) * 1000)
    const grayFile = join(folder, 'frames.gray')
    grayFrames(
      video,
      `${SCREEN.width}:${SCREEN.height}:${RECORDING.contentLeft}:0`,
      grayFile,
    )
    const size = SCREEN.width * SCREEN.height
    const handle = openSync(grayFile, 'r')
    const frame = (index: number) => {
      const bytes = new Uint8Array(size)
      readSync(handle, bytes, 0, size, index * size)
      return bytes
    }
    const app: Region = REGIONS.app
    const overlayFile = join(folder, 'overlay.gray')
    grayFrames(
      video,
      `${OVERLAY_CROP.width}:${OVERLAY_CROP.height}:0:0`,
      overlayFile,
    )
    const overlays = readFileSync(overlayFile)
    rmSync(overlayFile)
    const strip = OVERLAY_CROP.width * OVERLAY_CROP.height
    const clock = run.clocks[0]
    if (!clock) throw new Error('the run has no clock')
    const placed = frameTimes(
      pts.map((each, at) => ({
        pts: each / 1000,
        overlay: phoneOverlay(overlays.subarray(at * strip, (at + 1) * strip)),
      })),
      clock,
    )
    if (!placed) throw new Error('no overlay could be read')
    alignment = { read: placed.read, frames: pts.length, spread: placed.spread }
    const times = placed.times
    const presents = matchPresents(times, run.presents)
    const shown = new Set(presents)
    for (const present of run.presents)
      if (
        trials.some(
          (t) =>
            t.down !== undefined && present > t.down && present < t.down + 1200,
        )
      ) {
        missed.presents++
        if (!shown.has(present)) missed.unmatched++
      }
    const lastBefore = (time: number) => {
      let found = -1
      times.forEach((each, at) => {
        if (each < time) found = at
      })
      return found
    }
    judged = trials.map((trial) => {
      const startFrame = lastBefore(trial.down ?? trial.at)
      const endFrame = lastBefore(trial.next)
      // Signed in, a tap and a launch show in the tab bar; signed out, in the
      // page's heading. A fling moves the whole app.
      const region =
        trial.kind === 'fling'
          ? app
          : setupFile.profile === 'signed-out'
            ? REGIONS.header
            : REGIONS.tabs
      const start = frame(Math.max(startFrame, 0))
      const end = frame(endFrame)
      const looks = []
      for (let index = Math.max(startFrame, 0); index <= endFrame; index++) {
        const each = frame(index)
        looks.push({
          at: times[index]!,
          present: presents[index],
          toStart: regionDistance(each, start, region),
          toEnd: regionDistance(each, end, region),
          whole: regionDistance(each, end, app),
        })
      }
      const from = trial.down ?? trial.at
      const result =
        trial.kind === 'launch'
          ? launchSettled(trial.at, looks)
          : judgeTap(from, looks)
      // Up to the answer: after it the screen may wait, still, for the
      // network, which is not a freeze. A launch, up to rest; either, over
      // the trial's window when it never came.
      const reached = 'answered' in result ? result.answered : result.settled
      const rest = from + (reached ?? TRIAL_WINDOW_MS)
      // The recorder misses frames: the soonest an unrecorded presentation
      // can have shown the answer, after the recorded frame before it.
      const answer =
        'answered' in result && result.answered !== undefined
          ? looks.findIndex(
              (each) => (each.present ?? each.at) - from === result.answered,
            )
          : -1
      const previous = looks[answer - 1]
      return {
        ...trial,
        startFrame,
        endFrame,
        ...result,
        answeredEarliest:
          answer > 0 && previous
            ? earliestPresent(
                run.presents,
                previous.present ?? previous.at,
                looks[answer]!.present ?? looks[answer]!.at,
              ) - from
            : undefined,
        stall: longestGap(run.presents, from, rest),
      }
    })
    closeSync(handle)
    rmSync(grayFile)
  }
  const results = {
    setup: setupFile,
    totalTime,
    alignment,
    missed,
    period: run.period,
    flaggedFrames: stats.flagged,
    frames: stats.frames,
    threads,
    trials: judged,
  }
  writeFileSync(join(folder, 'results.json'), JSON.stringify(results, null, 2))
  return results
}

function report(folders: string[]) {
  const all = folders.map(
    (folder) =>
      JSON.parse(
        readFileSync(join(folder, 'results.json'), 'utf8'),
      ) as ReturnType<typeof analyze>,
  )
  const fmt = (value: number | undefined) =>
    value === undefined ? '—' : value.toFixed(1)
  const row = (name: string, values: (number | undefined)[]) => {
    const s = summarize(values)
    return `| ${name} | ${s.samples} | ${s.failures} | ${fmt(s.p50)} | ${fmt(s.p95)} | ${fmt(s.max)} | ${(s.within100 * 100).toFixed(1)}% |`
  }
  type T = Record<string, unknown>
  const num = (value: unknown) =>
    typeof value === 'number' ? value : undefined
  const recorded = all.filter((each) => each.setup.video)
  const trials = (runs: typeof all, launch: string, test: (t: T) => boolean) =>
    runs
      .filter((each) => each.setup.launch === launch)
      .flatMap((each) => (each.trials as T[]).filter(test))
  const lines = [
    '| Measure (ms) | Samples | Failures | p50 | p95 | Max | ≤ 100 ms |',
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: |',
  ]
  for (const launch of ['cold', 'warm']) {
    const launches = all.filter((each) => each.setup.launch === launch)
    if (launches.length === 0) continue
    const opened = trials(recorded, launch, (t) => t.kind === 'launch')
    lines.push(
      row(
        `${launch}: am start → first frame (Android's TotalTime)`,
        launches.map((each) => each.totalTime),
      ),
      row(
        `${launch}: am start → first app frame (video)`,
        opened.map((t) => num(t.firstFrame)),
      ),
      row(
        `${launch}: am start → screen drawn as it ends`,
        opened.map((t) => num(t.drawn)),
      ),
      row(
        `${launch}: am start → screen settled`,
        opened.map((t) => num(t.settled)),
      ),
    )
    for (const kind of ['first', 'tap', 'back']) {
      const taps = trials(recorded, launch, (t) => t.kind === kind)
      if (taps.length === 0) continue
      lines.push(
        row(
          `${launch}: ${kind}, input → first change`,
          taps.map((t) => num(t.firstChange)),
        ),
        row(
          `${launch}: ${kind}, input → region as it ends`,
          taps.map((t) => num(t.answered)),
        ),
        row(
          `${launch}: ${kind}, input → region as it ends, earliest an unrecorded frame allows`,
          taps.map((t) => num(t.answeredEarliest) ?? num(t.answered)),
        ),
        row(
          `${launch}: ${kind}, input → screen settled`,
          taps.map((t) => num(t.settled)),
        ),
        row(
          `${launch}: ${kind}, longest stall with no frame`,
          taps.map((t) => num(t.stall)),
        ),
        row(
          `${launch}: ${kind}, JS thread CPU in the trial`,
          taps.map((t) => num(t.js)),
        ),
      )
    }
  }
  const firstPresent = (runs: typeof all) =>
    runs.flatMap((each) =>
      (each.trials as T[])
        .filter((t) => t.kind !== 'launch' && t.kind !== 'fling')
        .map((t) => {
          const present = num(t.firstPresent)
          const down = num(t.down)
          return present === undefined || down === undefined
            ? undefined
            : present - down
        }),
    )
  lines.push(
    row(
      'With recording: input → first app presentation (all)',
      firstPresent(recorded),
    ),
    row(
      'Without recording: input → first app presentation (all)',
      firstPresent(all.filter((each) => !each.setup.video)),
    ),
    '',
    '| Frames (gfxinfo, UI + RenderThread) | Frames | Mean ms | Slowest 1% | Mean of slowest | 165 FPS avg | 60 FPS 1% low |',
    '| --- | ---: | ---: | ---: | ---: | --- | --- |',
  )
  for (const kind of ['launch', 'first', 'tap', 'back', 'fling']) {
    const costs = all.flatMap((each) =>
      (each.trials as T[])
        .filter((t) => t.kind === kind)
        .flatMap((t) => (t.costs as number[] | undefined) ?? []),
    )
    if (costs.length === 0) continue
    const f = frameTargets(costs)
    lines.push(
      `| ${kind} | ${f.frames} | ${fmt(f.mean)} | ${f.tail} | ${fmt(f.tailMean)} | ${f.average} | ${f.low} |`,
    )
  }
  lines.push(
    '',
    `Unanswered inputs: ${
      all
        .flatMap((each) =>
          (each.trials as T[])
            .filter((t) => t.verdict === 'ignored')
            .map(
              (t) =>
                `${each.setup.launch} ${String(t.kind)} #${String(t.index)}`,
            ),
        )
        .join(', ') || 'none'
    }.`,
    `Overlays read, and the farthest from the median offset (ms), per launch: ${recorded.map((each) => (each.alignment ? `${each.alignment.read}/${each.alignment.frames} ${each.alignment.spread.toFixed(1)}` : '—')).join(', ')}.`,
    `App presentations in the first 1.2 s after an input that no recorded frame showed: ${recorded.reduce((sum, each) => sum + each.missed.unmatched, 0)} of ${recorded.reduce((sum, each) => sum + each.missed.presents, 0)}.`,
    `Display period (ms) per launch: ${all.map((each) => fmt(each.period)).join(', ')}.`,
  )
  return lines.join('\n')
}

const [command, ...rest] = process.argv.slice(2)
const args = rest.filter(
  (arg, at) =>
    !arg.startsWith('--') &&
    !rest[at - 1]?.startsWith('--s') &&
    !rest[at - 1]?.startsWith('--p'),
)
if (command === 'record')
  await record(
    resolve(args[0] ?? ''),
    args[1] === 'warm' ? 'warm' : 'cold',
    !rest.includes('--no-video'),
    rest.includes('--signed-out') ? 'signed-out' : 'signed-in',
  )
else if (command === 'plan') {
  // Any script of the toucher's commands, for a check by hand.
  buildPresser()
  adb('push', resolve(args[0] ?? ''), `${DEVICE}/phoneplan.txt`)
  console.log(
    adb(
      'shell',
      `CLASSPATH=${DEVICE}/phonetouch.dex app_process /system/bin PhoneTouch ${DEVICE}/phoneplan.txt`,
    ),
  )
} else if (command === 'analyze')
  console.log(JSON.stringify(analyze(resolve(args[0] ?? '')).trials))
else if (command === 'report')
  console.log(report(args.map((folder) => resolve(folder))))
else {
  console.error(
    'node packages/finder/phone-latency-run.ts record <folder> cold|warm | analyze <folder> | report <folder>...',
  )
  process.exitCode = 2
}
