// Paints a decoded HDR frame in the colours of an ordinary screen (#3138,
// #3159, #3161): the signal to light, with a white page (203 cd/m², ITU-R BT.2408) as
// the screen's white and brighter light rolled off above three quarters of it,
// then BT.2020 to BT.709. The canvas may be smaller than the frame: with no
// graphics card, every pixel is the processor's work.

import { DOLBY_LIGHT, DolbyLight } from './dolby-light'
import type { Frame, PictureFormat, Transfer } from './messages'

const VERTEX = `#version 300 es
out vec2 at;
void main() {
  vec2 corner = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  at = vec2(corner.x, 1. - corner.y);
  gl_Position = vec4(corner * 2. - 1., 0, 1);
}`

/** SMPTE ST 2084, with the screen's white at 1. */
const PERCEPTUAL = `vec3 perceptual(vec3 signal) {
  vec3 p = pow(clamp(signal, 0., 1.), vec3(1. / 78.84375));
  return pow(max(p - .8359375, 0.) / (18.8515625 - 18.6875 * p),
    vec3(1. / .1593017578125)) * (10000. / 203.);
}`

/** The light in BT.2020 of a signal in its luma and chroma, with the screen's
 * white at 1. */
const wide = (curve: string, fullRange: boolean) => `
vec3 light(float y, vec2 c) {
  ${signal(fullRange)}
  return ${curve}(
    vec3(y + 1.4746 * c.y, y - .16455 * c.x - .57135 * c.y, y + 1.8814 * c.x));
}`

/** `light` of the samples of each kind of picture. */
const LIGHT: Record<Transfer, (fullRange: boolean) => string> = {
  pq: (fullRange) => PERCEPTUAL + wide('perceptual', fullRange),
  // ITU-R BT.2100: the scene's light, then what a screen of 1000 cd/m² makes
  // of it.
  hlg: (fullRange) =>
    `vec3 gamma(vec3 signal) {
  vec3 s = clamp(signal, 0., 1.);
  vec3 scene = mix(s * s / 3.,
    (exp((s - .55991073) / .17883277) + .28466892) / 12., step(.5, s));
  float luminance = dot(scene, vec3(.2627, .678, .0593));
  return scene * pow(max(luminance, 1e-6), .2) * (1000. / 203.);
}` + wide('gamma', fullRange),
  'dolby-vision': () => PERCEPTUAL + DOLBY_LIGHT,
}

/** Luma from 0 to 1 and chroma from -.5 to .5 out of 10 bits. */
const signal = (fullRange: boolean) =>
  fullRange
    ? `y = y * (1024. / 1023.);
  c = (c * 1024. - 512.) / 1023.;`
    : `y = (y * 1024. - 64.) / 876.;
  c = (c * 1024. - 512.) / 896.;`

const fragment = ({ transfer, fullRange }: PictureFormat) => `#version 300 es
precision highp float;
uniform highp sampler2D luma, chroma;
in vec2 at;
out vec4 color;

${LIGHT[transfer](fullRange)}

void main() {
  vec3 wide = light(texture(luma, at).r, texture(chroma, at).rg);
  float peak = max(wide.r, max(wide.g, wide.b));
  if (peak > .75) wide *= (.75 + .25 * (1. - exp((.75 - peak) / .25))) / peak;
  vec3 narrow = mat3(
    1.6605, -.1246, -.0182,
    -.5876, 1.1329, -.1006,
    -.0728, -.0083, 1.1187) * wide;
  color = vec4(pow(clamp(narrow, 0., 1.), vec3(1. / 2.4)), 1);
}`

/** The names of the drivers that do a graphics card's work by software. */
const SOFTWARE = /swiftshader|llvmpipe|softpipe|software|basic render/i

function program(gl: WebGL2RenderingContext, format: PictureFormat) {
  const made = gl.createProgram()
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, fragment(format)],
  ] as const) {
    const shader = gl.createShader(type)
    if (!shader) return undefined
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(made, shader)
  }
  gl.linkProgram(made)
  return gl.getProgramParameter(made, gl.LINK_STATUS) ? made : undefined
}

function rendererOf(gl: WebGL2RenderingContext) {
  const info = gl.getExtension('WEBGL_debug_renderer_info')
  return String(
    gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER),
  )
}

export class Painter {
  /** No graphics card: the processor paints. */
  readonly software: boolean
  private size?: string

  /** The painter of `canvas`; undefined where the browser has no WebGL. */
  static on(canvas: OffscreenCanvas, format: PictureFormat) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false })
    const made = gl && program(gl, format)
    if (!gl || !made) return undefined
    gl.useProgram(made)
    for (const [unit, name] of ['luma', 'chroma'].entries())
      gl.uniform1i(gl.getUniformLocation(made, name), unit)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 2)
    const own = format.transfer === 'dolby-vision'
    return new Painter(canvas, gl, own ? new DolbyLight(gl, made) : undefined)
  }

  private constructor(
    private readonly canvas: OffscreenCanvas,
    private readonly gl: WebGL2RenderingContext,
    private readonly dolby?: DolbyLight,
  ) {
    this.software = SOFTWARE.test(rendererOf(gl))
  }

  /** The canvas takes `width` by `height`, with the last frame on it. */
  resize(width: number, height: number) {
    const { canvas } = this
    if (canvas.width === width && canvas.height === height) return
    canvas.width = width
    canvas.height = height
    if (this.size) this.draw()
  }

  paint(frame: Frame) {
    const { gl } = this
    const { width, height, chromaWidth, chromaHeight } = frame
    const size = [width, height, chromaWidth, chromaHeight].join()
    if (size !== this.size) {
      this.size = size
      this.makeTexture(gl.TEXTURE0, gl.R16F, width, height)
      this.makeTexture(gl.TEXTURE1, gl.RG16F, chromaWidth, chromaHeight)
    }
    this.fill(gl.TEXTURE0, gl.RED, width, height, frame.luma)
    this.fill(gl.TEXTURE1, gl.RG, chromaWidth, chromaHeight, frame.chroma)
    if (frame.dolby) this.dolby?.use(frame.dolby)
    this.draw()
  }

  private makeTexture(
    unit: number,
    format: number,
    width: number,
    height: number,
  ) {
    const { gl } = this
    gl.activeTexture(unit)
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
    for (const name of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
      gl.texParameteri(gl.TEXTURE_2D, name, gl.LINEAR)
    for (const name of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
      gl.texParameteri(gl.TEXTURE_2D, name, gl.CLAMP_TO_EDGE)
    gl.texStorage2D(gl.TEXTURE_2D, 1, format, width, height)
  }

  private fill(
    unit: number,
    format: number,
    width: number,
    height: number,
    levels: Uint16Array<ArrayBuffer>,
  ) {
    const { gl } = this
    gl.activeTexture(unit)
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      0,
      0,
      width,
      height,
      format,
      gl.HALF_FLOAT,
      levels,
    )
  }

  private draw() {
    const { gl, canvas } = this
    gl.viewport(0, 0, canvas.width, canvas.height)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }
}
