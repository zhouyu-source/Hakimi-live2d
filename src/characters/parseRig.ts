import type { Live2DPartMeta } from '../types/live2d';
import type { CharacterId, ParsedRigManifest, RigCapabilities } from './types';

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function asNumber(v: unknown, field: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) {
    throw new Error(`Invalid numeric field "${field}" in rig.json`);
  }
  return v;
}

function asString(v: unknown, field: string): string {
  if (typeof v !== 'string' || v.length === 0) {
    throw new Error(`Invalid string field "${field}" in rig.json`);
  }
  return v;
}

function asPair(v: unknown, field: string): [number, number] {
  if (!Array.isArray(v) || v.length < 2) {
    throw new Error(`Invalid coordinate pair "${field}" in rig.json`);
  }
  return [asNumber(v[0], `${field}[0]`), asNumber(v[1], `${field}[1]`)];
}

function toCanvasPixels(pair: [number, number], width: number, height: number): [number, number] {
  if (pair[0] <= 1.5 && pair[1] <= 1.5) {
    return [pair[0] * width, pair[1] * height];
  }
  return [pair[0], pair[1]];
}

const VALID_GROUPS = new Set<Live2DPartMeta['group']>(['hair', 'head', 'face', 'accessory', 'body']);

function fnv1aHash(str: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export function deriveRigCapabilities(parts: readonly Live2DPartMeta[]): RigCapabilities {
  let catEars = false;
  let fluffyTail = false;
  let whaleTail = false;
  let headFins = false;
  let starryEyes = false;
  let articulatedLegs = false;

  for (const p of parts) {
    const id = p.id;
    if (id.startsWith('cat_ear')) catEars = true;
    if (id === 'tail') fluffyTail = true;
    if (id.startsWith('whale_tail')) whaleTail = true;
    if (id.startsWith('head_fin')) headFins = true;
    if (id.endsWith('_starry')) starryEyes = true;
    if (id === 'leg_L' || id === 'leg_R') articulatedLegs = true;
  }

  return {
    // Only cybernetic cat ears (without organic fluffy tail) emit neon LED glow
    ledGlow: catEars && !fluffyTail,
    whaleTail,
    headFins,
    catEars,
    starryEyes,
    articulatedLegs,
  };
}

/**
 * Boundary parser for external rig.json payloads.
 * Accepts schema:2 (explicit pixel coordinates) and transparently normalizes legacy schema:1 rigs
 * so internal engine code never guesses pixel vs normalized units.
 */
export function parseRigManifest(raw: unknown, packId: CharacterId): ParsedRigManifest {
  if (!isRecord(raw)) {
    throw new Error('rig.json root must be an object');
  }

  const schema = raw.schema === 2 ? 2 : 1;
  const modelName = asString(raw.modelName, 'modelName');
  const version = typeof raw.version === 'string' && raw.version.length > 0 ? raw.version : '1.0.0';
  const canvasWidth = asNumber(raw.canvasWidth, 'canvasWidth');
  const canvasHeight = asNumber(raw.canvasHeight, 'canvasHeight');

  if (canvasWidth <= 0 || canvasHeight <= 0) {
    throw new Error('rig.json canvas dimensions must be positive');
  }

  const rawHead = asPair(raw.headPivot, 'headPivot');
  const headPivot: [number, number] =
    schema === 2 ? rawHead : toCanvasPixels(rawHead, canvasWidth, canvasHeight);

  const rawNeck = raw.neckPivot ? asPair(raw.neckPivot, 'neckPivot') : null;
  const neckPivot: [number, number] = rawNeck
    ? schema === 2
      ? rawNeck
      : toCanvasPixels(rawNeck, canvasWidth, canvasHeight)
    : [canvasWidth * 0.5, canvasHeight * 0.358];

  const rawEyeL = asPair(raw.eyeLCenter, 'eyeLCenter');
  const rawEyeR = asPair(raw.eyeRCenter, 'eyeRCenter');
  const rawMouth = asPair(raw.mouthCenter, 'mouthCenter');

  const eyeLCenter: [number, number] =
    schema === 2 ? rawEyeL : toCanvasPixels(rawEyeL, canvasWidth, canvasHeight);
  const eyeRCenter: [number, number] =
    schema === 2 ? rawEyeR : toCanvasPixels(rawEyeR, canvasWidth, canvasHeight);
  const mouthCenter: [number, number] =
    schema === 2 ? rawMouth : toCanvasPixels(rawMouth, canvasWidth, canvasHeight);

  if (!Array.isArray(raw.parts) || raw.parts.length === 0) {
    throw new Error('rig.json must include a non-empty parts array');
  }

  const legacyLocalPivots =
    schema === 1 && (rawHead[0] > 1.5 || rawHead[1] > 1.5);

  const parts: Live2DPartMeta[] = raw.parts.map((entry, idx) => {
    if (!isRecord(entry)) {
      throw new Error(`Invalid part entry at index ${idx}`);
    }
    const id = asString(entry.id, `parts[${idx}].id`);
    const name = typeof entry.name === 'string' && entry.name ? entry.name : id;
    const nameZh = typeof entry.nameZh === 'string' && entry.nameZh ? entry.nameZh : name;
    const groupRaw = asString(entry.group, `parts[${idx}].group`) as Live2DPartMeta['group'];
    if (!VALID_GROUPS.has(groupRaw)) {
      throw new Error(`Invalid part group "${groupRaw}" on "${id}"`);
    }
    const zIndex = asNumber(entry.zIndex, `parts[${idx}].zIndex`);
    const rawPivot = asPair(entry.pivot, `parts[${idx}].pivot`);
    const meshCols = Math.max(1, Math.round(asNumber(entry.meshCols, `parts[${idx}].meshCols`)));
    const meshRows = Math.max(1, Math.round(asNumber(entry.meshRows, `parts[${idx}].meshRows`)));
    const src = asString(entry.src, `parts[${idx}].src`);

    if (!isRecord(entry.bounds)) {
      throw new Error(`Invalid bounds on part "${id}"`);
    }
    const bounds = {
      x: asNumber(entry.bounds.x, `parts[${idx}].bounds.x`),
      y: asNumber(entry.bounds.y, `parts[${idx}].bounds.y`),
      w: Math.max(1, asNumber(entry.bounds.w, `parts[${idx}].bounds.w`)),
      h: Math.max(1, asNumber(entry.bounds.h, `parts[${idx}].bounds.h`)),
    };

    let pivotPx: [number, number];
    if (schema === 2 || rawPivot[0] > 1.5 || rawPivot[1] > 1.5) {
      pivotPx = [rawPivot[0], rawPivot[1]];
    } else if (legacyLocalPivots) {
      pivotPx = [bounds.x + rawPivot[0] * bounds.w, bounds.y + rawPivot[1] * bounds.h];
    } else {
      pivotPx = [rawPivot[0] * canvasWidth, rawPivot[1] * canvasHeight];
    }

    const meta: Live2DPartMeta = {
      id,
      name,
      nameZh,
      group: groupRaw,
      zIndex,
      pivot: pivotPx,
      meshCols,
      meshRows,
      src,
      bounds,
      visible: entry.visible !== false,
      opacity: typeof entry.opacity === 'number' && Number.isFinite(entry.opacity) ? entry.opacity : 1,
    };
    if (typeof entry.clipBy === 'string' && entry.clipBy.length > 0) {
      meta.clipBy = entry.clipBy;
    }
    return meta;
  });

  parts.sort((a, b) => a.zIndex - b.zIndex);

  const hashPayload = [
    packId,
    modelName,
    version,
    `${canvasWidth}x${canvasHeight}`,
    headPivot.join(','),
    neckPivot.join(','),
    parts.map((p) => `${p.id}:${p.zIndex}:${p.bounds.x},${p.bounds.y},${p.bounds.w},${p.bounds.h}:${p.pivot[0].toFixed(1)},${p.pivot[1].toFixed(1)}:${p.meshCols}x${p.meshRows}:${p.src}`).join('|'),
  ].join('#');

  return {
    schema: 2,
    packId,
    contentHash: fnv1aHash(hashPayload),
    modelName,
    version,
    canvasWidth,
    canvasHeight,
    headPivot,
    neckPivot,
    eyeLCenter,
    eyeRCenter,
    mouthCenter,
    parts,
    capabilities: deriveRigCapabilities(parts),
  };
}
