// PROTOTYPE (#3158): the shaders of src/ui/hdr-picture.ts, unchanged.
export const VERTEX = `#version 300 es
out vec2 at;
void main() {
  vec2 corner = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  at = vec2(corner.x, 1. - corner.y);
  gl_Position = vec4(corner * 2. - 1., 0, 1);
}`
export const FRAGMENT = `#version 300 es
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
