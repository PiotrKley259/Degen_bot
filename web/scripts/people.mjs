// Builds the two people models of the trading floor from the team's source models:
// one businessman in a suit, in five poses (standing, explaining, walking, on the phone,
// with a briefcase). The sources are about 116 000 triangles and 1.6 MB each, far too
// heavy for a web page with a crowd, so this script
//   - merges each model's 150 parts into five groups that the page colours on its own:
//     cloth (suit), skin, hair, tie, and fixed (shirt, eyes, shoes, phone, briefcase);
//   - keeps a part's shade inside its group as a vertex colour (lapels a little darker
//     than the jacket, lips redder than the skin; the fixed group keeps its real colours);
//   - stands the models in the hall's axes (y up, facing +z, feet on y = 0);
//   - simplifies the meshes: a detailed version for the bots, a light one for the crowd.
//
// Usage, from web/:
//   node scripts/people.mjs <folder with 01_executive_standing.glb ... 05_briefcase.glb>
// Writes public/models/people.glb and public/models/crowd.glb.
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { MeshoptSimplifier } from 'three/examples/jsm/libs/meshopt_simplifier.module.js'

const SOURCES = [
  ['standing', '01_executive_standing.glb'],
  ['explaining', '02_explaining.glb'],
  ['walking', '03_walking.glb'],
  ['phone', '04_phone_call.glb'],
  ['briefcase', '05_briefcase.glb'],
]
const GROUPS = ['cloth', 'skin', 'hair', 'tie', 'fixed']
/** Source material -> group, and the part's shade inside a tinted group (null: keep the real colour). */
const PART = {
  suit: ['cloth', 1],
  lapel: ['cloth', 0.84],
  seam: ['cloth', 0.66],
  pants: ['cloth', 0.93],
  skin: ['skin', 1],
  lip: ['skin', 'ratio'],
  hair: ['hair', 1],
  tie: ['tie', 1],
}
/** Too small to see on a figure in the crowd. */
const CROWD_SKIPS = /seam|button|Eyelid|Eyebrow|Nostril|Lips|concha|lace|Iris|Pupil|Chest welt|Hip pocket|Pocket square/i
/** Largest distance in metres a simplified surface may move from the original, per group. */
const LEVELS = {
  people: { cloth: 0.002, skin: 0.0011, hair: 0.002, tie: 0.0015, fixed: 0.0016 },
  crowd: { cloth: 0.006, skin: 0.0045, hair: 0.006, tie: 0.005, fixed: 0.006 },
}

function readGlb(path) {
  const buf = readFileSync(path)
  if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error(`${path} is not a GLB file`)
  const jsonLen = buf.readUInt32LE(12)
  const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'))
  const bin = buf.subarray(20 + jsonLen + 8)
  const view = (index, Type, size) => {
    const a = json.accessors[index]
    const v = json.bufferViews[a.bufferView]
    const start = bin.byteOffset + (v.byteOffset ?? 0) + (a.byteOffset ?? 0)
    return new Type(bin.buffer.slice(start, start + a.count * size * Type.BYTES_PER_ELEMENT))
  }
  return { json, view }
}

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
const mul = (a, b) => {
  const o = new Array(16).fill(0)
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]
  return o
}

/** Every part of a source model in the hall's axes: positions, triangles, material name, node name. */
function parts(path) {
  const { json, view } = readGlb(path)
  const out = []
  const walk = (i, parent) => {
    const node = json.nodes[i]
    if (node.translation || node.rotation || node.scale) throw new Error('expected plain matrices on the source nodes')
    const m = mul(parent, node.matrix ?? IDENTITY)
    if (node.mesh !== undefined) {
      for (const prim of json.meshes[node.mesh].primitives) {
        const src = view(prim.attributes.POSITION, Float32Array, 3)
        const pos = new Float32Array(src.length)
        for (let v = 0; v < src.length; v += 3) {
          const x = m[0] * src[v] + m[4] * src[v + 1] + m[8] * src[v + 2] + m[12]
          const y = m[1] * src[v] + m[5] * src[v + 1] + m[9] * src[v + 2] + m[13]
          const z = m[2] * src[v] + m[6] * src[v + 1] + m[10] * src[v + 2] + m[14]
          pos[v] = x
          pos[v + 1] = y
          pos[v + 2] = z
        }
        const acc = json.accessors[prim.indices]
        const idx = acc.componentType === 5125 ? view(prim.indices, Uint32Array, 1) : Uint32Array.from(view(prim.indices, Uint16Array, 1))
        const material = json.materials[prim.material]
        out.push({ name: node.name, material: material.name, color: material.pbrMetallicRoughness.baseColorFactor.slice(0, 3), pos, idx })
      }
    }
    for (const c of node.children ?? []) walk(c, m)
  }
  for (const r of json.scenes[json.scene ?? 0].nodes) walk(r, IDENTITY)
  return out
}

const centre = (list, axis) => {
  let lo = Infinity
  let hi = -Infinity
  for (const p of list) for (let v = axis; v < p.pos.length; v += 3) { lo = Math.min(lo, p.pos[v]); hi = Math.max(hi, p.pos[v]) }
  return (lo + hi) / 2
}

/** Six times the signed volume of a closed part: negative when its triangles face inwards. */
function signedVolume(p) {
  let s = 0
  for (let t = 0; t < p.idx.length; t += 3) {
    const a = p.idx[t] * 3, b = p.idx[t + 1] * 3, c = p.idx[t + 2] * 3
    s += p.pos[a] * (p.pos[b + 1] * p.pos[c + 2] - p.pos[b + 2] * p.pos[c + 1]) - p.pos[a + 1] * (p.pos[b] * p.pos[c + 2] - p.pos[b + 2] * p.pos[c]) + p.pos[a + 2] * (p.pos[b] * p.pos[c + 1] - p.pos[b + 1] * p.pos[c])
  }
  return s
}

const extent = (list, axis) => {
  let lo = Infinity
  let hi = -Infinity
  for (const p of list) for (let v = axis; v < p.pos.length; v += 3) { lo = Math.min(lo, p.pos[v]); hi = Math.max(hi, p.pos[v]) }
  return [lo, hi]
}

function build(list, errors, skip) {
  // stand the figure up along y, the hall's up axis, with its feet on y = 0
  const tall = [0, 1, 2].map((a) => extent(list, a)[1] - extent(list, a)[0])
  if (tall[2] > tall[1]) for (const p of list) for (let v = 0; v < p.pos.length; v += 3) [p.pos[v + 1], p.pos[v + 2]] = [p.pos[v + 2], -p.pos[v + 1]]
  const floor = extent(list, 1)[0]
  for (const p of list) for (let v = 1; v < p.pos.length; v += 3) p.pos[v] -= floor
  // face the gallery (+z): the eyes are in front of the middle of the head
  const head = list.filter((p) => /sculpted face/i.test(p.name))
  const eyes = list.filter((p) => /^Eye_/.test(p.name))
  const turned = centre(eyes, 2) < centre(head, 2)
  const skin = list.find((p) => p.material === 'skin').color
  const base = {}
  const groups = Object.fromEntries(GROUPS.map((g) => [g, { pos: [], col: [], idx: [], count: 0 }]))
  let flipped = 0
  for (const p of list) {
    if (skip?.test(p.name)) continue
    if (turned) for (let v = 0; v < p.pos.length; v += 3) { p.pos[v] = -p.pos[v]; p.pos[v + 2] = -p.pos[v + 2] }
    if (signedVolume(p) < 0) {
      for (let t = 0; t < p.idx.length; t += 3) [p.idx[t + 1], p.idx[t + 2]] = [p.idx[t + 2], p.idx[t + 1]]
      flipped++
    }
    const [group, shade] = PART[p.material] ?? ['fixed', null]
    const color = shade === null ? p.color : shade === 'ratio' ? p.color.map((c, i) => Math.min(1, c / skin[i])) : [shade, shade, shade]
    if (shade === 1) base[group] = p.color
    const g = groups[group]
    for (let v = 0; v < p.pos.length; v += 3) { g.pos.push(p.pos[v], p.pos[v + 1], p.pos[v + 2]); g.col.push(...color) }
    for (const i of p.idx) g.idx.push(i + g.count)
    g.count += p.pos.length / 3
  }
  const out = {}
  for (const name of GROUPS) {
    const g = groups[name]
    const pos = Float32Array.from(g.pos)
    const [idx] = MeshoptSimplifier.simplify(Uint32Array.from(g.idx), pos, 3, 0, errors[name], ['ErrorAbsolute'])
    // keep only the vertices still in use
    const map = new Map()
    const outPos = []
    const outCol = []
    const outIdx = new Uint32Array(idx.length)
    idx.forEach((v, i) => {
      let n = map.get(v)
      if (n === undefined) {
        n = map.size
        map.set(v, n)
        outPos.push(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2])
        outCol.push(g.col[v * 3], g.col[v * 3 + 1], g.col[v * 3 + 2])
      }
      outIdx[i] = n
    })
    out[name] = { pos: Float32Array.from(outPos), col: outCol, idx: outIdx, base: base[name] ?? null, before: g.idx.length / 3 }
  }
  return { groups: out, turned, flipped }
}

/** A GLB with one mesh per pose and group, named <pose>_<group>; a tinted group's own colour is in extras.color. */
function writeGlb(path, models) {
  const chunks = []
  let length = 0
  const json = { asset: { version: '2.0', generator: 'degenbot web/scripts/people.mjs' }, scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [], accessors: [], bufferViews: [], buffers: [{ byteLength: 0 }] }
  const push = (bytes, target) => {
    const pad = (4 - (bytes.byteLength % 4)) % 4
    json.bufferViews.push({ buffer: 0, byteOffset: length, byteLength: bytes.byteLength, target })
    chunks.push(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength), Buffer.alloc(pad))
    length += bytes.byteLength + pad
    return json.bufferViews.length - 1
  }
  for (const [pose, model] of models) {
    for (const name of GROUPS) {
      const g = model.groups[name]
      const count = g.pos.length / 3
      if (count === 0) continue
      const min = [Infinity, Infinity, Infinity]
      const max = [-Infinity, -Infinity, -Infinity]
      for (let v = 0; v < g.pos.length; v++) { min[v % 3] = Math.min(min[v % 3], g.pos[v]); max[v % 3] = Math.max(max[v % 3], g.pos[v]) }
      const col = new Uint8Array(count * 4)
      for (let v = 0; v < count; v++) { for (let c = 0; c < 3; c++) col[v * 4 + c] = Math.round(g.col[v * 3 + c] * 255); col[v * 4 + 3] = 255 }
      const small = count <= 65535
      const idx = small ? Uint16Array.from(g.idx) : g.idx
      const accessor = (a) => json.accessors.push(a) - 1
      const primitive = {
        attributes: {
          POSITION: accessor({ bufferView: push(g.pos, 34962), componentType: 5126, count, type: 'VEC3', min, max }),
          COLOR_0: accessor({ bufferView: push(col, 34962), componentType: 5121, normalized: true, count, type: 'VEC4' }),
        },
        indices: accessor({ bufferView: push(idx, 34963), componentType: small ? 5123 : 5125, count: idx.length, type: 'SCALAR' }),
      }
      json.meshes.push({ primitives: [primitive] })
      json.scenes[0].nodes.push(json.nodes.length)
      json.nodes.push({ name: `${pose}_${name}`, mesh: json.meshes.length - 1, ...(g.base ? { extras: { color: g.base.map((c) => Math.round(c * 1000) / 1000) } } : {}) })
    }
  }
  json.buffers[0].byteLength = length
  let text = Buffer.from(JSON.stringify(json), 'utf8')
  text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)])
  const head = Buffer.alloc(12)
  head.writeUInt32LE(0x46546c67, 0)
  head.writeUInt32LE(2, 4)
  head.writeUInt32LE(12 + 8 + text.length + 8 + length, 8)
  const chunk = (size, type) => {
    const b = Buffer.alloc(8)
    b.writeUInt32LE(size, 0)
    b.writeUInt32LE(type, 4)
    return b
  }
  writeFileSync(path, Buffer.concat([head, chunk(text.length, 0x4e4f534a), text, chunk(length, 0x004e4942), ...chunks]))
  return 12 + 8 + text.length + 8 + length
}

const from = process.argv[2]
if (!from) {
  console.error('usage: node scripts/people.mjs <folder with the five source models>')
  process.exit(1)
}
await MeshoptSimplifier.ready
const target = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'models')
for (const [file, errors] of Object.entries(LEVELS)) {
  const models = SOURCES.map(([pose, name]) => [pose, build(parts(join(from, name)), errors, file === 'crowd' ? CROWD_SKIPS : null)])
  const bytes = writeGlb(join(target, `${file}.glb`), models)
  for (const [pose, m] of models) {
    const tris = GROUPS.map((g) => `${g} ${m.groups[g].before}>${m.groups[g].idx.length / 3}`).join('  ')
    console.log(`${file} ${pose.padEnd(10)} ${tris}  total ${GROUPS.reduce((s, g) => s + m.groups[g].idx.length / 3, 0)}${m.turned ? '  (turned to face +z)' : ''}  flipped parts ${m.flipped}`)
  }
  console.log(`${file}.glb ${(bytes / 1024).toFixed(0)} KB`)
}
