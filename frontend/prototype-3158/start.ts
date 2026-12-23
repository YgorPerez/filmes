// PROTOTYPE (#3158). Gate 2: the start of today and of the prototype, in turn,
// each in a fresh Chrome. node start.ts <clip> <runs> <soft|gpu>
import { chrome, idle, load, median, serve, SOFTWARE } from './chrome.ts'

const [clip = '/e2e/hdr-tracks.mkv', runs = '6', mode = 'soft'] = process.argv.slice(2)
const site = await serve()
type Row = { variant: string; idle: number; load: number; first: number; moving: number; longTask: number; frameGap: number; beatGap: number; timeAfter3s: number }
const rows: Row[] = []
let said = false
for (let i = 0; i < Number(runs) * 2; i++) {
  // today drawn drawn today …, so neither is always the second.
  const variant = i % 4 === 0 || i % 4 === 3 ? 'today' : 'drawn'
  const browser = await chrome(mode === 'soft' ? SOFTWARE : [])
  try {
    const page = await browser.open(site.url)
    // Chrome's own start is over.
    const rest = await idle(1500)
    if (!said) {
      said = true
      const { gpu } = await browser.send('SystemInfo.getInfo')
      console.log(clip, mode, '| threads', await page.run('navigator.hardwareConcurrency'), '|', await page.run('lab.renderer()'))
      console.log('gpu process:', gpu.auxAttributes?.glRenderer ?? '-', '| compositing', gpu.featureStatus?.gpu_compositing, '| webgl', gpu.featureStatus?.webgl, '| decode', gpu.featureStatus?.video_decode, gpu.videoDecoding?.length, '| encode', gpu.featureStatus?.video_encode, gpu.videoEncoding?.length)
    }
    const read = load()
    const got = await page.run<any>(`lab.start('${variant}', '${clip}')`)
    const row: Row = { variant, idle: rest, load: read(), ...got }
    rows.push(row)
    console.log(JSON.stringify(row))
  } finally {
    await browser.close()
  }
}
site.close()
for (const variant of ['today', 'drawn']) {
  const mine = rows.filter((r) => r.variant === variant)
  const list = (key: keyof Row) => mine.map((r) => Number(r[key]))
  console.log(variant, 'first', list('first').join(' '), '=> median', median(list('first')), '| moving median', median(list('moving')), '| longest task', Math.max(...list('longTask')), 'median', median(list('longTask')), '| longest frame gap', Math.max(...list('frameGap')), 'median', median(list('frameGap')), '| beat gap', Math.max(...list('beatGap')), '| idle load', list('idle').join(' '), '| load', list('load').join(' '))
}
