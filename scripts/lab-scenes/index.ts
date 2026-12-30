import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const archive =
  'https://eol.jsc.nasa.gov/BeyondThePhotography/CrewEarthObservationsVideos/videos'
const terms =
  'NASA media guidelines https://www.nasa.gov/nasa-brand-center/images-and-media/'
const night = 'USnight_iss_20111018'
const aurora = 'aurora_iss_20110911'

export const originals = {
  night: {
    source: `${archive}/${night}/${night}HD_web.mp4`,
    license: `${terms} — NASA, ISS Expedition 29, Aurora Borealis and eastern United States at Night`,
    bytes: 11416048,
    sha256: '8b5e67d6be5267a26987d424fc636e5a3e5103d5299e6551eb99664a0f94c103',
  },
  aurora: {
    source: `${archive}/${aurora}/${aurora}HD_web.mp4`,
    license: `${terms} — NASA, ISS Expedition 28, Aurora Australis south of Australia`,
    bytes: 8410824,
    sha256: '9e1b9d13bdbebb72369bc009b9f238cc8e86ee6b294ac1183b5fe5d78e809b07',
  },
  speech: {
    source:
      'https://www.nasa.gov/wp-content/uploads/2015/01/590331main_ringtone_smallStep.mp3',
    license: `${terms} — NASA, Apollo 11, Neil Armstrong, One Small Step`,
    bytes: 211497,
    sha256: '324691d7b1891959672567b0e6e7d43b659ba7af5e09e7883a473a27448380ac',
  },
}

export const cuts = [
  {
    id: 'motion',
    original: 'night',
    start: 18.75,
    bytes: 3024519,
    sha256: '2a8a914134b9a4bcb3559482e18812e9ff6a5853bb30c9ebad7d4ca3c348c7aa',
  },
  {
    id: 'dark',
    original: 'night',
    start: 6.25,
    bytes: 2637686,
    sha256: 'f403d26f1466ccfe9278e92b9d2beadd8bc84bf43e4c57efd3fe26bc0feaa114',
  },
  {
    id: 'gradient',
    original: 'aurora',
    start: 12.5,
    bytes: 2405107,
    sha256: 'a5147a72481e55c956633dfebe2c17cd49381203d7f558b5f68605fbc47850df',
  },
] as const

export const sceneManifest = [
  ...cuts.map(({ id, original, bytes, sha256 }) => ({
    ...originals[original],
    id,
    path: `scenes/${id}.mp4`,
    bytes,
    sha256,
  })),
  { ...originals.speech, id: 'speech', path: 'scenes/speech.mp3' },
]

export function verifyScene(
  data: Buffer,
  expected: { bytes: number; sha256: string },
) {
  if (data.length !== expected.bytes) throw new Error('Scene size mismatch')
  if (createHash('sha256').update(data).digest('hex') !== expected.sha256) {
    throw new Error('Scene SHA-256 mismatch')
  }
}

export function selectScenes(
  root: string,
  ids: string[],
  manifest = sceneManifest,
) {
  return ids.map((id) => {
    const entry = manifest.find((scene) => scene.id === id)
    if (!entry) throw new Error('Unknown scene')
    verifyScene(readFileSync(join(root, entry.path)), entry)
    return entry
  })
}

if (import.meta.main) {
  const [, , root, ...ids] = process.argv
  if (!root) throw new Error('Expected library directory')
  console.log(
    JSON.stringify(
      selectScenes(root, ids.length ? ids : sceneManifest.map(({ id }) => id)),
    ),
  )
}
