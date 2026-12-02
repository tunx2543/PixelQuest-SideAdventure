import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MAX_STAR_FORCE,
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
  useStarScroll,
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
    mp: 60,
    maxMp: 60,
    lv: 1,
    xp: 0,
    coin: 100,
    atk: 10,
    def: 0,
    job: 'beginner',
    ap: 0,
    sp: 0,
    stats: { str: 0, dex: 0, vit: 0, luk: 0 },
    skillLevels: { slash: 1, blessing: 1, ultimate: 1, mastery: 0 },
    face: 1,
    onGround: true,
    onLadder: false,
    tier: 0,
    invuln: 0,
    potions: 2,
    kills: 0,
    bossKills: 0,
    etcCollected: 0,
    craftsDone: 0,
    bestArenaWave: 0,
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
    equippedPet: null,
    pets: [],
    activeTitle: null,
    unlockedTitles: [],
    claimedAchievements: [],
    dailyUnlockedDay: 1,
    dailyClaimedDays: [],
    eventClaimedIds: [],
    feverTimer: 0,
    feverCooldown: 0,
    syrupTimer: 0,
    blessingTimer: 0,
    skill1Cooldown: 0,
    skill2Cooldown: 0,
    skill3Cooldown: 0,
    dashCooldown: 0,
    dashTimer: 0,
    comboCount: 0,
    comboTimer: 0,
    unseenBagCount: 0,
  };
}

test('computeEffectiveStats combines base stats, equipment, star force, and buffs', () => {
  const p = makeTestPlayer();
  const baseStats = computeEffectiveStats(p);
  assert.equal(baseStats.atk, 12); // 10 base + 2 wooden sword
  assert.equal(baseStats.def, 1); // 0 base + 1 tunic
  assert.equal(baseStats.maxHp, 115); // 100 base + 15 tunic
  assert.equal(baseStats.maxMp, 60);

  p.starLevels['wooden_sword'] = 2; // +4 ATK
  p.syrupTimer = 10; // +10 ATK
  const buffed = computeEffectiveStats(p);
  assert.equal(buffed.atk, 26);
});

test('computeEffectiveStats includes Job, AP stats, Pet, Mastery, Title, and Combo bonuses', () => {
  const p = makeTestPlayer();
  p.job = 'warrior'; // +4 ATK, +3 DEF, +45 HP, +10 MP
  p.stats = { str: 3, dex: 2, vit: 2, luk: 1 }; // +8 ATK, +1 DEF, +24 HP
  p.skillLevels.mastery = 2; // +6 ATK, +4% CRIT
  p.pets = [{ id: 'slime_pet', lv: 1, xp: 0 }]; // +2 ATK, +20 HP, +8% Meso
  p.equippedPet = 'slime_pet';
  p.unlockedTitles = ['title_slayer'];
  p.activeTitle = 'title_slayer'; // +3 ATK, +1 DEF, +20 HP
  p.comboCount = 15; // 3 steps = +15% skillDmgMult

  const eff = computeEffectiveStats(p);
  // Base 10 + sword 2 + job 4 + ap 8 + mastery 6 + pet 2 + title 3 = 35
  assert.equal(eff.atk, 35);
  // Base 0 + tunic 1 + job 3 + ap 1 + title 1 = 6
  assert.equal(eff.def, 6);
  // Base 100 + tunic 15 + job 45 + ap 24 + pet 20 + title 20 = 224
  assert.equal(eff.maxHp, 224);
  assert.equal(eff.maxMp, 70);
  assert.equal(Number(eff.skillDmgMult.toFixed(2)), 1.15);
  assert.equal(Number(eff.mesoMult.toFixed(2)), 1.1); // +2% luk +8% slime_pet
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

test('starForceSlot and useStarScroll support up to MAX_STAR_FORCE (12)', () => {
  assert.equal(MAX_STAR_FORCE, 12);
  const p = makeTestPlayer();
  const sf = starForceSlot(p, 'weapon');
  assert.equal(sf.ok, true);
  assert.equal(sf.newStars, 1);
  assert.equal(p.coin, 80); // 100 - 20
  assert.equal(computeEffectiveStats(p).atk, 14); // 10 + 2 + 2

  addItemToInventory(p, 'star_scroll', 2, false);
  p.starLevels['wooden_sword'] = 11;
  const scrollRes = useStarScroll(p, 'weapon');
  assert.equal(scrollRes.ok, true);
  assert.equal(scrollRes.newStars, 12);
  assert.equal(getItemQty(p, 'star_scroll'), 1);

  const cappedScroll = useStarScroll(p, 'weapon');
  assert.equal(cappedScroll.ok, false);
  assert.equal(cappedScroll.newStars, 12);

  const cappedForce = starForceSlot(p, 'weapon');
  assert.equal(cappedForce.ok, false);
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
