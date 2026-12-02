import { applyXpAndLevelUp } from './physics';
import {
  ITEMS,
  JOB_DEFS,
  PET_DEFS,
  TITLE_DEFS,
  addItemToInventory,
  computeEffectiveStats,
  getItemQty,
  removeItemFromInventory,
} from './systems';
import type {
  AchievementDef,
  CraftRecipe,
  JobId,
  PetInstance,
  PlayerState,
  ShopItemDef,
  SkillKey,
  SkillLevels,
  SpawnPoint,
  StatAllocation,
  StatKey,
} from './types';

export { JOB_DEFS, PET_DEFS, TITLE_DEFS };

export function createDefaultStats(): StatAllocation {
  return { str: 0, dex: 0, vit: 0, luk: 0 };
}

export function createDefaultSkillLevels(): SkillLevels {
  return { slash: 1, blessing: 1, ultimate: 1, mastery: 0 };
}

export function chooseJob(p: PlayerState, job: JobId): { ok: boolean; msg: string } {
  const def = JOB_DEFS[job];
  if (!def) return { ok: false, msg: 'ไม่พบคลาสอาชีพนี้' };
  if (p.job === job) return { ok: false, msg: `คุณอยู่ในคลาส ${def.thaiName} อยู่แล้ว` };
  if (p.lv < def.reqLv) return { ok: false, msg: `ต้องมีเลเวล ${def.reqLv} ขึ้นไปจึงจะเปลี่ยนสาย ${def.thaiName} ได้` };

  const wasBeginner = p.job === 'beginner';
  p.job = job;
  const stats = computeEffectiveStats(p);
  p.hp = Math.min(stats.maxHp, p.hp + def.hpBonus);
  p.mp = Math.min(stats.maxMp, (p.mp ?? stats.maxMp) + def.mpBonus);
  if (wasBeginner && job !== 'beginner') {
    addItemToInventory(p, 'hero_elixir', 1, false);
  }
  return { ok: true, msg: `เปลี่ยนอาชีพเป็น ${def.thaiName} สำเร็จ!` };
}

export function allocateApStat(p: PlayerState, stat: StatKey): { ok: boolean; msg: string } {
  if ((p.ap ?? 0) <= 0) {
    return { ok: false, msg: 'ยังไม่มีแต้ม AP คงเหลือ (อัปเลเวลเพื่อรับ +5 AP)' };
  }
  if (!p.stats) p.stats = createDefaultStats();
  p.ap -= 1;
  p.stats[stat] = (p.stats[stat] || 0) + 1;
  const stats = computeEffectiveStats(p);
  if (stat === 'vit') {
    p.hp = Math.min(stats.maxHp, p.hp + 12);
  }
  return { ok: true, msg: `อัปเกรด ${stat.toUpperCase()} +1 แล้ว (เหลือ ${p.ap} AP)` };
}

export function resetApStats(p: PlayerState, cost = 200): { ok: boolean; msg: string } {
  if (!p.stats) p.stats = createDefaultStats();
  const spent = (p.stats.str || 0) + (p.stats.dex || 0) + (p.stats.vit || 0) + (p.stats.luk || 0);
  if (spent <= 0) return { ok: false, msg: 'ยังไม่ได้ใช้แต้ม AP เลย' };
  if (p.coin < cost) return { ok: false, msg: `เหรียญ Meso ไม่พอ (ต้องใช้ ${cost})` };
  p.coin -= cost;
  p.ap = (p.ap ?? 0) + spent;
  p.stats = createDefaultStats();
  const stats = computeEffectiveStats(p);
  p.hp = Math.min(stats.maxHp, p.hp);
  return { ok: true, msg: `รีเซ็ตแต้มพลังคืน +${spent} AP เรียบร้อย!` };
}

export interface SkillDef {
  key: SkillKey;
  name: string;
  hotkey: string;
  maxLv: number;
  baseMpCost: number;
  baseCooldown: number;
  desc: string;
}

export const SKILL_DEFS: SkillDef[] = [
  {
    key: 'slash',
    name: 'คลื่นดาบเมเปิล (Skill 1)',
    hotkey: '1',
    maxLv: 5,
    baseMpCost: 10,
    baseCooldown: 3.5,
    desc: 'ปล่อยคลื่นพลังโจมตีวงกว้าง เพิ่มพลังโจมตีตามเลเวลสกิล',
  },
  {
    key: 'blessing',
    name: 'พรแห่งเมเปิล (Skill 2)',
    hotkey: '2',
    maxLv: 5,
    baseMpCost: 14,
    baseCooldown: 14,
    desc: 'เพิ่ม ATK + ความเร็วเคลื่อนที่ ชั่วคราว',
  },
  {
    key: 'ultimate',
    name: 'ท่าไม้ตายประจำคลาส (Skill 3)',
    hotkey: '3',
    maxLv: 5,
    baseMpCost: 24,
    baseCooldown: 9,
    desc: 'สกิลประจำสายอาชีพ พร้อมสถานะผิดปกติ (Stun / Slow / Burn)',
  },
  {
    key: 'mastery',
    name: 'ความชำนาญศาสตรา (Passive)',
    hotkey: 'P',
    maxLv: 5,
    baseMpCost: 0,
    baseCooldown: 0,
    desc: 'เพิ่ม ATK +3 และ CRIT +2% ต่อเลเวลอย่างถาวร',
  },
];

export function upgradeSkill(p: PlayerState, key: SkillKey): { ok: boolean; newLv: number; msg: string } {
  const def = SKILL_DEFS.find((s) => s.key === key);
  if (!def) return { ok: false, newLv: 0, msg: 'ไม่พบสกิล' };
  if (!p.skillLevels) p.skillLevels = createDefaultSkillLevels();
  const cur = p.skillLevels[key] ?? 0;
  if (cur >= def.maxLv) return { ok: false, newLv: cur, msg: `${def.name} ถึงเลเวลสูงสุด Lv.${def.maxLv} แล้ว` };
  if ((p.sp ?? 0) <= 0) return { ok: false, newLv: cur, msg: 'แต้ม SP ไม่พอ (รับ +1 SP ทุกเลเวล)' };
  p.sp -= 1;
  p.skillLevels[key] = cur + 1;
  return { ok: true, newLv: cur + 1, msg: `อัปเกรด ${def.name} เป็น Lv.${cur + 1}!` };
}

export function getSkillInfo(
  p: PlayerState,
  key: SkillKey
): {
  lv: number;
  mpCost: number;
  cooldown: number;
  dmgMult: number;
  duration: number;
  label: string;
} {
  const lv = Math.max(1, p.skillLevels?.[key] ?? 1);
  if (key === 'slash') {
    return {
      lv,
      mpCost: 10 + (lv - 1) * 2,
      cooldown: Math.max(2.2, 3.5 - (lv - 1) * 0.25),
      dmgMult: 1.8 + (lv - 1) * 0.25,
      duration: 0,
      label: 'คลื่นดาบเมเปิล',
    };
  }
  if (key === 'blessing') {
    return {
      lv,
      mpCost: 14,
      cooldown: Math.max(10, 14 - (lv - 1) * 0.8),
      dmgMult: 1,
      duration: 10 + (lv - 1) * 2,
      label: 'พรเมเปิล',
    };
  }
  if (key === 'ultimate') {
    const jobDef = JOB_DEFS[p.job || 'beginner'] || JOB_DEFS.beginner;
    const baseMult = p.job === 'mage' ? 2.8 : p.job === 'warrior' ? 2.7 : p.job === 'ranger' ? 2.4 : 2.3;
    return {
      lv,
      mpCost: 24 + (lv - 1) * 3,
      cooldown: Math.max(6, 9 - (lv - 1) * 0.6),
      dmgMult: baseMult + (lv - 1) * 0.3,
      duration: 3 + (lv - 1) * 0.5,
      label: jobDef.ultimateName,
    };
  }
  return { lv: p.skillLevels?.mastery ?? 0, mpCost: 0, cooldown: 0, dmgMult: 1, duration: 0, label: 'ความชำนาญ' };
}

export const SHOP_CATALOG: ShopItemDef[] = [
  { itemId: 'red_potion', price: 10, qty: 1 },
  { itemId: 'mana_potion', price: 12, qty: 1 },
  { itemId: 'elixir', price: 36, qty: 1 },
  { itemId: 'hero_elixir', price: 70, qty: 1, reqLv: 6 },
  { itemId: 'maple_syrup', price: 42, qty: 1 },
  { itemId: 'pet_snack', price: 24, qty: 1 },
  { itemId: 'town_scroll', price: 12, qty: 1 },
  { itemId: 'star_scroll', price: 130, qty: 1, reqLv: 3 },
];

export function buyShopItem(p: PlayerState, itemId: string): { ok: boolean; msg: string } {
  const entry = SHOP_CATALOG.find((s) => s.itemId === itemId);
  const def = ITEMS[itemId];
  if (!entry || !def) return { ok: false, msg: 'ไม่มีสินค้ารายการนี้' };
  if (entry.reqLv && p.lv < entry.reqLv) {
    return { ok: false, msg: `ต้องการ Lv.${entry.reqLv} เพื่อซื้อ ${def.name}` };
  }
  if (p.coin < entry.price) {
    return { ok: false, msg: `เหรียญ Meso ไม่พอ (ต้องการ ${entry.price})` };
  }
  p.coin -= entry.price;
  addItemToInventory(p, itemId, entry.qty, false);
  return { ok: true, msg: `ซื้อ ${def.name} x${entry.qty} (-${entry.price} Meso)` };
}

export const CRAFT_RECIPES: CraftRecipe[] = [
  {
    id: 'craft_slime_ring',
    resultItemId: 'slime_ring',
    resultQty: 1,
    coinCost: 45,
    reqLv: 1,
    materials: [
      { itemId: 'slime_jelly', qty: 4 },
      { itemId: 'shroom_cap', qty: 2 },
    ],
    desc: 'แหวนคริสตัลสไลม์ (ATK +3, DEF +2, HP +30, CRIT +4%)',
  },
  {
    id: 'craft_thornfang_blade',
    resultItemId: 'thornfang_blade',
    resultQty: 1,
    coinCost: 85,
    reqLv: 3,
    materials: [
      { itemId: 'shroom_cap', qty: 5 },
      { itemId: 'slime_jelly', qty: 4 },
    ],
    desc: 'ดาบหนามเขี้ยวมรกต (ATK +11, CRIT +7%)',
  },
  {
    id: 'craft_frost_badge',
    resultItemId: 'frost_heart_badge',
    resultQty: 1,
    coinCost: 150,
    reqLv: 8,
    materials: [
      { itemId: 'bat_wing', qty: 4 },
      { itemId: 'frost_fang', qty: 4 },
    ],
    desc: 'ตราหัวใจเหมันต์ (ATK +7, DEF +5, HP +55, MP +20, CRIT +5%)',
  },
  {
    id: 'craft_abyss_ring',
    resultItemId: 'abyss_crown_ring',
    resultQty: 1,
    coinCost: 320,
    reqLv: 14,
    materials: [
      { itemId: 'shadow_core', qty: 4 },
      { itemId: 'frost_fang', qty: 4 },
    ],
    desc: 'แหวนมงกุฎอเวจีระดับ Legendary (ATK +13, DEF +5, HP +80, MP +35, CRIT +12%)',
  },
  {
    id: 'craft_star_scroll',
    resultItemId: 'star_scroll',
    resultQty: 1,
    coinCost: 60,
    reqLv: 2,
    materials: [
      { itemId: 'bat_wing', qty: 2 },
      { itemId: 'slime_jelly', qty: 3 },
    ],
    desc: 'คัมภีร์เสริมดาว Star Scroll (ตีบวก +1★ ฟรี)',
  },
  {
    id: 'craft_hero_elixir',
    resultItemId: 'hero_elixir',
    resultQty: 2,
    coinCost: 30,
    reqLv: 2,
    materials: [
      { itemId: 'red_potion', qty: 2 },
      { itemId: 'shroom_cap', qty: 2 },
    ],
    desc: 'ปรุงน้ำยาวีรบุรุษ x2 (+180 HP, +80 MP)',
  },
];

export function canCraftRecipe(p: PlayerState, recipe: CraftRecipe): { ok: boolean; reason?: string } {
  if (p.lv < recipe.reqLv) return { ok: false, reason: `ต้องการ Lv.${recipe.reqLv}` };
  if (p.coin < recipe.coinCost) return { ok: false, reason: `Meso ไม่พอ (${recipe.coinCost})` };
  for (const mat of recipe.materials) {
    if (getItemQty(p, mat.itemId) < mat.qty) {
      return { ok: false, reason: `ขาด ${ITEMS[mat.itemId]?.name || mat.itemId}` };
    }
  }
  return { ok: true };
}

export function craftRecipe(p: PlayerState, recipeId: string): { ok: boolean; msg: string } {
  const recipe = CRAFT_RECIPES.find((r) => r.id === recipeId);
  if (!recipe) return { ok: false, msg: 'ไม่พบสูตรหลอมสร้าง' };
  const check = canCraftRecipe(p, recipe);
  if (!check.ok) return { ok: false, msg: check.reason || 'วัตถุดิบหรือ Meso ไม่พอ' };

  p.coin -= recipe.coinCost;
  for (const mat of recipe.materials) {
    removeItemFromInventory(p, mat.itemId, mat.qty);
  }
  addItemToInventory(p, recipe.resultItemId, recipe.resultQty, true);
  p.craftsDone = (p.craftsDone ?? 0) + 1;
  const outDef = ITEMS[recipe.resultItemId];
  return { ok: true, msg: `หลอมสร้าง ${outDef?.name || recipe.resultItemId} x${recipe.resultQty} สำเร็จ!` };
}

export function petNeedXp(lv: number): number {
  return 40 + lv * 30;
}

export function adoptPet(p: PlayerState, petId: string): { ok: boolean; msg: string } {
  const def = PET_DEFS[petId];
  if (!def) return { ok: false, msg: 'ไม่พบสัตว์เลี้ยงชนิดนี้' };
  if (!p.pets) p.pets = [];
  if (p.pets.some((pt) => pt.id === petId)) {
    return { ok: false, msg: `คุณมี ${def.name} อยู่แล้ว` };
  }
  if (p.coin < def.costCoin) {
    return { ok: false, msg: `เหรียญ Meso ไม่พอ (ต้องการ ${def.costCoin})` };
  }
  p.coin -= def.costCoin;
  const inst: PetInstance = { id: petId, lv: 1, xp: 0 };
  p.pets.push(inst);
  p.equippedPet = petId;
  return { ok: true, msg: `รับเลี้ยง ${def.name} และเรียกออกติดตามแล้ว!` };
}

export function equipPet(p: PlayerState, petId: string | null): { ok: boolean; msg: string } {
  if (!petId) {
    p.equippedPet = null;
    return { ok: true, msg: 'เก็บสัตว์เลี้ยงพักผ่อนแล้ว' };
  }
  if (!p.pets?.some((pt) => pt.id === petId)) {
    return { ok: false, msg: 'คุณยังไม่ได้รับเลี้ยงสัตว์เลี้ยงตัวนี้' };
  }
  p.equippedPet = petId;
  return { ok: true, msg: `เรียก ${PET_DEFS[petId]?.name || petId} ออกร่วมผจญภัย!` };
}

export function feedPet(p: PlayerState, petId: string, useSnackItem = true): { ok: boolean; msg: string } {
  if (!p.pets) p.pets = [];
  const pet = p.pets.find((pt) => pt.id === petId);
  if (!pet) return { ok: false, msg: 'ไม่พบสัตว์เลี้ยง' };
  if (pet.lv >= 10) return { ok: false, msg: `${PET_DEFS[petId]?.name || petId} ถึงเลเวลสูงสุด Lv.10 แล้ว` };

  let gainXp = 0;
  if (useSnackItem && getItemQty(p, 'pet_snack') > 0) {
    removeItemFromInventory(p, 'pet_snack', 1);
    gainXp = 45;
  } else {
    const feedCost = 30;
    if (p.coin < feedCost) return { ok: false, msg: 'ไม่มีขนมสัตว์เลี้ยงและ Meso ไม่พอ (30 Meso)' };
    p.coin -= feedCost;
    gainXp = 35;
  }

  pet.xp += gainXp;
  let lvUps = 0;
  while (pet.lv < 10 && pet.xp >= petNeedXp(pet.lv)) {
    pet.xp -= petNeedXp(pet.lv);
    pet.lv += 1;
    lvUps += 1;
  }
  if (pet.lv >= 10) pet.xp = 0;
  const def = PET_DEFS[petId];
  return {
    ok: true,
    msg: lvUps > 0
      ? `${def?.name || petId} เลเวลอัปเป็น Lv.${pet.lv}!`
      : `ให้อาหาร ${def?.name || petId} (+${gainXp} Pet EXP)`,
  };
}

export function getPetLootRadius(p: PlayerState): number {
  if (!p.equippedPet || !PET_DEFS[p.equippedPet]) return 0;
  const def = PET_DEFS[p.equippedPet];
  const inst = p.pets?.find((pt) => pt.id === p.equippedPet);
  const lv = inst ? Math.max(1, inst.lv) : 1;
  return def.baseLootRadius + (lv - 1) * 14;
}

export const ACHIEVEMENT_DEFS: AchievementDef[] = [
  {
    id: 'ach_hunter_20',
    title: 'นักล่าแห่งผืนป่า',
    desc: 'กำจัดมอนสเตอร์ครบ 20 ตัว',
    metric: 'kills',
    required: 20,
    rewardCoin: 80,
    rewardXp: 120,
    rewardTitleId: 'title_slayer',
  },
  {
    id: 'ach_boss_3',
    title: 'ผู้พิชิตบอสแห่งเมเปิล',
    desc: 'ปราบบอสประจำแผนที่ครบ 3 ตัว',
    metric: 'bossKills',
    required: 3,
    rewardCoin: 180,
    rewardXp: 240,
    rewardTitleId: 'title_boss_bane',
  },
  {
    id: 'ach_lv_10',
    title: 'ผู้กล้าระดับ 10',
    desc: 'พัฒนาตัวละครถึงเลเวล 10',
    metric: 'lv',
    required: 10,
    rewardCoin: 160,
    rewardXp: 150,
  },
  {
    id: 'ach_star_5',
    title: 'ปรมาจารย์ตีบวก 5★',
    desc: 'อัปเกรดอุปกรณ์ชิ้นใดก็ได้ถึงระดับ 5★',
    metric: 'maxStar',
    required: 5,
    rewardCoin: 140,
    rewardXp: 160,
    rewardTitleId: 'title_star_master',
  },
  {
    id: 'ach_craft_3',
    title: 'ช่างตีเหล็กฝึกหัด',
    desc: 'หลอมสร้างไอเทมกับบรอนซ์หรือหน้าหลอมสร้างครบ 3 ครั้ง',
    metric: 'crafts',
    required: 3,
    rewardCoin: 120,
    rewardXp: 140,
  },
  {
    id: 'ach_pets_2',
    title: 'เพื่อนแท้สัตว์วิเศษ',
    desc: 'รับเลี้ยงสัตว์เลี้ยงคู่หูครบ 2 ตัว',
    metric: 'petsOwned',
    required: 2,
    rewardCoin: 150,
    rewardXp: 160,
    rewardTitleId: 'title_pet_whisperer',
  },
  {
    id: 'ach_arena_5',
    title: 'ผู้พิชิต Maple Arena',
    desc: 'ผ่านดันเจี้ยนอารีนาครบทั้ง 5 เวฟ',
    metric: 'bestArenaWave',
    required: 5,
    rewardCoin: 350,
    rewardXp: 420,
    rewardTitleId: 'title_arena_king',
  },
  {
    id: 'ach_rich_1000',
    title: 'มหาเศรษฐีเมเปิล',
    desc: 'ครอบครองเหรียญสะสม 1,000 Meso ในกระเป๋า',
    metric: 'coin',
    required: 1000,
    rewardCoin: 200,
    rewardXp: 200,
  },
];

export function getAchievementProgress(p: PlayerState, def: AchievementDef): number {
  switch (def.metric) {
    case 'kills':
      return p.kills;
    case 'bossKills':
      return p.bossKills;
    case 'lv':
      return p.lv;
    case 'maxStar': {
      const vals = Object.values(p.starLevels || {});
      return vals.length > 0 ? Math.max(...vals) : 0;
    }
    case 'crafts':
      return p.craftsDone ?? 0;
    case 'petsOwned':
      return (p.pets || []).length;
    case 'bestArenaWave':
      return p.bestArenaWave ?? 0;
    case 'coin':
      return p.coin;
  }
}

export function getClaimableAchievementCount(p: PlayerState): number {
  const claimed = p.claimedAchievements || [];
  let count = 0;
  for (const def of ACHIEVEMENT_DEFS) {
    if (!claimed.includes(def.id) && getAchievementProgress(p, def) >= def.required) {
      count += 1;
    }
  }
  return count;
}

export function claimAchievement(p: PlayerState, achId: string): { ok: boolean; msg: string } {
  const def = ACHIEVEMENT_DEFS.find((a) => a.id === achId);
  if (!def) return { ok: false, msg: 'ไม่พบความสำเร็จนี้' };
  if (!p.claimedAchievements) p.claimedAchievements = [];
  if (!p.unlockedTitles) p.unlockedTitles = [];
  if (p.claimedAchievements.includes(achId)) return { ok: false, msg: 'รับรางวัลความสำเร็จนี้แล้ว' };
  if (getAchievementProgress(p, def) < def.required) {
    return { ok: false, msg: 'เงื่อนไขความสำเร็จยังไม่ครบ' };
  }

  p.claimedAchievements.push(achId);
  p.coin += def.rewardCoin;
  p.xp += def.rewardXp;
  applyXpAndLevelUp(p);

  let titleMsg = '';
  if (def.rewardTitleId && TITLE_DEFS[def.rewardTitleId]) {
    if (!p.unlockedTitles.includes(def.rewardTitleId)) {
      p.unlockedTitles.push(def.rewardTitleId);
    }
    if (!p.activeTitle) {
      p.activeTitle = def.rewardTitleId;
    }
    titleMsg = ` & ฉายา "${TITLE_DEFS[def.rewardTitleId].name}"`;
  }
  return {
    ok: true,
    msg: `ปลดล็อกความสำเร็จ "${def.title}": +${def.rewardCoin} Meso, +${def.rewardXp} EXP${titleMsg}!`,
  };
}

export function equipTitle(p: PlayerState, titleId: string | null): { ok: boolean; msg: string } {
  if (!titleId) {
    p.activeTitle = null;
    return { ok: true, msg: 'ถอดฉายาออกแล้ว' };
  }
  if (!p.unlockedTitles?.includes(titleId) || !TITLE_DEFS[titleId]) {
    return { ok: false, msg: 'ยังไม่ได้ปลดล็อกฉายานี้' };
  }
  p.activeTitle = titleId;
  return { ok: true, msg: `สวมใส่ฉายา "${TITLE_DEFS[titleId].name}"!` };
}

export interface ArenaWaveConfig {
  wave: number;
  title: string;
  spawns: SpawnPoint[];
  rewardCoin: number;
  rewardXp: number;
  rewardItemId?: string;
}

export function getArenaWaveConfig(wave: number): ArenaWaveConfig {
  const floorY = 458;
  if (wave === 1) {
    return {
      wave: 1,
      title: 'เวฟ 1: ฝูงคริสตัลสไลม์และเห็ดป่า',
      rewardCoin: 45,
      rewardXp: 75,
      spawns: [
        { id: 'aw1_1', x: 520, y: floorY, patrolMinX: 300, patrolMaxX: 960, tier: 0, kind: 'slime', behavior: 'hopper', boss: false, monsterTier: 'normal', spriteKey: 'normal_crystal_slime', displayName: 'Arena Slime', respawnSec: 99, cooldown: 0 },
        { id: 'aw1_2', x: 760, y: floorY, patrolMinX: 360, patrolMaxX: 1120, tier: 0, kind: 'shroom', behavior: 'hopper', boss: false, monsterTier: 'normal', spriteKey: 'normal_barkhelm_shroom', displayName: 'Arena Shroom', respawnSec: 99, cooldown: 0 },
        { id: 'aw1_3', x: 610, y: 274, patrolMinX: 465, patrolMaxX: 775, tier: 2, kind: 'bat', behavior: 'flyer', boss: false, monsterTier: 'normal', spriteKey: 'normal_nightwing_gargoyle', displayName: 'Arena Nightwing', respawnSec: 99, cooldown: 0 },
      ],
    };
  }
  if (wave === 2) {
    return {
      wave: 2,
      title: 'เวฟ 2: กองทัพขุนพล Thornfang Raider',
      rewardCoin: 75,
      rewardXp: 120,
      spawns: [
        { id: 'aw2_1', x: 560, y: floorY, patrolMinX: 280, patrolMaxX: 1140, tier: 0, kind: 'shroom', behavior: 'charger', boss: false, monsterTier: 'elite', spriteKey: 'proto_elite_thornfang_raider', displayName: 'Thornfang Raider', respawnSec: 99, cooldown: 0 },
        { id: 'aw2_2', x: 920, y: floorY, patrolMinX: 320, patrolMaxX: 1160, tier: 0, kind: 'shroom', behavior: 'charger', boss: false, monsterTier: 'elite', spriteKey: 'proto_elite_thornfang_raider', displayName: 'Thornfang Vanguard', respawnSec: 99, cooldown: 0 },
        { id: 'aw2_3', x: 295, y: 366, patrolMinX: 185, patrolMaxX: 405, tier: 1, kind: 'bat', behavior: 'flyer', boss: false, monsterTier: 'normal', spriteKey: 'normal_nightwing_gargoyle', displayName: 'Arena Gargoyle', respawnSec: 99, cooldown: 0 },
      ],
    };
  }
  if (wave === 3) {
    return {
      wave: 3,
      title: 'เวฟ 3: ฝูงหมาป่าเหมันต์ Frostfang Alpha',
      rewardCoin: 110,
      rewardXp: 170,
      rewardItemId: 'pet_snack',
      spawns: [
        { id: 'aw3_1', x: 580, y: floorY, patrolMinX: 240, patrolMaxX: 1140, tier: 0, kind: 'wolf', behavior: 'charger', boss: false, monsterTier: 'rare', spriteKey: 'rare_frostfang_direwolf', displayName: 'Frostfang Alpha', respawnSec: 99, cooldown: 0 },
        { id: 'aw3_2', x: 930, y: 366, patrolMinX: 835, patrolMaxX: 1055, tier: 1, kind: 'wolf', behavior: 'charger', boss: false, monsterTier: 'rare', spriteKey: 'rare_frostfang_direwolf', displayName: 'Frostfang Stalker', respawnSec: 99, cooldown: 0 },
        { id: 'aw3_3', x: 640, y: 274, patrolMinX: 465, patrolMaxX: 775, tier: 2, kind: 'bat', behavior: 'flyer', boss: false, monsterTier: 'normal', spriteKey: 'normal_nightwing_gargoyle', displayName: 'Shadow Bat', respawnSec: 99, cooldown: 0 },
      ],
    };
  }
  if (wave === 4) {
    return {
      wave: 4,
      title: 'เวฟ 4: มินิบอส Magma Golem',
      rewardCoin: 165,
      rewardXp: 250,
      rewardItemId: 'star_scroll',
      spawns: [
        { id: 'aw4_boss', x: 760, y: floorY, patrolMinX: 240, patrolMaxX: 1160, tier: 0, kind: 'wraith', behavior: 'boss', boss: true, bossName: 'Magma Golem', bossColor: '#ff6c37', monsterTier: 'miniboss', spriteKey: 'miniboss_magma_golem', displayName: 'Magma Golem (Arena)', respawnSec: 99, cooldown: 0 },
        { id: 'aw4_add', x: 300, y: 366, patrolMinX: 185, patrolMaxX: 405, tier: 1, kind: 'shroom', behavior: 'charger', boss: false, monsterTier: 'elite', spriteKey: 'proto_elite_thornfang_raider', displayName: 'Arena Raider', respawnSec: 99, cooldown: 0 },
      ],
    };
  }
  return {
    wave: 5,
    title: 'เวฟสุดท้าย: จอมราชันย์ Abyss Sovereign!',
    rewardCoin: 320,
    rewardXp: 460,
    rewardItemId: 'hero_elixir',
    spawns: [
      { id: 'aw5_boss', x: 820, y: floorY, patrolMinX: 220, patrolMaxX: 1180, tier: 0, kind: 'wraith', behavior: 'boss', boss: true, bossName: 'Abyss Knight', bossColor: '#b56bff', monsterTier: 'worldboss', spriteKey: 'worldboss_abyss_sovereign', displayName: 'Abyss Sovereign (Champion)', respawnSec: 99, cooldown: 0 },
      { id: 'aw5_guard', x: 610, y: 274, patrolMinX: 465, patrolMaxX: 775, tier: 2, kind: 'wolf', behavior: 'charger', boss: false, monsterTier: 'rare', spriteKey: 'rare_frostfang_direwolf', displayName: 'Abyss Direwolf', respawnSec: 99, cooldown: 0 },
    ],
  };
}

export function computePowerScore(p: PlayerState): number {
  const stats = computeEffectiveStats(p);
  const starSum = Object.values(p.starLevels || {}).reduce((acc, s) => acc + (typeof s === 'number' ? s : 0), 0);
  return Math.round(
    p.lv * 100 +
      stats.atk * 14 +
      stats.def * 12 +
      stats.maxHp * 1.2 +
      starSum * 35 +
      (p.bossKills || 0) * 80 +
      (p.bestArenaWave || 0) * 140
  );
}
