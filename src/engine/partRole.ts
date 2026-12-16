import type { Live2DPartMeta } from '../types/live2d';

/**
 * Pure part-role classification and head-attachment eligibility shared by the manifest parser
 * (`parseRig.ts`) and the WebGL2 renderer (`webglRenderer.ts`).
 *
 * Keeping this single source of truth guarantees `parseRigManifest` and `Live2DWebGLRenderer`
 * agree on which parts can bind to `head9Axis.parts` and `head9Axis.groups`.
 */
export const PartRole = {
  BODY_INNER: 0,
  BODY_GENERIC: 1,
  JACKET_TORSO: 2,
  SKIRT_PLEATED: 3,
  CLOTH_SWAY: 4,
  STRAP: 5,
  HIP_POUCH: 6,
  WAIST_RIBBON: 7,
  RIBBON: 8,
  WHALE_TAIL: 9,
  ARM_LIMB: 10,
  LOWER_BODY: 11,
  CHEST_ACCESSORY: 12,
  NECK_SHADOW: 13,
  TWINTAIL: 14,
  BUTTERFLY: 15,
  BACK_HAIR_WARP: 16,
  HAIR_BACK_STRAND: 17,
  CAT_EAR: 18,
  HEAD_FIN: 19,
  MAID_HEADDRESS: 20,
  EAR: 21,
  FACE_BASE: 22,
  FACE_EXTRA: 23,
  BLUSH: 24,
  NOSE: 25,
  EYE_SCLERA: 26,
  EYE_IRIS: 27,
  EYE_HIGHLIGHT_MAIN: 28,
  EYE_HIGHLIGHT_SUB: 29,
  EYE_STARRY: 30,
  EYE_LASHES_UPPER: 31,
  EYE_LASHES_LOWER: 32,
  EYE_CREASE: 33,
  EYE_CLOSED: 34,
  EYE_GENERIC: 35,
  BROW: 36,
  MOUTH_CLOSED: 37,
  MOUTH_POUT: 38,
  MOUTH_CAVITY: 39,
  MOUTH_TEETH: 40,
  MOUTH_TONGUE: 41,
  MOUTH_GENERIC: 42,
  HAIR_SIDE: 43,
  HAIR_BANGS: 44,
  AHOGE: 45,
  PROP_HEAD: 46,
  PROP_HAND: 47,
  PROP_FLOAT: 48,
  FALLBACK_HEAD: 49,
  FALLBACK_BODY: 50,
  BODY_CHEST: 51,
  BODY_ABDOMEN: 52,
  SKIRT_BACK: 53,
  COAT_FLAP: 54,
  CAT_TAIL: 55,
  HAIR_BUN: 56,
  BACK_HAIR_WING: 57,
  HAIR_BANGS_CENTER: 58,
  HAIR_BANGS_CHEEK: 59,
  STAR_HAIRPIN: 60,
  STAR_FLOAT: 61,
  STAR_CHARM: 62,
  EARRING: 63,
  MOUTH_DROOL_OPEN: 64,
  MOUTH_DROOL: 65,
  EYE_BLANK: 66,
} as const;

export type PartRole = (typeof PartRole)[keyof typeof PartRole];

export function detectSideSign(id: string): number {
  if (/(?:^|_)L(?:_|\d|$)/.test(id)) return 1;
  if (/(?:^|_)R(?:_|\d|$)/.test(id)) return -1;
  return 0;
}

export function classifyPartRole(meta: Pick<Live2DPartMeta, 'id' | 'group'>): {
  role: PartRole;
  sideSign: number;
  isExactId: boolean;
} {
  const id = meta.id;
  let sideSign = detectSideSign(id);

  // 0. Declarative interactive props (prop_*)
  if (id.startsWith('prop_')) {
    if (id.includes('hat') || id.includes('helmet')) {
      return { role: PartRole.PROP_HEAD, sideSign: 0, isExactId: true };
    }
    if (id.includes('rice') || id.includes('basin') || id.includes('hand')) {
      return { role: PartRole.PROP_HAND, sideSign, isExactId: false };
    }
    return { role: PartRole.PROP_FLOAT, sideSign, isExactId: false };
  }

  // 1. Eyes (exact + prefix sub-parts including eye_L/R_iris_glow)
  if (id.startsWith('eye_L_') || id.startsWith('eye_R_')) {
    sideSign = id.startsWith('eye_L_') ? 1 : -1;
    if (id.startsWith('eye_L_closed') || id.startsWith('eye_R_closed')) {
      return { role: PartRole.EYE_CLOSED, sideSign, isExactId: id === 'eye_L_closed' || id === 'eye_R_closed' };
    }
    if (id.startsWith('eye_L_blank') || id.startsWith('eye_R_blank')) {
      return { role: PartRole.EYE_BLANK, sideSign, isExactId: id === 'eye_L_blank' || id === 'eye_R_blank' };
    }
    if (id.startsWith('eye_L_sclera') || id.startsWith('eye_R_sclera')) {
      return { role: PartRole.EYE_SCLERA, sideSign, isExactId: id === 'eye_L_sclera' || id === 'eye_R_sclera' };
    }
    if (id.startsWith('eye_L_iris') || id.startsWith('eye_R_iris')) {
      return { role: PartRole.EYE_IRIS, sideSign, isExactId: id === 'eye_L_iris' || id === 'eye_R_iris' };
    }
    if (id.startsWith('eye_L_highlight_main') || id.startsWith('eye_R_highlight_main')) {
      return { role: PartRole.EYE_HIGHLIGHT_MAIN, sideSign, isExactId: id === 'eye_L_highlight_main' || id === 'eye_R_highlight_main' };
    }
    if (id.startsWith('eye_L_highlight_sub') || id.startsWith('eye_R_highlight_sub')) {
      return { role: PartRole.EYE_HIGHLIGHT_SUB, sideSign, isExactId: id === 'eye_L_highlight_sub' || id === 'eye_R_highlight_sub' };
    }
    if (id.startsWith('eye_L_starry') || id.startsWith('eye_R_starry')) {
      return { role: PartRole.EYE_STARRY, sideSign, isExactId: id === 'eye_L_starry' || id === 'eye_R_starry' };
    }
    if (id.startsWith('eye_L_lashes_upper') || id.startsWith('eye_R_lashes_upper')) {
      return { role: PartRole.EYE_LASHES_UPPER, sideSign, isExactId: id === 'eye_L_lashes_upper' || id === 'eye_R_lashes_upper' };
    }
    if (id.startsWith('eye_L_lashes_lower') || id.startsWith('eye_R_lashes_lower')) {
      return { role: PartRole.EYE_LASHES_LOWER, sideSign, isExactId: id === 'eye_L_lashes_lower' || id === 'eye_R_lashes_lower' };
    }
    if (id.startsWith('eye_L_crease') || id.startsWith('eye_R_crease')) {
      return { role: PartRole.EYE_CREASE, sideSign, isExactId: id === 'eye_L_crease' || id === 'eye_R_crease' };
    }
    return { role: PartRole.EYE_GENERIC, sideSign, isExactId: false };
  }

  // 2. Mouth (mouth_corner_shadow crossfades cleanly with mouth_closed!)
  if (id.startsWith('mouth_')) {
    if (id.startsWith('mouth_closed') || id.startsWith('mouth_corner_shadow')) {
      return { role: PartRole.MOUTH_CLOSED, sideSign: 0, isExactId: id === 'mouth_closed' };
    }
    if (id.startsWith('mouth_pout')) return { role: PartRole.MOUTH_POUT, sideSign: 0, isExactId: id === 'mouth_pout' };
    if (id.startsWith('mouth_drool_open')) return { role: PartRole.MOUTH_DROOL_OPEN, sideSign: 0, isExactId: id === 'mouth_drool_open' };
    if (id.startsWith('mouth_drool')) return { role: PartRole.MOUTH_DROOL, sideSign: 0, isExactId: id === 'mouth_drool' };
    if (id.startsWith('mouth_cavity') || id.startsWith('mouth_lip_open')) {
      return { role: PartRole.MOUTH_CAVITY, sideSign: 0, isExactId: id === 'mouth_cavity' || id === 'mouth_lip_open' };
    }
    if (id.startsWith('mouth_teeth')) return { role: PartRole.MOUTH_TEETH, sideSign: 0, isExactId: id === 'mouth_teeth' };
    if (id.startsWith('mouth_tongue')) return { role: PartRole.MOUTH_TONGUE, sideSign: 0, isExactId: id === 'mouth_tongue' };
    return { role: PartRole.MOUTH_GENERIC, sideSign: 0, isExactId: false };
  }

  // 3. Brows, Nose, Ears, Face, Blush
  if (id.startsWith('brow_L')) {
    return { role: PartRole.BROW, sideSign: 1, isExactId: id === 'brow_L' };
  }
  if (id.startsWith('brow_R')) {
    return { role: PartRole.BROW, sideSign: -1, isExactId: id === 'brow_R' };
  }
  if (id.startsWith('nose')) {
    return { role: PartRole.NOSE, sideSign: 0, isExactId: id === 'nose' };
  }
  if (id.startsWith('ear_L') || id.startsWith('ear_R') || id.startsWith('human_ear_L') || id.startsWith('human_ear_R')) {
    sideSign = id.includes('_L') ? 1 : -1;
    return { role: PartRole.EAR, sideSign, isExactId: id === 'ear_L' || id === 'ear_R' || id === 'human_ear_L' || id === 'human_ear_R' };
  }
  if (id.startsWith('earring_L') || id.startsWith('earring_R')) {
    sideSign = id.startsWith('earring_L') ? 1 : -1;
    return { role: PartRole.EARRING, sideSign, isExactId: id === 'earring_L' || id === 'earring_R' };
  }
  if (id === 'face_base') {
    return { role: PartRole.FACE_BASE, sideSign: 0, isExactId: true };
  }
  if (id.startsWith('face_')) {
    return { role: PartRole.FACE_EXTRA, sideSign, isExactId: false };
  }
  if (id.startsWith('blush')) {
    return { role: PartRole.BLUSH, sideSign, isExactId: id === 'blush' };
  }

  // 4. Head Accessories, Cyber Cat Ears & Dafeiyu Head Fins
  if (id.startsWith('cat_ear_L') || id.startsWith('cat_ear_R')) {
    sideSign = id.startsWith('cat_ear_L') ? 1 : -1;
    return { role: PartRole.CAT_EAR, sideSign, isExactId: id === 'cat_ear_L' || id === 'cat_ear_R' };
  }
  if (id.startsWith('head_fin_L') || id.startsWith('head_fin_R') || id.startsWith('fin_L') || id.startsWith('fin_R')) {
    sideSign = id.includes('_L') ? 1 : -1;
    return { role: PartRole.HEAD_FIN, sideSign, isExactId: id === 'head_fin_L' || id === 'head_fin_R' };
  }
  if (id.startsWith('maid_headdress') || id.startsWith('headdress_') || id.startsWith('bow_head_')) {
    return { role: PartRole.MAID_HEADDRESS, sideSign, isExactId: id === 'maid_headdress' || id === 'maid_headdress_base' };
  }
  if (id.startsWith('butterfly_L') || id.startsWith('butterfly_R')) {
    sideSign = id.startsWith('butterfly_L') ? 1 : -1;
    return { role: PartRole.BUTTERFLY, sideSign, isExactId: id === 'butterfly_L' || id === 'butterfly_R' };
  }

  // 5. Hair Strands
  if (id === 'back_hair') {
    return { role: PartRole.BACK_HAIR_WARP, sideSign: 0, isExactId: true };
  }
  if (id === 'back_hair_L' || id === 'back_hair_R') {
    return { role: PartRole.BACK_HAIR_WING, sideSign: id === 'back_hair_L' ? 1 : -1, isExactId: true };
  }
  if (id.startsWith('hair_back_') || id.startsWith('back_hair_')) {
    return { role: PartRole.HAIR_BACK_STRAND, sideSign, isExactId: id === 'hair_back_core' || id === 'hair_back_sheen' };
  }
  if (id === 'hair_bun_L' || id === 'hair_bun_R') {
    return { role: PartRole.HAIR_BUN, sideSign: id === 'hair_bun_L' ? 1 : -1, isExactId: true };
  }
  if (id === 'star_hairpin') {
    return { role: PartRole.STAR_HAIRPIN, sideSign: 1, isExactId: true };
  }
  if (id === 'star_float_L' || id === 'star_float_R') {
    return { role: PartRole.STAR_FLOAT, sideSign: id === 'star_float_L' ? 1 : -1, isExactId: true };
  }
  if (id.startsWith('star_charm_')) {
    return { role: PartRole.STAR_CHARM, sideSign, isExactId: true };
  }
  if (id.startsWith('twintail_L') || id.startsWith('twintail_R')) {
    sideSign = id.startsWith('twintail_L') ? 1 : -1;
    return { role: PartRole.TWINTAIL, sideSign, isExactId: id === 'twintail_L' || id === 'twintail_R' };
  }
  if (id.startsWith('hair_side_L') || id.startsWith('hair_side_R')) {
    sideSign = id.startsWith('hair_side_L') ? 1 : -1;
    return { role: PartRole.HAIR_SIDE, sideSign, isExactId: id === 'hair_side_L' || id === 'hair_side_R' };
  }
  if (id === 'hair_bangs_center' || id === 'hair_bangs_L' || id === 'hair_bangs_R') {
    const petalSign = id === 'hair_bangs_L' ? 1 : id === 'hair_bangs_R' ? -1 : 0;
    return { role: PartRole.HAIR_BANGS_CENTER, sideSign: petalSign, isExactId: true };
  }
  if (id === 'hair_bangs_cheek_L' || id === 'hair_bangs_cheek_R') {
    return { role: PartRole.HAIR_BANGS_CHEEK, sideSign: id === 'hair_bangs_cheek_L' ? 1 : -1, isExactId: true };
  }
  if (id.startsWith('hair_bangs')) {
    return { role: PartRole.HAIR_BANGS, sideSign, isExactId: id === 'hair_bangs' };
  }
  if (id.startsWith('ahoge')) {
    return { role: PartRole.AHOGE, sideSign, isExactId: id === 'ahoge' };
  }

  // 6. Tails (5-Segment Whale Tail & Fluffy Cat Tail)
  if (id.startsWith('whale_tail')) {
    return { role: PartRole.WHALE_TAIL, sideSign, isExactId: id === 'whale_tail' || id === 'whale_tail_base' };
  }
  if (id === 'tail') {
    return { role: PartRole.CAT_TAIL, sideSign: 0, isExactId: true };
  }

  // 7. Body, Arms, Skirts, Apron, Lace, Ribbons, Legs, Bodice, Collar
  if (id === 'body_inner') {
    return { role: PartRole.BODY_INNER, sideSign: 0, isExactId: true };
  }
  if (id === 'body_chest') {
    return { role: PartRole.BODY_CHEST, sideSign: 0, isExactId: true };
  }
  if (id === 'body_abdomen') {
    return { role: PartRole.BODY_ABDOMEN, sideSign: 0, isExactId: true };
  }
  if (id.startsWith('neck_shadow')) {
    return { role: PartRole.NECK_SHADOW, sideSign: 0, isExactId: id === 'neck_shadow' };
  }
  if (id.startsWith('body_')) {
    return { role: PartRole.BODY_GENERIC, sideSign, isExactId: false };
  }
  if (id.startsWith('jacket_torso')) {
    return { role: PartRole.JACKET_TORSO, sideSign, isExactId: id === 'jacket_torso' };
  }
  if (id === 'skirt_pleated' || id === 'skirt_pleated_back') {
    return { role: PartRole.SKIRT_PLEATED, sideSign: id === 'skirt_pleated_back' ? -1 : 0, isExactId: true };
  }
  if (id === 'skirt_back') {
    return { role: PartRole.SKIRT_BACK, sideSign: 0, isExactId: true };
  }
  if (id === 'skirt_petticoat_front') {
    return { role: PartRole.SKIRT_BACK, sideSign: 1, isExactId: true };
  }
  if (
    id === 'coat_flap_L' ||
    id === 'coat_flap_L_front' ||
    id === 'coat_flap_R' ||
    id === 'coat_flap_R_back'
  ) {
    return {
      role: PartRole.COAT_FLAP,
      sideSign: id === 'coat_flap_L' || id === 'coat_flap_L_front' ? 1 : -1,
      isExactId: true,
    };
  }
  if (id.startsWith('skirt_') || id.startsWith('apron_') || id.startsWith('lace_')) {
    return { role: PartRole.CLOTH_SWAY, sideSign, isExactId: false };
  }
  if (id.startsWith('strap_')) {
    return { role: PartRole.STRAP, sideSign: sideSign || (id.includes('_L') ? 1 : -1), isExactId: id === 'strap_L' || id === 'strap_R' };
  }
  if (id.startsWith('hip_pouch_')) {
    return { role: PartRole.HIP_POUCH, sideSign, isExactId: id === 'hip_pouch_ribbon_L' };
  }
  if (id.startsWith('waist_ribbon') || id.startsWith('bow_waist_')) {
    return { role: PartRole.WAIST_RIBBON, sideSign, isExactId: id === 'waist_ribbon' };
  }
  if (id.startsWith('ribbon_')) {
    return { role: PartRole.RIBBON, sideSign, isExactId: id === 'ribbon_R' };
  }
  if (
    id.startsWith('arm_L') ||
    id.startsWith('arm_R') ||
    id.startsWith('sleeve_') ||
    id.startsWith('hand_')
  ) {
    if (sideSign === 0) {
      sideSign = id.includes('left') ? 1 : id.includes('right') ? -1 : 1;
    }
    return { role: PartRole.ARM_LIMB, sideSign, isExactId: id === 'arm_L' || id === 'arm_R' };
  }
  if (id.startsWith('leg_') || id.startsWith('shoe_')) {
    return { role: PartRole.LOWER_BODY, sideSign, isExactId: false };
  }
  if (
    id.startsWith('bodice_') ||
    id.startsWith('collar_') ||
    id.startsWith('brooch') ||
    id.startsWith('badge_') ||
    id.startsWith('shoulder_lace_')
  ) {
    return { role: PartRole.CHEST_ACCESSORY, sideSign, isExactId: false };
  }

  // 8. Group Fallback
  if (meta.group === 'head' || meta.group === 'face' || meta.group === 'hair') {
    return { role: PartRole.FALLBACK_HEAD, sideSign, isExactId: false };
  }
  return { role: PartRole.FALLBACK_BODY, sideSign, isExactId: false };
}

/**
 * Explicit list of roles deformed in the head's local roll frame (via `applyHeadTransformInPlace`).
 * Includes all Hakimi-specific head parts (5-petal bangs, twin buns, star hairpin, back hair wings, earrings).
 */
export function isHeadAttachedRole(role: PartRole): boolean {
  switch (role) {
    case PartRole.TWINTAIL:
    case PartRole.BUTTERFLY:
    case PartRole.BACK_HAIR_WARP:
    case PartRole.BACK_HAIR_WING:
    case PartRole.HAIR_BACK_STRAND:
    case PartRole.HAIR_BUN:
    case PartRole.CAT_EAR:
    case PartRole.HEAD_FIN:
    case PartRole.MAID_HEADDRESS:
    case PartRole.EAR:
    case PartRole.EARRING:
    case PartRole.FACE_BASE:
    case PartRole.FACE_EXTRA:
    case PartRole.BLUSH:
    case PartRole.NOSE:
    case PartRole.EYE_SCLERA:
    case PartRole.EYE_IRIS:
    case PartRole.EYE_HIGHLIGHT_MAIN:
    case PartRole.EYE_HIGHLIGHT_SUB:
    case PartRole.EYE_STARRY:
    case PartRole.EYE_LASHES_UPPER:
    case PartRole.EYE_LASHES_LOWER:
    case PartRole.EYE_CREASE:
    case PartRole.EYE_CLOSED:
    case PartRole.EYE_BLANK:
    case PartRole.EYE_GENERIC:
    case PartRole.BROW:
    case PartRole.MOUTH_CLOSED:
    case PartRole.MOUTH_POUT:
    case PartRole.MOUTH_DROOL_OPEN:
    case PartRole.MOUTH_DROOL:
    case PartRole.MOUTH_CAVITY:
    case PartRole.MOUTH_TEETH:
    case PartRole.MOUTH_TONGUE:
    case PartRole.MOUTH_GENERIC:
    case PartRole.HAIR_SIDE:
    case PartRole.HAIR_BANGS:
    case PartRole.HAIR_BANGS_CENTER:
    case PartRole.HAIR_BANGS_CHEEK:
    case PartRole.STAR_HAIRPIN:
    case PartRole.AHOGE:
    case PartRole.PROP_HEAD:
    case PartRole.FALLBACK_HEAD:
      return true;
    default:
      return false;
  }
}

/**
 * True iff a rig part is eligible to bind to `head9Axis.parts` or `head9Axis.groups`.
 */
export function isHead9AxisEligiblePart(meta: Pick<Live2DPartMeta, 'id' | 'group'>): boolean {
  return isHeadAttachedRole(classifyPartRole(meta).role);
}
