import { createDefaultParams, type ParamValues, type PhysicsConfig } from '../types/live2d';
import { MultiPendulumChain } from './bezierWarp';

/**
 * Commercial Live2D Physics3 Engine
 *
 * Implements coupled multi-stage pendulum chains (Live2D Cubism Physics3 spec):
 * - 2-step Bangs chain
 * - 3-step Side Hair chain (mid + trailing sky-cyan tips)
 * - 3-step Back Hair chain (mid + trailing fluffy tips)
 * - 2-step High-Bounce Ahoge chain
 * - 2-step Cybernetic Cat-Ear metallic spring
 * - 2D Liquid "Eye Jelly" X/Y wobble oscillator (for glossy iris highlights)
 * - High-frequency Outer Eyelash Wing micro-wiggle
 * - 2-step Heavy Pleated Skirt cloth pendulum
 * - 3-step Light Dangling Ribbon & Hip Pouch pendulum
 * - 3-step Aquatic Whale Tail coupled S-wave pendulum (Dafeiyu)
 * - Smooth Shoulder/Sleeve Arm follow-through
 */
export class Live2DPhysicsEngine {
  private hairFrontChain = new MultiPendulumChain([
    { length: 0.80, reaction: 1.38, damping: 3.15, stiffness: 34, scale: 1.22 },
  ]);

  // 胸前两侧垂发专享更宽广的摆动软/硬限位，大幅甩头或摆步时不撞限位卡停
  private hairSideChain = new MultiPendulumChain(
    [
      { length: 0.92, reaction: 1.28, damping: 3.35, stiffness: 34, scale: 1.04 },
      { length: 1.28, reaction: 1.48, damping: 2.55, stiffness: 25, scale: 1.34 },
    ],
    { softMaxOut: 2.05, hardMaxOut: 2.55 }
  );

  private hairBackChain = new MultiPendulumChain([
    { length: 1.15, reaction: 0.92, damping: 5.0, stiffness: 38, scale: 0.85 },
    { length: 1.45, reaction: 1.1, damping: 4.0, stiffness: 30, scale: 1.15 },
  ]);

  // Independent lighter curly wing chains (distinct resonant frequencies + graceful flutter without over-flying)
  private hairBackWingRChain = new MultiPendulumChain([
    { length: 0.88, reaction: 1.05, damping: 3.9, stiffness: 46, scale: 0.85 },
    { length: 1.18, reaction: 1.12, damping: 3.2, stiffness: 36, scale: 1.0 },
  ]);

  private hairBackWingLChain = new MultiPendulumChain([
    { length: 1.02, reaction: 1.02, damping: 3.6, stiffness: 40, scale: 0.85 },
    { length: 1.34, reaction: 1.08, damping: 3.0, stiffness: 31, scale: 1.0 },
  ]);

  private ahogeChain = new MultiPendulumChain([
    { length: 0.65, reaction: 1.45, damping: 3.6, stiffness: 68, scale: 1.15 },
  ]);

  private catEarChain = new MultiPendulumChain([
    { length: 0.6, reaction: 1.25, damping: 5.4, stiffness: 88, scale: 1.0 },
  ]);

  private eyeJellyXChain = new MultiPendulumChain([
    { length: 0.55, reaction: 1.35, damping: 4.2, stiffness: 95, scale: 1.0 },
  ]);

  private eyeJellyYChain = new MultiPendulumChain([
    { length: 0.55, reaction: 1.45, damping: 4.0, stiffness: 98, scale: 1.0 },
  ]);

  private lashWiggleChain = new MultiPendulumChain([
    { length: 0.45, reaction: 1.5, damping: 5.8, stiffness: 120, scale: 1.0 },
  ]);

  // 2-Stage Coupled Soft Pleated Skirt Cloth Chain (mid pleats -> lagging ruffled hem S-wave!)
  private skirtChain = new MultiPendulumChain([
    { length: 1.18, reaction: 0.66, damping: 4.6, stiffness: 36, scale: 0.86 },
    { length: 1.52, reaction: 0.84, damping: 3.6, stiffness: 25, scale: 1.02 },
  ]);

  // Independent Inner White Ruffled Petticoat 2-Stage Chain (softer, slightly slower & lingering secondary ripple!)
  private petticoatChain = new MultiPendulumChain([
    { length: 1.04, reaction: 0.54, damping: 3.35, stiffness: 21, scale: 0.74 },
    { length: 1.44, reaction: 0.76, damping: 2.55, stiffness: 14.8, scale: 0.92 },
  ]);

  private ribbonChain = new MultiPendulumChain([
    { length: 1.15, reaction: 0.96, damping: 4.1, stiffness: 30, scale: 0.98 },
    { length: 1.45, reaction: 1.08, damping: 3.6, stiffness: 24, scale: 1.12 },
  ]);

  // Independent Gravity-Vertical Star Charm Pendulums (zero static gaze/body-turn angle bias!)
  // Driven purely by inertial anchor velocity so charms always settle straight downward even while looking left/right.
  private charmSkirtChain = new MultiPendulumChain([
    { length: 0.78, reaction: 1.25, damping: 2.35, stiffness: 36, scale: 1.0 },
  ]);

  private charmRibbonChain = new MultiPendulumChain([
    { length: 0.92, reaction: 1.3, damping: 2.1, stiffness: 30, scale: 1.0 },
  ]);

  private charmLegChain = new MultiPendulumChain([
    { length: 0.64, reaction: 1.2, damping: 2.55, stiffness: 42, scale: 1.0 },
  ]);

  // Independent Crisp Metallic Earring Pendulums (asymmetric micro-frequency for natural lively dangle!)
  private earringRChain = new MultiPendulumChain([
    { length: 0.52, reaction: 1.55, damping: 1.85, stiffness: 46, scale: 1.0 },
  ]);

  private earringLChain = new MultiPendulumChain([
    { length: 0.56, reaction: 1.50, damping: 1.98, stiffness: 42, scale: 1.0 },
  ]);

  private whaleTailChain = new MultiPendulumChain([
    { length: 1.05, reaction: 0.9, damping: 3.4, stiffness: 28, scale: 0.85 },
    { length: 1.35, reaction: 1.15, damping: 2.8, stiffness: 22, scale: 1.05 },
    { length: 1.65, reaction: 1.35, damping: 2.3, stiffness: 17, scale: 1.2 },
  ]);

  // Bust 2D spring state (normalized offsets; +Y = sag down in canvas space)
  private bustX = 0;
  private bustVX = 0;
  private bustY = 0;
  private bustVY = 0;
  private prevBodyY = 0;
  private prevBreath = 0.5;

  private prevAngleX = 0;
  private prevAngleY = 0;
  private prevAngleZ = 0;
  private prevBodyX = 0;
  private prevBodyZ = 0;
  private prevGazeX = 0;
  private prevGazeY = 0;
  private prevEyeOpen = 1;
  private prevSkirtSway = 0;
  private prevRibbonSway = 0;
  private prevLegSpread = 0;
  private prevLegStep = 0;
  private prevStepShiftX = 0;
  private prevStepBounceY = 0;
  private prevLegRStepX = 0;
  private prevInitialized = false;

  private elapsed = 0;
  private blinkTimer = 2.4;
  private blinkPhase = -1;
  private stageScratch = new Float32Array(4);
  private outParams: ParamValues = createDefaultParams();

  public reset(): void {
    this.hairFrontChain.reset();
    this.hairSideChain.reset();
    this.hairBackChain.reset();
    this.hairBackWingRChain.reset();
    this.hairBackWingLChain.reset();
    this.ahogeChain.reset();
    this.catEarChain.reset();
    this.eyeJellyXChain.reset();
    this.eyeJellyYChain.reset();
    this.lashWiggleChain.reset();
    this.skirtChain.reset();
    this.petticoatChain.reset();
    this.ribbonChain.reset();
    this.charmSkirtChain.reset();
    this.charmRibbonChain.reset();
    this.charmLegChain.reset();
    this.earringRChain.reset();
    this.earringLChain.reset();
    this.whaleTailChain.reset();
    this.bustX = 0;
    this.bustVX = 0;
    this.bustY = 0;
    this.bustVY = 0;
    this.prevSkirtSway = 0;
    this.prevRibbonSway = 0;
    this.prevLegSpread = 0;
    this.prevLegStep = 0;
    this.prevStepShiftX = 0;
    this.prevStepBounceY = 0;
    this.prevLegRStepX = 0;
    this.prevInitialized = false;
    this.blinkPhase = -1;
    this.blinkTimer = 2.2;
  }

  public update(
    dtRaw: number,
    input: ParamValues,
    config: PhysicsConfig,
    allowAutoBlink: boolean
  ): ParamValues {
    const dt = Math.min(Math.max(dtRaw, 0.001), 0.05);
    this.elapsed += dt;

    const out = this.outParams;
    Object.assign(out, input);

    // 1. Natural Breathing cycle
    if (config.breathEnabled) {
      const wave = 0.5 + 0.5 * Math.sin(this.elapsed * 1.82 * config.breathSpeed);
      out.ParamBreath = Math.min(1, Math.max(0, wave * Math.min(1.4, config.breathAmp)));
    }

    // 2. Cybernetic Cat-Ear LED subtle alive pulse
    if (config.ledPulse) {
      const pulse = 0.09 * Math.sin(this.elapsed * 2.55) + 0.03 * Math.sin(this.elapsed * 5.2);
      out.ParamCatEarGlow = Math.max(0, Math.min(1.5, out.ParamCatEarGlow + pulse));
    }

    // 3. Natural Asymmetric Anime Auto-Blink (occasional double-blink!)
    // 流口水 / 豆豆白眼表情期间禁用自动眨眼，避免眼皮抽动破坏放空喜剧观感
    const suppressAutoBlink =
      (out.ParamEyeBlank ?? 0) > 0.15 || (out.ParamMouthDrool ?? 0) > 0.15;
    if (config.autoBlink && allowAutoBlink && !suppressAutoBlink) {
      if (this.blinkPhase < 0) {
        this.blinkTimer -= dt;
        if (this.blinkTimer <= 0) {
          this.blinkPhase = 0;
          const isDoubleBlink = Math.random() < 0.16;
          const jitter = 0.65 + Math.random() * 0.7;
          this.blinkTimer = isDoubleBlink ? 0.28 : Math.max(1.2, config.blinkInterval * jitter);
        }
      } else {
        const blinkDuration = 0.19;
        this.blinkPhase += dt / blinkDuration;
        if (this.blinkPhase >= 1) {
          this.blinkPhase = -1;
        } else {
          const p = this.blinkPhase;
          const closedAmount =
            p < 0.36
              ? Math.sin((p / 0.36) * (Math.PI / 2))
              : Math.cos(((p - 0.36) / 0.64) * (Math.PI / 2));
          const mult = Math.max(0, 1 - closedAmount);
          out.ParamEyeLOpen *= mult;
          out.ParamEyeROpen *= mult;
        }
      }
    } else if (suppressAutoBlink) {
      this.blinkPhase = -1;
    }

    // 4. Multi-Stage Coupled Pendulum Physics3 Simulation
    if (config.enabled) {
      const avgEyeOpen = (out.ParamEyeLOpen + out.ParamEyeROpen) * 0.5;
      if (!this.prevInitialized) {
        this.prevAngleX = out.ParamAngleX;
        this.prevAngleY = out.ParamAngleY;
        this.prevAngleZ = out.ParamAngleZ;
        this.prevBodyX = out.ParamBodyAngleX;
        this.prevBodyZ = out.ParamBodyAngleZ;
        this.prevBodyY = out.ParamBodyAngleY;
        this.prevBreath = out.ParamBreath;
        this.prevGazeX = out.ParamEyeBallX;
        this.prevGazeY = out.ParamEyeBallY;
        this.prevEyeOpen = avgEyeOpen;
        this.prevLegSpread = out.ParamLegSpread ?? 0;
        this.prevLegStep = out.ParamLegStep ?? 0;
        this.prevStepShiftX = out.ParamStepShiftX ?? 0;
        this.prevStepBounceY = out.ParamStepBounceY ?? 0;
        this.prevLegRStepX = out.ParamLegRStepX ?? 0;
        this.prevInitialized = true;
      }
      const vx = (out.ParamAngleX - this.prevAngleX) / dt;
      const vy = (out.ParamAngleY - this.prevAngleY) / dt;
      const vz = (out.ParamAngleZ - this.prevAngleZ) / dt;
      const vbx = (out.ParamBodyAngleX - this.prevBodyX) / dt;
      const vbz = (out.ParamBodyAngleZ - this.prevBodyZ) / dt;
      const vgx = (out.ParamEyeBallX - this.prevGazeX) / dt;
      const vgy = (out.ParamEyeBallY - this.prevGazeY) / dt;
      const vEyeOpen = (avgEyeOpen - this.prevEyeOpen) / dt;
      const vStepShiftX = ((out.ParamStepShiftX ?? 0) - this.prevStepShiftX) / dt;
      const vStepBounceY = ((out.ParamStepBounceY ?? 0) - this.prevStepBounceY) / dt;

      const kMult = config.hairStiffness;
      const dMult = config.hairDamping;
      const clothMult = config.clothIntensity;
      const jellyMult = config.eyeJellyIntensity;

      // Ambient subtle studio breeze so hair & ribbons never look completely frozen
      const breeze1 = Math.sin(this.elapsed * 1.45) * 0.042 + Math.sin(this.elapsed * 2.7) * 0.014;
      const breezeFront = Math.sin(this.elapsed * 1.85 + 0.35) * 0.088 + Math.sin(this.elapsed * 3.4 + 0.9) * 0.028;
      const breezeSide = Math.sin(this.elapsed * 1.52) * 0.095 + Math.sin(this.elapsed * 2.85 + 1.2) * 0.032;
      const breeze2 = Math.sin(this.elapsed * 1.2 + 0.8) * 0.05;

      const headGravityTilt = (-out.ParamAngleZ / 30) * 0.72 + (-out.ParamBodyAngleZ / 15) * 0.35;
      const hairImpulse = (-vx * 0.017 - vz * 0.025 - vbz * 0.032) * 16;
      const frontImpulse = (-vx * 0.024 - vz * 0.034 - vbx * 0.016 - vbz * 0.038 - vStepShiftX * 0.065) * 18;
      const sideImpulse = (-vx * 0.026 - vz * 0.038 - vbx * 0.022 - vbz * 0.044 - vStepShiftX * 0.085) * 19;

      // Front Bangs (灵动轻盈微风 + 转头/摆步惯性甩动)
      this.hairFrontChain.stepInto(
        dt,
        headGravityTilt * 0.92 + breezeFront,
        frontImpulse,
        kMult,
        dMult,
        this.stageScratch
      );
      out.ParamHairFront = this.stageScratch[0];

      // Side Hair 2-Stage Coupled Chain (前侧长发辫双节滞后 S 浪甩尾)
      this.hairSideChain.stepInto(
        dt,
        headGravityTilt * 1.08 + breezeSide,
        sideImpulse,
        kMult,
        dMult,
        this.stageScratch
      );
      out.ParamHairSide1 = this.stageScratch[0];
      out.ParamHairSide2 = this.stageScratch[1];

      // Back Hair Center Core 2-Stage Coupled Chain
      this.hairBackChain.stepInto(
        dt,
        headGravityTilt * 0.92 - (out.ParamAngleX / 30) * 0.25 + breeze2,
        hairImpulse * 0.95,
        kMult,
        dMult,
        this.stageScratch
      );
      out.ParamHairBack1 = this.stageScratch[0];
      out.ParamHairBack2 = this.stageScratch[1];

      // Independent Left/Right Outer Curly Hair Wings (distinct frequencies & asymmetric flutter)
      const breezeWingR = Math.sin(this.elapsed * 1.92 + 0.4) * 0.062 + Math.sin(this.elapsed * 3.35) * 0.02;
      const breezeWingL = Math.sin(this.elapsed * 1.64 + 2.15) * 0.062 + Math.sin(this.elapsed * 2.95 + 1.1) * 0.02;
      const wingBaseImp = (-vx * 0.02 - vz * 0.025 - vbx * 0.022 - vbz * 0.028) * 13;
      const wingRImp = wingBaseImp * (wingBaseImp < 0 ? 1.22 : 0.92);
      const wingLImp = wingBaseImp * (wingBaseImp > 0 ? 1.22 : 0.92);

      this.hairBackWingRChain.stepInto(
        dt,
        headGravityTilt * 0.82 - (out.ParamAngleX / 30) * 0.16 + breezeWingR,
        wingRImp,
        kMult * 0.96,
        dMult * 0.92,
        this.stageScratch
      );
      out.ParamHairBackWingR1 = this.stageScratch[0];
      out.ParamHairBackWingR2 = this.stageScratch[1];

      this.hairBackWingLChain.stepInto(
        dt,
        headGravityTilt * 0.82 - (out.ParamAngleX / 30) * 0.16 + breezeWingL,
        wingLImp,
        kMult * 0.92,
        dMult * 0.90,
        this.stageScratch
      );
      out.ParamHairBackWingL1 = this.stageScratch[0];
      out.ParamHairBackWingL2 = this.stageScratch[1];

      // Bouncy Ahoge reacts delightfully to nods, head rolls, breathing & happy emotions!
      const happyPerk = ((out.ParamEyeLSmile + out.ParamEyeRSmile) * 0.5) * 0.2;
      const ahogeImpulse = (-vx * 0.024 - vz * 0.038 + vy * 0.022) * 18;
      this.ahogeChain.stepInto(
        dt,
        headGravityTilt * 0.85 + breeze1 * 1.6 + happyPerk,
        ahogeImpulse,
        kMult,
        dMult,
        this.stageScratch
      );
      out.ParamAhoge = this.stageScratch[0];

      // Cybernetic Cat Ears / Dafeiyu Head Fins
      const earImpulse = (-vy * 0.036 + Math.abs(vz) * 0.014 - vStepBounceY * 0.010) * 20 * config.earBounce;
      const earTarget = (out.ParamBreath - 0.5) * 0.14 * config.earBounce;
      this.catEarChain.stepInto(dt, earTarget, earImpulse, kMult, dMult, this.stageScratch);
      out.ParamCatEarBounce = this.stageScratch[0];

      // Eye Jelly 2D Liquid Wobble (driven by gaze flicks, head movement, and blink bounce!)
      const jellyImpulseX = (-vgx * 0.95 - vx * 0.016 - vz * 0.018) * 18 * jellyMult;
      const jellyImpulseY = (-vgy * 0.95 + vy * 0.018 + vEyeOpen * 0.55) * 18 * jellyMult;
      this.eyeJellyXChain.stepInto(dt, 0, jellyImpulseX, 1.0, 0.85, this.stageScratch);
      out.ParamEyeJellyX = this.stageScratch[0];
      this.eyeJellyYChain.stepInto(dt, 0, jellyImpulseY, 1.0, 0.85, this.stageScratch);
      out.ParamEyeJellyY = this.stageScratch[0];

      // Outer Eyelash Tip Micro-Wiggle (reacts crisply to blinks & head snaps)
      const lashImpulse = (vEyeOpen * 0.72 - vz * 0.018) * 16 * jellyMult;
      this.lashWiggleChain.stepInto(dt, 0, lashImpulse, 1.0, 1.0, this.stageScratch);
      out.ParamLashWiggle = this.stageScratch[0];

      // Pleated Skirt 2-Stage Soft Cloth Sway (mid pleats -> cascading lagging hem S-wave!)
      const vLegStep = ((out.ParamLegStep ?? 0) - this.prevLegStep) / dt;
      const vLegRStep = ((out.ParamLegRStepX ?? 0) - this.prevLegRStepX) / dt;
      const bodyGravityTilt = (-out.ParamBodyAngleZ / 12) * 0.65 + (-out.ParamBodyAngleX / 15) * 0.18;
      const clothImpulse =
        (-vbx * 0.042 - vbz * 0.055 - vx * 0.008 - vLegStep * 0.12 - vStepShiftX * 0.15) * 18 * clothMult;
      const skirtImpulse = Math.tanh((clothImpulse * 0.56) / 80) * 80;
      this.skirtChain.stepInto(
        dt,
        (bodyGravityTilt + breeze2 * 0.65) * clothMult,
        skirtImpulse,
        kMult * 0.92,
        dMult,
        this.stageScratch
      );
      const skirtMid = this.stageScratch[0];
      const skirtHem = this.stageScratch[1];
      out.ParamSkirtSway = skirtMid;
      out.ParamSkirtSway2 = skirtHem;

      // Inner White Ruffled Petticoat (independent softer spring, phase-lagged & airy secondary sway!)
      const breezePetticoat =
        Math.sin(this.elapsed * 1.68 + 1.95) * 0.048 + Math.sin(this.elapsed * 2.95 + 0.7) * 0.015;
      const petticoatImpulse =
        Math.tanh(
          ((-vbx * 0.034 - vbz * 0.044 - vx * 0.005 - vLegStep * 0.16 - vStepShiftX * 0.19) * 16 * clothMult) / 70
        ) * 70;
      this.petticoatChain.stepInto(
        dt,
        (bodyGravityTilt * 0.84 + breezePetticoat * 0.78) * clothMult,
        petticoatImpulse,
        kMult * 0.86,
        dMult * 0.88,
        this.stageScratch
      );
      out.ParamPetticoatSway = this.stageScratch[0];
      out.ParamPetticoatSway2 = this.stageScratch[1];

      // Dangling Tech Ribbons & Hip Pouch 2-Stage Chain
      const ribbonImpulse = Math.tanh((clothImpulse * 0.76) / 100) * 100;
      this.ribbonChain.stepInto(
        dt,
        (bodyGravityTilt * 1.05 + breeze1 * 0.95) * clothMult,
        ribbonImpulse,
        kMult * 0.85,
        dMult,
        this.stageScratch
      );
      const ribTip = this.stageScratch[1];
      out.ParamRibbonSway = ribTip;

      // Independent Gravity-Vertical Star Charms (zero static gaze/body-turn tilt bias!)
      const vSkirt = (skirtHem - this.prevSkirtSway) / dt;
      const vRibbon = (ribTip - this.prevRibbonSway) / dt;
      const vLegSpread = ((out.ParamLegSpread ?? 0) - this.prevLegSpread) / dt;

      const charmSkirtImpulse =
        Math.tanh(((-vbx * 0.06 - vbz * 0.068 - vx * 0.01 - vSkirt * 1.05) * 18 * clothMult) / 28) * 28;
      this.charmSkirtChain.stepInto(dt, 0, charmSkirtImpulse, kMult * 0.95, dMult, this.stageScratch);
      out.ParamCharmSkirtSway = this.stageScratch[0];

      const charmRibbonImpulse =
        Math.tanh(((-vbx * 0.055 - vbz * 0.065 - vRibbon * 1.45) * 18 * clothMult) / 28) * 28;
      this.charmRibbonChain.stepInto(dt, 0, charmRibbonImpulse, kMult * 0.92, dMult, this.stageScratch);
      out.ParamCharmRibbonSway = this.stageScratch[0];

      const charmLegImpulse =
        Math.tanh(
          ((-vbx * 0.07 - vbz * 0.082 - vx * 0.012 + vLegSpread * 1.45 - vLegStep * 0.95 - vLegRStep * 0.32 - vStepShiftX * 0.28) *
            18 *
            clothMult) /
            26
        ) * 26;
      this.charmLegChain.stepInto(dt, 0, charmLegImpulse, kMult * 0.98, dMult, this.stageScratch);
      out.ParamCharmLegSway = this.stageScratch[0];

      // Independent Lively Star Earrings (crisp low-damping metallic pendulum reacting to head snaps, tilt & steps!)
      const earBaseImp =
        (-vx * 0.045 - vz * 0.058 - vbx * 0.036 - vbz * 0.048 - vLegStep * 0.62 - vStepShiftX * 0.20) * 20;
      const earGravityTarget =
        (-out.ParamAngleZ / 30) * 0.58 + (-out.ParamBodyAngleZ / 15) * 0.24;
      const earImpR = Math.tanh((earBaseImp + vy * 0.012 * 10) / 34) * 34;
      const earImpL = Math.tanh((earBaseImp - vy * 0.012 * 10) / 34) * 34;
      this.earringRChain.stepInto(
        dt,
        earGravityTarget + Math.sin(this.elapsed * 2.35 + 0.4) * 0.03,
        earImpR,
        kMult * 0.96,
        dMult * 0.88,
        this.stageScratch
      );
      out.ParamEarringSwayR = this.stageScratch[0];

      this.earringLChain.stepInto(
        dt,
        earGravityTarget + Math.sin(this.elapsed * 2.05 + 2.2) * 0.03,
        earImpL,
        kMult * 0.92,
        dMult * 0.90,
        this.stageScratch
      );
      out.ParamEarringSwayL = this.stageScratch[0];

      this.prevSkirtSway = skirtHem;
      this.prevRibbonSway = ribTip;
      this.prevLegSpread = out.ParamLegSpread ?? 0;
      this.prevLegStep = out.ParamLegStep ?? 0;
      this.prevStepShiftX = out.ParamStepShiftX ?? 0;
      this.prevStepBounceY = out.ParamStepBounceY ?? 0;
      this.prevLegRStepX = out.ParamLegRStepX ?? 0;

      // Dafeiyu 3-Stage Aquatic Whale Tail S-Wave Pendulum (BodyAngleX/Z + gentle breath buoyancy)
      const aquaticWave =
        Math.sin(this.elapsed * 1.35) * 0.14 +
        Math.sin(this.elapsed * 0.68 + 1.1) * 0.06 +
        (out.ParamBreath - 0.5) * 0.12;
      const tailGravityTarget =
        ((-out.ParamBodyAngleZ / 12) * 0.72 + (-out.ParamBodyAngleX / 15) * 0.45) * clothMult +
        aquaticWave * (0.65 + 0.35 * clothMult);
      const tailImpulse = (-vbx * 0.048 - vbz * 0.052) * 16 * clothMult;
      this.whaleTailChain.stepInto(
        dt,
        tailGravityTarget,
        tailImpulse,
        kMult * 0.78,
        dMult * 0.82,
        this.stageScratch
      );
      out.ParamTailSway = Math.max(-1.2, Math.min(1.2, this.stageScratch[2]));

      this.stepBust(dt, out, config, vx, vy, vbx, vbz, vLegStep, vStepShiftX, vStepBounceY);
    } else {
      // Drop the spring state too, so re-enabling starts from rest instead of a frozen jolt.
      this.bustX = this.bustVX = this.bustY = this.bustVY = 0;
      out.ParamBustX = 0;
      out.ParamBustY = 0;
    }

    this.prevAngleX = out.ParamAngleX;
    this.prevAngleY = out.ParamAngleY;
    this.prevAngleZ = out.ParamAngleZ;
    this.prevBodyX = out.ParamBodyAngleX;
    this.prevBodyZ = out.ParamBodyAngleZ;
    this.prevBodyY = out.ParamBodyAngleY;
    this.prevBreath = out.ParamBreath;
    this.prevGazeX = out.ParamEyeBallX;
    this.prevGazeY = out.ParamEyeBallY;
    this.prevEyeOpen = (out.ParamEyeLOpen + out.ParamEyeROpen) * 0.5;

    return out;
  }

  /**
   * Bust physics: an under-damped 2D mass-spring hung from the rib cage (ported from upstream main).
   */
  private stepBust(
    dt: number,
    out: ParamValues,
    config: PhysicsConfig,
    vx: number,
    vy: number,
    vbx: number,
    vbz: number,
    vLegStep: number,
    vStepShiftX = 0,
    vStepBounceY = 0
  ): void {
    const intensity = Number.isFinite(config.bustIntensity) ? Math.max(0, config.bustIntensity) : 1;
    if (intensity <= 0.0001) {
      this.bustX = this.bustVX = this.bustY = this.bustVY = 0;
      out.ParamBustX = 0;
      out.ParamBustY = 0;
      return;
    }
    const soft = Number.isFinite(config.bustSoftness)
      ? Math.max(0.4, Math.min(2, config.bustSoftness))
      : 1;
    const vby = (out.ParamBodyAngleY - this.prevBodyY) / dt;
    const vBreath = (out.ParamBreath - this.prevBreath) / dt;

    const kY = 150 / (soft * soft);
    const kX = 118 / (soft * soft);
    const c = 5.2 / soft;

    // Step bounce vertical excitation (subtle pulse when stepping left/right)
    const stepBounceVel = -Math.sin(Math.PI * (out.ParamLegStep ?? 0)) * vLegStep * 1.1 - vStepBounceY * 0.62;
    // Chest rises with BodyAngleY / inhale -> tissue lags downward (+Y).
    let fy = vby * 2.7 + vBreath * 13 + vy * 0.3 + stepBounceVel;
    // Chest swings toward +X with BodyAngleX / +roll -> tissue lags toward -X.
    let fx = -vbx * 1.45 - vbz * 1.8 - vx * 0.25 - vLegStep * 2.8 - vStepShiftX * 0.92;
    const fyMax = kY * 1.4;
    const fxMax = kX * 1.4;
    fy = fy > fyMax ? fyMax : fy < -fyMax ? -fyMax : fy;
    fx = fx > fxMax ? fxMax : fx < -fxMax ? -fxMax : fx;

    const targetX = (out.ParamBodyAngleZ / 12) * 0.22;

    const steps = dt > 0.025 ? 2 : 1;
    const h = dt / steps;
    const decay = Math.exp(-c * h);
    for (let i = 0; i < steps; i++) {
      this.bustVY += (fy - this.bustY * kY) * h;
      this.bustVY *= decay;
      this.bustY += this.bustVY * h;
      this.bustVX += (fx + (targetX - this.bustX) * kX) * h;
      this.bustVX *= decay;
      this.bustX += this.bustVX * h;
    }
    const lim = 1.6;
    if (this.bustY > lim) { this.bustY = lim; this.bustVY *= -0.3; }
    else if (this.bustY < -lim) { this.bustY = -lim; this.bustVY *= -0.3; }
    if (this.bustX > lim) { this.bustX = lim; this.bustVX *= -0.3; }
    else if (this.bustX < -lim) { this.bustX = -lim; this.bustVX *= -0.3; }

    // Pendulum arc: a sideways swing also lifts the tissue a little.
    const yArc = this.bustY - 0.12 * this.bustX * this.bustX;
    out.ParamBustX = Math.tanh(this.bustX * intensity);
    out.ParamBustY = Math.tanh(yArc * intensity);
  }
}
