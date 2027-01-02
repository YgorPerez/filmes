// The phone side of #4425: launches Finder cold or warm, touches the screen
// on a fixed route, records it and reads the app layer's presentations, the
// frame stats and the threads' CPU, then judges each trial with
// phone-latency.ts. The procedure, and how to read what it prints, is in
// docs/research/2026-12-27-phone-launch-first-command.md.
//
//   node packages/finder/phone-latency-run.ts record <folder> cold|warm [--no-video] [--signed-out] [--early <ms>]
//   node packages/finder/phone-latency-run.ts analyze <folder>
//   node packages/finder/phone-latency-run.ts report <folder>...
//   node packages/finder/phone-latency-run.ts plan <script>
//
// Any other screen (#4418), with a route of phone-routes.ts. A rehearsal
// walks the route once, slowly, and keeps where each target is; the runs then
// touch those places:
//
//   node packages/finder/phone-latency-run.ts screen-rehearse <flow> <folder>
//   For lists-more skip rehearsal: screen-record lists-more <folder> --profile <name> --serial <serial>
//   node packages/finder/phone-latency-run.ts screen-record <flow> <folder> <rehearsal folder> [--no-video] [--reduced-motion]
//   The pages route alone: rehearse it whole, with --asks-who when the app asks
//   who is watching (--profile answers) and --scroll <px> when the second shelf
//   is at another height; its recordings repeat both. They take
//   --kinds open-list,back-list to measure only those and --pause <ms> between
//   measured commands. One rehearsal serves every build and choice.
//   node packages/finder/phone-latency-run.ts screen-analyze <folder> [--keep-stills]
//   node packages/finder/phone-latency-run.ts screen-report <folder>...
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
  writeSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import {
  appDied,
  frontGuard,
  playGuard,
  profileGuard,
  frameTargets,
  judgeTap,
  launchSettled,
  longestGap,
  OVERLAY_CROP,
  phoneOverlay,
  phonePlan,
  readFrameStats,
  confirmFirstTap,
  readThreads,
  readTouches,
  REGIONS,
  regionDistance,
  RECORDER_LIMIT_S,
  RECORDING,
  SCREEN,
  STOP_RECORDER,
  STOP_TOUCHER,
  VIDEO,
  type Profile,
  type Region,
} from './phone-latency.ts'
import {
  earliestPresent,
  frameTimes,
  matchPresents,
  readRun,
  summarize,
  SAME,
} from './tv-latency.ts'
import {
  listsMore,
  PAGE_SHOWS,
  phoneRoute,
  type RouteChoice,
} from './phone-routes.ts'
import {
  caretBox,
  findOnScreen,
  isPoint,
  judgePhone,
  phoneScreenPlan,
  SQUARE,
  squareDistance,
  TABS_TOP,
  type Act,
  type PhoneLook,
  type Point,
} from './phone-screen.ts'
import {
  causeOf,
  codeOf,
  isErrorPage,
  missed,
  stopError,
} from './phone-stops.ts'

const app = option('--package') ?? 'cloud.temestudo.finder'
const DEVICE = '/data/local/tmp'
/** From an input to the readings that close its trial (phone-latency.ts). */
const TRIAL_WINDOW_MS = 1200

/** The device, always named: this machine sees other people's too. */
function serial() {
  const named = option('--serial')
  if (!named) throw new Error('Say which device: --serial <serial>')
  return named
}

/** Whose profile the phone has to have open. It is not written down. */
const profile = () => option('--profile')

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
  /** The app every input is for, once a "front" line names it. */
  static String front;
  static Object tasks;
  static Method focused;
  static long slowest;

  /** Asks Android which app is in front, in this process: under a
   * millisecond, so it runs right before each input without delaying it. */
  static boolean elsewhere() throws Exception {
    if (front == null) return false;
    long from = System.nanoTime();
    if (tasks == null) tasks = Class.forName("android.app.ActivityTaskManager").getMethod("getService").invoke(null);
    if (focused == null) {
      focused = tasks.getClass().getMethod("getFocusedRootTaskInfo");
      focused.setAccessible(true);
    }
    Object task = focused.invoke(tasks);
    Object top = task == null ? null : task.getClass().getField("topActivity").get(task);
    slowest = Math.max(slowest, System.nanoTime() - from);
    if (top != null && front.equals(((android.content.ComponentName) top).getPackageName())) return false;
    System.out.println("guard 4 " + System.nanoTime());
    return true;
  }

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
      // The phone is shared: no input goes to an app that came to the front.
      if ((p[0].equals("down") || p[0].equals("key") || p[0].equals("exec")) && elsewhere()) return;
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
      } else if (p[0].equals("guard")) {
        int seen = new ProcessBuilder("sh", "-c", rest).redirectErrorStream(true).start().waitFor();
        due = System.nanoTime();
        System.out.println("guard " + seen + " " + due);
        // Not the screen the script is for: it touches nothing more.
        if (seen != 0) return;
      } else if (p[0].equals("front")) {
        front = rest;
        // The first answer takes longer; the inputs do not pay for it.
        if (elsewhere()) return;
        slowest = 0;
        due = System.nanoTime();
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
    if (front != null) System.out.println("front-slowest-us " + slowest / 1000);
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

/** The battery, the temperature, the Wi-Fi's signal, never its name, and
 * whether a VPN such as Tailscale carries the app's requests. */
function condition() {
  const shell = (command: string) => adb('shell', command).trim()
  return {
    battery: shell(
      'dumpsys battery | grep -E "^ *(AC powered|USB powered|level|temperature):"',
    ).replace(/\s+/g, ' '),
    thermal: shell('dumpsys thermalservice | grep -m1 "Thermal Status"'),
    vpn:
      shell('ls /sys/class/net | grep -c "^tun[0-9]*$"; true') === '0'
        ? 'off'
        : 'on',
    wifi: shell(
      'dumpsys wifi | grep -m1 -oE "RSSI: -?[0-9]+, Link speed: [0-9]+Mbps"',
    ),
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
    ...condition(),
  }
}

const touch = `CLASSPATH=${DEVICE}/phonetouch.dex app_process /system/bin PhoneTouch ${DEVICE}/phoneplan.txt`

/** The same app PID and recording across all pages. The toucher starts a
 * fresh script after each live inspection, on the same device clock. */
function recordListsMore() {
  const until = performance.now() + 165_000
  const shell = (command: string, input = '') => {
    const left = Math.floor(until - performance.now())
    // Do not start a new input with too little time for its trial and reads.
    if (left <= (input ? 6000 : 0)) throw new Error('list recording deadline')
    try {
      return execFileSync('adb', ['-s', serial(), 'shell', '-T', command], {
        input,
        encoding: 'utf8',
        windowsHide: true,
        timeout: left,
        maxBuffer: 64 << 20,
        stdio: ['pipe', 'pipe', 'pipe'],
      })
    } catch (error) {
      // A failed adb invocation may carry private XML or a partial reading.
      const failure = error as NodeJS.ErrnoException & { status?: number }
      throw new Error(
        'list adb failure: ' +
          (failure.code ?? failure.status ?? 'interrupted'),
      )
    }
  }
  const file = `${DEVICE}/phone-list.xml`
  const read = `trap 'rm -f ${file}' EXIT; rm -f ${file} && uiautomator dump ${file} >/dev/null && cat ${file}`
  return listsMore(
    app,
    profile(),
    shell,
    read,
    `cat > ${DEVICE}/phoneplan.txt && ${touch}`,
  )
}

/** Set by Ctrl-C. The step under way then fails or ends, `pause` throws, and
 * what was changed on the phone is undone on the way out. */
let interrupted = false
const holdInterrupts = () => {
  for (const name of ['SIGINT', 'SIGTERM'] as const)
    process.on(name, () => (interrupted = true))
}
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))
const pause = async (ms: number) => {
  await sleep(ms)
  if (interrupted) throw stopError('interrupted', 'before the end')
}
const onPhone = (command: string) => adb('shell', command)

/** Runs a script of the toucher's under the recorder. */
async function record(
  folder: string,
  script: string | (() => string),
  video: boolean,
  about: Record<string, unknown>,
) {
  mkdirSync(folder, { recursive: true })
  buildPresser()
  if (typeof script === 'string') {
    const plan = join(folder, 'plan.txt')
    writeFileSync(plan, script)
    adb('push', plan, `${DEVICE}/phoneplan.txt`)
  }
  writeFileSync(
    join(folder, 'setup.json'),
    JSON.stringify({ ...setup(), video, ...about }, null, 2),
  )
  let recorder: ReturnType<typeof spawn> | undefined
  let log: string
  try {
    if (video) {
      adb('shell', `rm -f ${VIDEO}`)
      recorder = spawn(
        'adb',
        [
          '-s',
          serial(),
          'shell',
          `screenrecord --bugreport --size ${RECORDING.size}x${RECORDING.size} --time-limit ${RECORDER_LIMIT_S} ${VIDEO} & echo $! > ${DEVICE}/phonerec.pid; wait`,
        ],
        { windowsHide: true, stdio: 'ignore' },
      )
      await pause(1500)
    }
    log = typeof script === 'string' ? adb('shell', touch) : script()
    writeFileSync(join(folder, 'run.txt'), log)
  } catch (error) {
    // The toucher goes on without the adb that started it.
    try {
      onPhone(STOP_TOUCHER)
    } catch (failed) {
      // Most likely the cable: what ended the script is the error to tell.
      console.error('the toucher was not stopped:', causeOf(failed))
    }
    throw error
  } finally {
    // For an interrupt that came during the script.
    await sleep(50)
    if (recorder && interrupted) onPhone(STOP_RECORDER)
    else if (recorder) {
      adb('shell', `kill -INT $(cat ${DEVICE}/phonerec.pid)`)
      if (recorder.exitCode === null && recorder.signalCode === null)
        await new Promise((done) => recorder?.on('exit', done))
      await sleep(1000)
      adb('pull', VIDEO, join(folder, 'screen.mp4'))
      adb('shell', `rm -f ${VIDEO}`)
    }
  }
  const guards = [...log.matchAll(/^guard (\d+)/gm)].map((each) => each[1])
  if (guards.some((code) => code !== '0')) {
    const since = Number(/^clock (\d+)/m.exec(log)?.[1])
    throw stopError(
      appDied(onPhone, app, since) ? 'app-died' : 'app-behind',
      guards.length === 1
        ? 'the named profile is not the one open: stopped before any touch'
        : `guard ${guards.length} found another app or page in front: nothing touched after it`,
    )
  }
}

const recordLaunch = (
  folder: string,
  launch: 'cold' | 'warm',
  video: boolean,
  profile: Profile,
) => {
  const early = option('--early')
  return record(
    folder,
    phonePlan(
      app,
      launch,
      profile,
      option('--profile'),
      early === undefined ? undefined : Number(early),
    ),
    video,
    { launch, profile, early },
  )
}

/** How the `pages` route was rehearsed, which its recordings repeat. Whether
 * the app asks who is watching, never the name. */
type Rehearsed = { asksWho: boolean; scroll?: number | undefined }
const starting = ({ asksWho, scroll }: Rehearsed): RouteChoice => {
  const name = profile()
  if (asksWho && !name) throw new Error('Say who is watching: --profile <name>')
  return { asks: asksWho ? name : undefined, scroll }
}
const numberOption = (name: string) => {
  const text = option(name)
  return text === undefined ? undefined : Number(text)
}

/** Waits for the page a command of the `pages` route leads to, so a rehearsal
 * keeps no place of a page that did not open. */
async function seePage(
  kind: string,
  shows: RegExp,
  folder: string,
  died: () => boolean,
) {
  const until = Date.now() + 15_000
  for (;;) {
    adb('shell', `uiautomator dump ${DEVICE}/phone.xml >/dev/null`)
    const dump = adb('exec-out', `cat ${DEVICE}/phone.xml`)
    const broke = isErrorPage(dump)
    if (!broke && shows.test(dump)) return
    if (broke || Date.now() > until) {
      writeFileSync(join(folder, 'missing.xml'), dump)
      throw stopError(
        missed(dump, app, died, 'page-not-open'),
        broke ? 'the error page' : 'not the page expected after 15 s',
        kind,
      )
    }
    await pause(1000)
  }
}

/** Walks a route once with `input`, reading the screen before each target,
 * and writes where they were (`points.json`, places alone). A screen without
 * the target stays in the folder: it shows private titles. */
async function rehearse(flow: string, folder: string, start: Rehearsed) {
  const { steps } = phoneRoute(flow, app, starting(start))
  mkdirSync(folder, { recursive: true })
  const since = Number(onPhone('date +%s')) * 1000
  const points: Point[] = []
  /** The command under way, which a stop is about. */
  let kind: string | undefined
  const died = () => appDied(onPhone, app, since)
  const tabs = new Map<string, Point>()
  const place = async (target: Extract<Act, { tap: unknown }>['tap']) => {
    if (isPoint(target)) return target
    // The tabs stay where they are.
    const name = JSON.stringify(target)
    const kept = tabs.get(name)
    if (kept) {
      points.push(kept)
      return kept
    }
    for (let attempt = 0; ; attempt++) {
      adb('shell', `uiautomator dump ${DEVICE}/phone.xml >/dev/null`)
      const dump = adb('exec-out', `cat ${DEVICE}/phone.xml`)
      const point = findOnScreen(dump, target)
      if (point) {
        if ('words' in target && point.y > TABS_TOP) tabs.set(name, point)
        points.push(point)
        return point
      }
      if (attempt === 2) {
        writeFileSync(join(folder, 'missing.xml'), dump)
        if (died()) throw stopError('app-died', 'before a target', kind)
        throw new Error(
          `target ${points.length} of ${flow} is not on the screen: ${JSON.stringify(target)}`,
        )
      }
      await pause(1500)
    }
  }
  for (const step of steps) {
    kind = 'kind' in step ? step.kind : undefined
    if ('guard' in step) {
      const { guard } = step
      if (guard === 'profile')
        adb('shell', profileGuard(app, profile()).command)
      else if ('play' in guard) adb('shell', playGuard(app, guard.play).command)
      else await place(guard)
    } else if ('shell' in step) adb('shell', step.shell)
    else {
      // Found before the first is touched: a burst's targets share a screen.
      const burst = 'kind' in step && step.do.length > 1
      const acts: (() => void)[] = []
      for (const act of step.do) {
        let input: string
        if ('key' in act) input = `keyevent ${act.key}`
        else if ('tap' in act) {
          const { x, y } = await place(act.tap)
          input = `tap ${x} ${y}`
        } else {
          const { x, y } = await place(act.drag)
          const [dx, dy] = act.by
          // At rest the toucher holds the finger; a slow swipe ends alike.
          input = `swipe ${x} ${y} ${x + dx} ${y + dy} ${act.rest ? 1500 : act.ms}`
        }
        // Fails, and ends the rehearsal, when another app is in front.
        const inFront = frontGuard(app).slice('guard '.length)
        const run = () => {
          try {
            onPhone(inFront)
          } catch (error) {
            // `grep` found no such window; any other code is adb's.
            if (codeOf(error) !== 'exit 1') throw error
            throw stopError(
              died() ? 'app-died' : 'app-behind',
              'before a touch of the rehearsal',
              kind,
            )
          }
          onPhone(`${inFront} && input ${input}`)
        }
        if (burst) acts.push(run)
        else run()
      }
      for (const run of acts) run()
    }
    await pause('kind' in step ? (step.window ?? 1500) : (step.pause ?? 1200))
    const shows =
      flow === 'pages' && 'kind' in step ? PAGE_SHOWS[step.kind] : undefined
    if (shows && 'kind' in step) await seePage(step.kind, shows, folder, died)
  }
  adb('shell', `rm -f ${DEVICE}/phone.xml`)
  writeFileSync(join(folder, 'points.json'), JSON.stringify(points))
  writeFileSync(join(folder, 'route.json'), JSON.stringify(start))
}

/** React Native reads "reduce motion" from this scale. */
const MOTION = 'transition_animation_scale'

async function recordScreen(
  flow: string,
  folder: string,
  rehearsal: string,
  video: boolean,
  reducedMotion: boolean,
  choice: RouteChoice,
) {
  const rehearsed = () => {
    const kept = <T>(name: string) =>
      JSON.parse(readFileSync(join(rehearsal, name), 'utf8')) as T
    const { steps, points, activity } = phoneRoute(
      flow,
      app,
      {
        // A rehearsal from before the file answered nobody.
        ...starting(
          existsSync(join(rehearsal, 'route.json'))
            ? kept<Rehearsed>('route.json')
            : { asksWho: false },
        ),
        ...choice,
      },
      kept<Point[]>('points.json'),
    )
    return phoneScreenPlan(steps, points, app, activity, profile())
  }
  const script = flow === 'lists-more' ? recordListsMore : rehearsed()
  const before = adb('shell', `settings get global ${MOTION}`).trim()
  try {
    if (reducedMotion) adb('shell', `settings put global ${MOTION} 0`)
    await record(folder, script, video, { flow, reducedMotion, ...choice })
  } finally {
    if (reducedMotion)
      adb(
        'shell',
        before === 'null'
          ? `settings delete global ${MOTION}`
          : `settings put global ${MOTION} ${before}`,
      )
  }
  writeFileSync(
    join(folder, 'after.json'),
    JSON.stringify(condition(), null, 2),
  )
}

/** The video's frames as raw gray bytes, cropped to `crop` (ffmpeg's
 * w:h:x:y), or through another `filter`. */
function grayFrames(
  video: string,
  crop: string,
  out: string,
  filter = `crop=${crop}`,
) {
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
        `setpts=N/TB,${filter},format=gray`,
        '-f',
        'rawvideo',
        '-',
      ],
      { stdio: ['ignore', file, 'inherit'], windowsHide: true },
    )
    if (done.error) throw done.error
    if (done.status !== 0)
      throw stopError(
        'video-unreadable',
        `ffmpeg ended with ${done.status ?? done.signal}`,
      )
  } catch (error) {
    rmSync(out, { force: true })
    throw error
  } finally {
    closeSync(file)
  }
}

/** When each frame of the video was composed, from the recorder's overlay. */
function videoTimes(
  folder: string,
  clock: ReturnType<typeof readRun>['clocks'][number] | undefined,
) {
  if (!clock) throw stopError('video-unreadable', 'the run has no clock')
  const video = join(folder, 'screen.mp4')
  const probe = spawnSync(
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
  if (probe.error) throw probe.error
  if (probe.status !== 0 || !probe.stdout.trim())
    throw stopError(
      'video-unreadable',
      `ffprobe ended with ${probe.status ?? probe.signal}`,
    )
  const pts = probe.stdout
    .trim()
    .split('\n')
    .map((each) => Number(each) * 1000)
  const overlayFile = join(folder, 'overlay.gray')
  grayFrames(
    video,
    `${OVERLAY_CROP.width}:${OVERLAY_CROP.height}:0:0`,
    overlayFile,
  )
  const overlays = readFileSync(overlayFile)
  rmSync(overlayFile)
  const strip = OVERLAY_CROP.width * OVERLAY_CROP.height
  const placed = frameTimes(
    pts.map((each, at) => ({
      pts: each / 1000,
      overlay: phoneOverlay(overlays.subarray(at * strip, (at + 1) * strip)),
    })),
    clock,
  )
  if (!placed) throw stopError('video-unreadable', 'no overlay could be read')
  return { pts, placed }
}

function analyze(folder: string) {
  const text = readFileSync(join(folder, 'run.txt'), 'utf8')
  const run = readRun(text)
  const touches = readTouches(text)
  const stats = readFrameStats(text)
  const threads = readThreads(text)
  const setupFile = JSON.parse(
    readFileSync(join(folder, 'setup.json'), 'utf8'),
  ) as {
    launch: 'cold' | 'warm'
    video: boolean
    profile?: Profile
    early?: string
  }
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
    const { pts, placed } = videoTimes(folder, run.clocks[0])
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
  // The bar that comes with the launch looks like an answer (#5054).
  judged = judged.map((trial) => confirmFirstTap(trial, text, setupFile.early))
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
      const taps = trials(
        recorded,
        launch,
        (t) => t.kind === kind && t.verdict !== 'inconclusive',
      )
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
    `Inconclusive inputs (missing final tab): ${
      all
        .flatMap((each) => each.trials)
        .filter((t) => t.reason === 'missing-final-tab').length
    }.`,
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

/** Each trial of a `screen-record` run, judged by phone-screen.ts. */
function analyzeScreen(folder: string) {
  const text = readFileSync(join(folder, 'run.txt'), 'utf8')
  const run = readRun(text)
  const threads = readThreads(text)
  const stats = readFrameStats(text)
  const setup = JSON.parse(
    readFileSync(join(folder, 'setup.json'), 'utf8'),
  ) as { flow: string; video: boolean; reducedMotion: boolean }
  const inputs = [
    ...readTouches(text)
      .filter((each) => each.action === 'down')
      .map((each) => each.at),
    ...[...text.matchAll(/^press \d+ (\d+)/gm)].map(
      (match) => Number(match[1]) / 1e6,
    ),
  ].sort((a, b) => a - b)
  const trials = run.marks.flatMap((mark, at) => {
    const [, number, kind = '', , looks = ''] = mark.name.split(' ')
    if (kind === 'setup') return []
    const next = run.marks[at + 1]?.at ?? Infinity
    const [response = 'app', ready = 'app', answer = 'end'] = looks.split('/')
    const downs = inputs.filter((each) => each >= mark.at && each < next)
    const [first] = downs
    if (first === undefined) return []
    const before = threads.filter((each) => each.at <= first).at(-1)
    const after = threads.filter((each) => each.at > first && each.at < next)
    const js = (each?: (typeof threads)[number]) => each?.threads.mqt_v_js ?? 0
    return [
      {
        index: Number(number),
        kind,
        downs,
        next,
        regions: { response, ready },
        answer: answer === 'change' ? ('change' as const) : ('end' as const),
        firstPresent: run.presents.find((present) => present > first),
        /** CPU of the JS thread from the last reading to this trial's. */
        js: before && after.length ? js(after.at(-1)) - js(before) : undefined,
        /** The frames gfxinfo drew in the trial. */
        costs: stats.frames
          .filter((frame) => frame.start >= first && frame.start < next)
          .map((frame) => frame.cost),
      },
    ]
  })
  const plain = {
    setup,
    period: run.period,
    alignment: undefined as
      | { read: number; frames: number; spread: number }
      | undefined,
    missed: { presents: 0, unmatched: 0 },
  }
  const save = <T extends object>(results: T) => {
    writeFileSync(
      join(folder, 'results.json'),
      JSON.stringify(results, null, 2),
    )
    return results
  }
  type Judged = Partial<
    Record<
      'firstChange' | 'response' | 'earliest' | 'settled' | 'stall',
      number
    >
  > & { verdict: string }
  if (!setup.video)
    return save({
      ...plain,
      trials: trials.map((trial) => ({
        ...trial,
        ...({ verdict: 'unrecorded' } as Judged),
      })),
    })
  const video = join(folder, 'screen.mp4')
  const { pts, placed } = videoTimes(folder, run.clocks[0])
  const times = placed.times
  const presents = matchPresents(times, run.presents)
  const shown = new Set(presents)
  const inTrials = run.presents.filter((present) =>
    trials.some(
      ({ downs }) => present > downs[0]! && present < downs[0]! + 1200,
    ),
  )
  const grayFile = join(folder, 'frames.gray')
  grayFrames(video, '', grayFile, `scale=${SQUARE}:${SQUARE}:flags=area`)
  const size = SQUARE * SQUARE
  const handle = openSync(grayFile, 'r')
  const frame = (index: number) => {
    const bytes = new Uint8Array(size)
    readSync(handle, bytes, 0, size, index * size)
    return bytes
  }
  const lastBefore = (time: number) => {
    let found = -1
    times.forEach((each, at) => {
      if (each < time) found = at
    })
    return found
  }
  // For the eye: each trial before the input, at the response and at the end,
  // in the order of the results. Private: never committed.
  const stillsFile = join(folder, 'stills.gray')
  const stills = openSync(stillsFile, 'w')
  const judged = trials.map((trial) => {
    const { downs, regions } = trial
    const startFrame = lastBefore(downs[0]!)
    const endFrame = lastBefore(trial.next)
    if (startFrame < 0 || downs.at(-1)! > times.at(-1)!)
      return { ...trial, ...({ verdict: 'unrecorded' } as Judged) }
    const start = frame(startFrame)
    const end = frame(endFrame)
    // In a field, the frame before the caret last blinked shows where it is.
    let caret: ReturnType<typeof caretBox>
    if (['field', 'app'].includes(regions.response))
      for (let index = endFrame - 1; index > startFrame && !caret; index--) {
        const each = frame(index)
        if (squareDistance(each, end, regions.response) <= SAME) continue
        caret = caretBox(end, each, regions.response)
        break
      }
    const looks: PhoneLook[] = []
    for (let index = startFrame; index <= endFrame; index++) {
      const each = frame(index)
      looks.push({
        at: times[index]!,
        present: presents[index],
        start: squareDistance(each, start, regions.ready),
        was: squareDistance(each, start, regions.response),
        end: squareDistance(each, end, regions.ready, caret),
        response: squareDistance(each, end, regions.response, caret),
      })
    }
    const result: Judged = judgePhone(downs, trial.answer, looks)
    const from = trial.answer === 'change' ? downs[0]! : downs.at(-1)!
    const answered = result.response
    const at = looks.findIndex(
      (each) => (each.present ?? each.at) - from === answered,
    )
    for (const still of [
      start,
      at < 0 ? new Uint8Array(size) : frame(startFrame + at),
      end,
    ])
      writeSync(stills, still)
    const before = looks[at - 1]
    return {
      ...trial,
      ...result,
      caret,
      // The recorder misses frames: the soonest one it missed can have shown
      // the answer.
      earliest:
        answered !== undefined && before
          ? earliestPresent(
              run.presents,
              before.present ?? before.at,
              from + answered,
            ) - from
          : answered,
      stall:
        answered === undefined
          ? undefined
          : longestGap(run.presents, from, from + answered),
    }
  })
  closeSync(handle)
  closeSync(stills)
  rmSync(grayFile)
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
      `${SQUARE}x${SQUARE}`,
      '-i',
      stillsFile,
      '-vf',
      'scale=300:300,pad=304:304:2:2:white,tile=6x4',
      join(folder, 'stills-%d.png'),
    ],
    { windowsHide: true },
  )
  // phone-compare-record.ts compares these pages, then deletes the file.
  if (!process.argv.includes('--keep-stills')) rmSync(stillsFile)
  return save({
    ...plain,
    alignment: {
      read: placed.read,
      frames: pts.length,
      spread: placed.spread,
    },
    missed: {
      presents: inTrials.length,
      unmatched: inTrials.filter((present) => !shown.has(present)).length,
    },
    trials: judged,
  })
}

function reportScreens(folders: string[]) {
  const all = folders.map(
    (folder) =>
      JSON.parse(
        readFileSync(join(folder, 'results.json'), 'utf8'),
      ) as ReturnType<typeof analyzeScreen>,
  )
  const recorded = all.filter((each) => each.setup.video)
  const trials = recorded
    .flatMap((each) => each.trials)
    .filter((t) => t.verdict !== 'unrecorded')
  const fmt = (value: number | undefined) => value?.toFixed(1) ?? '—'
  const row = (name: string, values: (number | undefined)[]) => {
    const s = summarize(values)
    return `| ${name} | ${s.samples} | ${s.failures} | ${fmt(s.p50)} | ${fmt(s.p95)} | ${fmt(s.max)} | ${(s.within100 * 100).toFixed(1)}% |`
  }
  const firstPresent = (runs: typeof all) =>
    runs
      .flatMap((each) => each.trials)
      .map((t) =>
        t.firstPresent === undefined ? undefined : t.firstPresent - t.downs[0]!,
      )
  const kinds = [...new Set(trials.map((t) => t.kind))]
  const budget = (name: string, costs: number[]) => {
    const f = frameTargets(costs)
    return `| ${name} | ${f.frames} | ${fmt(f.mean)} | ${f.tail} | ${fmt(f.tailMean)} | ${f.average} | ${f.low} |`
  }
  const costsOf = (kind?: string) =>
    all
      .flatMap((each) => each.trials)
      .filter((t) => kind === undefined || t.kind === kind)
      .flatMap((t) => t.costs)
  return [
    '| Measure (ms) | Samples | Failures | p50 | p95 | Max | ≤ 100 ms |',
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: |',
    row(
      'First measured command of each run → response',
      recorded.map((each) => each.trials[0]?.response),
    ),
    ...kinds.flatMap((kind) => {
      const of = trials.filter((t) => t.kind === kind)
      return [
        row(
          `${kind} → first change`,
          of.map((t) => t.firstChange),
        ),
        row(
          `${kind} → response`,
          of.map((t) => t.response),
        ),
        row(
          `${kind} → response, earliest an unrecorded frame allows`,
          of.map((t) => t.earliest),
        ),
        row(
          `${kind} → settled`,
          of.map((t) => t.settled),
        ),
        row(
          `${kind}, longest stall before the response`,
          of.map((t) => t.stall),
        ),
        row(
          `${kind}, JS thread CPU`,
          of.map((t) => t.js),
        ),
      ]
    }),
    row(
      'With recording: input → first app presentation',
      firstPresent(recorded),
    ),
    row(
      'Without recording: input → first app presentation',
      firstPresent(all.filter((each) => !each.setup.video)),
    ),
    '',
    '| Frames (gfxinfo, UI + RenderThread: a proxy) | Frames | Mean ms | Slowest 1% | Mean of slowest | 165 FPS avg | 60 FPS 1% low |',
    '| --- | ---: | ---: | ---: | ---: | --- | --- |',
    ...kinds.map((kind) => budget(kind, costsOf(kind))),
    budget('all', costsOf()),
    '',
    `Failures: ${
      trials
        .filter((t) => t.verdict !== 'answered')
        .map((t) => `${t.kind} #${t.index} (${t.verdict})`)
        .join(', ') || 'none'
    }.`,
    `Overlays read, and the farthest from the median offset (ms), per run: ${recorded.map((each) => (each.alignment ? `${each.alignment.read}/${each.alignment.frames} ${each.alignment.spread.toFixed(1)}` : '—')).join(', ')}.`,
    `App presentations in the first 1.2 s after an input that no recorded frame showed: ${recorded.reduce((sum, each) => sum + each.missed.unmatched, 0)} of ${recorded.reduce((sum, each) => sum + each.missed.presents, 0)}.`,
  ].join('\n')
}

const [command, ...rest] = process.argv.slice(2)
const args = rest.filter(
  (arg, at) =>
    !arg.startsWith('--') &&
    ![
      '--serial',
      '--package',
      '--profile',
      '--early',
      '--scroll',
      '--kinds',
      '--pause',
    ].includes(rest[at - 1] ?? ''),
)
if (command === 'record' || command?.startsWith('screen-re')) holdInterrupts()
if (command === 'record')
  await recordLaunch(
    resolve(args[0] ?? ''),
    args[1] === 'warm' ? 'warm' : 'cold',
    !rest.includes('--no-video'),
    rest.includes('--signed-out') ? 'signed-out' : 'signed-in',
  )
else if (command === 'screen-rehearse')
  await rehearse(args[0] ?? '', resolve(args[1] ?? ''), {
    asksWho: rest.includes('--asks-who'),
    scroll: numberOption('--scroll'),
  })
else if (command === 'screen-record')
  await recordScreen(
    args[0] ?? '',
    resolve(args[1] ?? ''),
    resolve(args[2] ?? args[1] ?? ''),
    !rest.includes('--no-video'),
    rest.includes('--reduced-motion'),
    {
      kinds: rest.includes('--kinds')
        ? (option('--kinds') ?? '').split(',')
        : undefined,
      pause: numberOption('--pause'),
    },
  )
else if (command === 'screen-analyze')
  console.log(
    analyzeScreen(resolve(args[0] ?? ''))
      .trials.map((t) =>
        [t.index, t.kind, t.verdict, t.response?.toFixed(0) ?? '-'].join(' '),
      )
      .join('\n'),
  )
else if (command === 'screen-report')
  console.log(reportScreens(args.map((folder) => resolve(folder))))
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
