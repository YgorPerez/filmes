// An HDR10 picture in the colours of an ordinary screen (#3138): H.264 as the
// page writes it carries no HDR, and the browser's own conversion comes out
// far too dark. The graphics card does the work: PQ to light, with a white
// page (203 cd/m², ITU-R BT.2408) as the screen's white and brighter light
// rolled off above three quarters of it, then BT.2020 to BT.709.

const VERTEX = `#version 300 es
out vec2 at;
void main() {
  vec2 corner = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  at = vec2(corner.x, 1. - corner.y);
  gl_Position = vec4(corner * 2. - 1., 0, 1);
}`

const FRAGMENT = `#version 300 es
precision highp float;
precision highp usampler2D;
uniform usampler2D luma, blue, red;
in vec2 at;
out vec4 color;

float level(usampler2D plane, vec2 at) {
  ivec2 last = textureSize(plane, 0) - 1;
  vec2 place = at * vec2(last + 1) - .5;
  ivec2 from = ivec2(floor(place));
  vec2 part = fract(place);
  #define TEXEL(x, y) float(texelFetch(plane, clamp(from + ivec2(x, y), ivec2(0), last), 0).r)
  return mix(
    mix(TEXEL(0, 0), TEXEL(1, 0), part.x),
    mix(TEXEL(0, 1), TEXEL(1, 1), part.x), part.y);
}

vec3 light(vec3 signal) {
  vec3 p = pow(clamp(signal, 0., 1.), vec3(1. / 78.84375));
  return pow(max(p - .8359375, 0.) / (18.8515625 - 18.6875 * p),
    vec3(1. / .1593017578125)) * (10000. / 203.);
}

void main() {
  float y = (level(luma, at) - 64.) / 876.;
  float b = (level(blue, at) - 512.) / 896.;
  float r = (level(red, at) - 512.) / 896.;
  vec3 wide = light(vec3(y + 1.4746 * r, y - .16455 * b - .57135 * r, y + 1.8814 * b));
  float peak = max(wide.r, max(wide.g, wide.b));
  if (peak > .75) wide *= (.75 + .25 * (1. - exp((.75 - peak) / .25))) / peak;
  vec3 narrow = mat3(
    1.6605, -.1246, -.0182,
    -.5876, 1.1329, -.1006,
    -.0728, -.0083, 1.1187) * wide;
  color = vec4(pow(clamp(narrow, 0., 1.), vec3(1. / 2.4)), 1);
}`

/** The browser gave no WebGL, or took it back. */
class NoGraphics extends Error {}

function program(gl: WebGL2RenderingContext) {
  const made = gl.createProgram()
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(type)
    if (!shader) throw new NoGraphics()
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(made, shader)
  }
  gl.linkProgram(made)
  if (!gl.getProgramParameter(made, gl.LINK_STATUS)) throw new NoGraphics()
  return made
}

/** Turns the 10-bit pictures (`I420P10`) of one film into ordinary ones. */
export class HdrPicture {
  private readonly canvas: OffscreenCanvas
  private readonly gl: WebGL2RenderingContext

  /** Throws where the browser has no WebGL. */
  constructor(width: number, height: number) {
    this.canvas = new OffscreenCanvas(width, height)
    const gl = this.canvas.getContext('webgl2', { alpha: false })
    if (!gl) throw new NoGraphics()
    this.gl = gl
    const drawing = program(gl)
    gl.useProgram(drawing)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 2)
    for (const [unit, name] of ['luma', 'blue', 'red'].entries()) {
      gl.uniform1i(gl.getUniformLocation(drawing, name), unit)
      gl.activeTexture(gl.TEXTURE0 + unit)
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    }
  }

  /** `frame` in ordinary colours; `frame` itself is left open. */
  async ordinary(frame: VideoFrame): Promise<VideoFrame> {
    const { gl, canvas } = this
    const samples = new Uint16Array(frame.allocationSize() / 2)
    const planes = await frame.copyTo(samples)
    const { width, height } = frame.visibleRect!
    // Nothing waits from here on: the stretches converted at once share the
    // canvas.
    for (const [unit, { offset, stride }] of planes.entries()) {
      const half = unit ? 2 : 1
      gl.activeTexture(gl.TEXTURE0 + unit)
      gl.pixelStorei(gl.UNPACK_ROW_LENGTH, stride / 2)
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.R16UI,
        Math.ceil(width / half),
        Math.ceil(height / half),
        0,
        gl.RED_INTEGER,
        gl.UNSIGNED_SHORT,
        samples,
        offset / 2,
      )
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    if (gl.isContextLost()) throw new NoGraphics()
    return new VideoFrame(canvas, {
      timestamp: frame.timestamp,
      duration: frame.duration ?? undefined,
    })
  }
}
