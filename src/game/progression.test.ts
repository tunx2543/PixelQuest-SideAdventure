import assert from 'node:assert/strict';
import test from 'node:test';
import {
  adoptPet,
  allocateApStat,
  buyShopItem,
  chooseJob,
  claimAchievement,
  computePowerScore,
  craftRecipe,
  createDefaultSkillLevels,
  createDefaultStats,
  equipPet,
  equipTitle,
  feedPet,
  getArenaWaveConfig,
  getClaimableAchievementCount,
  getPetLootRadius,
  getSkillInfo,
  resetApStats,
  upgradeSkill,
} from './progression';
import { addItemToInventory, getInitialInventory, getItemQty } from './systems';
import type { PlayerState } from './types';

function makePlayer(): PlayerState {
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
    coin: 500,
    atk: 10,
    def: 0,
    job: 'beginner',
    ap: 5,
    sp: 2,
    stats: createDefaultStats(),
    skillLevels: createDefaultSkillLevels(),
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

test('chooseJob requires Lv.3 and grants first-advancement gift', () => {
  const p = makePlayer();
  const tooLow = chooseJob(p, 'mage');
  assert.equal(tooLow.ok, false);

  p.lv = 3;
  const res = chooseJob(p, 'mage');
  assert.equal(res.ok, true);
  assert.equal(p.job, 'mage');
  assert.equal(getItemQty(p, 'hero_elixir'), 1);
  assert.equal(getSkillInfo(p, 'ultimate').label, 'Meteor Inferno');
});

test('AP allocation, resetApStats, and SP upgradeSkill work cleanly', () => {
  const p = makePlayer();
  assert.equal(allocateApStat(p, 'str').ok, true);
  assert.equal(allocateApStat(p, 'vit').ok, true);
  assert.equal(p.ap, 3);
  assert.equal(p.stats.str, 1);
  assert.equal(p.stats.vit, 1);

  const reset = resetApStats(p, 200);
  assert.equal(reset.ok, true);
  assert.equal(p.ap, 5);
  assert.equal(p.coin, 300);
  assert.equal(p.stats.str, 0);

  const up = upgradeSkill(p, 'slash');
  assert.equal(up.ok, true);
  assert.equal(up.newLv, 2);
  assert.equal(p.sp, 1);
  assert.equal(getSkillInfo(p, 'slash').lv, 2);
});

test('buyShopItem and craftRecipe consume materials/Meso and grant items', () => {
  const p = makePlayer();
  p.lv = 3;
  const bought = buyShopItem(p, 'mana_potion');
  assert.equal(bought.ok, true);
  assert.equal(getItemQty(p, 'mana_potion'), 1);
  assert.equal(p.coin, 488);

  const noStar = buyShopItem({ ...p, lv: 1 }, 'star_scroll');
  assert.equal(noStar.ok, false);

  addItemToInventory(p, 'slime_jelly', 4, false);
  addItemToInventory(p, 'shroom_cap', 2, false);
  const crafted = craftRecipe(p, 'craft_slime_ring');
  assert.equal(crafted.ok, true);
  assert.equal(getItemQty(p, 'slime_ring'), 1);
  assert.equal(p.craftsDone, 1);
});

test('Pet adoption, equipping, feeding, and loot radius scaling work cleanly', () => {
  const p = makePlayer();
  assert.equal(getPetLootRadius(p), 0);

  const adopt = adoptPet(p, 'slime_pet');
  assert.equal(adopt.ok, true);
  assert.equal(p.equippedPet, 'slime_pet');
  assert.equal(getPetLootRadius(p), 150);

  addItemToInventory(p, 'pet_snack', 2, false);
  // First snack = +45 XP (needs 70 for Lv.2), second snack = +90 total -> Lv.2
  feedPet(p, 'slime_pet', true);
  const lvUp = feedPet(p, 'slime_pet', true);
  assert.equal(lvUp.ok, true);
  assert.equal(p.pets[0].lv, 2);
  assert.equal(getPetLootRadius(p), 164);

  const rest = equipPet(p, null);
  assert.equal(rest.ok, true);
  assert.equal(p.equippedPet, null);
});

test('Achievements unlock and auto-equip Titles and allow manual equipTitle', () => {
  const p = makePlayer();
  p.kills = 20;
  p.bestArenaWave = 5;
  assert.ok(getClaimableAchievementCount(p) >= 2);

  const c1 = claimAchievement(p, 'ach_hunter_20');
  assert.equal(c1.ok, true);
  assert.equal(p.activeTitle, 'title_slayer');
  assert.ok(p.unlockedTitles.includes('title_slayer'));

  const c2 = claimAchievement(p, 'ach_arena_5');
  assert.equal(c2.ok, true);
  const eq = equipTitle(p, 'title_arena_king');
  assert.equal(eq.ok, true);
  assert.equal(p.activeTitle, 'title_arena_king');
});

test('getArenaWaveConfig scales waves 1..5 and computePowerScore returns positive score', () => {
  const p = makePlayer();
  assert.ok(computePowerScore(p) > 200);

  for (let w = 1; w <= 5; w += 1) {
    const cfg = getArenaWaveConfig(w);
    assert.equal(cfg.wave, w);
    assert.ok(cfg.spawns.length >= 2);
    if (w >= 4) {
      assert.ok(cfg.spawns.some((s) => s.boss));
    }
  }
});
