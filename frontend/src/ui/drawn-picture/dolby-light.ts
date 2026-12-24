// The light of a frame in Dolby Vision profile 5 (#3161): its samples reshaped
// by the curves of its own metadata, as ETSI GS CCM 001 says (5.4.2.2 and
// 5.4.2.3), then the signal of the three cones of the eye, their light, and
// BT.2020. The curves are smooth and change with the scene, so the processor
// works them out once at some levels, and the graphics card finds each pixel
// between those: without a graphics card, the curves of every pixel took half
// of the frames.

import type { Curve, DolbyMetadata, Piece } from './dolby-metadata'

/** The levels of each sample in the table. Between them the colors are off by
 * 0.03 of a level of 255 on average, where the rounding of the file to 10 bits
 * makes 0.35. */
const LEVELS = 33
/** The first texture unit the picture leaves. */
const UNIT = 2
/** The most a reshaped sample is. */
const MOST = 65535 / 65536

/** The light of the cones to BT.2020, by rows: the cones of Hunt, Pointer and
 * Estevez, scaled so that a D65 white is 1 in each, over the primaries of
 * BT.2020. */
const CONES_TO_WIDE = [
  3.064419, -2.165965, 0.101546, -0.656139, 1.785577, -0.129438, 0.017361,
  -0.047245, 1.029884,
]

/** `light(y, c)` of the painter's shader, out of samples of 10 bits from 0 to
 * 1023/1024 as the specification counts them. It needs `perceptual`. */
export const DOLBY_LIGHT = `
uniform highp sampler3D reshaping;
uniform vec3 offset;
uniform mat3 toCones, toWide;

vec3 light(float y, vec2 c) {
  vec3 s = vec3(y, c);
  s += texture(reshaping, (s * ${LEVELS - 1}. + .5) / ${LEVELS}.).rgb;
  return toWide * perceptual(toCones * (s - offset));
}`

const limited = (value: number, low: number, high: number) =>
  Math.min(high, Math.max(low, value))

/** One sample at a level of the table. */
type Level = {
  level: number
  /** Held between the first pivot of its curve and the last. */
  sample: number
  /** What its curve makes of it, by the products of the three samples. */
  shaped: (products: Float64Array) => number
}

const polynomial = (weights: number[], sample: number) =>
  weights.reduceRight((sum, weight) => sum * sample + weight, 0)

/** The sum of an MMR over the products, `weights` by order. */
function mixed(
  constant: number,
  weights: Float64Array,
  products: Float64Array,
) {
  let sum = constant
  for (let at = 0; at < 7; at++) {
    const product = products[at]!
    // The three orders by Horner's rule.
    sum +=
      product *
      (weights[at]! +
        product * (weights[at + 7]! + product * weights[at + 14]!))
  }
  return sum
}

function shapeOf(piece: Piece, sample: number): Level['shaped'] {
  if ('polynomial' in piece) {
    // Of its own sample alone: once for the whole table.
    const value = limited(polynomial(piece.polynomial, sample), 0, MOST)
    return () => value
  }
  const { constant } = piece
  const weights = new Float64Array(3 * 7)
  weights.set(piece.orders.flat())
  return (products) => limited(mixed(constant, weights, products), 0, MOST)
}

function levels({ pivots, pieces }: Curve): Level[] {
  const [low, high] = [pivots[0]! / 1024, pivots.at(-1)! / 1024]
  return Array.from({ length: LEVELS }, (_, index) => {
    const level = index / (LEVELS - 1)
    const sample = limited(level, low, high)
    const at = pivots.findLastIndex((pivot) => pivot / 1024 <= sample)
    const piece = pieces[Math.min(at, pieces.length - 1)]!
    return { level, sample, shaped: shapeOf(piece, sample) }
  })
}

/** What the curves add to the samples at each level of the three, luma the
 * nearest together. The difference is small, which half floats keep well. */
function table(curves: Curve[]) {
  const [luma, blue, red] = curves.map(levels)
  const found = new Float32Array(LEVELS ** 3 * 3)
  const products = new Float64Array(7)
  let at = 0
  for (const v of red!)
    for (const u of blue!)
      for (const y of luma!) {
        products[0] = y.sample
        products[1] = u.sample
        products[2] = v.sample
        products[3] = y.sample * u.sample
        products[4] = y.sample * v.sample
        products[5] = u.sample * v.sample
        products[6] = products[3] * v.sample
        found[at++] = y.shaped(products) - y.level
        found[at++] = u.shaped(products) - u.level
        found[at++] = v.shaped(products) - v.level
      }
  return found
}

/** `a` times `b`, both by rows. */
const product = (a: readonly number[], b: readonly number[]) =>
  a.map((_, at) => {
    const row = at - (at % 3)
    return [0, 1, 2].reduce(
      (sum, i) => sum + a[row + i]! * b[i * 3 + (at % 3)]!,
      0,
    )
  })

/** Hands the shader of `program` what it takes of each frame. */
export class DolbyLight {
  /** The metadata the shader has now. */
  private current?: string

  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly program: WebGLProgram,
  ) {
    gl.activeTexture(gl.TEXTURE0 + UNIT)
    gl.bindTexture(gl.TEXTURE_3D, gl.createTexture())
    for (const name of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
      gl.texParameteri(gl.TEXTURE_3D, name, gl.LINEAR)
    for (const name of [
      gl.TEXTURE_WRAP_S,
      gl.TEXTURE_WRAP_T,
      gl.TEXTURE_WRAP_R,
    ])
      gl.texParameteri(gl.TEXTURE_3D, name, gl.CLAMP_TO_EDGE)
    gl.texStorage3D(gl.TEXTURE_3D, 1, gl.RGB16F, LEVELS, LEVELS, LEVELS)
    gl.uniform1i(this.at('reshaping'), UNIT)
  }

  private at(name: string) {
    return this.gl.getUniformLocation(this.program, name)
  }

  /** The next frame is drawn with `metadata`. */
  use(metadata: DolbyMetadata) {
    const next = JSON.stringify(metadata)
    if (next === this.current) return
    this.current = next
    const { gl } = this
    const { curves, toCones, offset, unmix } = metadata
    gl.activeTexture(gl.TEXTURE0 + UNIT)
    gl.texSubImage3D(
      gl.TEXTURE_3D,
      0,
      0,
      0,
      0,
      LEVELS,
      LEVELS,
      LEVELS,
      gl.RGB,
      gl.FLOAT,
      table(curves),
    )
    gl.uniform3fv(this.at('offset'), offset)
    // Both are by rows, and the shader has columns.
    gl.uniformMatrix3fv(this.at('toCones'), true, toCones)
    const toWide = product(CONES_TO_WIDE, unmix)
    gl.uniformMatrix3fv(this.at('toWide'), true, toWide)
  }
}
