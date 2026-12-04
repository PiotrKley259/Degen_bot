'use client'

// Renders the hall as a two-ink print on paper: the scene is drawn into an offscreen target, then
// one full-screen pass turns it into flat paper tones, hatching in the shadows, black ink outlines
// (from depth and colour edges) and an amber copy of the outlines printed a little off register.
// Green and red survive only as spot inks for the market screens.
import { useFBO } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import { Mesh, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, Vector2 } from 'three'

const vertexShader = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`

const fragmentShader = /* glsl */ `
#include <packing>
uniform sampler2D tColor;
uniform sampler2D tDepth;
uniform vec2 texel;
uniform float dpr;
uniform float near;
uniform float far;
varying vec2 vUv;

const vec3 CREAM = vec3(1.0, 0.992, 0.965);
const vec3 PAPER = vec3(0.937, 0.894, 0.804);
const vec3 PAPER_DEEP = vec3(0.890, 0.824, 0.694);
const vec3 INK = vec3(0.051, 0.051, 0.051);
const vec3 AMBER = vec3(0.957, 0.631, 0.314);
const vec3 AMBER_DEEP = vec3(0.86, 0.5, 0.22);
const vec3 GREEN = vec3(0.5, 0.82, 0.55);
const vec3 RED = vec3(1.0, 0.44, 0.37);

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float hatchLine(float v, float period, float w) {
  return 1.0 - smoothstep(w, w + dpr, mod(v, period));
}
float viewZ(vec2 uv) {
  return -perspectiveDepthToViewZ(texture2D(tDepth, uv).x, near, far);
}
vec3 toSrgb(vec3 lin) { return pow(max(lin, 0.0), vec3(1.0 / 2.2)); }
float hueOf(vec3 c, float mx, float mn) {
  float d = max(mx - mn, 1e-4);
  float h = mx == c.r ? mod((c.g - c.b) / d, 6.0) : mx == c.g ? (c.b - c.r) / d + 2.0 : (c.r - c.g) / d + 4.0;
  return h * 60.0;
}
// 0 paper family, 1 ink, 2 amber, 3 green, 4 red
float groupOf(vec3 s, out float L) {
  float mx = max(s.r, max(s.g, s.b)), mn = min(s.r, min(s.g, s.b));
  float sat = (mx - mn) / (mx + 1e-4);
  L = dot(s, vec3(0.299, 0.587, 0.114));
  if (sat > 0.42 && mx > 0.3) {
    float h = hueOf(s, mx, mn);
    if (h > 75.0 && h < 175.0) return 3.0;
    if (h > 300.0 || h < 14.0) return 4.0;
    return 2.0;
  }
  return L > 0.17 ? 0.0 : 1.0;
}
float depthEdge(vec2 uv, vec2 o) {
  float c = 1.0 / viewZ(uv);
  float l = 1.0 / viewZ(uv - vec2(o.x, 0.0));
  float r = 1.0 / viewZ(uv + vec2(o.x, 0.0));
  float d = 1.0 / viewZ(uv - vec2(0.0, o.y));
  float u = 1.0 / viewZ(uv + vec2(0.0, o.y));
  return smoothstep(0.05, 0.14, abs(l + r + u + d - 4.0 * c) / c);
}
float sameGroup(float a, float b) {
  // ink touching anything is already a line; only colour against paper gets an outline
  return (a == b || a == 1.0 || b == 1.0) ? 0.0 : 1.0;
}

void main() {
  vec2 frag = gl_FragCoord.xy;
  vec3 s = toSrgb(texture2D(tColor, vUv).rgb);
  float L;
  float g = groupOf(s, L);
  float h1 = hatchLine(frag.x + frag.y, 6.0 * dpr, 0.9 * dpr);
  float h2 = hatchLine(frag.x - frag.y + 4096.0, 6.0 * dpr, 0.9 * dpr);
  vec3 col;
  if (g == 3.0) col = GREEN;
  else if (g == 4.0) col = RED;
  else if (g == 2.0) col = L < 0.4 ? mix(AMBER_DEEP, INK, h1 * 0.8) : AMBER;
  else if (g == 1.0) col = INK;
  else if (L > 0.94) col = CREAM;
  else if (L > 0.7) col = PAPER;
  else if (L > 0.52) col = PAPER_DEEP;
  else if (L > 0.34) col = mix(PAPER_DEEP, INK, h1);
  else col = mix(PAPER_DEEP, INK, max(h1, h2));
  // paper grain
  if (g == 0.0) col *= 0.975 + 0.035 * hash(floor(frag / (1.6 * dpr)));

  float z = viewZ(vUv);
  float fade = 1.0 - smoothstep(22.0, 44.0, z);
  // a slight wobble, so lines look drawn rather than computed
  vec2 w = (vec2(vnoise(frag / (26.0 * dpr)), vnoise(frag / (26.0 * dpr) + 17.0)) - 0.5) * 2.2 * dpr * texel;
  vec2 o = texel * 1.35 * dpr;
  float e = depthEdge(vUv + w, o);
  float Ln;
  float ce = 0.0;
  ce = max(ce, sameGroup(g, groupOf(toSrgb(texture2D(tColor, vUv + w + vec2(o.x, 0.0)).rgb), Ln)));
  ce = max(ce, sameGroup(g, groupOf(toSrgb(texture2D(tColor, vUv + w - vec2(o.x, 0.0)).rgb), Ln)));
  ce = max(ce, sameGroup(g, groupOf(toSrgb(texture2D(tColor, vUv + w + vec2(0.0, o.y)).rgb), Ln)));
  ce = max(ce, sameGroup(g, groupOf(toSrgb(texture2D(tColor, vUv + w - vec2(0.0, o.y)).rgb), Ln)));
  e = max(e, ce) * fade;
  // the amber plate, printed down and to the right of the black one
  float a = depthEdge(vUv + w + vec2(2.6, -2.6) * dpr * texel, o) * fade;
  if (g != 2.0) col = mix(col, AMBER, a * 0.95);
  col = mix(col, INK, e);
  gl_FragColor = vec4(col, 1.0);
}
`

/** Takes over rendering of the canvas it is mounted in. */
export function InkPrint() {
  const { gl, scene, camera } = useThree()
  const fbo = useFBO({ depthBuffer: true })
  const post = useMemo(() => {
    const material = new ShaderMaterial({
      vertexShader,
      fragmentShader,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tColor: { value: null },
        tDepth: { value: null },
        texel: { value: new Vector2() },
        dpr: { value: 1 },
        near: { value: 0.1 },
        far: { value: 100 },
      },
    })
    const quad = new Mesh(new PlaneGeometry(2, 2), material)
    quad.frustumCulled = false
    const s = new Scene()
    s.add(quad)
    return { scene: s, camera: new OrthographicCamera(-1, 1, 1, -1, 0, 1), material, quad }
  }, [])
  useEffect(
    () => () => {
      post.material.dispose()
      post.quad.geometry.dispose()
    },
    [post],
  )
  useFrame(() => {
    const u = post.material.uniforms
    const cam = camera as { near: number; far: number }
    gl.setRenderTarget(fbo)
    gl.clear()
    gl.render(scene, camera)
    gl.setRenderTarget(null)
    u.tColor!.value = fbo.texture
    u.tDepth!.value = fbo.depthTexture
    u.texel!.value.set(1 / fbo.width, 1 / fbo.height)
    u.dpr!.value = gl.getPixelRatio()
    u.near!.value = cam.near
    u.far!.value = cam.far
    gl.render(post.scene, post.camera)
  }, 1)
  return null
}
