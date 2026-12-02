import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HERO_CELL_SIZE,
  HERO_SHEET_COLS,
  HERO_SHEET_ROWS,
  computeDashAfterimages,
  getJobSpriteKey,
  getJobVfxPalette,
  getJobVfxSprites,
  selectHeroAnimPose,
} from './animation';

test('idle alternates cleanly between frames 0 and 1', () => {
  const f0 = selectHeroAnimPose({
    onGround: true,
    onLadder: false,
    vx: 0,
    vy: 0,
    walkDist: 0,
    attackTimer: 0,
    skill1Timer: 0,
    skill3Timer: 0,
    dashTimer: 0,
    simTime: 0.1,
  });
  const f1 = selectHeroAnimPose({
    onGround: true,
    onLadder: false,
    vx: 0,
    vy: 0,
    walkDist: 0,
    attackTimer: 0,
    skill1Timer: 0,
    skill3Timer: 0,
    dashTimer: 0,
    simTime: 0.55,
  });
  assert.equal(f0.state, 'idle');
  assert.equal(f0.frameIndex, 0);
  assert.equal(f1.frameIndex, 1);
  assert.equal(HERO_SHEET_COLS * HERO_SHEET_ROWS, 12);
  assert.equal(HERO_CELL_SIZE, 160);
});

test('walk cycles across all 4 run frames 4..7 without skipping', () => {
  const seen = new Set<number>();
  for (const d of [5, 25, 48, 70]) {
    const pose = selectHeroAnimPose({
      onGround: true,
      onLadder: false,
      vx: 220,
      vy: 0,
      walkDist: d,
      attackTimer: 0,
      skill1Timer: 0,
      skill3Timer: 0,
      dashTimer: 0,
      simTime: 1.0,
    });
    assert.equal(pose.state, 'walk');
    assert.equal(pose.row, 1);
    seen.add(pose.frameIndex);
  }
  assert.deepEqual([...seen].sort((a, b) => a - b), [4, 5, 6, 7]);
});

test('attack progresses through windup (8) -> strike (9) -> follow-through (10)', () => {
  const windup = selectHeroAnimPose({
    onGround: true,
    onLadder: false,
    vx: 0,
    vy: 0,
    walkDist: 0,
    attackTimer: 0.22,
    attackDuration: 0.24,
    skill1Timer: 0,
    skill3Timer: 0,
    dashTimer: 0,
    simTime: 2,
  });
  const strike = selectHeroAnimPose({
    onGround: true,
    onLadder: false,
    vx: 0,
    vy: 0,
    walkDist: 0,
    attackTimer: 0.12,
    attackDuration: 0.24,
    skill1Timer: 0,
    skill3Timer: 0,
    dashTimer: 0,
    simTime: 2,
  });
  const follow = selectHeroAnimPose({
    onGround: true,
    onLadder: false,
    vx: 0,
    vy: 0,
    walkDist: 0,
    attackTimer: 0.03,
    attackDuration: 0.24,
    skill1Timer: 0,
    skill3Timer: 0,
    dashTimer: 0,
    simTime: 2,
  });
  assert.equal(windup.frameIndex, 8);
  assert.equal(strike.frameIndex, 9);
  assert.equal(follow.frameIndex, 10);
});

test('skill3 uses heroic cast frame 11 before strike frame 9 and overrides walk/attack', () => {
  const cast = selectHeroAnimPose({
    onGround: true,
    onLadder: false,
    vx: 200,
    vy: 0,
    walkDist: 50,
    attackTimer: 0.2,
    skill1Timer: 0,
    skill3Timer: 0.45,
    skill3Duration: 0.55,
    dashTimer: 0,
    simTime: 3,
  });
  const unleash = selectHeroAnimPose({
    onGround: true,
    onLadder: false,
    vx: 200,
    vy: 0,
    walkDist: 50,
    attackTimer: 0.2,
    skill1Timer: 0,
    skill3Timer: 0.18,
    skill3Duration: 0.55,
    dashTimer: 0,
    simTime: 3,
  });
  assert.equal(cast.state, 'skill3');
  assert.equal(cast.frameIndex, 11);
  assert.equal(unleash.frameIndex, 9);
});

test('dash uses lunge frame 3 and produces trailing afterimages behind facing dir', () => {
  const dash = selectHeroAnimPose({
    onGround: true,
    onLadder: false,
    vx: 540,
    vy: 0,
    walkDist: 10,
    attackTimer: 0,
    skill1Timer: 0,
    skill3Timer: 0,
    dashTimer: 0.14,
    simTime: 1,
  });
  assert.equal(dash.state, 'dash');
  assert.equal(dash.frameIndex, 3);

  const ghostsRight = computeDashAfterimages(1, 0.18);
  assert.equal(ghostsRight.length, 3);
  assert.ok(ghostsRight[0].offsetX < 0);
  assert.ok(ghostsRight[0].alpha > ghostsRight[2].alpha);

  const ghostsLeft = computeDashAfterimages(-1, 0.18);
  assert.ok(ghostsLeft[0].offsetX > 0);
});

test('job sprite keys, VFX palettes, and 2D graphic VFX sprite sets map cleanly per job class', () => {
  assert.equal(getJobSpriteKey('beginner'), 'hero_beginner');
  assert.equal(getJobSpriteKey('warrior'), 'hero_warrior');
  assert.equal(getJobSpriteKey('ranger'), 'hero_ranger');
  assert.equal(getJobSpriteKey('mage'), 'hero_mage');
  assert.notEqual(getJobVfxPalette('warrior').slashOuter, getJobVfxPalette('ranger').slashOuter);
  assert.notEqual(getJobVfxPalette('mage').slashOuter, getJobVfxPalette('beginner').slashOuter);

  const w = getJobVfxSprites('warrior');
  const r = getJobVfxSprites('ranger');
  const m = getJobVfxSprites('mage');
  const b = getJobVfxSprites('beginner');
  assert.equal(w.ultImpact, 'vfx_warrior_magma');
  assert.equal(r.ultMain, 'vfx_ranger_volley');
  assert.equal(m.ultMain, 'vfx_mage_meteor');
  assert.equal(b.basicAttack, 'vfx_slash_azure');
  assert.equal(m.skill1, 'vfx_skill1_maple');
});
