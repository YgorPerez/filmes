import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export const channels = ['FL', 'FR', 'FC', 'LFE', 'BL', 'BR'] as const
export const rates = [48000, 44100] as const
export const frequencies = [400, 500, 600, 100, 700, 800]
export const cueStarts = [200, 1200]

// WAVE_FORMAT_EXTENSIBLE, 16-bit PCM, speaker mask 0x3f (5.1 back).
function wave(rate: number, impaired: boolean) {
  const stride = channels.length * 2
  const size = rate * stride
  const wav = Buffer.alloc(68 + size)
  wav.write('RIFF')
  wav.writeUInt32LE(size + 60, 4)
  wav.write('WAVEfmt ', 8)
  wav.writeUInt32LE(40, 16)
  wav.writeUInt16LE(0xfffe, 20)
  wav.writeUInt16LE(channels.length, 22)
  wav.writeUInt32LE(rate, 24)
  wav.writeUInt32LE(rate * stride, 28)
  wav.writeUInt16LE(stride, 32)
  wav.writeUInt16LE(16, 34)
  wav.writeUInt16LE(22, 36)
  wav.writeUInt16LE(16, 38)
  wav.writeUInt32LE(0x3f, 40)
  wav.write('0100000000001000800000aa00389b71', 44, 'hex')
  wav.write('data', 60)
  wav.writeUInt32LE(size, 64)
  const block = rate / 100
  for (const [index, hz] of frequencies.entries()) {
    const start = (index * 16 + 4 + (impaired ? Math.min(index, 4) : 0)) * block
    for (let i = 0; i < 7 * block; i++) {
      if (
        impaired &&
        channels[index] === 'FC' &&
        i >= 2 * block &&
        i < 5 * block
      )
        continue
      const value = Math.round(12000 * Math.sin((2 * Math.PI * hz * i) / rate))
      wav.writeInt16LE(value, 68 + (start + i) * stride + index * 2)
    }
  }
  return wav
}

function timestamp(ms: number) {
  return '00:00:0' + (ms / 1000).toFixed(3)
}

function subtitles(delayMs: number) {
  const cues = cueStarts.map((start, i) =>
    [
      i + 1,
      timestamp(start + delayMs) + ' --> ' + timestamp(start + delayMs + 500),
      'Trecho ' + (i + 1),
    ].join('\n'),
  )
  return Buffer.from('WEBVTT\n\n' + cues.join('\n\n') + '\n')
}

export function writeAudioLibrary(root: string) {
  mkdirSync(join(root, 'audio'), { recursive: true })
  function save(id: string, extension: string, data: Buffer) {
    const path = 'audio/' + id + '.' + extension
    writeFileSync(join(root, path), data)
    return {
      id,
      path,
      sha256: createHash('sha256').update(data).digest('hex'),
      bytes: data.length,
      license: 'CC0-1.0',
      source: 'synthetic:lab-audio-v1',
    }
  }
  // Both sequences start with the same second of clean 48 kHz PCM.
  return [
    save('audio-48000', 'wav', wave(rates[0], false)),
    save('audio-44100', 'wav', wave(rates[1], false)),
    save('audio-44100-impaired', 'wav', wave(rates[1], true)),
    save('audio-pt-BR', 'vtt', subtitles(0)),
    save('audio-pt-BR-late', 'vtt', subtitles(150)),
  ]
}
