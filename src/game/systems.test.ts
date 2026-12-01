import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addItemToInventory,
  claimDailyReward,
  claimEventMission,
  computeEffectiveStats,
  equipItem,
  getClaimableEventCount,
  getInitialInventory,
  getItemQty,
  sellAllEtc,
  starForceSlot,
  unequipSlot,
} from './systems';
import type { PlayerState } from './types';

function makeTestPlayer(): PlayerState {
  return {
    mapId: 'town',
    x: 400,
    y: 404,
    w: 34,
    h: 54,
    vx: 0,
    vy: 0,
    hp: 100,
    maxHp: 100,
    lv: 1,
    xp: 0,
    coin: 100,
    atk: 10,
    def: 0,
    face: 1,
    onGround: true,
    onLadder: false,
    tier: 0,
    invuln: 0,
    potions: 2,
    kills: 0,
    bossKills: 0,
    etcCollected: 0,
    questIndex: 0,
    questProgress: 0,
    dropThroughTimer: 0,
    coyoteTimer: 0,
    jumpBufferTimer: 0,
    scaleX: 1,
    scaleY: 1,
    walkDist: 0,
    inventory: getInitialInventory(),
    equipped: {
      weapon: 'wooden_sword',
      armor: 'traveler_tunic',
      badge: null,
      ring: null,
    },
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
  };
}

test('computeEffectiveStats combines base stats, equipment, star force, and buffs', () => {
  const p = makeTestPlayer();
  const baseStats = computeEffectiveStats(p);
  assert.equal(baseStats.atk, 12); // 10 base + 2 wooden sword
  assert.equal(baseStats.def, 1); // 0 base + 1 tunic
  assert.equal(baseStats.maxHp, 115); // 100 base + 15 tunic

  p.starLevels['wooden_sword'] = 2; // +4 ATK
  p.syrupTimer = 10; // +10 ATK
  const buffed = computeEffectiveStats(p);
  assert.equal(buffed.atk, 26);
});

test('equipItem swaps existing weapon back into inventory and updates stats', () => {
  const p = makeTestPlayer();
  addItemToInventory(p, 'maple_blade', 1, false);
  const res = equipItem(p, 'maple_blade');
  assert.equal(res.ok, true);
  assert.equal(p.equipped.weapon, 'maple_blade');
  assert.equal(getItemQty(p, 'wooden_sword'), 1);
  assert.equal(getItemQty(p, 'maple_blade'), 0);
  assert.equal(computeEffectiveStats(p).atk, 17); // 10 + 7

  const un = unequipSlot(p, 'weapon');
  assert.equal(un.ok, true);
  assert.equal(p.equipped.weapon, null);
  assert.equal(getItemQty(p, 'maple_blade'), 1);
});

test('starForceSlot spends Meso and boosts gear stats', () => {
  const p = makeTestPlayer();
  const sf = starForceSlot(p, 'weapon');
  assert.equal(sf.ok, true);
  assert.equal(sf.newStars, 1);
  assert.equal(p.coin, 80); // 100 - 20
  assert.equal(computeEffectiveStats(p).atk, 14); // 10 + 2 + 2
});

test('sellAllEtc converts monster materials to Meso while preserving potions', () => {
  const p = makeTestPlayer();
  addItemToInventory(p, 'slime_jelly', 3, false); // 3 * 5 = 15
  addItemToInventory(p, 'shroom_cap', 2, false); // 2 * 7 = 14
  const res = sellAllEtc(p);
  assert.equal(res.count, 5);
  assert.equal(res.earned, 29);
  assert.equal(p.coin, 129);
  assert.equal(getItemQty(p, 'red_potion'), 2);
});

test('daily check-in and event mission claiming grant rewards and update badge count', () => {
  const p = makeTestPlayer();
  assert.equal(getClaimableEventCount(p), 1); // Day 1 ready immediately

  const d1 = claimDailyReward(p, 1);
  assert.equal(d1.ok, true);
  assert.equal(p.coin, 130);
  assert.equal(getItemQty(p, 'red_potion'), 4);
  assert.equal(p.potions, 4);
  assert.equal(getClaimableEventCount(p), 0);

  p.kills = 8;
  assert.equal(getClaimableEventCount(p), 1);
  const ev1 = claimEventMission(p, 'ev_hunt_8');
  assert.equal(ev1.ok, true);
  assert.equal(getItemQty(p, 'maple_blade'), 1);
  assert.equal(getClaimableEventCount(p), 0);
});
