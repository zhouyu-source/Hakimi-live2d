import type { ParamValues } from '../types/live2d';

// ~107 BPM (2.24s per full 4-beat Step-Touch cycle) — relaxed, bouncy dance cadence with room to breathe
const BEAT_SEC = 0.56;

// Footprint targets in renderer step units (1.0 = 36px on 864px canvas):
// - Wide outward step: +1.18 (+42.5px)
// - Inward light-touch tuck: -1.32 (opposite leg moves +47.5px, closing inner shoe gap from 18.2px -> 13.2px with zero overlap!)
// - Single-step net stride: (1.18 + 1.32) * 36 = 90.0px; full body lateral travel ~ ±41.5px (~83px sweep)
const LEG_OUT = 1.18;
const LEG_TUCK = -1.32;
const TOUCH_LIFT = 0.06;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(t: number): number {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

/**
 * Brisk take-off with velvety, cushioned deceleration (zero dead stall at either end).
 */
function easeStepOut(t: number): number {
  const x = clamp(t, 0, 1);
  const cubicOut = 1 - Math.pow(1 - x, 2.35);
  return lerp(smoothstep(x), cubicOut, 0.55);
}

/**
 * Natural continuous sweep for the inward touch leg: glides smoothly and lands right on the beat
 * so the next outward step rebounds immediately with zero frozen pause.
 */
function easeSweepIn(t: number): number {
  const x = clamp(t, 0, 1);
  return 0.5 - 0.5 * Math.cos(Math.PI * Math.pow(x, 0.92));
}

/**
 * Dance-groove wave with richer harmonic flow (expressive linger at poses, fluid whip through center).
 */
function grooveWave(theta: number, linger = 0.16): number {
  return (Math.sin(theta) + linger * Math.sin(3 * theta)) / (1 + linger);
}

/**
 * Evaluates one leg across a continuous 4-beat Step-Touch cycle (zero dead plateaus):
 * - Beat 0 [0..1): Spring off ball-of-foot touch -> wide outward stride with early knee-lift peak -> cushioned plant at p=0.96
 * - Beat 1 [1..2): Solidly planted support foot (0.00px ground lock!) while opposite foot sweeps in to touch
 * - Beat 2 [2..3): Solidly planted support foot as opposite foot pushes out wide
 * - Beat 3 [3..4): Full-beat continuous sweep inward -> ball-of-foot light touch right at p=4.0 for instant Beat 0 rebound
 */
function evalSingleLegCycle(pRaw: number): { stepX: number; lift: number } {
  const p = ((pRaw % 4) + 4) % 4;
  if (p < 1) {
    const u = clamp(p / 0.96, 0, 1);
    const s = easeStepOut(u);
    const stepX = lerp(LEG_TUCK, LEG_OUT, s);
    // Early peak at u ~= 0.40 (brisk knee pick-up, gentle cushioned touchdown)
    const uSkew = Math.pow(u, 0.78);
    const arc = Math.sin(Math.PI * uSkew);
    const lift = u < 1 ? TOUCH_LIFT * Math.pow(1 - u, 1.8) + Math.pow(arc, 1.25) * 1.0 : 0;
    return { stepX, lift };
  }
  if (p < 3) {
    return { stepX: LEG_OUT, lift: 0 };
  }
  const u = clamp(p - 3, 0, 1);
  const s = easeSweepIn(u);
  const stepX = lerp(LEG_OUT, LEG_TUCK, s);
  const arc = Math.sin(Math.PI * u);
  const lift = Math.pow(arc, 1.3) * 0.76 + TOUCH_LIFT * Math.pow(u, 1.4);
  return { stepX, lift };
}

/**
 * Human-like weight-transfer curve (C2 continuous, zero flat pauses):
 * - During Beat 0 (left foot stepping right), weight surges decisively onto the landing right-side foot (~82% settled by p=1.0)
 * - During Beat 1 (right foot tucking in), pelvis finishes gliding over the support foot & pops gently into the hip
 * - Mirrored cleanly for Beats 2 & 3
 */
function evalWeightShiftX(p: number): number {
  const th = (p - 0.56) * Math.PI * 0.5;
  // Asymmetric harmonics push weight earlier onto the landing step and glide softly through the tuck beat
  const w =
    0.96 * Math.sin(th) +
    0.16 * Math.sin(3 * th) -
    0.11 * Math.cos(2 * th) * Math.sin(th);
  return clamp(w * 1.06, -1.16, 1.16);
}

/**
 * 4-beat dance Step-Touch ("开步沉胯 -> 收脚轻点即出 -> 反向开步沉胯 -> 轻点即出"):
 * - True 90px stride & ~±41.5px full-body travel with 0.00px planted-foot ground lock
 * - Leading hip-pop isolation + waist-pivoted counter-balanced torso S-curve
 * - Smooth elastic Down-Up dance bounce on every beat (zero hard slamming)
 * - Asymmetric opening/folding shoulder+elbow arm choreography & joyful expressive head follow-through
 */
export function applySwayDanceMotion(elapsedSec: number, working: ParamValues): void {
  const tSec = Math.max(0, elapsedSec);
  const intro = smoothstep(clamp(tSec / 0.34, 0, 1));
  const p = (tSec / BEAT_SEC) % 4;
  const q = p % 2;

  const leftLeg = evalSingleLegCycle(p);
  const rightLeg = evalSingleLegCycle(p + 2);
  const legLX = leftLeg.stepX * intro;
  const legRX = -rightLeg.stepX * intro;
  const legLLift = leftLeg.lift * intro;
  const legRLift = rightLeg.lift * intro;

  // Weight shift leads smoothly onto the landing support foot (no robotic stops!)
  const shiftX = evalWeightShiftX(p) * intro;

  // Elastic Down-Up dance groove on EVERY beat (C-infinity smooth, zero hard slam):
  // - Wide-step landing cushion (q ~= 1.06): -0.82 (~-7.8px deep soft knee-flex)
  // - Ball-of-foot light touch (q ~= 0.06): -0.50 (~-4.8px springy tap dip)
  // - Mid-stride & mid-tuck float (q ~= 0.56 & 1.56): +0.66 (~+6.3px buoyant lift)
  const bounce =
    (-0.66 * Math.cos(2 * Math.PI * (q - 0.06)) + 0.16 * Math.cos(Math.PI * (q - 0.06))) * intro;

  // Stage 1 (Hip lead, slightly ahead of torso): Hip pops subtly toward the supporting foot to form S-curve contrapposto
  const hipSway = grooveWave((p - 0.54) * Math.PI * 0.5, 0.2) * 1.05 * intro;

  working.ParamStepShiftX = shiftX;
  working.ParamStepBounceY = bounce;
  working.ParamHipSwayX = hipSway;
  working.ParamLegLStepX = legLX;
  working.ParamLegRStepX = legRX;
  working.ParamLegLLift = legLLift;
  working.ParamLegRLift = legRLift;
  working.ParamLegStep = clamp(shiftX * 0.55 + (legRLift - legLLift) * 0.35, -1, 1);
  working.ParamLegSpread = (0.04 * (1 - Math.cos(p * Math.PI)) * 0.5) * intro;

  // Stage 2 (+0.20 beat lag): Counter-balance torso lean around the waist (step right -> hip right, upper body gently leans left!)
  const torsoSide = grooveWave((p - 0.72) * Math.PI * 0.5, 0.16) * intro;
  const beatGroove = Math.sin((p - 0.32) * Math.PI) * intro;
  working.ParamBodyAngleZ = clamp(-torsoSide * 7.6 - beatGroove * 0.9, -12, 12);
  working.ParamBodyAngleX = clamp(grooveWave((p - 0.58) * Math.PI * 0.5, 0.14) * 7.2 * intro, -15, 15);
  working.ParamBodyAngleY = clamp(bounce * 3.6, -10, 10);

  // Stage 3 (+0.26..0.38 beat lag): Expressive dance arms — leading side opens & lifts gracefully, trailing side folds softly in
  const armPhaseL = (p - 0.72) * Math.PI * 0.5;
  const armPhaseR = (p - 0.84) * Math.PI * 0.5;
  const armWaveL = grooveWave(armPhaseL, 0.16) * intro;
  const armWaveR = grooveWave(armPhaseR, 0.16) * intro;
  // 2-beat bouncy shoulder/sleeve pulse synchronized slightly behind knee groove
  const armBounceL = (0.5 - 0.5 * Math.cos((p - 0.24) * Math.PI)) * 0.22 * intro;
  const armBounceR = (0.5 - 0.5 * Math.cos((p - 0.38) * Math.PI)) * 0.22 * intro;
  // Stepping right (+armWaveL): right-side arm_L opens outward & up (+); left-side arm_R tucks softly inward (-)
  working.ParamArmL = clamp(armWaveL * 0.74 + Math.max(0, armWaveL) * 0.22 + armBounceL - 0.06 * intro, -1, 1);
  working.ParamArmR = clamp(-armWaveR * 0.74 + Math.max(0, -armWaveR) * 0.22 + armBounceR - 0.06 * intro, -1, 1);

  // Elbows trail behind shoulders (+0.20 beat) for fluid S-curve whip & delicate wrist lift on every beat
  const elbowWaveL = grooveWave((p - 0.92) * Math.PI * 0.5, 0.12) * intro;
  const elbowWaveR = grooveWave((p - 1.04) * Math.PI * 0.5, 0.12) * intro;
  working.ParamArmElbowL = clamp(elbowWaveL * 0.82 + armBounceL * 1.15, -1, 1);
  working.ParamArmElbowR = clamp(-elbowWaveR * 0.82 + armBounceR * 1.15, -1, 1);

  // Stage 4 (+0.34 beat lag): Playful head tilt trailing torso + buoyant beat nod + camera-facing glance
  const headTilt = grooveWave((p - 0.90) * Math.PI * 0.5, 0.14) * intro;
  const headLook = grooveWave((p - 0.76) * Math.PI * 0.5, 0.12) * intro;
  const headNod = Math.sin(Math.PI * (q - 0.08)) * intro;
  working.ParamAngleZ = clamp(-headTilt * 11.2 - beatGroove * 1.4, -30, 30);
  working.ParamAngleX = clamp(headLook * 11.5, -30, 30);
  working.ParamAngleY = clamp(bounce * 4.4 + headNod * 1.8 + 1.2 * intro, -30, 30);
  working.ParamEyeBallX = clamp(-headLook * 0.46, -1, 1);
  working.ParamEyeBallY = clamp(-bounce * 0.14, -1, 1);

  // Subtle lively dance expression (only boosts softly via Math.max so manual expressions stay respected)
  const joyPulse = (0.18 + 0.10 * (0.5 + 0.5 * Math.sin(Math.PI * (q + 0.15)))) * intro;
  working.ParamEyeLSmile = Math.max(working.ParamEyeLSmile, joyPulse);
  working.ParamEyeRSmile = Math.max(working.ParamEyeRSmile, joyPulse);
  working.ParamMouthForm = Math.max(working.ParamMouthForm, 0.42 * intro);
  working.ParamBrowLY = Math.max(working.ParamBrowLY, 0.14 * intro + Math.max(0, bounce) * 0.12);
  working.ParamBrowRY = Math.max(working.ParamBrowRY, 0.14 * intro + Math.max(0, bounce) * 0.12);
}
