import type { JobId } from './types';

export const HERO_SHEET_COLS = 4;
export const HERO_SHEET_ROWS = 3;
export const HERO_CELL_SIZE = 160;

export interface HeroAnimInput {
  onGround: boolean;
  onLadder: boolean;
  vx: number;
  vy: number;
  walkDist: number;
  attackTimer: number;
  attackDuration?: number;
  skill1Timer: number;
  skill1Duration?: number;
  skill3Timer: number;
  skill3Duration?: number;
  dashTimer: number;
  simTime: number;
}

export type HeroAnimState =
  | 'idle'
  | 'walk'
  | 'jump'
  | 'fall'
  | 'dash'
  | 'attack'
  | 'skill1'
  | 'skill3'
  | 'climb';

export interface HeroAnimPose {
  state: HeroAnimState;
  frameIndex: number;
  col: number;
  row: number;
  bobY: number;
  tiltRad: number;
  stretchX: number;
  stretchY: number;
  actionProgress: number;
}

function makePose(
  state: HeroAnimState,
  frameIndex: number,
  bobY: number,
  tiltRad: number,
  stretchX: number,
  stretchY: number,
  actionProgress: number
): HeroAnimPose {
  const clamped = Math.max(0, Math.min(HERO_SHEET_COLS * HERO_SHEET_ROWS - 1, Math.floor(frameIndex)));
  return {
    state,
    frameIndex: clamped,
    col: clamped % HERO_SHEET_COLS,
    row: Math.floor(clamped / HERO_SHEET_COLS),
    bobY,
    tiltRad,
    stretchX,
    stretchY,
    actionProgress,
  };
}

export function selectHeroAnimPose(input: HeroAnimInput): HeroAnimPose {
  const atkDur = input.attackDuration && input.attackDuration > 0 ? input.attackDuration : 0.24;
  const s1Dur = input.skill1Duration && input.skill1Duration > 0 ? input.skill1Duration : 0.36;
  const s3Dur = input.skill3Duration && input.skill3Duration > 0 ? input.skill3Duration : 0.55;

  if (input.skill3Timer > 0) {
    const p = Math.max(0, Math.min(1, 1 - input.skill3Timer / s3Dur));
    if (p < 0.48) {
      return makePose('skill3', 11, -3 * Math.sin((p / 0.48) * Math.PI), -0.05, 0.97, 1.05, p);
    }
    if (p < 0.82) {
      return makePose('skill3', 9, 1, 0.08, 1.06, 0.95, p);
    }
    return makePose('skill3', 10, 0, 0.03, 1.02, 0.98, p);
  }

  if (input.skill1Timer > 0) {
    const p = Math.max(0, Math.min(1, 1 - input.skill1Timer / s1Dur));
    if (p < 0.24) {
      return makePose('skill1', 8, -1, -0.08, 0.96, 1.04, p);
    }
    if (p < 0.72) {
      return makePose('skill1', 9, 0.5, 0.1, 1.06, 0.95, p);
    }
    return makePose('skill1', 10, 0, 0.03, 1.01, 0.99, p);
  }

  if (input.attackTimer > 0) {
    const p = Math.max(0, Math.min(1, 1 - input.attackTimer / atkDur));
    if (p < 0.25) {
      return makePose('attack', 8, -0.5, -0.06, 0.97, 1.03, p);
    }
    if (p < 0.72) {
      return makePose('attack', 9, 0.5, 0.08, 1.05, 0.96, p);
    }
    return makePose('attack', 10, 0, 0.03, 1.01, 0.99, p);
  }

  if (input.dashTimer > 0) {
    const p = Math.max(0, Math.min(1, 1 - input.dashTimer / 0.18));
    return makePose('dash', 3, 1, 0.14, 1.08, 0.93, p);
  }

  if (input.onLadder) {
    const step = Math.floor(Math.abs(input.walkDist) / 20) % 4;
    return makePose('climb', 4 + step, 0, 0, 1, 1, 0);
  }

  if (!input.onGround) {
    const falling = input.vy > 40;
    return makePose(falling ? 'fall' : 'jump', 2, 0, falling ? 0.05 : -0.06, 0.97, 1.04, 0);
  }

  if (Math.abs(input.vx) > 0.5) {
    const phase = Math.abs(input.walkDist) / 22;
    const step = Math.floor(phase) % 4;
    const bobY = -Math.abs(Math.sin(phase * (Math.PI * 0.5))) * 2.4;
    return makePose('walk', 4 + step, bobY, 0.045, 1.02, 0.985, phase % 1);
  }

  const idleFrame = Math.floor(input.simTime * 2.2) % 2;
  const breath = Math.sin(input.simTime * 4.4) * 1.1;
  return makePose('idle', idleFrame, breath, 0, 1, 1 + Math.sin(input.simTime * 4.4) * 0.012, 0);
}

export function getJobSpriteKey(job: JobId | undefined): string {
  if (job === 'warrior') return 'hero_warrior';
  if (job === 'ranger') return 'hero_ranger';
  if (job === 'mage') return 'hero_mage';
  return 'hero_beginner';
}

export interface JobVfxPalette {
  slashCore: string;
  slashOuter: string;
  slashTrail: string;
  skill1Core: string;
  skill1Outer: string;
  ultPrimary: string;
  ultSecondary: string;
  dashTint: string;
}

export function getJobVfxPalette(job: JobId | undefined): JobVfxPalette {
  if (job === 'warrior') {
    return {
      slashCore: '#fff1c2',
      slashOuter: '#ff6a33',
      slashTrail: '#ff3b4e',
      skill1Core: '#ffe699',
      skill1Outer: '#ff5226',
      ultPrimary: '#ff5d2e',
      ultSecondary: '#ffe066',
      dashTint: '#ff8754',
    };
  }
  if (job === 'ranger') {
    return {
      slashCore: '#e6ffff',
      slashOuter: '#54f0b8',
      slashTrail: '#49d8ff',
      skill1Core: '#d9fff3',
      skill1Outer: '#3de6aa',
      ultPrimary: '#5ce8ff',
      ultSecondary: '#9bffcc',
      dashTint: '#6af5c8',
    };
  }
  if (job === 'mage') {
    return {
      slashCore: '#f2e6ff',
      slashOuter: '#8c6bff',
      slashTrail: '#4fdfff',
      skill1Core: '#d8f6ff',
      skill1Outer: '#7b61ff',
      ultPrimary: '#ff6a33',
      ultSecondary: '#c77dff',
      dashTint: '#8e7dff',
    };
  }
  return {
    slashCore: '#ffffff',
    slashOuter: '#6ee8ff',
    slashTrail: '#38b6ff',
    skill1Core: '#fff7c2',
    skill1Outer: '#ffb536',
    ultPrimary: '#ffd659',
    ultSecondary: '#6ee8ff',
    dashTint: '#6fe8ff',
  };
}

export interface DashGhostSpec {
  offsetX: number;
  offsetY: number;
  alpha: number;
}

export function computeDashAfterimages(face: 1 | -1, dashTimer: number): DashGhostSpec[] {
  if (dashTimer <= 0) return [];
  const intensity = Math.min(1, dashTimer / 0.18);
  return [
    { offsetX: -face * 22, offsetY: 1, alpha: 0.54 * intensity },
    { offsetX: -face * 44, offsetY: 2, alpha: 0.34 * intensity },
    { offsetX: -face * 66, offsetY: 3, alpha: 0.17 * intensity },
  ];
}

export interface JobVfxSprites {
  basicAttack: string;
  basicMuzzle?: string;
  skill1: string;
  skill2Pillar: string;
  skill2Halo: string;
  ultMain: string;
  ultImpact: string;
  ultGround: string;
  dash: string;
  hitFlash: string;
}

export function getJobVfxSprites(job: JobId | undefined): JobVfxSprites {
  const shared = {
    skill1: 'vfx_skill1_maple',
    skill2Pillar: 'vfx_maple_blessing',
    skill2Halo: 'vfx_buff_halo',
    dash: 'vfx_dash_streak',
    hitFlash: 'vfx_crit_flash',
  };
  if (job === 'warrior') {
    return {
      ...shared,
      basicAttack: 'vfx_warrior_cleave',
      ultMain: 'vfx_warrior_cleave',
      ultImpact: 'vfx_warrior_magma',
      ultGround: 'vfx_warrior_ring',
    };
  }
  if (job === 'ranger') {
    return {
      ...shared,
      basicAttack: 'vfx_arrow_wind',
      basicMuzzle: 'vfx_ranger_flash',
      ultMain: 'vfx_ranger_volley',
      ultImpact: 'vfx_ranger_impact',
      ultGround: 'vfx_ranger_gale_arrow',
    };
  }
  if (job === 'mage') {
    return {
      ...shared,
      basicAttack: 'vfx_orb_arcane',
      ultMain: 'vfx_mage_meteor',
      ultImpact: 'vfx_mage_explosion',
      ultGround: 'vfx_mage_circle',
    };
  }
  return {
    ...shared,
    basicAttack: 'vfx_slash_azure',
    ultMain: 'vfx_slash_azure',
    ultImpact: 'vfx_skill1_maple',
    ultGround: 'vfx_buff_halo',
  };
}
