import { describe, expect, it } from 'vite-plus/test'
import {
  parseDeviceProps,
  parseGfxInfo,
  parseHdmiCecState,
  parseLaunchTimeMs,
  parseMediaMetrics,
  parseMemInfoMiB,
  parsePlaybackLogs,
  parseScreenState,
  parseStorageFreeMiB,
  parseTemperatureC,
} from './parsers.ts'

describe('API 25+ Android device output parsers', () => {
  it('parses model, Fire OS / Android version, and API level from getprop output', () => {
    const api25 = parseDeviceProps(
      ['model=AFTMM', 'release=7.1.2', 'sdk=25', 'fireos=6.7.0.2'].join('\n'),
    )
    expect(api25).toEqual({
      model: 'AFTMM',
      os: 'Fire OS 6.7.0.2 (API 25)',
      apiLevel: 25,
    })

    const generic = parseDeviceProps(
      ['model=AFTSS', 'release=9', 'sdk=28', 'fireos='].join('\n'),
    )
    expect(generic).toEqual({
      model: 'AFTSS',
      os: 'Android 9 (API 28)',
      apiLevel: 28,
    })
  })

  it('parses screen state from API 25 dumpsys power output', () => {
    expect(
      parseScreenState('  Display Power: state=ON\n  mWakefulness=Awake\n'),
    ).toBe('on')
    expect(
      parseScreenState('  Display Power: state=OFF\n  mWakefulness=Asleep\n'),
    ).toBe('off')
    expect(parseScreenState('  mWakefulness=Dozing\n')).toBe('dozing')
    expect(parseScreenState('nothing useful here')).toBe('unknown')
  })

  it('parses HDMI-CEC configured and live states', () => {
    expect(parseHdmiCecState('0\n', 'mHdmiControlEnabled: false\n')).toEqual({
      configuredOff: true,
      liveOff: true,
      off: true,
    })

    expect(parseHdmiCecState('1\n', 'mHdmiControlEnabled: false\n')).toEqual({
      configuredOff: false,
      liveOff: true,
      off: false,
    })

    expect(parseHdmiCecState('0\n', 'mHdmiControlEnabled: true\n')).toEqual({
      configuredOff: true,
      liveOff: false,
      off: false,
    })

    expect(parseHdmiCecState('null\n', '')).toEqual({
      configuredOff: null,
      liveOff: null,
      off: false,
    })
  })

  it('parses /data free storage from both API 25 human-readable df and POSIX 1K-block df', () => {
    const api25Df = [
      'Filesystem               Size     Used     Free   Blksize',
      '/data                    5.2G     2.1G     3.1G   4096',
    ].join('\n')
    expect(parseStorageFreeMiB(api25Df)).toBeCloseTo(3.1 * 1024, 1)

    const api25Mb = [
      'Filesystem Size Used Free Blksize',
      '/data      5324M 4800M 524M 4096',
    ].join('\n')
    expect(parseStorageFreeMiB(api25Mb)).toBe(524)

    const posixDf = [
      'Filesystem     1K-blocks    Used Available Use% Mounted on',
      '/dev/block/dm-0  5452595 2100000   1048576  40% /data',
    ].join('\n')
    expect(parseStorageFreeMiB(posixDf)).toBe(1024)

    expect(parseStorageFreeMiB('error: permission denied')).toBeNull()
  })

  it('parses SoC thermal zones in millidegrees or degrees and falls back to battery, never faking 0', () => {
    expect(parseTemperatureC('45200\n')).toBe(45.2)
    expect(parseTemperatureC('43\n')).toBe(43)
    expect(parseTemperatureC('', '  temperature: 415\n')).toBe(41.5)
    expect(parseTemperatureC('0\n', '  temperature: 0\n')).toBeNull()
    expect(parseTemperatureC('', '')).toBeNull()
    expect(parseTemperatureC('', '  temperature: 25\n')).toBeNull()
    expect(parseTemperatureC('2500\n', '  temperature: 25\n')).toBeNull()
  })

  it('counts a frame as late by its own deadline when the device gives one (#5895)', () => {
    const at = 1_000_000_000
    const row = (deadlineMs: number, completedMs: number) =>
      `0,${at},7,${at + deadlineMs * 1e6},${at},${at + completedMs * 1e6},`
    const { lateFrames, totalFrames } = parseGfxInfo(
      [
        'Flags,IntendedVsync,InputEventId,FrameDeadline,SyncStart,FrameCompleted,',
        row(20, 12),
        row(20, 19),
        row(20, 24),
      ].join('\n'),
      { refreshRateHz: 120 },
    )
    expect({ lateFrames, totalFrames }).toEqual({
      lateFrames: 1,
      totalFrames: 3,
    })
  })

  it('parses TotalTime or WaitTime from am start -W', () => {
    const output = [
      'Starting: Intent { cmp=cloud.temestudo.finder.lab/cloud.temestudo.finder.MainActivity }',
      'Status: ok',
      'Activity: cloud.temestudo.finder.lab/cloud.temestudo.finder.MainActivity',
      'ThisTime: 1420',
      'TotalTime: 1420',
      'WaitTime: 1455',
      'Complete',
    ].join('\n')
    expect(parseLaunchTimeMs(output)).toBe(1420)
    expect(
      parseLaunchTimeMs('Error: Activity class does not exist.'),
    ).toBeNull()
  })

  it('parses dumpsys gfxinfo framestats CSV and falls back to summary counts', () => {
    const framestats = [
      'Total frames rendered: 4',
      'Janky frames: 1 (25.00%)',
      '---PROFILEDATA---',
      'Flags,IntendedVsync,Vsync,OldestInputEvent,NewestInputEvent,HandleInputStart,AnimationStart,PerformTraversalsStart,DrawStart,SyncQueued,SyncStart,IssueDrawCommandsStart,SwapBuffers,FrameCompleted,',
      '0,100000000,100000000,0,0,101000000,102000000,103000000,104000000,105000000,106000000,107000000,108000000,110000000,',
      '0,116666667,116666667,0,0,117000000,118000000,119000000,120000000,121000000,122000000,123000000,130000000,140000000,',
      '---PROFILEDATA---',
    ].join('\n')
    const parsed = parseGfxInfo(framestats)
    expect(parsed.totalFrames).toBe(2)
    expect(parsed.lateFrames).toBe(1)
    expect(parsed.lateFrameRate).toBe(50)
    // Neither frame took input, though both have a `HandleInputStart`.
    expect(parsed.frames.map((frame) => frame.responseMs)).toEqual([null, null])

    const summaryOnly = [
      'Total frames rendered: 120',
      'Janky frames: 6 (5.00%)',
    ].join('\n')
    expect(parseGfxInfo(summaryOnly)).toEqual({
      totalFrames: 120,
      lateFrames: 6,
      lateFrameRate: 5,
      frames: [],
    })
  })

  it('takes the response only from frames with input, before and after Android 12 (#5895)', () => {
    const before12 = [
      '---PROFILEDATA---',
      'Flags,IntendedVsync,OldestInputEvent,NewestInputEvent,HandleInputStart,SyncStart,FrameCompleted,',
      '0,100000000,9223372036854775807,0,101000000,102000000,110000000,',
      '0,200000000,199000000,199000000,201000000,202000000,260000000,',
      '---PROFILEDATA---',
    ].join('\n')
    expect(parseGfxInfo(before12).frames.map((f) => f.responseMs)).toEqual([
      null,
      60,
    ])

    // `adb shell input` gives negative ids.
    const since12 = [
      '---PROFILEDATA---',
      'Flags,FrameTimelineVsyncId,IntendedVsync,Vsync,InputEventId,HandleInputStart,SyncStart,FrameCompleted,',
      '0,1,100000000,100000000,-1034,101000000,102000000,125000000,',
      '0,2,200000000,200000000,0,201000000,202000000,206000000,',
      '---PROFILEDATA---',
    ].join('\n')
    expect(parseGfxInfo(since12).frames.map((f) => f.responseMs)).toEqual([
      25,
      null,
    ])
  })

  it('parses TOTAL PSS memory in MiB from dumpsys meminfo', () => {
    const api25Mem = [
      ' App Summary',
      '                       Pss(KB)',
      '        TOTAL:   184320      TOTAL SWAP (KB):        0',
    ].join('\n')
    expect(parseMemInfoMiB(api25Mem)).toBe(180)

    const api28Mem = '        TOTAL   204800   120000    40000        0'
    expect(parseMemInfoMiB(api28Mem)).toBe(200)
    expect(parseMemInfoMiB('No process found')).toBeNull()
  })

  it('parses FinderOpening, PlayWatch, RingTiming, and dropped frames from logcat', () => {
    const log = [
      '01-01 12:00:00.100  1000  1000 I RingTiming: key 7 1000000000 22',
      '01-01 12:00:00.120  1000  1000 I RingTiming: focus 7 1025000000 0',
      '01-01 12:00:00.140  1000  1000 I RingTiming: draw 7 1042000000 0',
      '01-01 12:00:01.000  1000  1000 I FinderOpening: step play, started',
      '01-01 12:00:02.350  1000  1000 I FinderOpening: step link, opened',
      '01-01 12:00:05.000  1000  1000 I FinderOpening: step media, stalled',
      '01-01 12:00:05.850  1000  1000 I FinderOpening: step recovery, playing',
      '01-01 12:00:08.000  1000  1000 I FinderOpening: step seek, landed, position 120, duration 480',
      '01-01 12:00:12.000  1000  1000 I FinderOpening: step file_change, manual, route direct, duration 910',
      '01-01 12:00:14.000  1000  1000 W VideoFrameReleaseHelper: droppedFrames=3',
    ].join('\n')

    const metrics = parsePlaybackLogs(log)
    expect(metrics.keyResponsesMs).toEqual([42])
    expect(metrics.playToPictureMs).toBe(1350)
    expect(metrics.stalls).toBe(1)
    expect(metrics.stallTimeMs).toBe(850)
    expect(metrics.seekTimesMs).toEqual([480])
    expect(metrics.switchTimesMs).toEqual([910])
    expect(metrics.droppedFrames).toBe(3)
  })

  it('supports 120 Hz frame budget and touch response parsing for Redmi', () => {
    const framestats = [
      '---PROFILEDATA---',
      'Flags,IntendedVsync,Vsync,OldestInputEvent,NewestInputEvent,HandleInputStart,AnimationStart,PerformTraversalsStart,DrawStart,SyncQueued,SyncStart,IssueDrawCommandsStart,SwapBuffers,FrameCompleted,',
      // 10 ms frame: on time at 60 Hz (16.67 ms), late at 120 Hz (8.33 ms)
      '0,100000000,100000000,0,0,101000000,102000000,103000000,104000000,105000000,106000000,107000000,108000000,110000000,',
      // 6 ms frame: on time at both 60 Hz and 120 Hz
      '0,116666667,116666667,0,0,117000000,118000000,119000000,120000000,120500000,121000000,121500000,122000000,122666667,',
      '---PROFILEDATA---',
    ].join('\n')

    const tv60 = parseGfxInfo(framestats, { refreshRateHz: 60 })
    expect(tv60.lateFrames).toBe(0)

    const phone120 = parseGfxInfo(framestats, { refreshRateHz: 120 })
    expect(phone120.lateFrames).toBe(1)
    expect(phone120.lateFrameRate).toBe(50)

    const touchLog = [
      '01-01 12:00:00.100  1000  1000 I TouchTiming: down 3 2000000000 324 2250',
      '01-01 12:00:00.125  1000  1000 I TouchTiming: draw 3 2028000000 0',
    ].join('\n')
    const parsedLogs = parsePlaybackLogs(touchLog)
    expect(parsedLogs.touchResponsesMs).toEqual([28])
  })

  it('parses real Kotlin FinderOpening step source -> step link, opened and SUITE_MARK monotonic timestamps', () => {
    const monotonicLog = [
      '   12345.678  4321  4321 I SUITE_MARK: play_start',
      '   12346.100  4321  4321 I FinderOpening: step source, automatic, format direct',
      '   12346.928  4321  4321 I FinderOpening: step link, opened',
    ].join('\n')
    const withMark = parsePlaybackLogs(monotonicLog)
    expect(withMark.triggerMonotonicMs).toBe(12345678)
    expect(withMark.playToPictureMs).toBe(1250)

    const sourceOnlyLog = [
      '01-01 12:00:01.100  4321  4321 I FinderOpening: step source, manual, format direct',
      '01-01 12:00:02.050  4321  4321 I FinderOpening: step link, opened',
    ].join('\n')
    const withoutMark = parsePlaybackLogs(sourceOnlyLog)
    expect(withoutMark.triggerMonotonicMs).toBeNull()
    expect(withoutMark.playToPictureMs).toBe(950)
  })

  it('anchors play_to_picture at step source when the player opened before the play_start mark (#5895)', () => {
    const source =
      '362675.303  2849  2849 I FinderOpening: step source, kept, format direct'
    const mark = '362676.484  4282  4282 I SUITE_MARK: play_start'
    const opened = '362676.509  2849  2849 I FinderOpening: step link, opened'

    // Counting from the mark would give the bogus 25 ms of request 556.
    const early = parsePlaybackLogs([source, mark, opened].join('\n'))
    expect(early.playToPictureMs).toBe(1206)
    expect(early.triggerMonotonicMs).toBe(362675303)

    // The picture may even come before the mark; a later opening is another one.
    const beforeMark = parsePlaybackLogs(
      [
        source,
        opened,
        '362677.000  4282  4282 I SUITE_MARK: play_start',
        '362679.000  2849  2849 I FinderOpening: step link, opened',
      ].join('\n'),
    )
    expect(beforeMark.playToPictureMs).toBe(1206)
    expect(beforeMark.triggerMonotonicMs).toBe(362675303)
  })

  it('times a source switch from the switch_start mark, never from the cumulative file_change duration (#5895)', () => {
    const mark = '362753.104  5012  5012 I SUITE_MARK: switch_start'
    const changed =
      '362757.373  3852  3852 I FinderOpening: step file_change, picked, route link, duration 14209'
    expect(parsePlaybackLogs([mark, changed].join('\n')).switchTimesMs).toEqual(
      [4269],
    )

    // A change before the mark is not this switch, nor is one after it was timed.
    const automatic =
      '362750.000  3852  3852 I FinderOpening: step file_change, better_picture, route link, duration 7000'
    const later =
      '362760.000  3852  3852 I FinderOpening: step file_change, better_picture, route link, duration 2600'
    expect(
      parsePlaybackLogs([automatic, mark, changed, later].join('\n'))
        .switchTimesMs,
    ).toEqual([4269])
    expect(
      parsePlaybackLogs([automatic, mark].join('\n')).switchTimesMs,
    ).toEqual([])
  })

  it('parses dumpsys media.metrics for first-render-time-us, frames, and freezes while ignoring stale records', () => {
    const dumpsys = [
      // Stale earlier run (before triggerMonotonicMs 12345678 ms)
      '{media.codec, 1735650000000000000, (10192, 4321, cloud.temestudo.finder.lab), [android.media.mediacodec.mode:video] [android.media.mediacodec.first-render-time-us:12300000000] [android.media.mediacodec.frames-released:90] [android.media.mediacodec.frames-dropped:5] [android.media.mediacodec.freeze-count:2] [android.media.mediacodec.freeze-max-duration-ms:500]}',
      // Other package (should be ignored when pkg matches)
      '{media.codec, 1735650000100000000, (10050, 999, com.other.app), [android.media.mediacodec.mode:video] [android.media.mediacodec.first-render-time-us:12349000000] [android.media.mediacodec.frames-released:10] [android.media.mediacodec.frames-dropped:9] [android.media.mediacodec.freeze-count:3] [android.media.mediacodec.freeze-max-duration-ms:900]}',
      // Audio codec for target package (should be ignored)
      '{media.codec, 1735650000200000000, (10192, 4321, cloud.temestudo.finder.lab), [android.media.mediacodec.mode:audio] [android.media.mediacodec.mime:audio/mp4a-latm]}',
      // Current video codec record for target package
      '{media.codec, 1735650000300000000, (10192, 4321, cloud.temestudo.finder.lab), [android.media.mediacodec.mode:video] [android.media.mediacodec.first-render-time-us:12346890000] [android.media.mediacodec.frames-released:148] [android.media.mediacodec.frames-dropped:2] [android.media.mediacodec.freeze-count:1] [android.media.mediacodec.freeze-max-duration-ms:320]}',
    ].join('\n')

    const parsed = parseMediaMetrics(dumpsys, {
      pkg: 'cloud.temestudo.finder.lab',
      triggerMonotonicMs: 12345678,
    })
    expect(parsed).toEqual({
      playToPictureMs: 1212,
      renderedFrames: 148,
      droppedFrames: 2,
      freezeCount: 1,
      freezeDurationMs: 320,
    })

    const eqFormat =
      'media.codec: [android.media.mediacodec.first-render-time-us=12346500000][android.media.mediacodec.video-render-frame-count=120][android.media.mediacodec.video-drop-frame-count=0][android.media.mediacodec.video-freeze-count=0][android.media.mediacodec.video-freeze-max-duration-ms=0]'
    expect(
      parseMediaMetrics(eqFormat, {
        pkg: 'cloud.temestudo.finder.lab',
        triggerMonotonicMs: 12345678,
      }),
    ).toEqual({
      playToPictureMs: 822,
      renderedFrames: 120,
      droppedFrames: 0,
      freezeCount: 0,
      freezeDurationMs: 0,
    })
  })
})
