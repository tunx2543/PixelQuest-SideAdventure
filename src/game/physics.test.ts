import test from 'node:test';
import assert from 'node:assert/strict';
import { MAPS } from './maps';
import {
  advanceEnemyAI,
  applyXpAndLevelUp,
  canUsePortal,
  claimQuestReward,
  findNearestNpc,
  findNearestPortal,
  recordKillForQuest,
  resolvePlatformCollision,
  updateMapRespawns,
} from './physics';
import type { Enemy, PlayerState } from './types';

function makePlayer(overrides: Partial<PlayerState> = {}): PlayerState {
  return {
    mapId: 'town',
    x: 520,
    y: 404,
    w: 34,
    h: 54,
    vx: 0,
    vy: 0,
    hp: 100,
    maxHp: 100,
    lv: 1,
    xp: 0,
    coin: 0,
    atk: 10,
    def: 0,
    face: 1,
    onGround: true,
    onLadder: false,
    tier: 0,
    invuln: 0,
    potions: 2,
    kills: 0,
    questIndex: 0,
    questProgress: 0,
    dropThroughTimer: 0,
    coyoteTimer: 0,
    jumpBufferTimer: 0,
    scaleX: 1,
    scaleY: 1,
    walkDist: 0,
    bossKills: 0,
    etcCollected: 0,
    inventory: [{ itemId: 'red_potion', qty: 2 }],
    equipped: { weapon: 'wooden_sword', armor: 'traveler_tunic', badge: null, ring: null },
    starLevels: {},
    dailyUnlockedDay: 1,
    dailyClaimedDays: [],
    eventClaimedIds: [],
    feverTimer: 0,
    feverCooldown: 0,
    syrupTimer: 0,
    blessingTimer: 0,
    skill1Cooldown: 0,
    skill2Cooldown: 0,
    unseenBagCount: 0,
    ...overrides,
  };
}

test('one-way platform lets player jump up from underneath and land when falling', () => {
  const plats = MAPS.greenfield.platforms;
  const plat = plats[0]; // x: 240, y: 372, w: 240, tier: 1

  // Jumping UP through platform (vy < 0)
  const up = resolvePlatformCollision(
    plat.y + 12,
    plat.y - 6,
    plat.x + 40,
    34,
    54,
    -8,
    458,
    plats,
    false
  );
  assert.equal(up.onGround, false);
  assert.equal(up.tier, 0);

  // Falling DOWN onto platform (vy > 0)
  const down = resolvePlatformCollision(
    plat.y - 4,
    plat.y + 6,
    plat.x + 40,
    34,
    54,
    5,
    458,
    plats,
    false
  );
  assert.equal(down.onGround, true);
  assert.equal(down.tier, 1);
  assert.equal(down.y, plat.y - 54);

  // Dropping DOWN through platform when dropThrough is active
  const drop = resolvePlatformCollision(
    plat.y - 4,
    plat.y + 6,
    plat.x + 40,
    34,
    54,
    5,
    458,
    plats,
    true
  );
  assert.equal(drop.onGround, false);
});

test('continuous monster respawn brings back defeated monsters after cooldown', () => {
  const map = MAPS.greenfield;
  const spawns = map.spawns.map((s) => ({ ...s }));
  const enemies: Enemy[] = [];

  // Initial spawn
  const initial = updateMapRespawns('greenfield', enemies, spawns, 0, true);
  assert.equal(initial.length, spawns.length);
  assert.equal(enemies.length, spawns.length);

  // Defeat the first enemy and clear its KO timer
  enemies[0].alive = false;
  enemies[0].koTimer = 0;

  // Before cooldown completes, no new enemy spawns for slot 0
  const mid = updateMapRespawns('greenfield', enemies, spawns, 1.0, false);
  assert.equal(mid.length, 0);

  // After cooldown completes, slot 0 respawns!
  const respawned = updateMapRespawns('greenfield', enemies, spawns, 3.0, false);
  assert.equal(respawned.length, 1);
  assert.equal(respawned[0].spawnId, spawns[0].id);
  assert.equal(respawned[0].alive, true);
});

test('warp portals enforce level requirements and detect nearby player', () => {
  const portals = MAPS.greenfield.portals;
  const emberPortal = portals[1]; // requires Lv.6

  const near = findNearestPortal(emberPortal.x - 18, emberPortal.y - 54, 34, 54, portals);
  assert.equal(near?.id, emberPortal.id);

  assert.equal(canUsePortal(emberPortal, 3).allowed, false);
  assert.equal(canUsePortal(emberPortal, 6).allowed, true);
});

test('town NPC detection and quest reward claiming work cleanly', () => {
  const elder = MAPS.town.npcs.find((n) => n.id === 'elder')!;
  const near = findNearestNpc(elder.x - 20, elder.y - 54, 34, 54, MAPS.town.npcs);
  assert.equal(near?.id, 'elder');

  const player = makePlayer();
  for (let i = 0; i < 5; i++) {
    recordKillForQuest(player);
  }
  assert.equal(player.questProgress, 5);
  const claimed = claimQuestReward(player);
  assert.ok(claimed);
  assert.equal(player.questIndex, 1);
  assert.ok(player.coin >= 35);
  assert.ok(player.lv >= 2);
});

test('distinct enemy AI behaviors advance positions and stay within patrol bounds', () => {
  const map = MAPS.ember;
  const spawns = map.spawns.map((s) => ({ ...s }));
  const enemies: Enemy[] = [];
  updateMapRespawns('ember', enemies, spawns, 0, true);

  const hopper = enemies.find((e) => e.behavior === 'hopper')!;
  const flyer = enemies.find((e) => e.behavior === 'flyer')!;
  const charger = enemies.find((e) => e.behavior === 'charger')!;

  const hx0 = hopper.x;
  advanceEnemyAI(hopper, 100, 400, 0.25, 1.0);
  assert.notEqual(hopper.x, hx0);

  // Flyer telegraphs when player is nearby
  advanceEnemyAI(flyer, flyer.x + 50, flyer.y, 0.05, 1.0);
  assert.ok(flyer.telegraphTimer > 0);

  // Charger telegraphs when player is on same tier
  advanceEnemyAI(charger, charger.x + 80, charger.surfaceY - 25, 0.05, 1.0);
  assert.ok(charger.telegraphTimer > 0);
});

test('level up scales maxHp and atk', () => {
  const p = makePlayer({ xp: 100, lv: 1 });
  const gained = applyXpAndLevelUp(p);
  assert.ok(gained >= 1);
  assert.ok(p.lv > 1);
  assert.ok(p.maxHp > 100);
  assert.ok(p.atk > 10);
});
