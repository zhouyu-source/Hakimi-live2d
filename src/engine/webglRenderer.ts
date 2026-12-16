import {
  PARAM_DEFINITIONS,
  type CharacterRenderConfig,
  type Head9AxisGridSet,
  type Head9AxisGroupId,
  type Live2DPartMeta,
  type ParamId,
  type ParamValues,
  type PartRect,
  type RenderOptions,
  type RigManifest,
} from '../types/live2d';
import type { RigBustConfig } from '../characters/types';
import { resolveCanvasPixelCoords } from '../types/petBridge';
import { evalBezierPath1D, evalCubicWarpDeltaInto } from './bezierWarp';
import {
  HEAD_9_AXIS_GROUP_IDS,
  computeHead9AxisBounds,
  evaluateAngleOpacity,
  interpolateHead9AxisGridInto,
  isHead9AxisActive,
  sortDrawOrderInPlace,
} from './head9Axis';
import { PartRole, classifyPartRole, isHead9AxisEligiblePart } from './partRole';

const PARAM_KEYS: readonly ParamId[] = PARAM_DEFINITIONS.map((d) => d.id);

const DEFAULT_RENDER_CONFIG: CharacterRenderConfig = {
  bangsShadow: { alpha: 0.2, offsetY: 11 },
};

interface TailSpineMetrics {
  rootX: number;
  rootY: number;
  dirX: number;
  dirY: number;
  perpX: number;
  perpY: number;
  maxProj: number;
}

interface UnifiedRigAnchors {
  headBase0X: number;
  headBase0Y: number;
  neckBase0X: number;
  neckBase0Y: number;
  tailSpine: TailSpineMetrics;
  hasSkirtBounds: boolean;
  skirtX: number;
  skirtY: number;
  skirtW: number;
  skirtH: number;
  hasBackHairBounds: boolean;
  backHairTopY: number;
  backHairH: number;
  hasBangsBounds: boolean;
  bangsTopY: number;
  bangsH: number;
  hasSideHairL: boolean;
  sideHairLRootX: number;
  sideHairLRootY: number;
  sideHairLTopY: number;
  sideHairLH: number;
  hasSideHairR: boolean;
  sideHairRRootX: number;
  sideHairRRootY: number;
  sideHairRTopY: number;
  sideHairRH: number;
  hasArmL: boolean;
  armLRootX: number;
  armLRootY: number;
  armLTopY: number;
  armLH: number;
  hasArmR: boolean;
  armRRootX: number;
  armRRootY: number;
  armRTopY: number;
  armRH: number;
  hasHeadFinL: boolean;
  headFinLRootX: number;
  headFinLRootY: number;
  hasHeadFinR: boolean;
  headFinRRootX: number;
  headFinRRootY: number;
  hasHeaddressBase: boolean;
  headdressRootX: number;
  headdressRootY: number;
}

const enum BustMode {
  NONE = 0,
  /** Soft cloth/skin: every vertex samples the shared bust field (zero-seam across layers). */
  SOFT = 1,
  /** Rigid trinket resting on the chest: translates as one piece by the field at its anchor. */
  RIGID = 2,
}

interface Head9AxisGroupRuntime {
  groupId: Head9AxisGroupId;
  gridSet: Head9AxisGridSet;
  bounds: PartRect;
  invW: number;
  invH: number;
  liveDx: Float32Array;
  liveDy: Float32Array;
  active: boolean;
}

interface LoadedPart {
  meta: Live2DPartMeta;
  baseOrderIndex: number;
  role: PartRole;
  head9AxisGroupIndex: number;
  head9AxisPartGrid: Head9AxisGridSet | null;
  bustMode: BustMode;
  bustAnchorX: number;
  bustAnchorY: number;
  sideSign: number; // +1 = L, -1 = R, 0 = neutral
  isExactId: boolean;
  isBowHead: boolean;
  isNeckSubPart: boolean;
  isIrisGlow: boolean;
  isTailGlow: boolean;
  isSkirtPanel: boolean;
  isSkirtRibbon: boolean;
  hashPhase: number; // [-1, 1] deterministic phase offset for multi-strand hair/panels
  rootX: number; // Resolved canvas-pixel pivot X
  rootY: number; // Resolved canvas-pixel pivot Y
  texture: WebGLTexture;
  vertexBuffer: WebGLBuffer;
  uvBuffer: WebGLBuffer;
  indexBuffer: WebGLBuffer;
  wireIndexBuffer: WebGLBuffer;
  vao: WebGLVertexArrayObject;
  wireVao: WebGLVertexArrayObject;
  indexCount: number;
  wireIndexCount: number;
  basePositions: Float32Array;
  deformedPositions: Float32Array;
  uvs: Float32Array;
  // Live per-frame shader outputs stored in-place (zero object/Map allocation)
  liveOpacity: number;
  liveLedGlow: number;
  liveCheekBlush: number;
  liveSparkleBoost: number;
  needsDeform: boolean;
  bufferDirty: boolean;
  lastMetaOpacity: number;
}

interface CachedRigEntry {
  key: string;
  manifest: RigManifest;
  renderConfig: CharacterRenderConfig;
  parts: LoadedPart[];
  partMap: Map<string, LoadedPart>;
  primaryBangsParts: LoadedPart[];
  lastBangsPartId: string | null;
  lashThroughParts: LoadedPart[];
  browParts: LoadedPart[];
  anchors: UnifiedRigAnchors;
  head9AxisGroups: Head9AxisGroupRuntime[];
}

const MAX_RIG_CACHE = 2;

const VERT_SRC = `#version 300 es
precision highp float;
layout(location = 0) in vec2 a_pos;
layout(location = 1) in vec2 a_uv;

uniform vec2 u_canvasSize;
uniform vec2 u_viewportSize;
uniform float u_zoom;
uniform vec2 u_pan;
uniform vec2 u_offsetPx;

out vec2 v_uv;

void main() {
  v_uv = a_uv;
  float modelAspect = u_canvasSize.x / u_canvasSize.y;
  float viewAspect = u_viewportSize.x / u_viewportSize.y;

  float scaleX = 1.0;
  float scaleY = 1.0;
  if (viewAspect > modelAspect) {
    scaleX = modelAspect / viewAspect;
  } else {
    scaleY = viewAspect / modelAspect;
  }

  vec2 norm = ((a_pos + u_offsetPx) / u_canvasSize) * 2.0 - 1.0;
  norm.y = -norm.y;

  vec2 fitted = vec2(norm.x * scaleX, norm.y * scaleY) * u_zoom + u_pan;
  gl_Position = vec4(fitted, 0.0, 1.0);
}
`;

// Textures are uploaded with UNPACK_PREMULTIPLY_ALPHA_WEBGL = true so bilinear/mipmap
// sampling across transparent (0,0,0,0) borders produces zero dark-fringe halos.
const FRAG_SRC = `#version 300 es
precision highp float;
in vec2 v_uv;

uniform sampler2D u_tex;
uniform float u_opacity;
uniform float u_alphaCutoff;
uniform float u_ledGlow;
uniform float u_cheekBlush;
uniform float u_sparkleBoost;
uniform int u_mode; // 0 = normal, 1 = wireframe, 2 = stencil-mask, 3 = cast-shadow

out vec4 outColor;

void main() {
  if (u_mode == 1) {
    outColor = vec4(0.32, 0.78, 1.0, 0.44);
    return;
  }

  vec4 c = texture(u_tex, v_uv);
  if (u_mode == 2) {
    if (c.a < u_alphaCutoff) discard;
    outColor = vec4(1.0);
    return;
  }

  if (c.a <= 0.002) discard;

  // Dynamic anime bangs cast shadow (soft cool-violet skin tint)
  if (u_mode == 3) {
    float sa = c.a * u_opacity;
    vec3 shadowCol = vec3(0.24, 0.19, 0.42);
    outColor = vec4(shadowCol * sa, sa);
    return;
  }

  if (u_ledGlow > 0.001 || u_sparkleBoost > 0.001 || u_cheekBlush > 0.001) {
    vec3 rgb = clamp(c.rgb / c.a, 0.0, 1.0);

    // Cybernetic cat-ear cyan/neon-lime LED emissive glow
    if (u_ledGlow > 0.001) {
      float cyanMask = smoothstep(0.34, 0.85, rgb.b) * smoothstep(0.24, 0.75, rgb.g);
      float limeMask = smoothstep(0.42, 0.85, rgb.g) * (1.0 - smoothstep(0.35, 0.75, rgb.r * 0.5));
      rgb += vec3(0.08, 0.30, 0.45) * cyanMask * u_ledGlow * 0.7;
      rgb += vec3(0.20, 0.46, 0.09) * limeMask * u_ledGlow * 0.7;
      rgb = min(rgb, vec3(1.0));
    }

    // Glossy Eye Jelly, Iris Glow & LangCore Starry specular boost
    if (u_sparkleBoost > 0.001) {
      rgb = min(vec3(1.0), rgb * (1.0 + u_sparkleBoost * 0.32));
    }

    // Dynamic rosy cheek blush on earless face_base
    if (u_cheekBlush > 0.001) {
      vec2 leftCheek = vec2(0.23, 0.69);
      vec2 rightCheek = vec2(0.77, 0.69);
      float dL = length((v_uv - leftCheek) * vec2(1.0, 1.55));
      float dR = length((v_uv - rightCheek) * vec2(1.0, 1.55));
      float blush = (smoothstep(0.24, 0.02, dL) + smoothstep(0.24, 0.02, dR)) * u_cheekBlush * 0.38;
      rgb = mix(rgb, vec3(1.0, 0.44, 0.54), clamp(blush, 0.0, 0.48));
    }

    c.rgb = rgb * c.a;
  }

  outColor = vec4(c.rgb * u_opacity, c.a * u_opacity);
}
`;

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const sh = gl.createShader(type);
  if (!sh) throw new Error('Failed to create shader');
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh);
    gl.deleteShader(sh);
    throw new Error(`Shader compile error: ${log}`);
  }
  return sh;
}

function createProgram(gl: WebGL2RenderingContext): WebGLProgram {
  const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
  const prog = gl.createProgram();
  if (!prog) throw new Error('Failed to create program');
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    throw new Error(`Program link error: ${gl.getProgramInfoLog(prog)}`);
  }
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  return prog;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (typeof img.decode === 'function') {
        img.decode().then(() => resolve(img), () => resolve(img));
      } else {
        resolve(img);
      }
    };
    img.onerror = (e) => reject(new Error(`Failed to load ${url}: ${String(e)}`));
    img.src = url;
  });
}

function hashIdToPhase(id: string): number {
  // Strip _upper / _lower suffix so paired hair strand segments share one seamless column phase
  const key = id.replace(/_(upper|lower)$/, '');
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 1000) / 500 - 1; // [-1, 1)
}

/** Which torso layers ride the bust field, and how. Arms, skirts and legs never do. */
function classifyBustMode(role: PartRole, meta: Live2DPartMeta, bust: RigBustConfig | null): BustMode {
  if (!bust || bust.amount <= 0) return BustMode.NONE;
  const b = meta.bounds;
  const x0 = Math.min(bust.left[0], bust.right[0]) - bust.radius[0];
  const x1 = Math.max(bust.left[0], bust.right[0]) + bust.radius[0];
  const y0 = Math.min(bust.left[1], bust.right[1]) - bust.radius[1];
  const y1 = Math.max(bust.left[1], bust.right[1]) + bust.radius[1];
  if (b.x > x1 || b.x + b.w < x0 || b.y > y1 || b.y + b.h < y0) return BustMode.NONE;
  switch (role) {
    case PartRole.BODY_INNER:
    case PartRole.BODY_CHEST:
    case PartRole.BODY_GENERIC:
    case PartRole.JACKET_TORSO:
    case PartRole.STRAP:
      return BustMode.SOFT;
    case PartRole.CHEST_ACCESSORY: {
      const id = meta.id;
      return id.startsWith('bodice_') || id.startsWith('shoulder_lace_') ? BustMode.SOFT : BustMode.RIGID;
    }
    case PartRole.FALLBACK_BODY:
      return meta.group === 'body' ? BustMode.SOFT : BustMode.RIGID;
    default:
      return BustMode.NONE;
  }
}

/**
 * Normalized mesh breakpoints along one axis: the authored uniform grid, with every coarse cell
 * that overlaps [bandLo, bandHi] split down to ~fineStep. Keeps the original breakpoints, so
 * vertices outside the chest band are exactly where they were.
 */
function buildAxisBreaks(
  start: number,
  len: number,
  baseCount: number,
  bandLo: number,
  bandHi: number,
  fineStep: number
): number[] {
  const out: number[] = [0];
  const coarse = len / baseCount;
  for (let i = 0; i < baseCount; i++) {
    const a = start + i * coarse;
    const bEnd = a + coarse;
    const overlaps = fineStep > 0 && bEnd > bandLo && a < bandHi;
    const subdiv = overlaps ? Math.max(1, Math.ceil(coarse / fineStep)) : 1;
    for (let k = 1; k <= subdiv; k++) {
      out.push((i + k / subdiv) / baseCount);
    }
  }
  out[out.length - 1] = 1;
  return out;
}

function computeUnifiedAnchors(
  manifest: RigManifest,
  parts: LoadedPart[],
  partMap: Map<string, LoadedPart>
): UnifiedRigAnchors {
  const W = manifest.canvasWidth;
  const H = manifest.canvasHeight;

  const headBase0X = manifest.headPivot[0];
  const headBase0Y = manifest.headPivot[1];
  const neckBase0X = manifest.neckPivot[0];
  const neckBase0Y = manifest.neckPivot[1];

  // Unified Whale Tail Spine across all whale_tail* segments (0.00px seam!)
  const tailParts = parts.filter((p) => p.role === PartRole.WHALE_TAIL);
  let tailSpine: TailSpineMetrics = {
    rootX: W * 0.5,
    rootY: H * 0.7,
    dirX: 0,
    dirY: 1,
    perpX: -1,
    perpY: 0,
    maxProj: 1,
  };
  if (tailParts.length > 0) {
    const rootPart =
      partMap.get('whale_tail') ??
      partMap.get('whale_tail_base') ??
      tailParts[0];
    const rX = rootPart.rootX;
    const rY = rootPart.rootY;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const tp of tailParts) {
      const b = tp.meta.bounds;
      if (b.x < minX) minX = b.x;
      if (b.y < minY) minY = b.y;
      if (b.x + b.w > maxX) maxX = b.x + b.w;
      if (b.y + b.h > maxY) maxY = b.y + b.h;
    }
    const spX = (minX + maxX) * 0.5 - rX;
    const spY = (minY + maxY) * 0.5 - rY;
    const spLen = Math.hypot(spX, spY);
    const dirX = spLen >= 4 ? spX / spLen : 0;
    const dirY = spLen >= 4 ? spY / spLen : 1;
    const perpX = -dirY;
    const perpY = dirX;
    let maxProj = 24;
    const cX0 = (minX - rX) * dirX + (minY - rY) * dirY;
    const cX1 = (maxX - rX) * dirX + (minY - rY) * dirY;
    const cX2 = (minX - rX) * dirX + (maxY - rY) * dirY;
    const cX3 = (maxX - rX) * dirX + (maxY - rY) * dirY;
    if (cX0 > maxProj) maxProj = cX0;
    if (cX1 > maxProj) maxProj = cX1;
    if (cX2 > maxProj) maxProj = cX2;
    if (cX3 > maxProj) maxProj = cX3;
    tailSpine = { rootX: rX, rootY: rY, dirX, dirY, perpX, perpY, maxProj };
  }

  const skirtPart = partMap.get('skirt_pleated');
  const backHairCore = partMap.get('hair_back_core') ?? partMap.get('back_hair');
  const bangsMain = partMap.get('hair_bangs');
  const sideHairL = partMap.get('hair_side_L');
  const sideHairR = partMap.get('hair_side_R');
  const armL = partMap.get('arm_L');
  const armR = partMap.get('arm_R');
  const finL = partMap.get('head_fin_L');
  const finR = partMap.get('head_fin_R');
  const headdressBase = partMap.get('maid_headdress_base') ?? partMap.get('maid_headdress');

  return {
    headBase0X,
    headBase0Y,
    neckBase0X,
    neckBase0Y,
    tailSpine,
    hasSkirtBounds: Boolean(skirtPart),
    skirtX: skirtPart ? skirtPart.meta.bounds.x : 0,
    skirtY: skirtPart ? skirtPart.meta.bounds.y : 0,
    skirtW: skirtPart ? Math.max(1, skirtPart.meta.bounds.w) : 1,
    skirtH: skirtPart ? Math.max(1, skirtPart.meta.bounds.h) : 1,
    hasBackHairBounds: Boolean(backHairCore),
    backHairTopY: backHairCore ? backHairCore.meta.bounds.y : 0,
    backHairH: backHairCore ? Math.max(1, backHairCore.meta.bounds.h) : 1,
    hasBangsBounds: Boolean(bangsMain),
    bangsTopY: bangsMain ? bangsMain.meta.bounds.y : 0,
    bangsH: bangsMain ? Math.max(1, bangsMain.meta.bounds.h) : 1,
    hasSideHairL: Boolean(sideHairL),
    sideHairLRootX: sideHairL ? sideHairL.rootX : 0,
    sideHairLRootY: sideHairL ? sideHairL.rootY : 0,
    sideHairLTopY: sideHairL ? sideHairL.meta.bounds.y : 0,
    sideHairLH: sideHairL ? Math.max(1, sideHairL.meta.bounds.h) : 1,
    hasSideHairR: Boolean(sideHairR),
    sideHairRRootX: sideHairR ? sideHairR.rootX : 0,
    sideHairRRootY: sideHairR ? sideHairR.rootY : 0,
    sideHairRTopY: sideHairR ? sideHairR.meta.bounds.y : 0,
    sideHairRH: sideHairR ? Math.max(1, sideHairR.meta.bounds.h) : 1,
    hasArmL: Boolean(armL),
    armLRootX: armL ? armL.rootX : 0,
    armLRootY: armL ? armL.rootY : 0,
    armLTopY: armL ? armL.meta.bounds.y : 0,
    armLH: armL ? Math.max(1, armL.meta.bounds.h) : 1,
    hasArmR: Boolean(armR),
    armRRootX: armR ? armR.rootX : 0,
    armRRootY: armR ? armR.rootY : 0,
    armRTopY: armR ? armR.meta.bounds.y : 0,
    armRH: armR ? Math.max(1, armR.meta.bounds.h) : 1,
    hasHeadFinL: Boolean(finL),
    headFinLRootX: finL ? finL.rootX : 0,
    headFinLRootY: finL ? finL.rootY : 0,
    hasHeadFinR: Boolean(finR),
    headFinRRootX: finR ? finR.rootX : 0,
    headFinRRootY: finR ? finR.rootY : 0,
    hasHeaddressBase: Boolean(headdressBase),
    headdressRootX: headdressBase ? headdressBase.rootX : 0,
    headdressRootY: headdressBase ? headdressBase.rootY : 0,
  };
}

function bindHead9AxisRuntime(
  manifest: RigManifest,
  parts: readonly LoadedPart[]
): Head9AxisGroupRuntime[] {
  const cfg = manifest.head9Axis;
  if (!cfg) return [];

  const groups: Head9AxisGroupRuntime[] = [];
  for (const groupId of HEAD_9_AXIS_GROUP_IDS) {
    const gDef = cfg.groups[groupId];
    if (!gDef) continue;
    const excludeSet = gDef.exclude ? new Set(gDef.exclude) : null;
    const boundRects: PartRect[] = [];
    const groupIndex = groups.length;
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      if (part.meta.group !== groupId) continue;
      if (excludeSet?.has(part.meta.id)) continue;
      if (!isHead9AxisEligiblePart(part.meta)) continue;
      part.head9AxisGroupIndex = groupIndex;
      boundRects.push(part.meta.bounds);
    }
    const resolvedBounds = gDef.bounds ?? computeHead9AxisBounds(boundRects);
    if (!resolvedBounds) continue;
    groups.push({
      groupId,
      gridSet: gDef,
      bounds: { ...resolvedBounds },
      invW: 1 / Math.max(1e-4, resolvedBounds.w),
      invH: 1 / Math.max(1e-4, resolvedBounds.h),
      liveDx: new Float32Array(16),
      liveDy: new Float32Array(16),
      active: false,
    });
  }

  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    const partGrid = cfg.parts[part.meta.id];
    if (partGrid && isHead9AxisEligiblePart(part.meta)) {
      part.head9AxisPartGrid = partGrid;
    }
  }

  return groups;
}

export class Live2DWebGLRenderer {
  private canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext;
  private program: WebGLProgram;
  private manifest: RigManifest | null = null;
  private renderConfig: CharacterRenderConfig = DEFAULT_RENDER_CONFIG;
  private parts: LoadedPart[] = [];
  private partMap = new Map<string, LoadedPart>();
  private primaryBangsParts: LoadedPart[] = [];
  private lastBangsPartId: string | null = null;
  private lashThroughParts: LoadedPart[] = [];
  private browParts: LoadedPart[] = [];
  private anchors: UnifiedRigAnchors | null = null;
  private head9AxisGroups: Head9AxisGroupRuntime[] = [];
  private drawOrderParts: LoadedPart[] = [];
  private drawOrderZScratch = new Float64Array(0);
  private drawOrderAngleX = NaN;
  private lastHead9AxisActive = false;
  private rigCache: CachedRigEntry[] = [];
  private disposed = false;
  private contextLost = false;
  private hasVisibleAnimatedProp = false;
  private onContextRestoredCallback: (() => void) | null = null;
  private loadVersion = 0;

  // Preallocated Zero-GC scratch buffers
  private faceWarpDx = new Float32Array(16);
  private faceWarpDy = new Float32Array(16);
  private backHairWarpDx = new Float32Array(16);
  private backHairWarpDy = new Float32Array(16);
  private skirtWarpDx = new Float32Array(16);
  private skirtWarpDy = new Float32Array(16);
  private petticoatWarpDx = new Float32Array(16);
  private petticoatWarpDy = new Float32Array(16);
  private h9PartDx = new Float32Array(16);
  private h9PartDy = new Float32Array(16);
  private warpOut = new Float32Array(2);
  private tmpX = 0;
  private tmpY = 0;
  private tmpAngle = 0;
  private lastParams = new Float32Array(PARAM_KEYS.length);
  private lastParamsValid = false;
  private hitPixel = new Uint8Array(4);

  // Hoisted frame-constant kinematics (computed ONCE per frame — zero closures!)
  private fAx = 0;
  private fAy = 0;
  private fAzRad = 0;
  private fBx = 0;
  private fBy = 0;
  private fBzRad = 0;
  private fBreath = 0;
  private fBodyPivotX = 0;
  private fBodyPivotY = 0;
  private fNeckBase0X = 0;
  private fNeckBase0Y = 0;
  private fNeckCollarY = 0;
  private fNeckSpan = 24;
  private fHeadBase0X = 0;
  private fHeadBase0Y = 0;
  private fUpperSpan = 1;
  private fLiveNeckBaseX = 0;
  private fLiveNeckBaseY = 0;
  private fLiveBodyRollAtNeck = 0;
  private fNeckRoll = 0;
  private fNeckFollowX = 0;
  private fLiveHeadPivotX = 0;
  private fLiveHeadPivotY = 0;
  private fCosHeadRoll = 1;
  private fSinHeadRoll = 0;
  private fOpenL = 1;
  private fOpenR = 1;
  private fSmileL = 0;
  private fSmileR = 0;
  private fStarry = 0;
  private fEyeBlank = 0;
  private fHasBlankEyeParts = false;
  private fHasDroolOpenPart = false;
  private fMouthOpen = 0;
  private fMouthForm = 0;
  private fMouthFunnel = 0;
  private fMouthPucker = 0;
  private fMouthX = 0;
  private fMouthDrool = 0;
  private fCheekPuff = 0;
  private fClosedFactorL = 0;
  private fClosedFactorR = 0;
  private fPoutBlend = 0;
  private fOpenAlpha = 0;
  private fMouthScaleX = 1;
  private fMouthScaleY = 1;
  private fMouthShiftX = 0;
  private fTailTravelActive = false;
  private fTimeSec = 0;
  private fHasSplitTorso = false;
  private fHasLayeredBackHair = false;
  private fChestPitch = 0;
  private fChestHingeBottomY = 466;
  private fChestFullTopY = 317;
  private fLegSpread = 0;
  private fLegStep = 0;
  private fLegLStepX = 0;
  private fLegRStepX = 0;
  private fLegLLift = 0;
  private fLegRLift = 0;
  private fDanceLegActive = false;
  private fStepShiftX = 0;
  private fStepBounceY = 0;
  private fHipSwayX = 0;
  private fDanceWaistPivotY = 576;
  private fBustActive = false;
  private fHead9AxisActive = false;
  private fHead9AxisParallaxScale = 1;
  private fBustDX = 0;
  private fBustDY = 0;
  private fBustSquash = 0;
  private fBustLX = 0;
  private fBustLY = 0;
  private fBustRX = 0;
  private fBustRY = 0;
  private fBustInvRx = 1;
  private fBustInvRy = 1;
  private fBustRx = 1;
  private fBustRy = 1;

  // Uniform locations
  private uCanvasSize: WebGLUniformLocation | null = null;
  private uViewportSize: WebGLUniformLocation | null = null;
  private uZoom: WebGLUniformLocation | null = null;
  private uPan: WebGLUniformLocation | null = null;
  private uOffsetPx: WebGLUniformLocation | null = null;
  private uTex: WebGLUniformLocation | null = null;
  private uOpacity: WebGLUniformLocation | null = null;
  private uAlphaCutoff: WebGLUniformLocation | null = null;
  private uLedGlow: WebGLUniformLocation | null = null;
  private uCheekBlush: WebGLUniformLocation | null = null;
  private uSparkleBoost: WebGLUniformLocation | null = null;
  private uMode: WebGLUniformLocation | null = null;

  // WebGL2 state cache
  private cachedProgram: WebGLProgram | null = null;
  private cachedVao: WebGLVertexArrayObject | null = null;
  private cachedTexUnit = -1;
  private cachedBoundTexture: WebGLTexture | null = null;
  private cachedArrayBuffer: WebGLBuffer | null = null;
  private cachedBlendEnabled: boolean | null = null;
  private cachedBlendSrc = -1;
  private cachedBlendDst = -1;
  private cachedStencilTest: boolean | null = null;
  private cachedColorMask: boolean | null = null;
  private cachedTexUniformBound = false;
  private cachedMode = -1;
  private cachedOpacity = NaN;
  private cachedAlphaCutoff = NaN;
  private cachedLedGlow = NaN;
  private cachedCheekBlush = NaN;
  private cachedSparkleBoost = NaN;
  private cachedOffsetX = NaN;
  private cachedOffsetY = NaN;
  private cachedCanvasW = NaN;
  private cachedCanvasH = NaN;
  private cachedViewportW = NaN;
  private cachedViewportH = NaN;
  private cachedZoom = NaN;
  private cachedPanX = NaN;
  private cachedPanY = NaN;

  private readonly handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.contextLost = true;
    this.loadVersion++;
    this.rigCache = [];
    this.parts = [];
    this.partMap.clear();
    this.primaryBangsParts = [];
    this.lastBangsPartId = null;
    this.lashThroughParts = [];
    this.browParts = [];
    this.anchors = null;
    this.resetGlStateCache();
  };

  private readonly handleContextRestored = (): void => {
    if (this.disposed) return;
    this.contextLost = false;
    this.initProgramAndUniforms();
    this.onContextRestoredCallback?.();
  };

  constructor(canvas: HTMLCanvasElement, options?: { onContextRestored?: () => void }) {
    this.canvas = canvas;
    this.onContextRestoredCallback = options?.onContextRestored ?? null;
    const gl = canvas.getContext('webgl2', {
      alpha: true,
      antialias: true,
      premultipliedAlpha: true,
      stencil: true,
      preserveDrawingBuffer: true,
    });
    if (!gl) throw new Error('WebGL2 is not supported in this browser.');
    this.gl = gl;
    this.program = createProgram(gl);
    this.bindUniformLocations();
    this.resetGlStateCache();

    canvas.addEventListener('webglcontextlost', this.handleContextLost);
    canvas.addEventListener('webglcontextrestored', this.handleContextRestored);
  }

  private initProgramAndUniforms(): void {
    this.program = createProgram(this.gl);
    this.bindUniformLocations();
    this.resetGlStateCache();
  }

  private bindUniformLocations(): void {
    const gl = this.gl;
    this.uCanvasSize = gl.getUniformLocation(this.program, 'u_canvasSize');
    this.uViewportSize = gl.getUniformLocation(this.program, 'u_viewportSize');
    this.uZoom = gl.getUniformLocation(this.program, 'u_zoom');
    this.uPan = gl.getUniformLocation(this.program, 'u_pan');
    this.uOffsetPx = gl.getUniformLocation(this.program, 'u_offsetPx');
    this.uTex = gl.getUniformLocation(this.program, 'u_tex');
    this.uOpacity = gl.getUniformLocation(this.program, 'u_opacity');
    this.uAlphaCutoff = gl.getUniformLocation(this.program, 'u_alphaCutoff');
    this.uLedGlow = gl.getUniformLocation(this.program, 'u_ledGlow');
    this.uCheekBlush = gl.getUniformLocation(this.program, 'u_cheekBlush');
    this.uSparkleBoost = gl.getUniformLocation(this.program, 'u_sparkleBoost');
    this.uMode = gl.getUniformLocation(this.program, 'u_mode');
  }

  private resetGlStateCache(): void {
    this.cachedProgram = null;
    this.cachedVao = null;
    this.cachedTexUnit = -1;
    this.cachedBoundTexture = null;
    this.cachedArrayBuffer = null;
    this.cachedBlendEnabled = null;
    this.cachedBlendSrc = -1;
    this.cachedBlendDst = -1;
    this.cachedStencilTest = null;
    this.cachedColorMask = null;
    this.cachedTexUniformBound = false;
    this.cachedMode = -1;
    this.cachedOpacity = NaN;
    this.cachedAlphaCutoff = NaN;
    this.cachedLedGlow = NaN;
    this.cachedCheekBlush = NaN;
    this.cachedSparkleBoost = NaN;
    this.cachedOffsetX = NaN;
    this.cachedOffsetY = NaN;
    this.cachedCanvasW = NaN;
    this.cachedCanvasH = NaN;
    this.cachedViewportW = NaN;
    this.cachedViewportH = NaN;
    this.cachedZoom = NaN;
    this.cachedPanX = NaN;
    this.cachedPanY = NaN;
  }

  private getRigCacheKey(manifest: RigManifest): string {
    return `${manifest.packId}::${manifest.contentHash}`;
  }

  private releaseParts(parts: LoadedPart[]): void {
    const gl = this.gl;
    gl.bindVertexArray(null);
    for (const old of parts) {
      gl.deleteVertexArray(old.vao);
      gl.deleteVertexArray(old.wireVao);
      gl.deleteTexture(old.texture);
      gl.deleteBuffer(old.vertexBuffer);
      gl.deleteBuffer(old.uvBuffer);
      gl.deleteBuffer(old.indexBuffer);
      gl.deleteBuffer(old.wireIndexBuffer);
    }
  }

  private activateRigEntry(entry: CachedRigEntry, incomingManifest: RigManifest): void {
    const incomingMap = new Map<string, Live2DPartMeta>();
    for (const m of incomingManifest.parts) {
      incomingMap.set(m.id, m);
    }
    for (const p of entry.parts) {
      const m = incomingMap.get(p.meta.id);
      if (m) {
        p.meta.visible = m.visible;
        p.meta.opacity = m.opacity;
      }
      p.needsDeform = true;
      p.bufferDirty = true;
    }
    this.manifest = incomingManifest;
    this.renderConfig = entry.renderConfig;
    this.parts = entry.parts;
    this.partMap = entry.partMap;
    this.primaryBangsParts = entry.primaryBangsParts;
    this.lastBangsPartId = entry.lastBangsPartId;
    this.lashThroughParts = entry.lashThroughParts;
    this.browParts = entry.browParts;
    this.anchors = entry.anchors;
    this.head9AxisGroups = entry.head9AxisGroups;
    this.drawOrderParts = entry.parts.slice();
    if (this.drawOrderZScratch.length < entry.parts.length) {
      this.drawOrderZScratch = new Float64Array(entry.parts.length);
    }
    this.drawOrderAngleX = NaN;
    this.lastHead9AxisActive = false;
    this.hasVisibleAnimatedProp = entry.parts.some(
      (p) =>
        p.meta.visible &&
        (p.role === PartRole.PROP_FLOAT ||
          p.role === PartRole.PROP_HAND ||
          p.role === PartRole.CAT_TAIL ||
          p.role === PartRole.STAR_FLOAT ||
          p.role === PartRole.STAR_CHARM ||
          p.role === PartRole.EARRING)
    );
    this.lastParamsValid = false;
    this.resetGlStateCache();
  }

  public async loadRig(
    manifest: RigManifest,
    renderConfig: CharacterRenderConfig = DEFAULT_RENDER_CONFIG
  ): Promise<void> {
    if (this.contextLost) return;
    const gl = this.gl;
    const version = ++this.loadVersion;
    const cacheKey = this.getRigCacheKey(manifest);

    // 0ms zero-latency hot-swap when switching back to a recently cached character
    const cachedIdx = this.rigCache.findIndex((c) => c.key === cacheKey);
    if (cachedIdx >= 0) {
      const [entry] = this.rigCache.splice(cachedIdx, 1);
      entry.renderConfig = renderConfig;
      this.rigCache.unshift(entry);
      this.activateRigEntry(entry, manifest);
      return;
    }

    const sorted = [...manifest.parts].sort((a, b) => a.zIndex - b.zIndex);
    const images = await Promise.all(sorted.map((p) => loadImage(p.src)));
    if (this.disposed || this.contextLost || version !== this.loadVersion) return;

    const recheckIdx = this.rigCache.findIndex((c) => c.key === cacheKey);
    if (recheckIdx >= 0) {
      const [entry] = this.rigCache.splice(recheckIdx, 1);
      entry.renderConfig = renderConfig;
      this.rigCache.unshift(entry);
      this.activateRigEntry(entry, manifest);
      return;
    }

    const newParts: LoadedPart[] = [];
    const newPartMap = new Map<string, LoadedPart>();

    try {
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      for (let i = 0; i < sorted.length; i++) {
        const meta = sorted[i];
        const img = images[i];

        const tex = gl.createTexture()!;
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
        gl.generateMipmap(gl.TEXTURE_2D);

        const baseCols = Math.max(2, meta.meshCols);
        const baseRows = Math.max(2, meta.meshRows);
        const classified = classifyPartRole(meta);
        const bustMode = classifyBustMode(classified.role, meta, manifest.bust);
        let uBreaks: number[] | null = null;
        let vBreaks: number[] | null = null;
        if (bustMode === BustMode.SOFT && manifest.bust) {
          const bc = manifest.bust;
          const fine = Math.max(4, Math.min(bc.radius[0], bc.radius[1]) / 5);
          const ub = buildAxisBreaks(
            meta.bounds.x,
            meta.bounds.w,
            baseCols,
            Math.min(bc.left[0], bc.right[0]) - bc.radius[0],
            Math.max(bc.left[0], bc.right[0]) + bc.radius[0],
            fine
          );
          const vb = buildAxisBreaks(
            meta.bounds.y,
            meta.bounds.h,
            baseRows,
            Math.min(bc.left[1], bc.right[1]) - bc.radius[1],
            Math.max(bc.left[1], bc.right[1]) + bc.radius[1],
            fine
          );
          if (ub.length * vb.length <= 65535) {
            uBreaks = ub;
            vBreaks = vb;
          }
        }
        const cols = uBreaks ? uBreaks.length - 1 : baseCols;
        const rows = vBreaks ? vBreaks.length - 1 : baseRows;
        const vertCount = (cols + 1) * (rows + 1);
        const basePositions = new Float32Array(vertCount * 2);
        const deformedPositions = new Float32Array(vertCount * 2);
        const uvs = new Float32Array(vertCount * 2);

        let vi = 0;
        for (let r = 0; r <= rows; r++) {
          const v = vBreaks ? vBreaks[r] : r / rows;
          const py = meta.bounds.y + v * meta.bounds.h;
          for (let c = 0; c <= cols; c++) {
            const u = uBreaks ? uBreaks[c] : c / cols;
            const px = meta.bounds.x + u * meta.bounds.w;
            basePositions[vi] = px;
            basePositions[vi + 1] = py;
            deformedPositions[vi] = px;
            deformedPositions[vi + 1] = py;
            uvs[vi] = u;
            uvs[vi + 1] = v;
            vi += 2;
          }
        }

        const indices = new Uint16Array(rows * cols * 6);
        const wireIndices = new Uint16Array(rows * cols * 10);
        let ii = 0;
        let wi = 0;
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const tl = r * (cols + 1) + c;
            const tr = tl + 1;
            const bl = tl + (cols + 1);
            const br = bl + 1;
            indices[ii++] = tl;
            indices[ii++] = bl;
            indices[ii++] = tr;
            indices[ii++] = tr;
            indices[ii++] = bl;
            indices[ii++] = br;
            wireIndices[wi++] = tl;
            wireIndices[wi++] = tr;
            wireIndices[wi++] = tr;
            wireIndices[wi++] = br;
            wireIndices[wi++] = br;
            wireIndices[wi++] = bl;
            wireIndices[wi++] = bl;
            wireIndices[wi++] = tl;
            wireIndices[wi++] = tl;
            wireIndices[wi++] = br;
          }
        }

        // CRITICAL: Unbind any active VAO (e.g. previous character's last-drawn part such as ahoge)
        // before binding ELEMENT_ARRAY_BUFFER, otherwise WebGL2 writes the new indexBuffer/wireIndexBuffer
        // directly into the still-bound VAO and corrupts it when switching characters back!
        gl.bindVertexArray(null);
        this.cachedVao = null;

        const vertexBuffer = gl.createBuffer()!;
        gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
        gl.bufferData(gl.ARRAY_BUFFER, deformedPositions, gl.DYNAMIC_DRAW);

        const uvBuffer = gl.createBuffer()!;
        gl.bindBuffer(gl.ARRAY_BUFFER, uvBuffer);
        gl.bufferData(gl.ARRAY_BUFFER, uvs, gl.STATIC_DRAW);

        const indexBuffer = gl.createBuffer()!;
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);

        const wireIndexBuffer = gl.createBuffer()!;
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, wireIndexBuffer);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, wireIndices, gl.STATIC_DRAW);

        // Pre-bind triangle VAO & wireframe VAO to eliminate per-draw attrib setup overhead
        const vao = gl.createVertexArray()!;
        gl.bindVertexArray(vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, uvBuffer);
        gl.enableVertexAttribArray(1);
        gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);

        const wireVao = gl.createVertexArray()!;
        gl.bindVertexArray(wireVao);
        gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, uvBuffer);
        gl.enableVertexAttribArray(1);
        gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, wireIndexBuffer);
        gl.bindVertexArray(null);

        const rootX = meta.pivot[0];
        const rootY = meta.pivot[1];
        const loaded: LoadedPart = {
          meta: { ...meta, bounds: { ...meta.bounds }, pivot: [...meta.pivot] as [number, number] },
          baseOrderIndex: i,
          role: classified.role,
          head9AxisGroupIndex: -1,
          head9AxisPartGrid: null,
          bustMode,
          bustAnchorX: meta.bounds.x + meta.bounds.w * 0.5,
          bustAnchorY: meta.bounds.y + meta.bounds.h * 0.75,
          sideSign: classified.sideSign,
          isExactId: classified.isExactId,
          isBowHead: meta.id.startsWith('bow_head_'),
          isNeckSubPart: meta.id.includes('neck'),
          isIrisGlow: meta.id.includes('iris_glow'),
          isTailGlow: meta.id.includes('whale_tail_glow'),
          isSkirtPanel: meta.id.startsWith('skirt_panel_'),
          isSkirtRibbon: meta.id.startsWith('skirt_ribbon_'),
          hashPhase: classified.isExactId ? 0 : hashIdToPhase(meta.id),
          rootX,
          rootY,
          texture: tex,
          vertexBuffer,
          uvBuffer,
          indexBuffer,
          wireIndexBuffer,
          vao,
          wireVao,
          indexCount: indices.length,
          wireIndexCount: wireIndices.length,
          basePositions,
          deformedPositions,
          uvs,
          liveOpacity: meta.opacity,
          liveLedGlow: 0,
          liveCheekBlush: 0,
          liveSparkleBoost: 0,
          needsDeform: true,
          bufferDirty: true,
          lastMetaOpacity: meta.opacity,
        };
        newParts.push(loaded);
        newPartMap.set(meta.id, loaded);
      }
    } catch (err) {
      this.releaseParts(newParts);
      throw err;
    }

    gl.bindVertexArray(null);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);

    // Avoid 4x cast-shadow / over-bangs stacking when both base hair_bangs and sub-strands exist
    const allBangsParts = newParts.filter(
      (p) =>
        p.role === PartRole.HAIR_BANGS ||
        p.role === PartRole.HAIR_BANGS_CENTER ||
        p.role === PartRole.HAIR_BANGS_CHEEK
    );
    const exactBangs = newPartMap.get('hair_bangs');
    const primaryBangsParts = exactBangs ? [exactBangs] : allBangsParts;
    const lastBangsPartId =
      allBangsParts.length > 0 ? allBangsParts[allBangsParts.length - 1].meta.id : null;
    const lashThroughParts = newParts.filter(
      (p) =>
        p.role === PartRole.EYE_LASHES_UPPER ||
        p.role === PartRole.EYE_CREASE ||
        p.role === PartRole.EYE_CLOSED ||
        p.role === PartRole.EYE_BLANK
    );
    const browParts = newParts.filter((p) => p.role === PartRole.BROW);
    const anchors = computeUnifiedAnchors(manifest, newParts, newPartMap);
    const head9AxisGroups = bindHead9AxisRuntime(manifest, newParts);

    const newEntry: CachedRigEntry = {
      key: cacheKey,
      manifest,
      renderConfig,
      parts: newParts,
      partMap: newPartMap,
      primaryBangsParts,
      lastBangsPartId,
      lashThroughParts,
      browParts,
      anchors,
      head9AxisGroups,
    };

    this.rigCache.unshift(newEntry);
    while (this.rigCache.length > MAX_RIG_CACHE) {
      const evicted = this.rigCache.pop()!;
      this.releaseParts(evicted.parts);
    }

    this.activateRigEntry(newEntry, manifest);
  }

  public updatePartState(partStates: Record<string, { visible: boolean; opacity: number }>): void {
    let anyAnimProp = false;
    for (const p of this.parts) {
      const st = partStates[p.meta.id];
      if (st) {
        if (p.meta.visible !== st.visible) {
          p.meta.visible = st.visible;
          if (st.visible) p.needsDeform = true;
        }
        if (p.meta.opacity !== st.opacity) {
          p.meta.opacity = st.opacity;
          p.needsDeform = true;
        }
      }
      if (
        p.meta.visible &&
        (p.role === PartRole.PROP_FLOAT ||
          p.role === PartRole.PROP_HAND ||
          p.role === PartRole.CAT_TAIL ||
          p.role === PartRole.STAR_FLOAT ||
          p.role === PartRole.STAR_CHARM ||
          p.role === PartRole.EARRING)
      ) {
        anyAnimProp = true;
      }
    }
    this.hasVisibleAnimatedProp = anyAnimProp;
  }

  private shouldDeformFrame(p: ParamValues): boolean {
    const lp = this.lastParams;
    let changed = !this.lastParamsValid;

    if (changed) {
      for (let i = 0; i < PARAM_KEYS.length; i++) {
        lp[i] = p[PARAM_KEYS[i]];
      }
      this.lastParamsValid = true;
    } else {
      const eps = 1e-5;
      for (let i = 0; i < PARAM_KEYS.length; i++) {
        const val = p[PARAM_KEYS[i]];
        if (Math.abs(val - lp[i]) > eps) {
          lp[i] = val;
          changed = true;
        }
      }
    }

    return (
      changed ||
      p.ParamEyeStarry > 0.001 ||
      (p.ParamMouthDrool ?? 0) > 0.001 ||
      Math.abs(p.ParamTailSway) > 0.002 ||
      this.hasVisibleAnimatedProp
    );
  }

  private rotate2DInPlace(x: number, y: number, px: number, py: number, rad: number): void {
    const dx = x - px;
    const dy = y - py;
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    this.tmpX = px + dx * c - dy * s;
    this.tmpY = py + dx * s + dy * c;
  }

  /**
   * 包脸侧刘海(hair_bangs_cheek_L/R)与随动四角星发卡共享偏移/倾角计算，确保提高晃动幅度后发卡零错位。
   */
  private evalBangsCheekDeformOffset(
    vNorm: number,
    isLeftPart: boolean,
    p: ParamValues,
    azRad: number,
    breath: number
  ): void {
    const sideSign = isLeftPart ? 1 : -1;
    const asym = isLeftPart ? 1.05 : 0.95;
    const t = Math.max(0, (vNorm - 0.24) / 0.76);
    const midW = Math.pow(t, 1.35) * Math.sin(t * Math.PI * 0.88);
    const tipW = Math.pow(t, 1.58);
    // 胸前垂发限位放宽至 ±2.55 后，对其耦合到包脸鬓发的信号做软压缩，保持鬓发克制晃动不外飘
    const side1Capped = Math.tanh(p.ParamHairSide1);
    const side2Capped = Math.tanh(p.ParamHairSide2);
    const midSway = (p.ParamHairFront * 4.8 + side1Capped * 4.6) * midW * asym;
    const tipSway = (p.ParamHairFront * 8.4 + side1Capped * 7.6 + side2Capped * 9.2) * tipW * asym;
    const outwardLift = sideSign * (breath * 1.4 + Math.abs(side2Capped) * 2.0) * tipW;
    this.tmpX = midSway + tipSway + outwardLift;
    this.tmpY = -Math.abs(tipSway) * 0.11;
    this.tmpAngle = (p.ParamHairFront * 0.032 + side1Capped * 0.034 - azRad * 0.068) * Math.pow(t, 1.32);
  }

  /**
   * Local bust mesh-deformation field, evaluated in rest-pose canvas space (ported from upstream main).
   */
  private applyBustFieldInPlace(x: number, y: number): void {
    let sdx = 0;
    let sdy = 0;
    let wsum = 0;
    for (let side = 0; side < 2; side++) {
      const cx = side === 0 ? this.fBustLX : this.fBustRX;
      const cy = side === 0 ? this.fBustLY : this.fBustRY;
      const lx = (x - cx) * this.fBustInvRx;
      const ly = (y - cy) * this.fBustInvRy;
      const d2 = lx * lx + ly * ly;
      if (d2 >= 1) continue;
      const f = 1 - d2;
      const w = f * f;
      const tRaw = (ly + 1) / 1.6;
      const t = tRaw <= 0 ? 0 : tRaw >= 1 ? 1 : tRaw;
      const hang = 0.35 + 0.65 * t * t * (3 - 2 * t);
      const wh = w * hang;
      sdx += this.fBustDX * wh - lx * this.fBustRx * this.fBustSquash * 0.5 * wh;
      sdy += this.fBustDY * wh + ly * this.fBustRy * this.fBustSquash * wh;
      wsum += w;
    }
    if (wsum > 1) {
      sdx /= wsum;
      sdy /= wsum;
    }
    this.tmpX = x + sdx;
    this.tmpY = y + sdy;
  }

  private evalBodyPointInPlace(
    xIn: number,
    yIn: number,
    depthParallax: number,
    applyBreathLift: boolean,
    chestLiftScale = 1.0
  ): void {
    const uwRaw = (this.fBodyPivotY - yIn) / this.fUpperSpan;
    const uw = uwRaw < 0 ? 0 : uwRaw > 1.05 ? 1.05 : uwRaw;
    let nx = xIn + this.fBx * 16 * uw * depthParallax + this.fStepShiftX;
    if (this.fDanceLegActive && Math.abs(this.fHipSwayX) > 1e-4) {
      const hipT = (yIn - 305) / 170;
      const hipClamped = hipT < 0 ? 0 : hipT > 1 ? 1 : hipT;
      const hipW = hipClamped * hipClamped * (3 - 2 * hipClamped);
      nx += this.fHipSwayX * 11.5 * hipW;
    }
    let ny =
      yIn -
      this.fBy * 8.5 * uw * depthParallax -
      (applyBreathLift ? this.fBreath * 7.2 * uw : 0) -
      this.fStepBounceY;

    if (this.fHasSplitTorso && chestLiftScale > 0.0001 && Math.abs(this.fChestPitch) > 0.0001) {
      const tRaw = (this.fChestHingeBottomY - yIn) / Math.max(1, this.fChestHingeBottomY - this.fChestFullTopY);
      const t = tRaw < 0 ? 0 : tRaw > 1 ? 1 : tRaw;
      const cw = t * t * (3 - 2 * t) * chestLiftScale;
      if (cw > 0.0001) {
        const pitchLiftY = this.fChestPitch >= 0 ? this.fChestPitch * 12.5 : this.fChestPitch * 14.5;
        ny -= pitchLiftY * cw;
        const chestWidthScale =
          this.fChestPitch >= 0 ? 1 + this.fChestPitch * 0.024 * cw : 1 + this.fChestPitch * 0.036 * cw;
        nx = this.fBodyPivotX + this.fStepShiftX + (nx - (this.fBodyPivotX + this.fStepShiftX)) * chestWidthScale;
      }
    }

    const pivotX = this.fBodyPivotX + this.fStepShiftX;
    nx = pivotX + (nx - pivotX) * (1 - Math.abs(this.fBx) * 0.05 * uw);
    const uwRoll = 0.32 + 0.68 * uw;
    const rollTheta = this.fBzRad * 0.52 * (uwRoll < 1 ? uwRoll : 1);
    const rollPivotY = (this.fDanceLegActive ? this.fDanceWaistPivotY : this.fBodyPivotY) - this.fStepBounceY;
    this.rotate2DInPlace(nx, ny, pivotX, rollPivotY, rollTheta);
  }

  private evalLegPointInPlace(
    xIn: number,
    yIn: number,
    isLeft: boolean,
    legPart: LoadedPart
  ): void {
    const lb = legPart.meta.bounds;
    const lv = Math.max(0, Math.min(1, (yIn - lb.y) / Math.max(1, lb.h)));
    const hipX = legPart.rootX;
    const hipY = legPart.rootY;
    const sideSign = isLeft ? 1 : -1;

    let lx = xIn;
    let ly = yIn;
    if (Math.abs(this.fLegSpread) > 0.0001) {
      const spreadRot =
        this.fLegSpread >= 0
          ? -sideSign * this.fLegSpread * 0.092
          : -sideSign * this.fLegSpread * 0.0155;
      this.rotate2DInPlace(lx, ly, hipX, hipY, spreadRot);
      lx = this.tmpX;
      ly = this.tmpY;

      const belowHipW = Math.max(0, Math.min(1, (yIn - lb.y) / Math.max(1, lb.h * 0.28)));
      if (this.fLegSpread >= 0) {
        lx += sideSign * this.fLegSpread * 4.0 * belowHipW;
      } else {
        const closeAmt = -this.fLegSpread;
        const kneeBow = Math.sin(lv * Math.PI) * 4.8 * closeAmt;
        lx -= sideSign * (2.0 * closeAmt * belowHipW + kneeBow);
      }
    }

    if (this.fDanceLegActive) {
      const footStepX = (isLeft ? this.fLegLStepX : this.fLegRStepX) * 36.0;
      const lift = isLeft ? this.fLegLLift : this.fLegRLift;
      const swingUnit = (footStepX - this.fStepShiftX) / 36.0;

      // Pelvis displacement at thigh root (lv=0 stays 100% locked to skirt/pelvis with zero gap)
      this.evalBodyPointInPlace(xIn, yIn, 0.96, false, 0);
      const bodyDeltaX = this.tmpX - xIn;
      const bodyDeltaY = this.tmpY - yIn;

      // True articulated knee bend peaking at lv ~= 0.44 (strictly 0 at hip lv=0 and sole lv=1!)
      const lvKnee = Math.pow(lv, 0.80);
      const kneeBell = Math.sin(lvKnee * Math.PI);
      const kneeSharp = kneeBell * kneeBell;
      const liftClamped = lift > 1 ? 1 : lift;
      const crouch = Math.max(0, -this.fStepBounceY) / 9.5;

      // Support leg flexes gently outward under Down-groove weight; swing leg drives knee up & outward with soft shin trail
      const kneeOutX =
        sideSign * (lift * 13.0 + (1 - liftClamped) * crouch * 7.5) * kneeBell;
      const kneeSwingX = swingUnit * lift * 7.0 * kneeBell;
      const kneeWeightFollowX = (bodyDeltaX - footStepX) * 0.14 * (1 - liftClamped) * kneeBell;
      const kneeLiftY = -lift * 12.0 * kneeSharp;

      // Sole at lv=1 lands strictly at xIn + footStepX (0.00px ground slide when planted!)
      const footTargetY = -lift * 40.0;
      const wLeg = lv * lv * (3 - 2 * lv);
      const wLiftY = Math.pow(lv, 0.72);
      this.tmpX =
        lx +
        bodyDeltaX * (1 - wLeg) +
        footStepX * wLeg +
        kneeOutX +
        kneeSwingX +
        kneeWeightFollowX;
      this.tmpY = ly + bodyDeltaY * (1 - wLeg) + footTargetY * wLiftY + kneeLiftY;
      return;
    }

    if (Math.abs(this.fLegStep) > 0.0001) {
      const stepMag = (this.fLegStep * this.fLegStep) / (Math.abs(this.fLegStep) + 0.16);
      const isSwingLeg = (isLeft && this.fLegStep < 0) || (!isLeft && this.fLegStep > 0);
      if (isSwingLeg) {
        const swingRot = -sideSign * stepMag * 0.095;
        this.rotate2DInPlace(lx, ly, hipX, hipY, swingRot);
        lx = this.tmpX + sideSign * stepMag * 4.2 * lv;
        ly = this.tmpY - stepMag * 19.0 * Math.pow(lv, 0.85);
      } else {
        const plantRot = sideSign * stepMag * 0.022;
        this.rotate2DInPlace(lx, ly, hipX, hipY, plantRot);
        lx = this.tmpX;
        ly = this.tmpY + stepMag * 3.0 * Math.sin(lv * Math.PI);
      }
    }

    const hipFollow = 1 - Math.pow(Math.max(0, (lv - 0.25) / 0.75), 1.35) * 0.78;
    this.evalBodyPointInPlace(lx, ly, 0.96, false, 0);
    this.tmpX = lx + (this.tmpX - lx) * hipFollow;
    this.tmpY = ly + (this.tmpY - ly) * hipFollow;
  }

  private calcEyeGazeInPlace(
    isLeft: boolean,
    p: ParamValues,
    jellyMulX: number,
    jellyMulY: number
  ): void {
    const scleraPart = this.partMap.get(isLeft ? 'eye_L_sclera' : 'eye_R_sclera');
    const irisPart = this.partMap.get(isLeft ? 'eye_L_iris' : 'eye_R_iris');
    let maxLeft = 9.5;
    let maxRight = 9.5;
    let maxY = 6.5;
    let scale = 1.0;
    if (scleraPart && irisPart) {
      const sb = scleraPart.meta.bounds;
      const ib = irisPart.meta.bounds;
      scale = Math.min(1.0, sb.w / 62.0);
      const leftGap = Math.max(0, ib.x - sb.x);
      const rightGap = Math.max(0, sb.x + sb.w - (ib.x + ib.w));
      const outerCap = Math.min(9.5, 12.2 * scale);
      const outerLeft = Math.min(outerCap, Math.max(2.6 * scale, leftGap * 0.94 + 0.6 * scale));
      const outerRight = Math.min(outerCap, Math.max(2.6 * scale, rightGap * 0.94 + 0.6 * scale));
      const innerLeft = Math.min(5.2 * scale, Math.max(2.6 * scale, leftGap * 0.78 + 1.5 * scale));
      const innerRight = Math.min(5.2 * scale, Math.max(2.6 * scale, rightGap * 0.78 + 1.5 * scale));
      if (isLeft) {
        maxLeft = innerLeft;
        maxRight = outerRight;
      } else {
        maxLeft = outerLeft;
        maxRight = innerRight;
      }
      maxY = Math.min(6.5, sb.h * 0.135);
    }
    const ex = p.ParamEyeBallX;
    this.tmpX = (ex < 0 ? ex * maxLeft : ex * maxRight) + p.ParamEyeJellyX * jellyMulX * scale;
    this.tmpY = -p.ParamEyeBallY * maxY + p.ParamEyeJellyY * jellyMulY * scale;
  }

  private applyHeadTransformInPlace(
    x: number,
    y: number,
    depthParallaxX: number,
    depthParallaxY: number,
    perspScale: number
  ): void {
    const ps = this.fHead9AxisParallaxScale;
    let rx = x - this.fHeadBase0X + this.fAx * 14.5 * depthParallaxX * ps;
    let ry = y - this.fHeadBase0Y - this.fAy * 10.5 * depthParallaxY * ps;
    const shrinkX = 1 - Math.abs(this.fAx) * perspScale * ps;
    const rxNorm = rx / 180;
    const symCurveY = -(rxNorm * rxNorm) * this.fAy * 2.2 * depthParallaxX * ps;
    rx *= shrinkX;
    ry += symCurveY;
    this.tmpX = this.fLiveHeadPivotX + rx * this.fCosHeadRoll - ry * this.fSinHeadRoll;
    this.tmpY = this.fLiveHeadPivotY + rx * this.fSinHeadRoll + ry * this.fCosHeadRoll;
  }

  private applyNeckDeformInPlace(xIn: number, yIn: number): void {
    const neckT = Math.max(0, Math.min(1.4, (this.fNeckCollarY - yIn) / this.fNeckSpan));
    if (neckT <= 0.0001) {
      this.evalBodyPointInPlace(xIn, yIn, 1.0, true);
      return;
    }
    const clampedT = neckT < 1 ? neckT : 1;
    const smoothW = clampedT * clampedT * (3 - 2 * clampedT);
    const overTab = neckT > 1 ? neckT - 1 : 0;

    let lx = xIn - this.fNeckBase0X;
    let ly = yIn - this.fNeckBase0Y;
    lx *= 1 - overTab * (0.14 + Math.abs(this.fAx) * 0.16);
    ly *= 1 + this.fAy * 0.14 * clampedT;
    lx += this.fNeckFollowX * smoothW;

    const localBend = this.fNeckRoll * smoothW + this.fAzRad * 0.36 * overTab;
    this.rotate2DInPlace(lx, ly, 0, 0, localBend);
    const bxLocal = this.tmpX;
    const byLocal = this.tmpY;

    this.rotate2DInPlace(bxLocal, byLocal, 0, 0, this.fLiveBodyRollAtNeck);
    this.tmpX += this.fLiveNeckBaseX;
    this.tmpY += this.fLiveNeckBaseY;
  }

  /**
   * Computes all frame-constant FK pivots, expression scalars, and shared 4x4 Bezier warp grids
   * ONCE per frame instead of 117x per frame — zero closures, zero allocations.
   */
  private prepareFrameKinematics(
    p: ParamValues,
    manifest: RigManifest,
    anchors: UnifiedRigAnchors,
    timeSec: number,
    active9Axis: boolean
  ): void {
    const W = manifest.canvasWidth;
    const H = manifest.canvasHeight;

    this.fTimeSec = timeSec;
    this.fHead9AxisActive = active9Axis;
    this.fHead9AxisParallaxScale =
      active9Axis && manifest.head9Axis ? manifest.head9Axis.parallaxScale : 1;
    this.fAx = p.ParamAngleX / 30;
    this.fAy = p.ParamAngleY / 30;
    this.fAzRad = (p.ParamAngleZ * Math.PI) / 180;
    this.fBx = p.ParamBodyAngleX / 15;
    this.fBy = p.ParamBodyAngleY / 10;
    this.fBzRad = (p.ParamBodyAngleZ * Math.PI) / 180;
    this.fBreath = p.ParamBreath;

    this.fBodyPivotX = W * 0.5;
    this.fBodyPivotY = H * 0.88;
    this.fHasSplitTorso = this.partMap.has('body_chest');
    this.fHasLayeredBackHair = this.partMap.has('back_hair_R');
    this.fChestPitch = this.fHasSplitTorso
      ? Math.max(-1.35, Math.min(1.35, this.fAy * 0.72 + this.fBy * 0.62))
      : 0;
    this.fChestHingeBottomY = H * 0.405;
    this.fChestFullTopY = H * 0.275;
    this.fLegSpread = Math.max(-1, Math.min(1, p.ParamLegSpread ?? 0));
    this.fLegStep = Math.max(-1, Math.min(1, p.ParamLegStep ?? 0));
    const stepShiftNorm = p.ParamStepShiftX ?? 0;
    const stepBounceNorm = p.ParamStepBounceY ?? 0;
    this.fHipSwayX = p.ParamHipSwayX ?? 0;
    this.fDanceWaistPivotY = H * 0.50;
    this.fLegLStepX = p.ParamLegLStepX ?? 0;
    this.fLegRStepX = p.ParamLegRStepX ?? 0;
    this.fLegLLift = Math.max(0, p.ParamLegLLift ?? 0);
    this.fLegRLift = Math.max(0, p.ParamLegRLift ?? 0);
    this.fDanceLegActive =
      Math.abs(stepShiftNorm) > 1e-4 ||
      Math.abs(stepBounceNorm) > 1e-4 ||
      Math.abs(this.fHipSwayX) > 1e-4 ||
      Math.abs(this.fLegLStepX) > 1e-4 ||
      Math.abs(this.fLegRStepX) > 1e-4 ||
      this.fLegLLift > 1e-4 ||
      this.fLegRLift > 1e-4;
    if (this.fDanceLegActive) {
      this.fStepShiftX = stepShiftNorm * 36.0;
      this.fStepBounceY = stepBounceNorm * 9.5;
    } else {
      this.fStepShiftX = this.fLegStep * 13.0;
      const sinStepPi = Math.sin(this.fLegStep * Math.PI);
      this.fStepBounceY = sinStepPi * sinStepPi * 5.5;
    }

    this.fNeckBase0X = anchors.neckBase0X;
    this.fNeckBase0Y = anchors.neckBase0Y;
    this.fNeckCollarY = anchors.neckBase0Y + 8;
    this.fHeadBase0X = anchors.headBase0X;
    this.fHeadBase0Y = anchors.headBase0Y;
    this.fNeckSpan = Math.max(24, this.fNeckCollarY - this.fHeadBase0Y);
    this.fUpperSpan = Math.max(1, this.fBodyPivotY - this.fHeadBase0Y);

    // 1. Live Neck Base & Body Roll
    this.evalBodyPointInPlace(this.fNeckBase0X, this.fNeckBase0Y, 1.0, true);
    this.fLiveNeckBaseX = this.tmpX;
    this.fLiveNeckBaseY = this.tmpY;
    const neckBaseUWRaw = (this.fBodyPivotY - this.fNeckBase0Y) / this.fUpperSpan;
    const neckBaseUW = neckBaseUWRaw < 0 ? 0 : neckBaseUWRaw > 1.05 ? 1.05 : neckBaseUWRaw;
    const neckRollW = 0.32 + 0.68 * neckBaseUW;
    this.fLiveBodyRollAtNeck = this.fBzRad * 0.52 * (neckRollW < 1 ? neckRollW : 1);

    // 2. Live Head Joint at top of neck (0.00px disconnect!)
    this.fNeckRoll = this.fAzRad * 0.32;
    this.fNeckFollowX = this.fAx * 6.5;
    const neckLenScale = 1 + this.fAy * 0.14;
    const neckVecX = this.fHeadBase0X - this.fNeckBase0X + this.fNeckFollowX;
    const neckVecY = (this.fHeadBase0Y - this.fNeckBase0Y) * neckLenScale;
    this.rotate2DInPlace(
      this.fLiveNeckBaseX + neckVecX,
      this.fLiveNeckBaseY + neckVecY,
      this.fLiveNeckBaseX,
      this.fLiveNeckBaseY,
      this.fLiveBodyRollAtNeck + this.fNeckRoll
    );
    this.fLiveHeadPivotX = this.tmpX;
    this.fLiveHeadPivotY = this.tmpY;
    const totalHeadRoll = this.fLiveBodyRollAtNeck + this.fAzRad * 0.78;
    this.fCosHeadRoll = Math.cos(totalHeadRoll);
    this.fSinHeadRoll = Math.sin(totalHeadRoll);

    // 3. Shared expression scalars
    this.fOpenL = Math.max(0, Math.min(1.25, p.ParamEyeLOpen));
    this.fOpenR = Math.max(0, Math.min(1.25, p.ParamEyeROpen));
    this.fSmileL = Math.max(0, Math.min(1, p.ParamEyeLSmile));
    this.fSmileR = Math.max(0, Math.min(1, p.ParamEyeRSmile));
    this.fStarry = Math.max(0, Math.min(1, p.ParamEyeStarry));
    this.fEyeBlank = Math.max(0, Math.min(1, p.ParamEyeBlank ?? 0));
    this.fHasBlankEyeParts = this.partMap.has('eye_L_blank') || this.partMap.has('eye_R_blank');
    this.fHasDroolOpenPart = this.partMap.has('mouth_drool_open');
    this.fMouthOpen = Math.max(0, Math.min(1, p.ParamMouthOpenY));
    this.fMouthForm = Math.max(-1, Math.min(1, p.ParamMouthForm));
    this.fMouthFunnel = Math.max(0, Math.min(1, p.ParamMouthFunnel));
    this.fMouthPucker = Math.max(0, Math.min(1, p.ParamMouthPucker));
    this.fMouthX = Math.max(-1, Math.min(1, p.ParamMouthX));
    this.fMouthDrool = Math.max(0, Math.min(1, p.ParamMouthDrool ?? 0));
    this.fCheekPuff = Math.max(0, Math.min(1, p.ParamCheekPuff));

    this.fClosedFactorL = Math.max(
      this.fOpenL < 0.32 ? (0.32 - this.fOpenL) / 0.32 : 0,
      this.fSmileL > 0.76 && this.fOpenL < 0.45 ? (this.fSmileL - 0.76) / 0.24 : 0
    );
    this.fClosedFactorR = Math.max(
      this.fOpenR < 0.32 ? (0.32 - this.fOpenR) / 0.32 : 0,
      this.fSmileR > 0.76 && this.fOpenR < 0.45 ? (this.fSmileR - 0.76) / 0.24 : 0
    );

    const poutDriver = Math.max((this.fMouthPucker - 0.36) * 3.0, (this.fMouthFunnel - 0.50) * 3.0);
    this.fPoutBlend = Math.max(0, Math.min(1, (poutDriver - 0.28) / 0.28));
    this.fOpenAlpha = Math.max(0, Math.min(1, (this.fMouthOpen - 0.06) * 6.5));
    this.fMouthScaleX =
      0.86 + this.fMouthForm * 0.28 - this.fMouthFunnel * 0.32 - this.fMouthPucker * 0.38;
    this.fMouthScaleY =
      0.24 + this.fMouthOpen * 0.92 + this.fMouthFunnel * 0.24 - this.fMouthPucker * 0.16;
    this.fMouthShiftX = this.fMouthX * 7.5;
    this.fTailTravelActive = Math.abs(p.ParamTailSway) > 0.002;

    // Bust field (amplitudes in px, scaled by the rig's own amount)
    const bust = manifest.bust;
    const bustX = p.ParamBustX || 0;
    const bustY = p.ParamBustY || 0;
    if (bust && bust.amount > 0 && Math.abs(bustX) + Math.abs(bustY) > 1e-4) {
      const amt = Math.min(1.5, bust.amount);
      this.fBustActive = true;
      this.fBustLX = bust.left[0];
      this.fBustLY = bust.left[1];
      this.fBustRX = bust.right[0];
      this.fBustRY = bust.right[1];
      this.fBustRx = bust.radius[0];
      this.fBustRy = bust.radius[1];
      this.fBustInvRx = 1 / bust.radius[0];
      this.fBustInvRy = 1 / bust.radius[1];
      this.fBustDX = bustX * bust.radius[0] * 0.2 * amt;
      this.fBustDY = bustY * bust.radius[1] * 0.26 * amt;
      this.fBustSquash = bustY * 0.09 * amt;
    } else {
      this.fBustActive = false;
    }

    // 4. Shared 4x4 Bezier Warp Grids (computed once per deformed frame)
    this.faceWarpDx.fill(0);
    this.faceWarpDy.fill(0);
    const puffX = this.fCheekPuff * 12.0;
    const jawDrop = this.fMouthOpen * 5.8;
    const turnCheek = this.fAx * 6.2 * this.fHead9AxisParallaxScale;
    this.faceWarpDx[8] = -puffX + turnCheek * 0.65;
    this.faceWarpDx[9] = -puffX * 0.3 + turnCheek;
    this.faceWarpDx[10] = puffX * 0.3 + turnCheek;
    this.faceWarpDx[11] = puffX + turnCheek * 0.65;
    this.faceWarpDy[8] = this.fCheekPuff * 2.5;
    this.faceWarpDy[11] = this.fCheekPuff * 2.5;
    this.faceWarpDx[12] = -puffX * 0.4 + turnCheek * 0.22;
    this.faceWarpDx[13] = turnCheek * 0.18;
    this.faceWarpDx[14] = turnCheek * 0.18;
    this.faceWarpDx[15] = puffX * 0.4 + turnCheek * 0.22;
    this.faceWarpDy[13] = jawDrop;
    this.faceWarpDy[14] = jawDrop;

    this.backHairWarpDx.fill(0);
    this.backHairWarpDy.fill(0);
    const s1 = p.ParamHairBack1 * (this.fHasLayeredBackHair ? 10 : 19);
    const s2 = p.ParamHairBack2 * (this.fHasLayeredBackHair ? 20 : 36);
    const breathSpread = this.fBreath * (this.fHasLayeredBackHair ? 3.2 : 5.2);
    for (let c = 0; c < 4; c++) {
      const side = (c - 1.5) / 1.5;
      this.backHairWarpDx[4 + c] = s1 * 0.5;
      this.backHairWarpDx[8 + c] = s1 * 0.95 + side * breathSpread * 0.5;
      this.backHairWarpDx[12 + c] = s2 + side * breathSpread;
      this.backHairWarpDy[8 + c] = -Math.abs(s1) * 0.14;
      this.backHairWarpDy[12 + c] = -Math.abs(s2) * 0.19;
    }

    this.skirtWarpDx.fill(0);
    this.skirtWarpDy.fill(0);
    const sMid = p.ParamSkirtSway;
    const sHem = p.ParamSkirtSway2 ?? p.ParamSkirtSway;
    const sShear = sHem - sMid;
    const smoothAbsMid = Math.sqrt(sMid * sMid + 0.08) - Math.sqrt(0.08);
    const smoothAbsHem = Math.sqrt(sHem * sHem + 0.08) - Math.sqrt(0.08);
    const swayRow1 = sMid * 9.0;
    const swayRow2 = sMid * 17.0 + sHem * 8.0;
    const swayRow3 = sMid * 12.0 + sHem * 28.0;
    const flareMid = smoothAbsMid * 8.5 + this.fBreath * 2.2;
    const flareHem = smoothAbsHem * 16.5 + this.fBreath * 4.2;
    for (let c = 0; c < 4; c++) {
      const side = (c - 1.5) / 1.5;
      const leewardBoost = 1.0 + Math.max(0, side * sHem) * 0.24;
      const pleatRippleY =
        Math.sin(timeSec * 2.4 + c * 1.15 - sHem * 1.4) * (1.2 + smoothAbsHem * 2.6);
      this.skirtWarpDx[4 + c] = swayRow1 + side * flareMid * 0.35;
      this.skirtWarpDx[8 + c] = swayRow2 * (0.94 + 0.06 * leewardBoost) + side * flareMid * 0.85;
      this.skirtWarpDx[12 + c] = swayRow3 * leewardBoost + side * flareHem + sShear * 4.5 * Math.abs(side);
      this.skirtWarpDy[4 + c] = -smoothAbsMid * 1.2 - side * sMid * 1.4;
      this.skirtWarpDy[8 + c] =
        -smoothAbsMid * 3.2 - side * (sMid * 2.6 + sHem * 1.6) + pleatRippleY * 0.45;
      this.skirtWarpDy[12 + c] =
        -smoothAbsHem * 7.8 - side * (sHem * 6.8 + sShear * 3.2) + pleatRippleY;
    }

    // Independent Inner White Ruffled Petticoat 4x4 Bezier Field
    // (decoupled softer/lagging sway vs outer dark skirt; shared by front petticoat & rear lining for zero inner seam)
    this.petticoatWarpDx.fill(0);
    this.petticoatWarpDy.fill(0);
    const pMid = p.ParamPetticoatSway ?? p.ParamSkirtSway * 0.7;
    const pHem = p.ParamPetticoatSway2 ?? p.ParamSkirtSway2 * 0.7;
    const pShear = pHem - pMid;
    const smoothAbsPMid = Math.sqrt(pMid * pMid + 0.07) - Math.sqrt(0.07);
    const smoothAbsPHem = Math.sqrt(pHem * pHem + 0.07) - Math.sqrt(0.07);
    const pRow1 = pMid * 6.2;
    const pRow2 = pMid * 11.5 + pHem * 6.0;
    const pRow3 = pMid * 8.2 + pHem * 19.8;
    const pFlareMid = smoothAbsPMid * 5.8 + this.fBreath * 1.8;
    const pFlareHem = smoothAbsPHem * 11.6 + this.fBreath * 3.4;
    for (let c = 0; c < 4; c++) {
      const side = (c - 1.5) / 1.5;
      const leewardBoost = 1.0 + Math.max(0, side * pHem) * 0.22;
      const ruffleWaveY =
        Math.sin(timeSec * 3.05 + c * 1.55 + 1.1 - pHem * 1.8) * (1.35 + smoothAbsPHem * 2.4);
      this.petticoatWarpDx[4 + c] = pRow1 + side * pFlareMid * 0.32;
      this.petticoatWarpDx[8 + c] = pRow2 * (0.94 + 0.06 * leewardBoost) + side * pFlareMid * 0.82;
      this.petticoatWarpDx[12 + c] = pRow3 * leewardBoost + side * pFlareHem + pShear * 3.6 * Math.abs(side);
      this.petticoatWarpDy[4 + c] = -smoothAbsPMid * 0.85 - side * pMid * 1.0;
      this.petticoatWarpDy[8 + c] =
        -smoothAbsPMid * 2.2 - side * (pMid * 1.9 + pHem * 1.2) + ruffleWaveY * 0.45;
      this.petticoatWarpDy[12 + c] =
        -smoothAbsPHem * 5.4 - side * (pHem * 4.8 + pShear * 2.4) + ruffleWaveY;
    }

    // 5. Evaluate data-driven 9-axis group Bezier warp grids once per deformed frame
    for (let gi = 0; gi < this.head9AxisGroups.length; gi++) {
      const grp = this.head9AxisGroups[gi];
      if (!active9Axis) {
        grp.active = false;
      } else {
        grp.active = interpolateHead9AxisGridInto(
          grp.gridSet,
          this.fAx,
          this.fAy,
          grp.liveDx,
          grp.liveDy
        );
      }
    }
  }

  private deformPart(part: LoadedPart, p: ParamValues, anchors: UnifiedRigAnchors): void {
    const role = part.role;
    const base = part.basePositions;
    const dst = part.deformedPositions;
    const uvs = part.uvs;
    const b = part.meta.bounds;

    const ax = this.fAx;
    const ay = this.fAy;
    const azRad = this.fAzRad;
    const bx = this.fBx;
    const bzRad = this.fBzRad;
    const breath = this.fBreath;
    const openL = this.fOpenL;
    const openR = this.fOpenR;
    const smileL = this.fSmileL;
    const smileR = this.fSmileR;
    const starry = this.fStarry;
    const mouthOpen = this.fMouthOpen;
    const mouthForm = this.fMouthForm;
    const mouthFunnel = this.fMouthFunnel;
    const mouthPucker = this.fMouthPucker;
    const mouthX = this.fMouthX;
    const cheekPuff = this.fCheekPuff;
    const timeSec = this.fTimeSec;

    let opacity = part.meta.opacity;
    let ledGlow = 0;
    let cheekBlush = 0;
    let sparkleBoost = 0;

    const isLeftPart = part.sideSign >= 0;
    const eyeClosedF = isLeftPart ? this.fClosedFactorL : this.fClosedFactorR;

    if (role === PartRole.EYE_CLOSED) {
      const closedBase = part.meta.opacity > 0.001 ? part.meta.opacity : 1.0;
      opacity = closedBase * Math.min(1, eyeClosedF);
    } else if (role === PartRole.EYE_BLANK) {
      const blankBase = part.meta.opacity > 0.001 ? part.meta.opacity : 1.0;
      const eyeOpenVal = isLeftPart ? openL : openR;
      const closeFade = eyeOpenVal < 0.16 ? Math.max(0, (eyeOpenVal - 0.04) / 0.12) : 1;
      opacity = blankBase * this.fEyeBlank * Math.max(0, 1 - eyeClosedF * 1.15) * closeFade;
    } else if (
      role === PartRole.EYE_IRIS ||
      role === PartRole.EYE_HIGHLIGHT_MAIN ||
      role === PartRole.EYE_HIGHLIGHT_SUB
    ) {
      const eyeOpenVal = isLeftPart ? openL : openR;
      const closeFade = eyeOpenVal < 0.16 ? Math.max(0, (eyeOpenVal - 0.04) / 0.12) : 1;
      opacity *=
        Math.max(0, 1 - eyeClosedF * 1.15) *
        closeFade *
        Math.max(0, 1 - this.fEyeBlank * 1.25);
    } else if (
      role === PartRole.EYE_SCLERA ||
      role === PartRole.EYE_LASHES_UPPER ||
      role === PartRole.EYE_LASHES_LOWER ||
      role === PartRole.EYE_GENERIC
    ) {
      const eyeOpenVal = isLeftPart ? openL : openR;
      const closeFade = eyeOpenVal < 0.16 ? Math.max(0, (eyeOpenVal - 0.04) / 0.12) : 1;
      const blankFade = this.fHasBlankEyeParts ? Math.max(0, 1 - this.fEyeBlank * 1.18) : 1;
      opacity *= Math.max(0, 1 - eyeClosedF * 1.15) * closeFade * blankFade;
    } else if (role === PartRole.EYE_STARRY) {
      // Support rigs (like Dafeiyu) where eye_*_starry defaults to opacity: 0 in manifest
      const starryBase = part.meta.opacity > 0.001 ? part.meta.opacity : 1.0;
      const eyeOpenVal = isLeftPart ? openL : openR;
      const closeFade = eyeOpenVal < 0.16 ? Math.max(0, (eyeOpenVal - 0.04) / 0.12) : 1;
      opacity =
        starryBase *
        starry *
        Math.max(0, 1 - eyeClosedF * 1.2) *
        closeFade *
        Math.max(0, 1 - this.fEyeBlank * 1.3);
    } else if (role === PartRole.EYE_CREASE) {
      opacity *= Math.max(0.28, 1 - eyeClosedF * 0.7) * Math.max(0, 1 - this.fEyeBlank * 1.15);
    }

    if (role === PartRole.MOUTH_CLOSED) {
      opacity *= Math.max(0, Math.min(1, 1 - (mouthOpen - 0.04) * 7.0));
    } else if (role === PartRole.MOUTH_POUT) {
      opacity *= this.fOpenAlpha * this.fPoutBlend;
    } else if (role === PartRole.MOUTH_CAVITY || role === PartRole.MOUTH_TONGUE) {
      const droolSwap = this.fHasDroolOpenPart ? Math.max(0, 1 - this.fMouthDrool * 1.25) : 1;
      opacity *= this.fOpenAlpha * (1 - this.fPoutBlend) * droolSwap;
    } else if (role === PartRole.MOUTH_TEETH) {
      const droolSwap = this.fHasDroolOpenPart ? Math.max(0, 1 - this.fMouthDrool * 1.25) : 1;
      opacity *=
        this.fOpenAlpha *
        (1 - this.fPoutBlend) *
        Math.max(0.18, 1 - mouthPucker * 0.65 - mouthFunnel * 0.35) *
        droolSwap;
    } else if (role === PartRole.MOUTH_DROOL_OPEN) {
      const openBase = part.meta.opacity > 0.001 ? part.meta.opacity : 1.0;
      opacity = openBase * this.fOpenAlpha * (1 - this.fPoutBlend) * this.fMouthDrool;
    } else if (role === PartRole.MOUTH_DROOL) {
      const droolBase = part.meta.opacity > 0.001 ? part.meta.opacity : 1.0;
      opacity = droolBase * this.fMouthDrool * Math.max(0.35, 1 - this.fPoutBlend * 0.65);
    } else if (role === PartRole.MOUTH_GENERIC) {
      opacity *= Math.max(0.15, this.fOpenAlpha);
    }

    // STRICT: Only rigs with cybernetic LED capability emit cat-ear LED glow (fluffy ears & fins never do)
    if (role === PartRole.CAT_EAR && this.manifest?.capabilities.ledGlow) {
      ledGlow = Math.max(0, (p.ParamCatEarGlow - 0.45) * 0.95);
    }
    if (role === PartRole.BUTTERFLY) {
      sparkleBoost = 0.25 + (smileL + smileR) * 0.2 + Math.abs(p.ParamCatEarBounce) * 0.35;
    }
    if (role === PartRole.FACE_BASE) {
      // Avoid double-stacking shader cheek blush on rigs that already provide dedicated blush_L/R parts
      const hasDedicatedBlush = this.partMap.has('blush_L') || this.partMap.has('blush_R');
      cheekBlush = hasDedicatedBlush ? 0 : Math.max(0, p.ParamCheek);
    }
    if (role === PartRole.BLUSH) {
      opacity *= Math.max(0.15, Math.min(0.88, 0.2 + p.ParamCheek * 0.68));
    }
    if (role === PartRole.BROW) {
      // 白眼 / 流口水表情期间平滑隐藏眉毛，还原纯白放空眼效果
      opacity *= Math.max(0, 1 - this.fEyeBlank * 1.25);
    }
    if (
      role === PartRole.EYE_HIGHLIGHT_MAIN ||
      role === PartRole.EYE_HIGHLIGHT_SUB ||
      role === PartRole.EYE_STARRY
    ) {
      sparkleBoost = 0.7 + (smileL + smileR) * 0.35 + starry * 0.45;
    } else if (part.isIrisGlow) {
      sparkleBoost = 0.42 + (smileL + smileR) * 0.25 + starry * 0.35;
    } else if (part.isTailGlow) {
      sparkleBoost = 0.22 + Math.abs(p.ParamTailSway) * 0.25;
    }
    if (role === PartRole.NECK_SHADOW) {
      opacity *= Math.max(0.35, Math.min(1.0, 0.72 - ay * 0.35));
    }
    if (part.meta.angleOpacity) {
      opacity *= evaluateAngleOpacity(
        part.meta.angleOpacity,
        p.ParamAngleX,
        p.ParamAngleY,
        this.fHead9AxisActive
      );
    }

    const rootX = part.rootX;
    const rootY = part.rootY;
    const boxCx = b.x + b.w * 0.5;
    const boxCy = b.y + b.h * 0.5;
    const strandLag = part.hashPhase * 0.14;
    const tailSpine = anchors.tailSpine;

    // Precompute unified shoulder/fin/headdress/hair parent anchors for zero-seam sub-parts
    const isLeftArm = part.sideSign >= 0;
    const armShX = isLeftArm
      ? anchors.hasArmL ? anchors.armLRootX : rootX
      : anchors.hasArmR ? anchors.armRRootX : rootX;
    const armShY = isLeftArm
      ? anchors.hasArmL ? anchors.armLRootY : rootY
      : anchors.hasArmR ? anchors.armRRootY : rootY;
    const armTopY = isLeftArm
      ? anchors.hasArmL ? anchors.armLTopY : b.y
      : anchors.hasArmR ? anchors.armRTopY : b.y;
    const armH = isLeftArm
      ? anchors.hasArmL ? anchors.armLH : Math.max(1, b.h)
      : anchors.hasArmR ? anchors.armRH : Math.max(1, b.h);

    const sideParentRootX = isLeftPart
      ? anchors.hasSideHairL ? anchors.sideHairLRootX : rootX
      : anchors.hasSideHairR ? anchors.sideHairRRootX : rootX;
    const sideParentRootY = isLeftPart
      ? anchors.hasSideHairL ? anchors.sideHairLRootY : rootY
      : anchors.hasSideHairR ? anchors.sideHairRRootY : rootY;
    const sideParentTopY = isLeftPart
      ? anchors.hasSideHairL ? anchors.sideHairLTopY : b.y
      : anchors.hasSideHairR ? anchors.sideHairRTopY : b.y;
    const sideParentH = isLeftPart
      ? anchors.hasSideHairL ? anchors.sideHairLH : Math.max(1, b.h)
      : anchors.hasSideHairR ? anchors.sideHairRH : Math.max(1, b.h);

    const finRootX =
      role === PartRole.HEAD_FIN
        ? isLeftPart
          ? anchors.hasHeadFinL ? anchors.headFinLRootX : rootX
          : anchors.hasHeadFinR ? anchors.headFinRRootX : rootX
        : rootX;
    const finRootY =
      role === PartRole.HEAD_FIN
        ? isLeftPart
          ? anchors.hasHeadFinL ? anchors.headFinLRootY : rootY
          : anchors.hasHeadFinR ? anchors.headFinRRootY : rootY
        : rootY;

    const hdRootX = !part.isBowHead && anchors.hasHeaddressBase ? anchors.headdressRootX : rootX;
    const hdRootY = !part.isBowHead && anchors.hasHeaddressBase ? anchors.headdressRootY : rootY;

    const bustSoft = this.fBustActive && part.bustMode === BustMode.SOFT;
    let bustRigidDx = 0;
    let bustRigidDy = 0;
    if (this.fBustActive && part.bustMode === BustMode.RIGID) {
      this.applyBustFieldInPlace(part.bustAnchorX, part.bustAnchorY);
      bustRigidDx = (this.tmpX - part.bustAnchorX) * 0.8;
      bustRigidDy = (this.tmpY - part.bustAnchorY) * 0.8;
    }

    const h9Group =
      this.fHead9AxisActive && part.head9AxisGroupIndex >= 0
        ? this.head9AxisGroups[part.head9AxisGroupIndex]
        : null;
    const h9GroupActive = h9Group !== null && h9Group.active;
    const h9PartActive =
      this.fHead9AxisActive &&
      part.head9AxisPartGrid !== null &&
      interpolateHead9AxisGridInto(
        part.head9AxisPartGrid,
        this.fAx,
        this.fAy,
        this.h9PartDx,
        this.h9PartDy
      );
    const hasH9Warp = h9GroupActive || h9PartActive;

    for (let i = 0; i < base.length; i += 2) {
      const bx0 = base[i];
      const by0 = base[i + 1];
      const u = uvs[i];
      const v = uvs[i + 1];

      let x = bx0;
      let y = by0;
      if (bustSoft) {
        this.applyBustFieldInPlace(bx0, by0);
        x = this.tmpX;
        y = this.tmpY;
      } else {
        x += bustRigidDx;
        y += bustRigidDy;
      }

      switch (role) {
        case PartRole.BODY_INNER: {
          if (by0 < this.fNeckCollarY) {
            this.applyNeckDeformInPlace(x, y);
            x = this.tmpX;
            y = this.tmpY;
          } else {
            const chestBell = Math.sin(
              Math.min(1, Math.max(0, (by0 - this.fNeckCollarY) / 240)) * Math.PI
            );
            x += (u - 0.5) * chestBell * breath * 4.8;
            this.evalBodyPointInPlace(x, y, 1.0, true);
            x = this.tmpX;
            y = this.tmpY;
          }
          break;
        }
        case PartRole.BODY_GENERIC: {
          if (part.isNeckSubPart && by0 < this.fNeckCollarY) {
            this.applyNeckDeformInPlace(x, y);
            x = this.tmpX;
            y = this.tmpY;
          } else {
            const chestBell = Math.sin(Math.min(1, Math.max(0, v)) * Math.PI);
            x += (u - 0.5) * chestBell * breath * 3.8;
            this.evalBodyPointInPlace(x, y, 1.0, true);
            x = this.tmpX;
            y = this.tmpY;
          }
          break;
        }
        case PartRole.JACKET_TORSO: {
          const lapelSpread =
            (u - 0.5) * (breath * 7.8 + Math.abs(bx) * 3.5) * (0.35 + v * 0.65);
          const hemFloat = p.ParamSkirtSway * 7.0 * v * Math.sqrt(v);
          x += lapelSpread + hemFloat;
          this.evalBodyPointInPlace(x, y, 1.1, true);
          x = this.tmpX;
          y = this.tmpY;
          break;
        }
        case PartRole.BODY_CHEST: {
          if (by0 < this.fNeckCollarY) {
            const distNeckX = Math.abs(bx0 - this.fNeckBase0X);
            const neckWidthMask = 1 - Math.max(0, Math.min(1, (distNeckX - 30) / 26));
            if (neckWidthMask <= 0.001) {
              this.evalBodyPointInPlace(x, y, 1.0, true, 1.0);
              x = this.tmpX;
              y = this.tmpY;
            } else if (neckWidthMask >= 0.999) {
              this.applyNeckDeformInPlace(x, y);
              x = this.tmpX;
              y = this.tmpY;
            } else {
              this.applyNeckDeformInPlace(x, y);
              const nx = this.tmpX;
              const ny = this.tmpY;
              this.evalBodyPointInPlace(x, y, 1.0, true, 1.0);
              x = this.tmpX + (nx - this.tmpX) * neckWidthMask;
              y = this.tmpY + (ny - this.tmpY) * neckWidthMask;
            }
          } else {
            const chestBell = Math.sin(
              Math.min(1, Math.max(0, (by0 - this.fNeckCollarY) / 155)) * Math.PI
            );
            x += (u - 0.5) * chestBell * breath * 5.2;
            y -= chestBell * (breath * 2.8 + this.fChestPitch * 2.2);
            const chestParallax = 1.0 + 0.045 * Math.min(1, Math.max(0, (by0 - this.fNeckCollarY) / 130));
            this.evalBodyPointInPlace(x, y, chestParallax, true, 1.0);
            x = this.tmpX;
            y = this.tmpY;
          }
          break;
        }
        case PartRole.BODY_ABDOMEN: {
          const waistBell = Math.sin(v * Math.PI);
          x += (u - 0.5) * waistBell * breath * 2.0;
          this.evalBodyPointInPlace(x, y, 0.98, true, 0.18);
          x = this.tmpX;
          y = this.tmpY;
          break;
        }
        case PartRole.SKIRT_PLEATED: {
          const isOuterBack = part.meta.id === 'skirt_pleated_back';
          const skFront = isOuterBack ? this.partMap.get('skirt_pleated') : null;
          if (skFront) {
            const sb = skFront.meta.bounds;
            const su = Math.max(0, Math.min(1, (x - sb.x) / Math.max(1, sb.w)));
            const sv = Math.max(0, Math.min(1, (y - sb.y) / Math.max(1, sb.h)));
            evalCubicWarpDeltaInto(su, sv, this.skirtWarpDx, this.skirtWarpDy, this.warpOut);
          } else {
            evalCubicWarpDeltaInto(u, v, this.skirtWarpDx, this.skirtWarpDy, this.warpOut);
          }
          x += this.warpOut[0];
          y += this.warpOut[1];
          this.evalBodyPointInPlace(x, y, isOuterBack ? 1.03 : 1.05, true, 0);
          x = this.tmpX;
          y = this.tmpY;
          break;
        }
        case PartRole.SKIRT_BACK: {
          // 里层白色荷叶裙（前白裙 skirt_petticoat_front + 后白裙 skirt_back）共享独立的内衬白裙形变场：
          // 1) 与外层深蓝裙(skirt_pleated)物理完全分离，呈现外裙先甩、白衬裙慢半拍轻盈余振的层次拆分效果；
          // 2) 前白裙与后白裙统一映射到前白裙坐标场，确保里层前后严密咬合、零内部破口；
          // 3) 保持腰头贴合腹部不变，下沿平滑收窄（左翼多收拢藏于深蓝长摆内侧，且动态兜住最左翼防大幅甩动穿帮）。
          const pfPart = this.partMap.get('skirt_petticoat_front');
          if (pfPart) {
            const pb = pfPart.meta.bounds;
            const wu = Math.max(0, Math.min(1, (x - pb.x) / Math.max(1, pb.w)));
            const wv = Math.max(0, Math.min(1, (y - pb.y) / Math.max(1, pb.h)));
            const waistCenterX = pb.x + pb.w * 0.502;
            const isLeftWing = x < waistCenterX;
            const taperRate = isLeftWing ? 0.25 : 0.14;
            const hemTaper = 1 - taperRate * Math.pow(wv, 0.92);
            x = waistCenterX + (x - waistCenterX) * hemTaper;
            evalCubicWarpDeltaInto(wu, wv, this.petticoatWarpDx, this.petticoatWarpDy, this.warpOut);
            let dx = this.warpOut[0];
            const dy = this.warpOut[1];

            // 当大幅晃动产生相位差时，外层长摆会自然兜住内衬最外侧翼缘，防止从左右边缘探出
            const skPart = this.partMap.get('skirt_pleated');
            if (skPart) {
              const sb = skPart.meta.bounds;
              const su = Math.max(0, Math.min(1, (x - sb.x) / Math.max(1, sb.w)));
              const sv = Math.max(0, Math.min(1, (y - sb.y) / Math.max(1, sb.h)));
              evalCubicWarpDeltaInto(su, sv, this.skirtWarpDx, this.skirtWarpDy, this.warpOut);
              const outerDx = this.warpOut[0];
              if (wu < 0.36 && outerDx > dx) {
                const leftMask = Math.pow((0.36 - wu) / 0.36, 1.2);
                dx += (outerDx - dx) * leftMask * 0.85;
              } else if (wu > 0.72 && outerDx < dx) {
                const rightMask = Math.pow((wu - 0.72) / 0.28, 1.35);
                dx += (outerDx - dx) * rightMask * 0.72;
              }
            }
            x += dx;
            y += dy;
          } else {
            evalCubicWarpDeltaInto(u, v, this.petticoatWarpDx, this.petticoatWarpDy, this.warpOut);
            x += this.warpOut[0];
            y += this.warpOut[1];
          }
          const isFrontPetticoat = part.meta.id === 'skirt_petticoat_front';
          this.evalBodyPointInPlace(x, y, isFrontPetticoat ? 1.01 : 0.97, true, 0);
          x = this.tmpX;
          y = this.tmpY;
          break;
        }
        case PartRole.COAT_FLAP: {
          const tipPow = Math.pow(v, 1.55);
          const sideSign = isLeftPart ? 1 : -1;
          x += (p.ParamSkirtSway * 14 + p.ParamRibbonSway * 22) * tipPow + sideSign * breath * 2.2 * tipPow;
          y -= Math.abs(p.ParamRibbonSway) * 4.2 * tipPow;
          this.rotate2DInPlace(
            x,
            y,
            rootX,
            rootY,
            (p.ParamSkirtSway * 0.06 + p.ParamRibbonSway * 0.08) * Math.min(1, v * 1.4)
          );
          this.evalBodyPointInPlace(this.tmpX, this.tmpY, isLeftPart ? 0.92 : 1.03, true, 0);
          x = this.tmpX;
          y = this.tmpY;
          break;
        }
        case PartRole.CAT_TAIL: {
          const idleWag = Math.sin(timeSec * 2.05) * 0.11 + Math.sin(timeSec * 3.7) * 0.03;
          const swayAngle = idleWag + p.ParamSkirtSway * 0.16 + p.ParamRibbonSway * 0.14;
          const tipPow = Math.pow(v, 1.45);
          x += (Math.sin(timeSec * 2.05 - v * 1.4) * 14 + p.ParamRibbonSway * 26) * tipPow;
          y -= Math.abs(swayAngle) * 12 * tipPow;
          this.rotate2DInPlace(x, y, rootX, rootY, swayAngle);
          this.evalBodyPointInPlace(this.tmpX, this.tmpY, 0.88, false, 0);
          x = this.tmpX;
          y = this.tmpY;
          break;
        }
        case PartRole.STAR_CHARM: {
          const id = part.meta.id;
          const pinX = rootX;
          const pinY = rootY;
          let livePinX = pinX;
          let livePinY = pinY;
          let swingRad = 0;
          let restTiltRad = 0;
          let phase = 0;
          let extraChainBendX = 0;

          if (
            id === 'star_charm_skirt_L' ||
            id === 'star_charm_skirt_R_chain' ||
            id === 'star_charm_skirt_R_tip'
          ) {
            const skPart = this.partMap.get('skirt_pleated');
            if (skPart) {
              const sb = skPart.meta.bounds;
              const su = Math.max(0, Math.min(1, (pinX - sb.x) / Math.max(1, sb.w)));
              const sv = Math.max(0, Math.min(1, (pinY - sb.y) / Math.max(1, sb.h)));
              evalCubicWarpDeltaInto(su, sv, this.skirtWarpDx, this.skirtWarpDy, this.warpOut);
              this.evalBodyPointInPlace(pinX + this.warpOut[0], pinY + this.warpOut[1], 1.05, true, 0);
            } else {
              this.evalBodyPointInPlace(pinX, pinY, 1.05, true, 0);
            }
            livePinX = this.tmpX;
            livePinY = this.tmpY;
            const isBig = id === 'star_charm_skirt_L';
            const isTip = id === 'star_charm_skirt_R_tip';
            if (isTip) {
              restTiltRad = 0;
              phase = 2.1;
              const ambient = Math.sin(timeSec * 2.35 + phase) * 0.022;
              swingRad = -(p.ParamCharmSkirtSway ?? 0) * 0.44 + ambient;
            } else {
              phase = isBig ? 0.4 : 1.25;
              const amp = isBig ? 0.24 : 0.28;
              const ambient = Math.sin(timeSec * (isBig ? 2.15 : 2.7) + phase) * 0.045;
              swingRad = (p.ParamRibbonSway * 0.72 + p.ParamSkirtSway * 0.42) * amp - bzRad * 0.38 + ambient;
            }
          } else if (id === 'star_charm_flap_L') {
            const flPart = this.partMap.get('coat_flap_L');
            if (flPart) {
              const fb = flPart.meta.bounds;
              const fv = Math.max(0, Math.min(1, (pinY - fb.y) / Math.max(1, fb.h)));
              const fTipPow = Math.pow(fv, 1.55);
              const px = pinX + (p.ParamSkirtSway * 14 + p.ParamRibbonSway * 22) * fTipPow + breath * 2.2 * fTipPow;
              const py = pinY - Math.abs(p.ParamRibbonSway) * 4.2 * fTipPow;
              this.rotate2DInPlace(
                px,
                py,
                flPart.rootX,
                flPart.rootY,
                (p.ParamSkirtSway * 0.06 + p.ParamRibbonSway * 0.08) * Math.min(1, fv * 1.4)
              );
              this.evalBodyPointInPlace(this.tmpX, this.tmpY, 0.92, true, 0);
            } else {
              this.evalBodyPointInPlace(pinX, pinY, 0.92, true, 0);
            }
            livePinX = this.tmpX;
            livePinY = this.tmpY;
            phase = 3.3;
            const ambient = Math.sin(timeSec * 2.55 + phase) * 0.05;
            swingRad = (p.ParamRibbonSway * 0.85 + p.ParamSkirtSway * 0.35) * 0.32 - bzRad * 0.42 + ambient;
          } else if (id === 'star_charm_garter_R' || id === 'star_charm_sock_R') {
            const legPart = this.partMap.get('leg_R');
            if (legPart) {
              this.evalLegPointInPlace(pinX, pinY, false, legPart);
            } else {
              this.evalBodyPointInPlace(pinX, pinY, 0.96, false, 0);
            }
            livePinX = this.tmpX;
            livePinY = this.tmpY;
            const isSock = id === 'star_charm_sock_R';
            if (isSock) restTiltRad = 0;
            phase = isSock ? 6.1 : 1.7;
            const charmLeg = p.ParamCharmLegSway ?? 0;
            const ambient = Math.sin(timeSec * (isSock ? 2.75 : 2.55) + phase) * (isSock ? 0.022 : 0.018);
            swingRad = -charmLeg * (isSock ? 0.50 : 0.45) + ambient;
            if (isSock) {
              extraChainBendX = (charmLeg * 4.6 + Math.sin(timeSec * 2.75 + phase - 0.5) * 0.6) * Math.pow(v, 1.8);
            }
          } else {
            const isLeftRib = id === 'star_charm_ribbon_L';
            restTiltRad = 0;
            const ribPart = this.partMap.get(isLeftRib ? 'ribbon_L' : 'ribbon_R');
            if (ribPart) {
              const rb = ribPart.meta.bounds;
              const rv = Math.max(0, Math.min(1, (pinY - rb.y) / Math.max(1, rb.h)));
              const rTipPow = Math.pow(rv, 1.35);
              const asym = isLeftRib ? 1.06 : 0.94;
              const px = pinX + (Math.sin(rv * Math.PI) * p.ParamSkirtSway * 10 + p.ParamRibbonSway * 34 * rTipPow) * asym;
              const py = pinY - Math.abs(p.ParamRibbonSway) * 6.5 * rTipPow;
              this.rotate2DInPlace(px, py, ribPart.rootX, ribPart.rootY, p.ParamRibbonSway * 0.16 * asym);
              this.evalBodyPointInPlace(this.tmpX, this.tmpY, 0.96, true, 0);
            } else {
              this.evalBodyPointInPlace(pinX, pinY, 0.96, true, 0);
            }
            livePinX = this.tmpX;
            livePinY = this.tmpY;
            phase = isLeftRib ? 4.4 : 5.2;
            const asym = isLeftRib ? 1.06 : 0.94;
            const ambient = Math.sin(timeSec * (isLeftRib ? 2.25 : 2.05) + phase) * 0.026;
            swingRad = -(p.ParamCharmRibbonSway ?? 0) * 0.48 * asym + ambient;
          }

          this.rotate2DInPlace(x - pinX, y - pinY, 0, 0, restTiltRad + swingRad);
          x = livePinX + this.tmpX + extraChainBendX;
          y = livePinY + this.tmpY;
          sparkleBoost = 0.22 + 0.14 * Math.sin(timeSec * 3.1 + phase);
          break;
        }
        case PartRole.CLOTH_SWAY: {
          // Ride the EXACT unified 4x4 Bezier skirt cloth field so panels, gold trim,
          // petticoats, apron, frills, and whale badge stay 100% locked with zero sliding!
          if (anchors.hasSkirtBounds) {
            const su = Math.max(0, Math.min(1, (bx0 - anchors.skirtX) / anchors.skirtW));
            const sv = Math.max(0, Math.min(1, (by0 - anchors.skirtY) / anchors.skirtH));
            evalCubicWarpDeltaInto(su, sv, this.skirtWarpDx, this.skirtWarpDy, this.warpOut);
            const panelMult = part.isSkirtPanel ? 1 + strandLag * 0.35 : 1.0;
            x += this.warpOut[0] * panelMult;
            y += this.warpOut[1];
            if (part.isSkirtRibbon) {
              const tipPow = v * Math.sqrt(v);
              x += p.ParamRibbonSway * 10 * tipPow;
              y -= Math.abs(p.ParamRibbonSway) * 2.5 * tipPow;
            }
          } else {
            const midW = Math.sin(v * Math.PI * 0.85);
            const tipPow = v * Math.sqrt(v);
            x += p.ParamSkirtSway * (18 * midW + 26 * tipPow) + p.ParamRibbonSway * 8 * tipPow;
            y -= Math.abs(p.ParamSkirtSway) * 5.2 * tipPow;
          }
          this.evalBodyPointInPlace(x, y, 1.05, true, 0);
          x = this.tmpX;
          y = this.tmpY;
          break;
        }
        case PartRole.STRAP: {
          const isLeft = part.sideSign >= 0;
          const tipPow = Math.pow(v, 1.55);
          x += p.ParamRibbonSway * 22 * tipPow + (isLeft ? 1 : -1) * breath * 2.2 * tipPow;
          y -= Math.abs(p.ParamRibbonSway) * 4.5 * tipPow;
          this.rotate2DInPlace(x, y, rootX, rootY, p.ParamRibbonSway * 0.12);
          this.evalBodyPointInPlace(this.tmpX, this.tmpY, 1.14, true);
          x = this.tmpX;
          y = this.tmpY;
          break;
        }
        case PartRole.HIP_POUCH: {
          const pouchWeight = Math.min(1, v / 0.42);
          const ribbonExtra = Math.pow(Math.max(0, (v - 0.32) / 0.68), 1.45);
          x += p.ParamSkirtSway * 14 * pouchWeight + p.ParamRibbonSway * 32 * ribbonExtra;
          y -= Math.abs(p.ParamRibbonSway) * 5.5 * ribbonExtra;
          this.rotate2DInPlace(
            x,
            y,
            rootX,
            rootY,
            p.ParamSkirtSway * 0.08 + p.ParamRibbonSway * 0.09
          );
          this.evalBodyPointInPlace(this.tmpX, this.tmpY, 1.12, true);
          x = this.tmpX;
          y = this.tmpY;
          break;
        }
        case PartRole.WAIST_RIBBON: {
          const midW = Math.sin(v * Math.PI * 0.85);
          const tipPow = Math.pow(Math.max(0, (v - 0.16) / 0.84), 1.45);
          x +=
            (p.ParamSkirtSway * 16 * midW + p.ParamRibbonSway * 38 * tipPow + breath * 3.0 * tipPow) *
            (1 + strandLag * 0.25);
          y -= Math.abs(p.ParamRibbonSway) * 7.5 * tipPow;
          this.rotate2DInPlace(
            x,
            y,
            rootX,
            rootY,
            p.ParamSkirtSway * 0.06 + p.ParamRibbonSway * 0.13
          );
          this.evalBodyPointInPlace(this.tmpX, this.tmpY, 1.09, true);
          x = this.tmpX;
          y = this.tmpY;
          break;
        }
        case PartRole.RIBBON: {
          const asym = part.meta.id === 'ribbon_L' ? 1.06 : part.meta.id === 'ribbon_R' ? 0.94 : 1 + strandLag * 0.25;
          const tipPow = Math.pow(v, 1.35);
          x += (Math.sin(v * Math.PI) * p.ParamSkirtSway * 10 + p.ParamRibbonSway * 34 * tipPow) * asym;
          y -= Math.abs(p.ParamRibbonSway) * 6.5 * tipPow;
          this.rotate2DInPlace(x, y, rootX, rootY, p.ParamRibbonSway * 0.16 * asym);
          this.evalBodyPointInPlace(this.tmpX, this.tmpY, 0.96, true, 0);
          x = this.tmpX;
          y = this.tmpY;
          break;
        }
        case PartRole.WHALE_TAIL: {
          // Continuous 3-stage S-wave along the shared tail spine across base/mid_1/mid_2/fin_L/fin_R/glow
          // (exact continuity at every overlapping pixel — zero seam, zero glow drift!)
          const proj =
            (x - tailSpine.rootX) * tailSpine.dirX + (y - tailSpine.rootY) * tailSpine.dirY;
          const s = Math.max(0, Math.min(1, proj / tailSpine.maxProj));
          const wave1 = Math.sin(s * Math.PI * 1.15);
          const sTip = Math.pow(s, 1.55);
          const travelingWave = this.fTailTravelActive
            ? Math.sin(s * Math.PI * 1.75 - timeSec * 2.1) *
              (2.6 + Math.abs(p.ParamTailSway) * 5.5) *
              s
            : 0;
          const amp1 = (p.ParamTailSway * 22 + bx * 8.0) * wave1;
          const amp2 = (p.ParamTailSway * 40 - bx * 10.0) * sTip;
          const dispPerp = amp1 + amp2 + travelingWave;
          const dispSpine = -Math.abs(p.ParamTailSway) * 6.5 * sTip + (breath - 0.5) * 3.5 * s;

          x += tailSpine.perpX * dispPerp + tailSpine.dirX * dispSpine;
          y += tailSpine.perpY * dispPerp + tailSpine.dirY * dispSpine;
          const rotBase = p.ParamTailSway * 0.14 - bzRad * 0.28 + bx * 0.06;
          this.rotate2DInPlace(
            x,
            y,
            tailSpine.rootX,
            tailSpine.rootY,
            rotBase * Math.min(1, s * 1.35)
          );
          this.evalBodyPointInPlace(this.tmpX, this.tmpY, 0.92, true);
          x = this.tmpX;
          y = this.tmpY;
          break;
        }
        case PartRole.ARM_LIMB: {
          // All arm sub-parts (arm, puff, cuff, hand) share the exact shoulder pivot & armV!
          const sideSign = isLeftArm ? 1 : -1;
          const armParam = isLeftArm ? p.ParamArmL : p.ParamArmR;
          const elbowParam = isLeftArm ? (p.ParamArmElbowL ?? 0) : (p.ParamArmElbowR ?? 0);
          const breathSwing = (breath - 0.5) * 0.048 * -sideSign;
          const pitchArmSwing = this.fChestPitch * 0.038 * -sideSign;
          const physicsSwing = p.ParamSkirtSway * 0.058 + bzRad * (this.fDanceLegActive ? 0.08 : 0.25);
          const manualSwing = armParam * (this.fDanceLegActive ? 0.44 : 0.30) * -sideSign;
          const armV = Math.max(0, Math.min(1, (by0 - armTopY) / armH));
          const cuffWeight = Math.pow(armV, 1.65);

          // Soft articulated elbow bend (ramps smoothly across v in [0.30..0.58], keeps hand/fingers 100% rigid!)
          if (Math.abs(elbowParam) > 1e-4 && armV > 0.30) {
            const ebRaw = (armV - 0.30) / 0.28;
            const ebClamp = ebRaw > 1 ? 1 : ebRaw;
            const ebWeight = ebClamp * ebClamp * (3 - 2 * ebClamp);
            const elbowX = armShX + sideSign * 42.0;
            const elbowY = armTopY + armH * 0.44;
            const elbowRad = -sideSign * elbowParam * (this.fDanceLegActive ? 0.30 : 0.165) * ebWeight;
            this.rotate2DInPlace(x, y, elbowX, elbowY, elbowRad);
            x = this.tmpX;
            y = this.tmpY;
          }

          x += p.ParamRibbonSway * 9.5 * cuffWeight;

          this.rotate2DInPlace(
            x,
            y,
            armShX,
            armShY,
            breathSwing + pitchArmSwing + physicsSwing + manualSwing
          );
          const armLocalX = this.tmpX - armShX;
          const armLocalY = this.tmpY - armShY;

          this.evalBodyPointInPlace(armShX, armShY, 1.0, true, 1.0);
          const liveShX = this.tmpX;
          const liveShY = this.tmpY;
          const shUwRaw = (this.fBodyPivotY - armShY) / this.fUpperSpan;
          const shUw = shUwRaw < 0 ? 0 : shUwRaw > 1.05 ? 1.05 : shUwRaw;
          const shRollW = 0.32 + 0.68 * shUw;
          const shRoll = bzRad * 0.52 * (shRollW < 1 ? shRollW : 1);
          this.rotate2DInPlace(armLocalX, armLocalY, 0, 0, shRoll);
          x = liveShX + this.tmpX;
          y = liveShY + this.tmpY;
          break;
        }
        case PartRole.LOWER_BODY: {
          if (part.meta.id === 'leg_L' || part.meta.id === 'leg_R') {
            this.evalLegPointInPlace(x, y, part.meta.id === 'leg_L', part);
          } else {
            this.evalBodyPointInPlace(x, y, 0.98, false, 0);
          }
          x = this.tmpX;
          y = this.tmpY;
          break;
        }
        case PartRole.CHEST_ACCESSORY: {
          x += (u - 0.5) * breath * 2.8;
          this.evalBodyPointInPlace(x, y, 1.04, true);
          x = this.tmpX;
          y = this.tmpY;
          break;
        }
        case PartRole.NECK_SHADOW: {
          this.applyNeckDeformInPlace(x + ax * 4.5, y - ay * 4.5);
          x = this.tmpX;
          y = this.tmpY;
          break;
        }
        case PartRole.TWINTAIL: {
          const sideSign = isLeftPart ? 1 : -1;
          const midW = Math.sin(v * Math.PI * 0.9);
          const tipW = Math.pow(v, 1.65);
          const asym = (isLeftPart ? 1.06 : 0.94) * (1 + strandLag * 0.25);
          const gravSwing = -azRad * 0.36;
          const sway1 = (p.ParamHairBack1 * 22 + p.ParamHairSide1 * 10) * asym;
          const sway2 = (p.ParamHairBack2 * 48 + p.ParamHairSide2 * 18) * asym;
          const outwardBreath =
            sideSign * (breath * 5.5 + Math.abs(p.ParamHairBack2) * 8.0) * tipW;
          x += sway1 * midW + sway2 * tipW + outwardBreath;
          y -= Math.abs(sway2) * 0.14 * tipW;
          this.rotate2DInPlace(
            x,
            y,
            rootX,
            rootY,
            p.ParamHairBack1 * 0.11 + gravSwing * Math.min(1, v * 1.4)
          );
          const parallaxX = -0.34 + ax * sideSign * 0.08 + part.hashPhase * 0.03;
          this.applyHeadTransformInPlace(this.tmpX, this.tmpY, parallaxX, -0.22, 0.045);
          x = this.tmpX;
          y = this.tmpY;
          break;
        }
        case PartRole.BUTTERFLY: {
          const sideSign = isLeftPart ? 1 : -1;
          const flutter =
            ((smileL + smileR) * 0.5 * 0.1 + p.ParamCatEarBounce * 0.19) * sideSign;
          const wingStretch = 1 + p.ParamCatEarBounce * 0.06;
          x = rootX + (x - rootX) * wingStretch;
          y = rootY + (y - rootY) * (1 + Math.abs(p.ParamCatEarBounce) * 0.04);
          this.rotate2DInPlace(x, y, rootX, rootY, flutter);
          this.applyHeadTransformInPlace(this.tmpX, this.tmpY, -0.22, 0.06, 0.05);
          x = this.tmpX;
          y = this.tmpY;
          break;
        }
        case PartRole.BACK_HAIR_WARP: {
          evalCubicWarpDeltaInto(u, v, this.backHairWarpDx, this.backHairWarpDy, this.warpOut);
          x += this.warpOut[0];
          y += this.warpOut[1];
          const crownBlend = 1 - Math.min(1, Math.max(0, v / 0.14));
          const pxBase = this.fHasLayeredBackHair ? -0.58 : -0.45;
          const parallaxX = pxBase * (1 - crownBlend) + 0.35 * crownBlend;
          const parallaxY = -0.34 * (1 - crownBlend) + 0.45 * crownBlend;
          this.applyHeadTransformInPlace(x, y, parallaxX, parallaxY, 0.04);
          x = this.tmpX;
          y = this.tmpY;
          break;
        }
        case PartRole.BACK_HAIR_WING: {
          const sideSign = isLeftPart ? 1 : -1;
          const w1 = isLeftPart ? (p.ParamHairBackWingL1 ?? p.ParamHairBack1) : (p.ParamHairBackWingR1 ?? p.ParamHairBack1);
          const w2 = isLeftPart ? (p.ParamHairBackWingL2 ?? p.ParamHairBack2) : (p.ParamHairBackWingR2 ?? p.ParamHairBack2);
          const t = Math.max(0, (v - 0.10) / 0.90);
          const midW = Math.sin(t * Math.PI * 0.92);
          const tipW = Math.pow(t, 1.42);
          const outerEdgeW = isLeftPart ? Math.pow(u, 0.8) : Math.pow(1 - u, 0.8);

          const swayMid = (w1 * 15 + p.ParamHairSide1 * 5) * midW;
          const swayTip = (w2 * 34 + p.ParamHairSide2 * 9) * tipW * (0.80 + 0.20 * outerEdgeW);
          const outwardFan =
            sideSign * (breath * 5.0 + Math.abs(w2) * 7.5 + Math.max(0, sideSign * ax) * 4.5) * tipW * (0.65 + 0.35 * outerEdgeW);

          x += swayMid + swayTip + outwardFan;
          y -= (Math.abs(swayTip) * 0.12 + Math.abs(outwardFan) * 0.10) * tipW;

          const swingRot = (-azRad * 0.24 - w1 * 0.042 - sideSign * Math.abs(w2) * 0.015) * Math.min(1, t * 1.25);
          this.rotate2DInPlace(x, y, rootX, rootY, swingRot);
          // 顶部发根(v<0.18)跟随头顶正向俯仰，防止低头时发根反向冒出猫耳之间；中下段恢复反向立体视差
          const crownBlend = 1 - Math.min(1, Math.max(0, (v - 0.02) / 0.16));
          const parallaxX = (-0.22 + ax * sideSign * 0.14) * (1 - crownBlend) + 0.55 * crownBlend;
          const parallaxY = -0.20 * (1 - crownBlend) + 0.62 * crownBlend;
          this.applyHeadTransformInPlace(this.tmpX, this.tmpY, parallaxX, parallaxY, 0.048);
          x = this.tmpX;
          y = this.tmpY;
          break;
        }
        case PartRole.HAIR_BUN: {
          const sideSign = isLeftPart ? 1 : -1;
          const bounceRot = p.ParamCatEarBounce * 0.08 * sideSign;
          const perspScaleX = Math.max(
            0.84,
            1 + p.ParamCatEarBounce * 0.035 - ax * sideSign * 0.08 * this.fHead9AxisParallaxScale
          );
          x = rootX + (x - rootX) * perspScaleX;
          y = rootY + (y - rootY) * (1 - p.ParamCatEarBounce * 0.025);
          this.rotate2DInPlace(x, y, rootX, rootY, bounceRot);
          const parallaxX = 0.42 - ax * sideSign * 0.08;
          this.applyHeadTransformInPlace(this.tmpX, this.tmpY, parallaxX, 0.58, 0.05);
          x = this.tmpX;
          y = this.tmpY;
          break;
        }
        case PartRole.STAR_HAIRPIN: {
          sparkleBoost = 0.25 + 0.15 * Math.sin(timeSec * 3.2);
          const cheekL = this.partMap.get('hair_bangs_cheek_L');
          if (cheekL) {
            const cb = cheekL.meta.bounds;
            const cv = Math.max(0, Math.min(1, (rootY - cb.y) / Math.max(1, cb.h)));
            this.evalBangsCheekDeformOffset(cv, true, p, azRad, breath);
            const dxCheek = this.tmpX;
            const dyCheek = this.tmpY;
            const swingAngle = this.tmpAngle;

            this.rotate2DInPlace(
              rootX + dxCheek,
              rootY + dyCheek,
              cheekL.rootX,
              cheekL.rootY,
              swingAngle
            );
            const lx = this.tmpX;
            const ly = this.tmpY;
            const hairpinRot = swingAngle + dxCheek * 0.0042 + p.ParamCatEarBounce * 0.025;
            this.rotate2DInPlace(x - rootX, y - rootY, 0, 0, hairpinRot);
            const parallaxX = 0.88 + ax * 0.06;
            this.applyHeadTransformInPlace(lx + this.tmpX, ly + this.tmpY, parallaxX, 0.82, 0.05);
          } else {
            this.rotate2DInPlace(x, y, rootX, rootY, p.ParamCatEarBounce * 0.05);
            this.applyHeadTransformInPlace(this.tmpX, this.tmpY, 0.86, 0.78, 0.05);
          }
          x = this.tmpX;
          y = this.tmpY;
          break;
        }
        case PartRole.STAR_FLOAT: {
          const phase = isLeftPart ? 1.8 : 0.0;
          const pulse = 1.0 + 0.045 * Math.sin(timeSec * 3.1 + phase);
          const bobY = Math.sin(timeSec * 1.9 + phase) * 8.0;
          const bobX = Math.cos(timeSec * 1.3 + phase) * 3.5;
          sparkleBoost = 0.35 + 0.25 * Math.sin(timeSec * 3.6 + phase);

          this.evalBodyPointInPlace(boxCx, boxCy, 0.9, true, 0.72);
          const followCx = this.tmpX;
          const followCy = this.tmpY;
          const lagSway = isLeftPart
            ? (p.ParamHairBackWingL1 ?? p.ParamHairSide1)
            : (p.ParamHairBackWingR1 ?? p.ParamHairSide1);
          const targetCx = followCx + ax * 6.5 + lagSway * 10.5 + bobX;
          const targetCy = followCy - ay * 5.0 - Math.abs(lagSway) * 3.2 + bobY;

          const starRot =
            Math.sin(timeSec * 1.4 + phase) * 0.08 + bzRad * 0.32 + azRad * 0.18 - lagSway * 0.1;
          this.rotate2DInPlace((x - boxCx) * pulse, (y - boxCy) * pulse, 0, 0, starRot);
          x = targetCx + this.tmpX;
          y = targetCy + this.tmpY;
          break;
        }
        case PartRole.HAIR_BACK_STRAND: {
          // Unified global vertical coordinate gv across hair_back_core + _upper + _lower + sheen!
          // Paired _upper/_lower strands share the exact same column phase -> zero horizontal tear!
          const gv = anchors.hasBackHairBounds
            ? Math.max(0, Math.min(1, (by0 - anchors.backHairTopY) / anchors.backHairH))
            : v;
          const midW = Math.sin(gv * Math.PI * 0.88);
          const tipW = Math.pow(gv, 1.6);
          const phaseScale = 1 + strandLag * 0.55;
          const sway1 = p.ParamHairBack1 * 18 * phaseScale;
          const sway2 = p.ParamHairBack2 * 36 * phaseScale;
          const sideSpread = ((bx0 - this.fHeadBase0X) / 220) * breath * 5.0 * tipW;
          x += sway1 * midW + sway2 * tipW + sideSpread;
          y -= Math.abs(sway2) * 0.15 * tipW;
          this.applyHeadTransformInPlace(x, y, -0.45, -0.32, 0.04);
          x = this.tmpX;
          y = this.tmpY;
          break;
        }
        case PartRole.CAT_EAR: {
          // 耳根斜底边完全焊死（内耳根 uOuter=0.08,v=0.33 -> 外耳根 uOuter=0.82,v=0.96），
          // 仅中上段与耳尖做柔性折耳抖动，彻底消除耳根翘起穿帮！
          const sideSign = isLeftPart ? 1 : -1;
          const uOuter = isLeftPart ? u : 1 - u;
          const vRoot = 0.26 + 0.85 * uOuter;
          const rawH = Math.max(0, Math.min(1, (vRoot - v) / 0.86));
          const tEar = Math.max(0, (rawH - 0.1) / 0.9);
          const bendW = Math.pow(tEar, 1.55);
          const tipW = Math.pow(tEar, 2.05);

          const earSignal = (smileL + smileR) * 0.5 * 0.55 + p.ParamCatEarBounce;
          const nx = sideSign * 0.65;
          const ny = -0.76;
          const tx = sideSign * 0.76;
          const ty = 0.65;
          const bendArc = earSignal * (10.0 * bendW + 5.0 * tipW);
          const stretch = p.ParamCatEarBounce * 3.8 * bendW;

          x += tx * bendArc + nx * stretch;
          y += ty * bendArc + ny * stretch;

          const perspScaleX = Math.max(
            0.88,
            1 - ax * sideSign * 0.08 * bendW * this.fHead9AxisParallaxScale
          );
          x = finRootX + (x - finRootX) * perspScaleX;

          const parallaxX = 0.56 - ax * sideSign * 0.05;
          const parallaxY = 0.68;
          this.applyHeadTransformInPlace(x, y, parallaxX, parallaxY, 0.05);
          x = this.tmpX;
          y = this.tmpY;
          break;
        }
        case PartRole.HEAD_FIN: {
          const sideSign = isLeftPart ? 1 : -1;
          const perk =
            ((smileL + smileR) * 0.5 * 0.12 + p.ParamCatEarBounce * 0.17) * sideSign;
          const squash = 1 + p.ParamCatEarBounce * 0.055;
          y = finRootY + (y - finRootY) * squash;
          this.rotate2DInPlace(x, y, finRootX, finRootY, perk);
          const perspScaleX = 1 + ax * sideSign * 0.09;
          x = finRootX + (this.tmpX - finRootX) * perspScaleX;
          y = this.tmpY;
          this.applyHeadTransformInPlace(x, y, -0.14, 0.1, 0.05);
          x = this.tmpX;
          y = this.tmpY;
          break;
        }
        case PartRole.MAID_HEADDRESS: {
          const edgeFlex = Math.pow(Math.abs(u - 0.5) * 2, 1.4);
          if (part.isBowHead) {
            const wingSide = part.sideSign !== 0 ? part.sideSign : u < 0.5 ? -1 : 1;
            x = rootX + (x - rootX) * (1 + p.ParamCatEarBounce * 0.045);
            y += p.ParamCatEarBounce * 2.6 * edgeFlex;
            this.rotate2DInPlace(x, y, rootX, rootY, p.ParamCatEarBounce * 0.08 * wingSide);
          } else {
            y += p.ParamCatEarBounce * 2.0 * edgeFlex - breath * 1.0 * (1 - v);
            this.rotate2DInPlace(x, y, hdRootX, hdRootY, p.ParamCatEarBounce * 0.025);
          }
          this.applyHeadTransformInPlace(this.tmpX, this.tmpY, 0.38, 0.68, 0.048);
          x = this.tmpX;
          y = this.tmpY;
          break;
        }
        case PartRole.EAR: {
          const sideSign = isLeftPart ? 1 : -1;
          x = rootX + (x - rootX) * Math.max(0.62, 1 + ax * sideSign * 0.2 * this.fHead9AxisParallaxScale);
          this.applyHeadTransformInPlace(x, y, -0.32, -0.18, 0.04);
          x = this.tmpX;
          y = this.tmpY;
          break;
        }
        case PartRole.EARRING: {
          const sideSign = isLeftPart ? 1 : -1;
          sparkleBoost = 0.24 + 0.14 * Math.sin(timeSec * 3.1 + sideSign);
          const earPart = this.partMap.get(isLeftPart ? 'ear_L' : 'ear_R');
          const earScaleX = Math.max(0.62, 1 + ax * sideSign * 0.2 * this.fHead9AxisParallaxScale);
          const anchorX = earPart
            ? earPart.rootX + (rootX - earPart.rootX) * earScaleX
            : rootX;
          const anchorY = rootY;
          const earPhys = isLeftPart ? (p.ParamEarringSwayL ?? 0) : (p.ParamEarringSwayR ?? 0);
          const ambient = Math.sin(timeSec * (isLeftPart ? 2.15 : 2.45) + sideSign * 1.2) * 0.025;
          // 独立金属耳坠钟摆物理：自然垂向重力并叠加清脆惯性摆动与下段微弯甩尾
          const swing = earPhys * 0.56 - azRad * 0.52 + ambient;
          const swayClamped = Math.max(-0.68, Math.min(0.68, swing));
          const chainLagX = earPhys * 2.2 * Math.pow(v, 1.75);
          const bounceY = Math.abs(earPhys) * -0.9 * Math.pow(v, 1.4);
          this.rotate2DInPlace(x - rootX + chainLagX, y - rootY + bounceY, 0, 0, swayClamped);
          this.applyHeadTransformInPlace(
            anchorX + this.tmpX,
            anchorY + this.tmpY,
            -0.32,
            -0.18,
            0.04
          );
          x = this.tmpX;
          y = this.tmpY;
          break;
        }
        case PartRole.FACE_BASE: {
          evalCubicWarpDeltaInto(u, v, this.faceWarpDx, this.faceWarpDy, this.warpOut);
          x += this.warpOut[0];
          y += this.warpOut[1];
          const chinLock = 1 - Math.pow(Math.max(0, (v - 0.58) / 0.42), 1.5) * 0.68;
          this.applyHeadTransformInPlace(x, y, 0.42 * chinLock, 0.36 * chinLock, 0.055);
          x = this.tmpX;
          y = this.tmpY;
          break;
        }
        case PartRole.FACE_EXTRA: {
          this.applyHeadTransformInPlace(x, y, 0.45, 0.38, 0.05);
          x = this.tmpX;
          y = this.tmpY;
          break;
        }
        case PartRole.BLUSH: {
          x += (u - 0.5) * cheekPuff * 4.5;
          this.applyHeadTransformInPlace(x, y, 0.58, 0.52, 0.052);
          x = this.tmpX;
          y = this.tmpY;
          break;
        }
        case PartRole.NOSE: {
          this.applyHeadTransformInPlace(x, y, 0.88, 0.78, 0.04);
          x = this.tmpX;
          y = this.tmpY;
          break;
        }
        case PartRole.EYE_SCLERA: {
          const open = isLeftPart ? openL : openR;
          const smile = isLeftPart ? smileL : smileR;
          const eyeCy = b.y + b.h * 0.58;
          const eyeScaleY = Math.min(1.0, b.h / 56.0);
          const lidScaleY = 0.05 + Math.max(0.04, open) * 0.95;
          y = eyeCy + (y - eyeCy) * lidScaleY;
          if (smile > 0.01 && v > 0.50) {
            const arch = evalBezierPath1D(u, 0, 1.0, 1.0, 0);
            y -= smile * 4.2 * eyeScaleY * arch * ((v - 0.50) / 0.50);
          }
          const sideSign = isLeftPart ? 1 : -1;
          x = boxCx + (x - boxCx) * (1 - Math.max(0, -ax * sideSign) * 0.10 * this.fHead9AxisParallaxScale);
          this.applyHeadTransformInPlace(x, y, 0.72, 0.68, 0.05);
          x = this.tmpX;
          y = this.tmpY;
          break;
        }
        case PartRole.EYE_IRIS: {
          const open = isLeftPart ? openL : openR;
          this.calcEyeGazeInPlace(isLeftPart, p, 1.2, 1.0);
          const gazeX = this.tmpX;
          const gazeY = this.tmpY;
          const pupilScale = open > 1.02 ? 1 - (open - 1.02) * 0.20 : 1.0;
          const jellySquashX = 1 + p.ParamEyeJellyX * 0.038 - p.ParamEyeJellyY * 0.028;
          const jellySquashY = 1 - p.ParamEyeJellyX * 0.028 + p.ParamEyeJellyY * 0.042;
          x = boxCx + (x - boxCx) * pupilScale * jellySquashX + gazeX;
          y = boxCy + (y - boxCy) * pupilScale * jellySquashY + gazeY;
          const sideSign = isLeftPart ? 1 : -1;
          x = boxCx + (x - boxCx) * (1 - Math.max(0, -ax * sideSign) * 0.09 * this.fHead9AxisParallaxScale);
          this.applyHeadTransformInPlace(x, y, 0.74, 0.69, 0.05);
          x = this.tmpX;
          y = this.tmpY;
          break;
        }
        case PartRole.EYE_HIGHLIGHT_MAIN: {
          const open = isLeftPart ? openL : openR;
          this.calcEyeGazeInPlace(isLeftPart, p, 3.2, 2.6);
          const gazeX = this.tmpX;
          const gazeY = this.tmpY;
          const blinkSquishY = 0.68 + Math.min(1, open) * 0.32;
          const blinkSpreadX = 1 + (1 - Math.min(1, open)) * 0.18;
          x = boxCx + (x - boxCx) * blinkSpreadX + gazeX;
          y = boxCy + (y - boxCy) * blinkSquishY + gazeY;
          const sideSign = isLeftPart ? 1 : -1;
          x = boxCx + (x - boxCx) * (1 - Math.max(0, -ax * sideSign) * 0.09 * this.fHead9AxisParallaxScale);
          this.applyHeadTransformInPlace(x, y, 0.76, 0.70, 0.05);
          x = this.tmpX;
          y = this.tmpY;
          break;
        }
        case PartRole.EYE_HIGHLIGHT_SUB: {
          this.calcEyeGazeInPlace(isLeftPart, p, -1.6, 2.0);
          x += this.tmpX;
          y += this.tmpY;
          const sideSign = isLeftPart ? 1 : -1;
          x = boxCx + (x - boxCx) * (1 - Math.max(0, -ax * sideSign) * 0.09 * this.fHead9AxisParallaxScale);
          this.applyHeadTransformInPlace(x, y, 0.75, 0.70, 0.05);
          x = this.tmpX;
          y = this.tmpY;
          break;
        }
        case PartRole.EYE_STARRY: {
          const twinkle = 0.62 + 0.08 * Math.sin(timeSec * 5.2 + (isLeftPart ? 0.8 : 0));
          const starRot = Math.sin(timeSec * 2.4 + (isLeftPart ? 0.5 : 0)) * 0.07;
          this.calcEyeGazeInPlace(isLeftPart, p, 2.6, 2.2);
          const gazeX = this.tmpX;
          const gazeY = this.tmpY;
          x = boxCx + (x - boxCx) * twinkle;
          y = boxCy + (y - boxCy) * twinkle;
          this.rotate2DInPlace(x, y, boxCx, boxCy, starRot);
          x = this.tmpX + gazeX;
          y = this.tmpY + gazeY;
          const sideSign = isLeftPart ? 1 : -1;
          x = boxCx + (x - boxCx) * (1 - Math.max(0, -ax * sideSign) * 0.09 * this.fHead9AxisParallaxScale);
          this.applyHeadTransformInPlace(x, y, 0.76, 0.70, 0.05);
          x = this.tmpX;
          y = this.tmpY;
          break;
        }
        case PartRole.EYE_LASHES_UPPER: {
          const open = isLeftPart ? openL : openR;
          const smile = isLeftPart ? smileL : smileR;
          const scleraPart = this.partMap.get(isLeftPart ? 'eye_L_sclera' : 'eye_R_sclera');
          const sb = scleraPart ? scleraPart.meta.bounds : b;
          const scleraCy = sb.y + sb.h * 0.58;
          const eyeScaleY = Math.min(1.0, sb.h / 56.0);
          const closeAmt = Math.max(0, 1 - open);
          const wideAmt = Math.max(0, open - 1);
          const lidScaleY = 0.05 + Math.max(0.04, Math.min(1.0, open)) * 0.95;

          y = scleraCy + (y - scleraCy) * lidScaleY;
          const centerArch = evalBezierPath1D(u, 0.0, 1.0, 1.0, 0.0);
          const dropCurve = evalBezierPath1D(u, 0.55, 1.12, 1.12, 0.55);
          y += closeAmt * 1.6 * eyeScaleY * centerArch - wideAmt * 4.5 * eyeScaleY * dropCurve;

          const outerCornerW = isLeftPart ? Math.pow(u, 1.6) : Math.pow(1 - u, 1.6);
          const lowerTipW = Math.pow(Math.max(0, (v - 0.35) / 0.65), 1.3);
          const cornerFold = closeAmt * outerCornerW * lowerTipW;
          y -= cornerFold * 2.8 * eyeScaleY;
          x += (isLeftPart ? 1 : -1) * cornerFold * 1.6 * eyeScaleY;

          if (smile > 0.01) {
            const smileArc = evalBezierPath1D(u, 0.15, -0.45, -0.45, 0.15);
            y += smile * 3.2 * eyeScaleY * smileArc;
          }
          const wingWeight = isLeftPart ? Math.pow(u, 2.2) : Math.pow(1 - u, 2.2);
          y += p.ParamLashWiggle * 3.0 * eyeScaleY * wingWeight;
          x += p.ParamLashWiggle * 1.1 * eyeScaleY * wingWeight * (isLeftPart ? 1 : -1);
          const sideSign = isLeftPart ? 1 : -1;
          x = boxCx + (x - boxCx) * (1 - Math.max(0, -ax * sideSign) * 0.10 * this.fHead9AxisParallaxScale);
          this.applyHeadTransformInPlace(x, y, 0.73, 0.69, 0.05);
          x = this.tmpX;
          y = this.tmpY;
          break;
        }
        case PartRole.EYE_LASHES_LOWER: {
          const open = isLeftPart ? openL : openR;
          const smile = isLeftPart ? smileL : smileR;
          const scleraPart = this.partMap.get(isLeftPart ? 'eye_L_sclera' : 'eye_R_sclera');
          const sb = scleraPart ? scleraPart.meta.bounds : b;
          const scleraCy = sb.y + sb.h * 0.58;
          const eyeScaleY = Math.min(1.0, sb.h / 56.0);
          const lidScaleY = 0.05 + Math.max(0.04, open) * 0.95;
          y = scleraCy + (y - scleraCy) * lidScaleY;
          const arch = evalBezierPath1D(u, 0.1, 1.0, 1.0, 0.1);
          y -= smile * 4.2 * eyeScaleY * arch;
          const sideSign = isLeftPart ? 1 : -1;
          x = boxCx + (x - boxCx) * (1 - Math.max(0, -ax * sideSign) * 0.10 * this.fHead9AxisParallaxScale);
          this.applyHeadTransformInPlace(x, y, 0.72, 0.68, 0.05);
          x = this.tmpX;
          y = this.tmpY;
          break;
        }
        case PartRole.EYE_CREASE: {
          const open = isLeftPart ? openL : openR;
          const smile = isLeftPart ? smileL : smileR;
          const scleraPart = this.partMap.get(isLeftPart ? 'eye_L_sclera' : 'eye_R_sclera');
          const eyeScaleY = scleraPart ? Math.min(1.0, scleraPart.meta.bounds.h / 56.0) : 1.0;
          const closeAmt = Math.max(0, 1 - open);
          const wideAmt = Math.max(0, open - 1);
          const curve = evalBezierPath1D(u, 0.5, 1.08, 1.08, 0.5);
          y += closeAmt * 11.0 * eyeScaleY * curve - wideAmt * 5.0 * eyeScaleY * curve - smile * 1.8 * eyeScaleY * curve;
          const sideSign = isLeftPart ? 1 : -1;
          x = boxCx + (x - boxCx) * (1 - Math.max(0, -ax * sideSign) * 0.10 * this.fHead9AxisParallaxScale);
          this.applyHeadTransformInPlace(x, y, 0.74, 0.70, 0.05);
          x = this.tmpX;
          y = this.tmpY;
          break;
        }
        case PartRole.EYE_CLOSED: {
          const smile = isLeftPart ? smileL : smileR;
          const arch = evalBezierPath1D(u, 0.1, 1.1, 1.1, 0.1);
          y += (0.55 - smile) * 6.0 * arch;
          const sideSign = isLeftPart ? 1 : -1;
          x = boxCx + (x - boxCx) * (1 - Math.max(0, -ax * sideSign) * 0.10 * this.fHead9AxisParallaxScale);
          this.applyHeadTransformInPlace(x, y, 0.73, 0.69, 0.05);
          x = this.tmpX;
          y = this.tmpY;
          break;
        }
        case PartRole.EYE_BLANK: {
          const open = isLeftPart ? openL : openR;
          const eyeCy = b.y + b.h * 0.52;
          const lidScaleY = 0.06 + Math.max(0.04, Math.min(1.0, open)) * 0.94;
          y = eyeCy + (y - eyeCy) * lidScaleY;
          const sideSign = isLeftPart ? 1 : -1;
          x = boxCx + (x - boxCx) * (1 - Math.max(0, -ax * sideSign) * 0.10 * this.fHead9AxisParallaxScale);
          this.applyHeadTransformInPlace(x, y, 0.72, 0.68, 0.05);
          x = this.tmpX;
          y = this.tmpY;
          break;
        }
        case PartRole.EYE_GENERIC: {
          const open = isLeftPart ? openL : openR;
          const lidScaleY = 0.25 + Math.max(0.05, open) * 0.75;
          y = boxCy + (y - boxCy) * lidScaleY;
          const sideSign = isLeftPart ? 1 : -1;
          x = boxCx + (x - boxCx) * (1 - Math.max(0, -ax * sideSign) * 0.10 * this.fHead9AxisParallaxScale);
          this.applyHeadTransformInPlace(x, y, 0.73, 0.69, 0.05);
          x = this.tmpX;
          y = this.tmpY;
          break;
        }
        case PartRole.BROW: {
          const browY = isLeftPart ? p.ParamBrowLY : p.ParamBrowRY;
          const browAngle = isLeftPart ? p.ParamBrowLAngle : p.ParamBrowRAngle;
          const browForm = isLeftPart ? p.ParamBrowLForm : p.ParamBrowRForm;
          const archCurve = evalBezierPath1D(u, -0.3, 1.0, 1.0, -0.3);
          y -= browForm * 3.8 * archCurve;
          const angleRad = browAngle * 0.22 * (isLeftPart ? -1 : 1);
          this.rotate2DInPlace(x, y, boxCx, boxCy, angleRad);
          x = this.tmpX;
          y = this.tmpY - browY * 10.5;
          this.applyHeadTransformInPlace(x, y, 0.76, 0.74, 0.05);
          x = this.tmpX;
          y = this.tmpY;
          break;
        }
        case PartRole.MOUTH_CLOSED: {
          const cornerCurve = evalBezierPath1D(u, 1.0, -0.15, -0.15, 1.0);
          const widthFactor = Math.max(0.45, 0.92 + mouthForm * 0.22 - mouthPucker * 0.36);
          x = boxCx + (x - boxCx) * widthFactor + this.fMouthShiftX;
          y -= mouthForm * 5.0 * cornerCurve;
          y -= mouthX * (u - 0.5) * 6.0;
          this.applyHeadTransformInPlace(x, y, 0.76, 0.70, 0.05);
          x = this.tmpX;
          y = this.tmpY;
          break;
        }
        case PartRole.MOUTH_POUT: {
          const poutScaleX = 0.72 + mouthFunnel * 0.40 - mouthPucker * 0.20;
          const poutScaleY = 0.52 + mouthOpen * 0.68 + mouthFunnel * 0.16 - mouthPucker * 0.14;
          x = boxCx + (x - boxCx) * poutScaleX + this.fMouthShiftX * 0.85;
          y = boxCy + (y - boxCy) * poutScaleY;
          this.applyHeadTransformInPlace(x, y, 0.77, 0.71, 0.05);
          x = this.tmpX;
          y = this.tmpY;
          break;
        }
        case PartRole.MOUTH_CAVITY: {
          const topY = b.y + b.h * 0.24;
          const smileDropY = Math.max(0, mouthForm) * 1.4;
          const cornerLift = evalBezierPath1D(u, 1.0, 0.0, 0.0, 1.0) * (1 - v * 0.65);
          x = boxCx + (x - boxCx) * Math.max(0.42, this.fMouthScaleX) + this.fMouthShiftX;
          y = topY + (y - topY) * this.fMouthScaleY + smileDropY - mouthForm * 2.4 * cornerLift;
          y -= mouthX * (u - 0.5) * 4.8;
          this.applyHeadTransformInPlace(x, y, 0.76, 0.70, 0.05);
          x = this.tmpX;
          y = this.tmpY;
          break;
        }
        case PartRole.MOUTH_TEETH: {
          const cavPart =
            this.partMap.get('mouth_cavity_tongue') || this.partMap.get('mouth_cavity');
          const smileDropY = Math.max(0, mouthForm) * 1.4;
          if (cavPart) {
            const cb = cavPart.meta.bounds;
            const cavCx = cb.x + cb.w * 0.5;
            const cavTopY = cb.y + cb.h * 0.24;
            const cu = Math.max(0, Math.min(1, (x - cb.x) / Math.max(1, cb.w)));
            const cv = Math.max(0, Math.min(1, (y - cb.y) / Math.max(1, cb.h)));
            const cornerLift = evalBezierPath1D(cu, 1.0, 0.0, 0.0, 1.0) * (1 - cv * 0.65);
            const teethTopAtCav = cavTopY + (b.y - cavTopY) * this.fMouthScaleY;
            const teethHScale = 0.72 + mouthOpen * 0.28;
            x = cavCx + (x - cavCx) * Math.max(0.42, this.fMouthScaleX) + this.fMouthShiftX;
            y = teethTopAtCav + (y - b.y) * teethHScale + smileDropY - mouthForm * 2.4 * cornerLift;
            y -= mouthX * (cu - 0.5) * 4.8;
          } else {
            const topY = b.y + b.h * 0.22;
            x = boxCx + (x - boxCx) * Math.max(0.55, this.fMouthScaleX * 0.94) + this.fMouthShiftX * 0.96;
            y = topY + (y - topY) * (0.55 + mouthOpen * 0.45) + smileDropY - mouthForm * 1.5 - mouthX * (u - 0.5) * 3.6;
          }
          this.applyHeadTransformInPlace(x, y, 0.76, 0.70, 0.05);
          x = this.tmpX;
          y = this.tmpY;
          break;
        }
        case PartRole.MOUTH_TONGUE: {
          const topY = b.y + b.h * 0.15;
          x = boxCx + (x - boxCx) * Math.max(0.5, this.fMouthScaleX * 0.95) + this.fMouthShiftX * 0.96;
          y = topY + (y - topY) * (0.38 + mouthOpen * 0.8) + mouthOpen * 3.2 + mouthPucker * 2.2 - mouthX * (u - 0.5) * 3.6;
          this.applyHeadTransformInPlace(x, y, 0.76, 0.70, 0.05);
          x = this.tmpX;
          y = this.tmpY;
          break;
        }
        case PartRole.MOUTH_DROOL_OPEN: {
          const openScaleX = Math.max(0.55, 1 + mouthForm * 0.24 - mouthFunnel * 0.24 - mouthPucker * 0.30);
          const openScaleY = 0.28 + mouthOpen * 1.16 + mouthFunnel * 0.14 - mouthPucker * 0.12;
          const anchorY = b.y + b.h * 0.34;
          const cornerLift = evalBezierPath1D(u, 1.0, 0.0, 0.0, 1.0) * (1 - v * 0.65);
          x = boxCx + (x - boxCx) * openScaleX + this.fMouthShiftX;
          y = anchorY + (y - anchorY) * openScaleY - mouthForm * 3.5 * cornerLift - mouthX * (u - 0.5) * 4.0;
          this.applyHeadTransformInPlace(x, y, 0.76, 0.70, 0.05);
          x = this.tmpX;
          y = this.tmpY;
          break;
        }
        case PartRole.MOUTH_DROOL: {
          const droolOpenPart = this.partMap.get('mouth_drool_open');
          if (droolOpenPart) {
            const ob = droolOpenPart.meta.bounds;
            const openCx = ob.x + ob.w * 0.5;
            const anchorY = ob.y + ob.h * 0.34;
            const openScaleX = Math.max(0.55, 1 + mouthForm * 0.24 - mouthFunnel * 0.24 - mouthPucker * 0.30);
            const openScaleY = 0.28 + mouthOpen * 1.16 + mouthFunnel * 0.14 - mouthPucker * 0.12;
            const ou = Math.max(0, Math.min(1, (x - ob.x) / Math.max(1, ob.w)));
            const attachCorner = evalBezierPath1D(ou, 1.0, 0.0, 0.0, 1.0) * 0.45;
            const targetTopX = openCx + (x - openCx) * openScaleX + this.fMouthShiftX;
            const targetTopY =
              anchorY + (b.y - anchorY) * openScaleY - mouthForm * 3.5 * attachCorner - mouthX * (ou - 0.5) * 4.0;
            const hangT = Math.max(0, (v - 0.12) / 0.88);
            const tipWeight = hangT * hangT;
            const dripBob = Math.sin(timeSec * 2.5 + (u < 0.5 ? 0 : 1.15)) * 0.48 * tipWeight;
            x = targetTopX;
            y = targetTopY + (y - b.y) * (0.94 + 0.06 * this.fMouthDrool) + dripBob;
            this.rotate2DInPlace(x, y, openCx + this.fMouthShiftX, targetTopY + 1.5, -azRad * 0.42 * hangT);
            x = this.tmpX;
            y = this.tmpY;
          } else {
            const widthScale = Math.max(0.42, this.fMouthScaleX);
            x = boxCx + (x - boxCx) * widthScale + this.fMouthShiftX;
            y = b.y + (y - b.y) * (0.94 + 0.06 * this.fMouthDrool);
          }
          this.applyHeadTransformInPlace(x, y, 0.76, 0.70, 0.05);
          x = this.tmpX;
          y = this.tmpY;
          break;
        }
        case PartRole.MOUTH_GENERIC: {
          x = boxCx + (x - boxCx) * Math.max(0.5, this.fMouthScaleX) + this.fMouthShiftX;
          y = boxCy + (y - boxCy) * (0.4 + mouthOpen * 0.65);
          this.applyHeadTransformInPlace(x, y, 0.76, 0.70, 0.05);
          x = this.tmpX;
          y = this.tmpY;
          break;
        }
        case PartRole.HAIR_SIDE: {
          // Sub-segments (_mid / _tip) share parent hair_side_L/R root & continuous gv -> zero seam!
          const gv = Math.max(0, Math.min(1, (by0 - sideParentTopY) / sideParentH));
          // 保护顶部 6% 发根固定于鬓角下方，中下段与胸前发尾做明显双节 S 型摆动
          const gvRoot = Math.max(0, (gv - 0.06) / 0.94);
          const midW = Math.sin(gvRoot * Math.PI * 0.86);
          const tipW = Math.pow(gvRoot, 1.55);
          const asym = (isLeftPart ? 1.05 : 0.95) * (1 + strandLag * 0.35);
          const swayX = (p.ParamHairSide1 * 24.5 * midW + p.ParamHairSide2 * 48.0 * tipW + p.ParamHairFront * 4.5 * midW) * asym;
          const liftY = -Math.abs(p.ParamHairSide2) * 10.5 * tipW;
          x += swayX;
          y += liftY;
          const rotMask = Math.min(1, gvRoot / 0.30);
          this.rotate2DInPlace(
            x,
            y,
            sideParentRootX,
            sideParentRootY,
            (p.ParamHairSide1 * 0.115 + p.ParamHairSide2 * 0.032) * rotMask
          );
          const sideSign = isLeftPart ? 1 : -1;
          const parallaxX = 0.76 + ax * sideSign * 0.12;
          this.applyHeadTransformInPlace(this.tmpX, this.tmpY, parallaxX, 0.76, 0.05);
          x = this.tmpX;
          y = this.tmpY;
          break;
        }
        case PartRole.HAIR_BANGS: {
          const gv = anchors.hasBangsBounds
            ? Math.max(0, Math.min(1, (by0 - anchors.bangsTopY) / anchors.bangsH))
            : v;
          const tipW = Math.pow(Math.max(0, (gv - 0.18) / 0.82), 1.55);
          const phaseScale = 1 + strandLag * 0.4;
          x += p.ParamHairFront * 23 * tipW * phaseScale;
          y -= Math.abs(p.ParamHairFront) * 4.2 * tipW;
          this.applyHeadTransformInPlace(x, y, 0.88, 0.82, 0.05);
          x = this.tmpX;
          y = this.tmpY;
          break;
        }
        case PartRole.HAIR_BANGS_CENTER: {
          const petalSign = part.sideSign;
          const t = Math.max(0, (v - 0.16) / 0.84);
          const midW = Math.pow(t, 1.25) * Math.sin(t * Math.PI * 0.85);
          const tipW = Math.pow(t, 1.48);
          if (petalSign === 0) {
            const swayX = p.ParamHairFront * 23.0 * tipW + p.ParamHairSide1 * 5.8 * midW;
            const fanOut = (u - 0.5) * (Math.abs(p.ParamHairFront) * 4.0 + breath * 1.4) * tipW;
            x += swayX + fanOut;
            y -= Math.abs(p.ParamHairFront) * 4.0 * tipW;
            this.rotate2DInPlace(
              x,
              y,
              rootX,
              rootY,
              (p.ParamHairFront * 0.068 + p.ParamHairSide1 * 0.018 - azRad * 0.062) * (t * t)
            );
            this.applyHeadTransformInPlace(this.tmpX, this.tmpY, 0.88, 0.82, 0.05);
          } else {
            const asym = petalSign > 0 ? 1.05 : 0.95;
            const swayX = (p.ParamHairFront * 19.5 * tipW + p.ParamHairSide1 * 8.5 * midW) * asym;
            const spread = petalSign * (Math.abs(p.ParamHairFront) * 2.4 + breath * 1.2) * tipW;
            x += swayX + spread;
            y -= Math.abs(p.ParamHairFront) * 3.5 * tipW;
            const rot = (p.ParamHairFront * 0.062 + p.ParamHairSide1 * 0.038 - azRad * 0.068) * (t * t);
            this.rotate2DInPlace(x, y, rootX, rootY, rot);
            this.applyHeadTransformInPlace(this.tmpX, this.tmpY, 0.87 + ax * petalSign * 0.05, 0.82, 0.05);
          }
          x = this.tmpX;
          y = this.tmpY;
          break;
        }
        case PartRole.HAIR_BANGS_CHEEK: {
          this.evalBangsCheekDeformOffset(v, isLeftPart, p, azRad, breath);
          x += this.tmpX;
          y += this.tmpY;
          const sideSign = isLeftPart ? 1 : -1;
          this.rotate2DInPlace(x, y, rootX, rootY, this.tmpAngle);
          const parallaxX = 0.88 + ax * sideSign * 0.06;
          this.applyHeadTransformInPlace(this.tmpX, this.tmpY, parallaxX, 0.82, 0.05);
          x = this.tmpX;
          y = this.tmpY;
          break;
        }
        case PartRole.AHOGE: {
          const tipFlex = 1 - v;
          y = rootY + (y - rootY) * (1 + p.ParamCatEarBounce * 0.085);
          x += p.ParamAhoge * 11 * tipFlex * tipFlex;
          this.rotate2DInPlace(x, y, rootX, rootY, p.ParamAhoge * 0.36);
          this.applyHeadTransformInPlace(this.tmpX, this.tmpY, 0.72, 0.88, 0.04);
          x = this.tmpX;
          y = this.tmpY;
          break;
        }
        case PartRole.PROP_HEAD: {
          // Head-mounted props (e.g. defensive-coding iron basin helmet) follow head tilt & bounce cleanly
          y -= p.ParamCatEarBounce * 5.2;
          this.rotate2DInPlace(x, y, rootX, rootY, p.ParamAhoge * 0.045);
          this.applyHeadTransformInPlace(this.tmpX, this.tmpY, 0.92, 0.94, 0.06);
          x = this.tmpX;
          y = this.tmpY;
          break;
        }
        case PartRole.PROP_HAND: {
          // Held props (steaming rice bowl, stainless-steel rice basin) follow arm sway + breathing bob
          const isRightHand = rootX < this.fHeadBase0X;
          const armSwing = isRightHand ? p.ParamArmR : p.ParamArmL;
          const bob = Math.sin(timeSec * 2.2 + part.hashPhase * 3.1) * 3.4 - this.fBreath * 3.2;
          const sway = Math.cos(timeSec * 1.5 + part.hashPhase * 2.4) * 2.2 + p.ParamRibbonSway * 5.0;
          this.rotate2DInPlace(x, y, rootX, rootY, armSwing * 0.14 + Math.sin(timeSec * 1.8 + part.hashPhase * 3.0) * 0.028);
          this.evalBodyPointInPlace(this.tmpX + sway + armSwing * 10, this.tmpY + bob - Math.abs(armSwing) * 4, 0.45, true);
          x = this.tmpX;
          y = this.tmpY;
          break;
        }
        case PartRole.PROP_FLOAT: {
          // Floating meme badges & plushie (Server Busy, DeepThink, Blue Whale plushie)
          const bob = Math.sin(timeSec * 2.4 + part.hashPhase * 4.2) * 5.2;
          const drift = Math.cos(timeSec * 1.6 + part.hashPhase * 2.8) * 2.4;
          const tilt = Math.sin(timeSec * 1.9 + part.hashPhase * 3.5) * 0.042 + (this.fAzRad * 0.25);
          this.rotate2DInPlace(x, y, rootX, rootY, tilt);
          x = this.tmpX + drift + this.fAx * 0.26;
          y = this.tmpY + bob + this.fAy * 0.16;
          break;
        }
        case PartRole.FALLBACK_HEAD: {
          this.applyHeadTransformInPlace(x, y, 0.35, 0.35, 0.05);
          x = this.tmpX;
          y = this.tmpY;
          break;
        }
        case PartRole.FALLBACK_BODY:
        default: {
          this.evalBodyPointInPlace(x, y, 1.0, true);
          x = this.tmpX;
          y = this.tmpY;
          break;
        }
      }

      if (hasH9Warp) {
        let h9dx = 0;
        let h9dy = 0;
        if (h9GroupActive) {
          const gb = h9Group!.bounds;
          let gu = (bx0 - gb.x) * h9Group!.invW;
          if (gu < 0) gu = 0;
          else if (gu > 1) gu = 1;
          let gv = (by0 - gb.y) * h9Group!.invH;
          if (gv < 0) gv = 0;
          else if (gv > 1) gv = 1;
          evalCubicWarpDeltaInto(gu, gv, h9Group!.liveDx, h9Group!.liveDy, this.warpOut);
          h9dx += this.warpOut[0];
          h9dy += this.warpOut[1];
        }
        if (h9PartActive) {
          evalCubicWarpDeltaInto(u, v, this.h9PartDx, this.h9PartDy, this.warpOut);
          h9dx += this.warpOut[0];
          h9dy += this.warpOut[1];
        }
        x += h9dx * this.fCosHeadRoll - h9dy * this.fSinHeadRoll;
        y += h9dx * this.fSinHeadRoll + h9dy * this.fCosHeadRoll;
      }

      dst[i] = x;
      dst[i + 1] = y;
    }

    part.liveOpacity = opacity;
    part.liveLedGlow = ledGlow;
    part.liveCheekBlush = cheekBlush;
    part.liveSparkleBoost = sparkleBoost;
    part.needsDeform = false;
    part.bufferDirty = true;
    part.lastMetaOpacity = part.meta.opacity;
  }

  private setStencilTest(enabled: boolean): void {
    if (this.cachedStencilTest !== enabled) {
      if (enabled) this.gl.enable(this.gl.STENCIL_TEST);
      else this.gl.disable(this.gl.STENCIL_TEST);
      this.cachedStencilTest = enabled;
    }
  }

  private setColorMask(writeColor: boolean): void {
    if (this.cachedColorMask !== writeColor) {
      this.gl.colorMask(writeColor, writeColor, writeColor, writeColor);
      this.cachedColorMask = writeColor;
    }
  }

  private setBlend(enabled: boolean, src: number, dst: number): void {
    if (this.cachedBlendEnabled !== enabled) {
      if (enabled) this.gl.enable(this.gl.BLEND);
      else this.gl.disable(this.gl.BLEND);
      this.cachedBlendEnabled = enabled;
    }
    if (enabled && (this.cachedBlendSrc !== src || this.cachedBlendDst !== dst)) {
      this.gl.blendFunc(src, dst);
      this.cachedBlendSrc = src;
      this.cachedBlendDst = dst;
    }
  }

  private drawPartMesh(
    part: LoadedPart,
    opacity: number,
    ledGlow: number,
    cheekBlush: number,
    sparkleBoost: number,
    mode: 0 | 1 | 2 | 3,
    offsetX = 0,
    offsetY = 0
  ): void {
    const gl = this.gl;

    if (part.bufferDirty) {
      if (this.cachedArrayBuffer !== part.vertexBuffer) {
        gl.bindBuffer(gl.ARRAY_BUFFER, part.vertexBuffer);
        this.cachedArrayBuffer = part.vertexBuffer;
      }
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, part.deformedPositions);
      part.bufferDirty = false;
    }

    const targetVao = mode === 1 ? part.wireVao : part.vao;
    if (this.cachedVao !== targetVao) {
      gl.bindVertexArray(targetVao);
      this.cachedVao = targetVao;
    }

    if (mode !== 1) {
      if (this.cachedTexUnit !== 0) {
        gl.activeTexture(gl.TEXTURE0);
        this.cachedTexUnit = 0;
      }
      if (this.cachedBoundTexture !== part.texture) {
        gl.bindTexture(gl.TEXTURE_2D, part.texture);
        this.cachedBoundTexture = part.texture;
      }
      if (!this.cachedTexUniformBound) {
        gl.uniform1i(this.uTex, 0);
        this.cachedTexUniformBound = true;
      }
    }

    if (this.cachedOffsetX !== offsetX || this.cachedOffsetY !== offsetY) {
      gl.uniform2f(this.uOffsetPx, offsetX, offsetY);
      this.cachedOffsetX = offsetX;
      this.cachedOffsetY = offsetY;
    }
    if (this.cachedOpacity !== opacity) {
      gl.uniform1f(this.uOpacity, opacity);
      this.cachedOpacity = opacity;
    }
    if (this.cachedAlphaCutoff !== 0.32) {
      gl.uniform1f(this.uAlphaCutoff, 0.32);
      this.cachedAlphaCutoff = 0.32;
    }
    if (this.cachedLedGlow !== ledGlow) {
      gl.uniform1f(this.uLedGlow, ledGlow);
      this.cachedLedGlow = ledGlow;
    }
    if (this.cachedCheekBlush !== cheekBlush) {
      gl.uniform1f(this.uCheekBlush, cheekBlush);
      this.cachedCheekBlush = cheekBlush;
    }
    if (this.cachedSparkleBoost !== sparkleBoost) {
      gl.uniform1f(this.uSparkleBoost, sparkleBoost);
      this.cachedSparkleBoost = sparkleBoost;
    }
    if (this.cachedMode !== mode) {
      gl.uniform1i(this.uMode, mode);
      this.cachedMode = mode;
    }

    if (mode === 1) {
      gl.drawElements(gl.LINES, part.wireIndexCount, gl.UNSIGNED_SHORT, 0);
    } else {
      gl.drawElements(gl.TRIANGLES, part.indexCount, gl.UNSIGNED_SHORT, 0);
    }
  }

  public render(params: ParamValues, options: RenderOptions): void {
    if (this.contextLost) return;
    const gl = this.gl;
    const manifest = this.manifest;
    const anchors = this.anchors;
    if (!manifest || !anchors || this.parts.length === 0) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const displayW = Math.max(1, Math.floor(this.canvas.clientWidth * dpr));
    const displayH = Math.max(1, Math.floor(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== displayW || this.canvas.height !== displayH) {
      this.canvas.width = displayW;
      this.canvas.height = displayH;
    }

    this.setStencilTest(false);
    this.setColorMask(true);
    gl.viewport(0, 0, displayW, displayH);
    gl.clearStencil(0);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);

    if (this.cachedProgram !== this.program) {
      gl.useProgram(this.program);
      this.cachedProgram = this.program;
      this.cachedTexUniformBound = false;
    }

    if (this.cachedCanvasW !== manifest.canvasWidth || this.cachedCanvasH !== manifest.canvasHeight) {
      gl.uniform2f(this.uCanvasSize, manifest.canvasWidth, manifest.canvasHeight);
      this.cachedCanvasW = manifest.canvasWidth;
      this.cachedCanvasH = manifest.canvasHeight;
    }
    if (this.cachedViewportW !== displayW || this.cachedViewportH !== displayH) {
      gl.uniform2f(this.uViewportSize, displayW, displayH);
      this.cachedViewportW = displayW;
      this.cachedViewportH = displayH;
    }
    if (this.cachedZoom !== options.zoom) {
      gl.uniform1f(this.uZoom, options.zoom);
      this.cachedZoom = options.zoom;
    }
    if (this.cachedPanX !== options.panX || this.cachedPanY !== options.panY) {
      gl.uniform2f(this.uPan, options.panX, options.panY);
      this.cachedPanX = options.panX;
      this.cachedPanY = options.panY;
    }

    this.setBlend(true, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    const timeSec = performance.now() / 1000;
    const active9Axis = isHead9AxisActive(options.head9AxisEnabled, manifest.capabilities);
    const head9AxisChanged = active9Axis !== this.lastHead9AxisActive;
    if (head9AxisChanged) {
      this.lastHead9AxisActive = active9Axis;
    }
    const frameChanged = this.shouldDeformFrame(params) || head9AxisChanged;

    let anyDirty = frameChanged;
    if (!anyDirty) {
      for (let i = 0; i < this.parts.length; i++) {
        const part = this.parts[i];
        if (part.meta.visible && part.needsDeform) {
          anyDirty = true;
          break;
        }
      }
    }

    if (anyDirty) {
      this.prepareFrameKinematics(params, manifest, anchors, timeSec, active9Axis);
      for (let i = 0; i < this.parts.length; i++) {
        const part = this.parts[i];
        if (!part.meta.visible) continue;
        if (frameChanged || part.needsDeform) {
          this.deformPart(part, params, anchors);
        }
      }
    }

    const safeAngleX = Number.isFinite(params.ParamAngleX) ? params.ParamAngleX : 0;
    if (head9AxisChanged || safeAngleX !== this.drawOrderAngleX) {
      sortDrawOrderInPlace(
        this.parts,
        this.drawOrderParts,
        this.drawOrderZScratch,
        (part) => part.meta.zIndex,
        (part) => part.meta.zShiftByAngleX,
        (part) => part.baseOrderIndex,
        safeAngleX,
        active9Axis
      );
      this.drawOrderAngleX = safeAngleX;
    }

    const axNorm = params.ParamAngleX / 30;
    let hasVisibleBangs = false;
    for (let bi = 0; bi < this.primaryBangsParts.length; bi++) {
      const bp = this.primaryBangsParts[bi];
      if (bp.meta.visible && bp.liveOpacity > 0.02) {
        hasVisibleBangs = true;
        break;
      }
    }

    for (let i = 0; i < this.drawOrderParts.length; i++) {
      const part = this.drawOrderParts[i];
      if (!part.meta.visible || part.liveOpacity <= 0.004) continue;

      if (part.meta.clipBy) {
        const maskPart = this.partMap.get(part.meta.clipBy);
        if (maskPart && maskPart.meta.visible && maskPart.liveOpacity > 0.01) {
          this.setStencilTest(true);
          gl.clear(gl.STENCIL_BUFFER_BIT);
          this.setColorMask(false);
          gl.stencilFunc(gl.ALWAYS, 1, 0xff);
          gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
          this.drawPartMesh(maskPart, 1, 0, 0, 0, 2);

          this.setColorMask(true);
          gl.stencilFunc(gl.EQUAL, 1, 0xff);
          gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
          this.drawPartMesh(
            part,
            part.liveOpacity,
            part.liveLedGlow,
            part.liveCheekBlush,
            part.liveSparkleBoost,
            0
          );
          this.setStencilTest(false);
        }
      } else {
        this.drawPartMesh(
          part,
          part.liveOpacity,
          part.liveLedGlow,
          part.liveCheekBlush,
          part.liveSparkleBoost,
          0
        );
      }

      // Anime Pass 1: Dynamic Forehead Cast Shadow from primary Bangs (clipped strictly inside face_base!)
      if (part.role === PartRole.FACE_BASE && hasVisibleBangs) {
        this.setStencilTest(true);
        gl.clear(gl.STENCIL_BUFFER_BIT);
        this.setColorMask(false);
        gl.stencilFunc(gl.ALWAYS, 1, 0xff);
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
        this.drawPartMesh(part, 1, 0, 0, 0, 2);

        this.setColorMask(true);
        gl.stencilFunc(gl.EQUAL, 1, 0xff);
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
        const bangsShadowAlpha = this.renderConfig.bangsShadow.alpha;
        const bangsShadowOffsetY = this.renderConfig.bangsShadow.offsetY;
        for (let bi = 0; bi < this.primaryBangsParts.length; bi++) {
          const bp = this.primaryBangsParts[bi];
          if (!bp.meta.visible || bp.liveOpacity <= 0.02) continue;
          this.drawPartMesh(bp, bangsShadowAlpha * bp.meta.opacity, 0, 0, 0, 3, -axNorm * 4.5, bangsShadowOffsetY);
        }
        this.setStencilTest(false);
      }

      // Anime Pass 2: Translucent "透眉 & 透眼" Over-Bangs Pass (runs ONCE after all bangs strands!)
      if (this.lastBangsPartId !== null && part.meta.id === this.lastBangsPartId && hasVisibleBangs) {
        this.setStencilTest(true);
        gl.clear(gl.STENCIL_BUFFER_BIT);
        this.setColorMask(false);
        gl.stencilFunc(gl.ALWAYS, 1, 0xff);
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
        for (let bi = 0; bi < this.primaryBangsParts.length; bi++) {
          const bp = this.primaryBangsParts[bi];
          if (!bp.meta.visible || bp.liveOpacity <= 0.02) continue;
          this.drawPartMesh(bp, 1, 0, 0, 0, 2);
        }

        this.setColorMask(true);
        gl.stencilFunc(gl.EQUAL, 1, 0xff);
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);

        for (let li = 0; li < this.lashThroughParts.length; li++) {
          const tp = this.lashThroughParts[li];
          if (tp.meta.visible && tp.liveOpacity > 0.02) {
            this.drawPartMesh(tp, tp.liveOpacity * 0.28, 0, 0, 0, 0);
          }
        }

        for (let bi = 0; bi < this.browParts.length; bi++) {
          const bp = this.browParts[bi];
          if (bp.meta.visible && bp.liveOpacity > 0.02) {
            this.drawPartMesh(bp, bp.liveOpacity * 0.68, 0, 0, 0, 0);
          }
        }

        this.setStencilTest(false);
      }
    }

    if (options.showMeshWireframe) {
      this.setBlend(true, gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      for (let i = 0; i < this.parts.length; i++) {
        const part = this.parts[i];
        if (!part.meta.visible || part.liveOpacity <= 0.05) continue;
        this.drawPartMesh(part, 0.45, 0, 0, 0, 1);
      }
    }

    // Leave no dangling VAO bound after frame completion
    gl.bindVertexArray(null);
    this.cachedVao = null;
  }

  public isOpaqueAtClientPoint(
    clientX: number,
    clientY: number,
    alphaThreshold = 12
  ): boolean {
    if (this.disposed || this.gl.isContextLost()) return false;
    const rect = this.canvas.getBoundingClientRect();
    const coords = resolveCanvasPixelCoords(
      clientX,
      clientY,
      rect,
      this.canvas.width,
      this.canvas.height
    );
    if (!coords) return false;
    this.hitPixel[3] = 0;
    this.gl.readPixels(
      coords.glX,
      coords.glY,
      1,
      1,
      this.gl.RGBA,
      this.gl.UNSIGNED_BYTE,
      this.hitPixel
    );
    return this.hitPixel[3] >= alphaThreshold;
  }

  public captureSnapshot(): string {
    return this.canvas.toDataURL('image/png');
  }

  public dispose(): void {
    this.loadVersion++;
    this.disposed = true;
    this.canvas.removeEventListener('webglcontextlost', this.handleContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.handleContextRestored);
    const gl = this.gl;

    if (!this.contextLost) {
      for (const entry of this.rigCache) {
        this.releaseParts(entry.parts);
      }
      gl.bindVertexArray(null);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);
      gl.deleteProgram(this.program);
    }
    this.rigCache = [];
    this.parts = [];
    this.partMap.clear();
    this.primaryBangsParts = [];
    this.lastBangsPartId = null;
    this.lashThroughParts = [];
    this.browParts = [];
    this.anchors = null;
    this.head9AxisGroups = [];
    this.drawOrderParts = [];
    this.manifest = null;
    this.resetGlStateCache();
  }
}

// 渲染内核或部件枚举发生热更新时强制整页刷新，避免旧 WebGL 实例保留过时的 PartRole 分类缓存
const hmrMeta = import.meta as unknown as { hot?: { dispose: (cb: () => void) => void } };
if (hmrMeta.hot) {
  hmrMeta.hot.dispose(() => {
    window.location.reload();
  });
}
