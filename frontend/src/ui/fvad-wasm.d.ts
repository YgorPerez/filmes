// @echogarden/fvad-wasm ships no types: the Emscripten module of libfvad,
// WebRTC's voice activity detector (speech-reading.ts, #2641).
declare module '@echogarden/fvad-wasm' {
  export type VadModule = {
    HEAP16: Int16Array
    _malloc(bytes: number): number
    _free(pointer: number): void
    _fvad_new(): number
    _fvad_free(handle: number): void
    _fvad_set_mode(handle: number, mode: number): number
    _fvad_set_sample_rate(handle: number, rate: number): number
    /** 1 when the frame at `frame` (16-bit samples) has speech, 0 when it
     * has none, -1 on a wrong length. */
    _fvad_process(handle: number, frame: number, length: number): number
  }
  export default function createVad(options?: {
    locateFile?: (path: string) => string
  }): Promise<VadModule>
}
