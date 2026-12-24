/** The HEVC decoder's WebAssembly build, which its package does not type. */
declare module '#hevc/hevc-decode.js' {
  const create: (options?: object) => Promise<unknown>
  export default create
}
