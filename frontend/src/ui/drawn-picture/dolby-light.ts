// The light of a frame in Dolby Vision profile 5 (#3161), on the graphics
// card: its samples reshaped by the curves of its own metadata, as ETSI GS CCM
// 001 says (5.4.2.2 and 5.4.2.3), then the signal of the three cones of the
// eye, their light, and BT.2020.

import type { Curve, DolbyMetadata, Piece } from './dolby-metadata'

const PIECES = 8
/** For each order of an MMR, one vector for the samples and one for their
 * products. The constant is the fourth of the first one. */
const VECTORS = 6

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
uniform int pieces;
uniform vec3 low, high, starts[${PIECES}], offset, lumaCurve[${PIECES}];
uniform vec4 chromaCurve[${2 * PIECES * VECTORS}];
uniform mat3 toCones, toWide;

float chromaAt(int at, vec4 one, vec4 ones, vec4 two, vec4 twos) {
  return dot(chromaCurve[at], one) + dot(chromaCurve[at + 1], ones)
    + dot(chromaCurve[at + 2], two) + dot(chromaCurve[at + 3], twos)
    + dot(chromaCurve[at + 4], two * one) + dot(chromaCurve[at + 5], twos * ones);
}

vec3 light(float y, vec2 c) {
  vec3 s = clamp(vec3(y, c), low, high);
  ivec3 at = ivec3(0);
  for (int i = 1; i < pieces; i++) at += ivec3(step(starts[i], s));
  vec4 one = vec4(s, 1.);
  vec4 ones = vec4(s.xxy * s.yzz, s.x * s.y * s.z);
  vec4 two = one * one, twos = ones * ones;
  vec3 shaped = vec3(
    dot(lumaCurve[at.x], vec3(1., s.x, two.x)),
    chromaAt(at.y * ${VECTORS}, one, ones, two, twos),
    chromaAt((at.z + ${PIECES}) * ${VECTORS}, one, ones, two, twos));
  return toWide *
    perceptual(toCones * (clamp(shaped, 0., 65535. / 65536.) - offset));
}`

/** What the shader takes of a frame. Where a curve has no more pieces, one
 * starts at a level no sample has. */
export type DolbyUniforms = {
  pieces: number
  low: number[]
  high: number[]
  starts: Float32Array
  offset: number[]
  lumaCurve: Float32Array
  chromaCurve: Float32Array
  toCones: number[]
  toWide: number[]
}

/** A piece of chroma, `component` 1 or 2, as `chromaAt` reads it: a polynomial
 * is the sum of an MMR that takes only the sample itself. */
function chromaVectors(piece: Piece, component: number) {
  const vectors = new Float32Array(VECTORS * 4)
  if ('polynomial' in piece) {
    const [constant, ...powers] = piece.polynomial
    vectors[3] = constant!
    for (const [order, weight] of powers.entries())
      vectors[order * 8 + component] = weight
    return vectors
  }
  for (const [order, [y, u, v, ...products]] of piece.orders.entries())
    vectors.set([y!, u!, v!, 0, ...products], order * 8)
  vectors[3] = piece.constant
  return vectors
}

function starts(curves: Curve[]) {
  const found = new Float32Array(PIECES * 3).fill(2)
  for (const [component, { pivots }] of curves.entries())
    for (const [piece, level] of pivots.slice(0, -1).entries())
      found[piece * 3 + component] = level / 1024
  return found
}

const product = (a: readonly number[], b: readonly number[]) =>
  a.map((_, at) => {
    const row = at - (at % 3)
    return [0, 1, 2].reduce(
      (sum, i) => sum + a[row + i]! * b[i * 3 + (at % 3)]!,
      0,
    )
  })

export function dolbyUniforms(metadata: DolbyMetadata): DolbyUniforms {
  const { curves, toCones, offset, unmix } = metadata
  const lumaCurve = new Float32Array(PIECES * 3)
  const chromaCurve = new Float32Array(2 * PIECES * VECTORS * 4)
  for (const [component, { pieces }] of curves.entries())
    for (const [at, piece] of pieces.entries())
      if (component)
        chromaCurve.set(
          chromaVectors(piece, component),
          ((component - 1) * PIECES + at) * VECTORS * 4,
        )
      else if ('polynomial' in piece) lumaCurve.set(piece.polynomial, at * 3)
  return {
    pieces: Math.max(...curves.map(({ pieces }) => pieces.length)),
    low: curves.map(({ pivots }) => pivots[0]! / 1024),
    high: curves.map(({ pivots }) => pivots.at(-1)! / 1024),
    starts: starts(curves),
    offset,
    lumaCurve,
    chromaCurve,
    toCones,
    toWide: product(CONES_TO_WIDE, unmix),
  }
}

/** Hands the shader what it takes of the frame it draws next. */
export function setDolby(
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  uniforms: DolbyUniforms,
) {
  const at = (name: keyof DolbyUniforms) => gl.getUniformLocation(program, name)
  gl.uniform1i(at('pieces'), uniforms.pieces)
  for (const name of ['low', 'high', 'starts', 'offset', 'lumaCurve'] as const)
    gl.uniform3fv(at(name), uniforms[name])
  gl.uniform4fv(at('chromaCurve'), uniforms.chromaCurve)
  // Both are kept by rows, and the shader has columns.
  for (const name of ['toCones', 'toWide'] as const)
    gl.uniformMatrix3fv(at(name), true, uniforms[name])
}
