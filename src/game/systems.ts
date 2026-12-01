import { applyXpAndLevelUp } from './physics';
import type {
  DailyRewardDef,
  Enemy,
  EquipSlot,
  EventMissionDef,
  ItemDef,
  PlayerState,
} from './types';

export const ITEMS: Record<string, ItemDef> = {
  // === EQUIP: WEAPONS ===
  wooden_sword: {
    id: 'wooden_sword',
    name: 'ดาบไม้ฝึกหัด',
    category: 'equip',
    rarity: 'common',
    slot: 'weapon',
    atkBonus: 2,
    critBonus: 0.02,
    sellPrice: 8,
    desc: 'ดาบไม้สำหรับนักผจญภัยหน้าใหม่แห่งหมู่บ้านเมเปิล',
    iconKey: 'sword_wood',
  },
  maple_blade: {
    id: 'maple_blade',
    name: 'ดาบใบเมเปิล',
    category: 'equip',
    rarity: 'rare',
    slot: 'weapon',
    atkBonus: 7,
    critBonus: 0.06,
    sellPrice: 35,
    desc: 'ดาบสลักลายใบเมเปิลสีทอง คมกริบและน้ำหนักเบา',
    iconKey: 'sword_maple',
  },
  ember_greatsword: {
    id: 'ember_greatsword',
    name: 'ดาบใหญ่เพลิงโลกันตร์',
    category: 'equip',
    rarity: 'epic',
    slot: 'weapon',
    atkBonus: 14,
    critBonus: 0.08,
    sellPrice: 75,
    desc: 'ตีขึ้นจากหินแมกมาแห่ง Ember Cave แผ่ความร้อนแรง',
    iconKey: 'sword_ember',
  },
  frost_lance: {
    id: 'frost_lance',
    name: 'หอกผลึกน้ำแข็ง',
    category: 'equip',
    rarity: 'epic',
    slot: 'weapon',
    atkBonus: 21,
    critBonus: 0.1,
    sellPrice: 120,
    desc: 'อาวุธผลึกน้ำแข็งนิรันดร์จากยอดเขา Frostpeak',
    iconKey: 'sword_frost',
  },
  abyss_edge: {
    id: 'abyss_edge',
    name: 'ดาบแห่งความมืด Abyss',
    category: 'equip',
    rarity: 'legendary',
    slot: 'weapon',
    atkBonus: 32,
    critBonus: 0.14,
    sellPrice: 220,
    desc: 'สุดยอดศาสตราวุธต้องสาปจากปราสาทเงา',
    iconKey: 'sword_abyss',
  },

  // === EQUIP: ARMOR ===
  traveler_tunic: {
    id: 'traveler_tunic',
    name: 'ชุดนักเดินทางเมเปิล',
    category: 'equip',
    rarity: 'common',
    slot: 'armor',
    defBonus: 1,
    hpBonus: 15,
    sellPrice: 8,
    desc: 'เสื้อคลุมผ้าเนื้อดีใส่สบายสำหรับการออกสำรวจ',
    iconKey: 'armor_cloth',
  },
  maple_mail: {
    id: 'maple_mail',
    name: 'เกราะอัศวินเมเปิล',
    category: 'equip',
    rarity: 'rare',
    slot: 'armor',
    defBonus: 4,
    hpBonus: 40,
    sellPrice: 40,
    desc: 'ชุดเกราะประจำกองอัศวินเมเปิล ทนทานและคล่องตัว',
    iconKey: 'armor_maple',
  },
  magma_plate: {
    id: 'magma_plate',
    name: 'เกราะลาวาหลอม',
    category: 'equip',
    rarity: 'epic',
    slot: 'armor',
    defBonus: 8,
    hpBonus: 80,
    sellPrice: 90,
    desc: 'เกราะเหล็กกล้าทนความร้อนสูงจากถ้ำภูเขาไฟ',
    iconKey: 'armor_ember',
  },
  shadow_cloak: {
    id: 'shadow_cloak',
    name: 'เกราะราชาปราสาทเงา',
    category: 'equip',
    rarity: 'legendary',
    slot: 'armor',
    defBonus: 13,
    hpBonus: 140,
    sellPrice: 200,
    desc: 'ผ้าคลุมเกราะระดับตำนานที่ดูดซับพลังความมืด',
    iconKey: 'armor_abyss',
  },

  // === EQUIP: BADGE & RING ===
  maple_badge: {
    id: 'maple_badge',
    name: 'ตราสัญลักษณ์เมเปิล',
    category: 'equip',
    rarity: 'rare',
    slot: 'badge',
    atkBonus: 3,
    defBonus: 2,
    hpBonus: 25,
    sellPrice: 30,
    desc: 'เข็มกลัดเกียรติยศแห่ง Maple Village เพิ่มพลังทุกด้าน',
    iconKey: 'badge_maple',
  },
  star_ring: {
    id: 'star_ring',
    name: 'แหวนดาวเมเปิล',
    category: 'equip',
    rarity: 'epic',
    slot: 'ring',
    atkBonus: 6,
    defBonus: 2,
    critBonus: 0.1,
    sellPrice: 65,
    desc: 'แหวนประกายดาวเพิ่มโอกาสคริติคอลอย่างมหาศาล',
    iconKey: 'ring_star',
  },

  // === USE: CONSUMABLES ===
  red_potion: {
    id: 'red_potion',
    name: 'ยาฟื้นฟูสีแดง',
    category: 'use',
    rarity: 'common',
    healHp: 45,
    sellPrice: 5,
    desc: 'ฟื้นฟูพลังชีวิต +45 HP ทันที (กด [H] เพื่อใช้ด่วน)',
    iconKey: 'potion_red',
  },
  elixir: {
    id: 'elixir',
    name: 'น้ำยาอีลิกเซอร์เมเปิล',
    category: 'use',
    rarity: 'rare',
    healHp: 140,
    sellPrice: 18,
    desc: 'น้ำยาวิเศษระดับสูง ฟื้นฟูพลังชีวิต +140 HP',
    iconKey: 'potion_elixir',
  },
  maple_syrup: {
    id: 'maple_syrup',
    name: 'น้ำเชื่อมเมเปิลเพิ่มพลัง',
    category: 'use',
    rarity: 'rare',
    buffAtk: 10,
    buffDuration: 25,
    sellPrice: 20,
    desc: 'บัฟพิเศษเพิ่ม ATK +10 เป็นเวลา 25 วินาที',
    iconKey: 'potion_syrup',
  },
  town_scroll: {
    id: 'town_scroll',
    name: 'คัมภีร์กลับเมือง',
    category: 'use',
    rarity: 'common',
    warpMap: 'town',
    sellPrice: 6,
    desc: 'วาร์ปกลับสู่หมู่บ้านใบเมเปิลได้ทันที',
    iconKey: 'scroll_town',
  },

  // === ETC: MONSTER DROPS ===
  slime_jelly: {
    id: 'slime_jelly',
    name: 'เจลลี่สไลม์',
    category: 'etc',
    rarity: 'common',
    sellPrice: 5,
    desc: 'ของดรอปจากสไลม์ เด้งดึ๋ง ขายแลกเหรียญ Meso ได้',
    iconKey: 'etc_slime',
  },
  shroom_cap: {
    id: 'shroom_cap',
    name: 'หมวกเห็ดส้ม',
    category: 'etc',
    rarity: 'common',
    sellPrice: 7,
    desc: 'หมวกเห็ดสีส้มสุดน่ารักของ Orange Mushroom',
    iconKey: 'etc_shroom',
  },
  bat_wing: {
    id: 'bat_wing',
    name: 'ปีกค้างคาวถ้ำ',
    category: 'etc',
    rarity: 'rare',
    sellPrice: 11,
    desc: 'ปีกค้างคาวหายาก ขายในกระเป๋าได้ราคาดี',
    iconKey: 'etc_bat',
  },
  frost_fang: {
    id: 'frost_fang',
    name: 'เขี้ยวหมาป่าน้ำแข็ง',
    category: 'etc',
    rarity: 'rare',
    sellPrice: 16,
    desc: 'เขี้ยวเย็นเฉียบของอสูรหิมะแห่ง Frostpeak',
    iconKey: 'etc_fang',
  },
  shadow_core: {
    id: 'shadow_core',
    name: 'แกนพลังงานเงา',
    category: 'etc',
    rarity: 'epic',
    sellPrice: 26,
    desc: 'อัญมณีทมิฬจาก Shadow Citadel มีมูลค่าสูงมาก',
    iconKey: 'etc_core',
  },
};

export const DAILY_REWARDS: DailyRewardDef[] = [
  { day: 1, title: 'ต้อนรับนักผจญภัย', coin: 30, itemId: 'red_potion', qty: 2, iconKey: 'potion_red' },
  { day: 2, title: 'ตราเกียรติยศเมเปิล', itemId: 'maple_badge', qty: 1, iconKey: 'badge_maple' },
  { day: 3, title: 'เสบียงออกล่า', coin: 60, itemId: 'elixir', qty: 2, iconKey: 'potion_elixir' },
  { day: 4, title: 'พลังแห่งเมเปิล', coin: 80, itemId: 'maple_syrup', qty: 2, iconKey: 'potion_syrup' },
  { day: 5, title: 'ศาสตราใบเมเปิล', itemId: 'maple_blade', qty: 1, iconKey: 'sword_maple' },
  { day: 6, title: 'แหวนดาวนำโชค', itemId: 'star_ring', qty: 1, iconKey: 'ring_star' },
  { day: 7, title: 'เกราะอัศวินเมเปิล', coin: 220, itemId: 'maple_mail', qty: 1, iconKey: 'armor_maple' },
];

export const EVENT_MISSIONS: EventMissionDef[] = [
  {
    id: 'ev_hunt_8',
    title: 'Maple Star Hunt: นักล่าฝึกหัด',
    desc: 'กำจัดมอนสเตอร์ครบ 8 ตัว รับดาบใบเมเปิลและเหรียญโบนัส',
    targetType: 'kills',
    requiredCount: 8,
    coinReward: 45,
    xpReward: 80,
    itemId: 'maple_blade',
    itemQty: 1,
  },
  {
    id: 'ev_etc_5',
    title: 'นักสะสมของดรอปเมเปิล',
    desc: 'เก็บวัตถุดิบดรอปจากมอนสเตอร์ครบ 5 ชิ้น',
    targetType: 'etcCollected',
    requiredCount: 5,
    coinReward: 50,
    xpReward: 70,
    itemId: 'maple_badge',
    itemQty: 1,
  },
  {
    id: 'ev_boss_1',
    title: 'ศึกปราบบอสผู้พิทักษ์',
    desc: 'ปราบบอสประจำแผนที่ 1 ตัว รับอีลิกเซอร์และ Meso ก้อนโต',
    targetType: 'bossKills',
    requiredCount: 1,
    coinReward: 120,
    xpReward: 160,
    itemId: 'elixir',
    itemQty: 2,
  },
  {
    id: 'ev_hunt_25',
    title: 'ตำนานแห่ง Maple World',
    desc: 'กำจัดมอนสเตอร์ครบ 25 ตัว รับแหวนดาวเมเปิลระดับ Epic',
    targetType: 'kills',
    requiredCount: 25,
    coinReward: 180,
    xpReward: 240,
    itemId: 'star_ring',
    itemQty: 1,
  },
];

export interface EffectiveStats {
  atk: number;
  def: number;
  maxHp: number;
  critChance: number;
  gearAtk: number;
  gearDef: number;
  gearHp: number;
  buffAtk: number;
  xpMultiplier: number;
}

export function getStarBonusForSlot(slot: EquipSlot, stars: number): { atk: number; def: number; hp: number } {
  if (stars <= 0) return { atk: 0, def: 0, hp: 0 };
  if (slot === 'weapon') return { atk: stars * 2, def: 0, hp: 0 };
  if (slot === 'armor') return { atk: 0, def: stars, hp: stars * 10 };
  if (slot === 'badge') return { atk: stars, def: Math.floor(stars / 2), hp: stars * 6 };
  return { atk: stars, def: 0, hp: stars * 4 };
}

export function computeEffectiveStats(p: PlayerState): EffectiveStats {
  let gearAtk = 0;
  let gearDef = 0;
  let gearHp = 0;
  let critChance = 0.16;

  const slots: EquipSlot[] = ['weapon', 'armor', 'badge', 'ring'];
  for (const slot of slots) {
    const itemId = p.equipped[slot];
    if (!itemId) continue;
    const def = ITEMS[itemId];
    if (!def) continue;
    const stars = p.starLevels[itemId] ?? 0;
    const starBonus = getStarBonusForSlot(slot, stars);
    gearAtk += (def.atkBonus ?? 0) + starBonus.atk;
    gearDef += (def.defBonus ?? 0) + starBonus.def;
    gearHp += (def.hpBonus ?? 0) + starBonus.hp;
    critChance += def.critBonus ?? 0;
  }

  let buffAtk = 0;
  if (p.syrupTimer > 0) buffAtk += 10;
  if (p.blessingTimer > 0) buffAtk += 6 + Math.floor(p.lv * 0.5);
  if (p.feverTimer > 0) buffAtk += 6;

  return {
    atk: p.atk + gearAtk + buffAtk,
    def: p.def + gearDef,
    maxHp: p.maxHp + gearHp,
    critChance: Math.min(0.65, critChance),
    gearAtk,
    gearDef,
    gearHp,
    buffAtk,
    xpMultiplier: p.feverTimer > 0 ? 2 : 1,
  };
}

export function getItemQty(p: PlayerState, itemId: string): number {
  const found = p.inventory.find((entry) => entry.itemId === itemId);
  return found ? found.qty : 0;
}

export function syncPotionCount(p: PlayerState): void {
  p.potions = getItemQty(p, 'red_potion');
}

export function addItemToInventory(p: PlayerState, itemId: string, qty = 1, markUnseen = true): boolean {
  if (!ITEMS[itemId] || qty <= 0) return false;
  const existing = p.inventory.find((entry) => entry.itemId === itemId);
  if (existing) {
    existing.qty += qty;
  } else {
    p.inventory.push({ itemId, qty });
  }
  if (itemId === 'red_potion') {
    syncPotionCount(p);
  }
  if (markUnseen) {
    p.unseenBagCount += qty;
  }
  return true;
}

export function removeItemFromInventory(p: PlayerState, itemId: string, qty = 1): boolean {
  if (qty <= 0) return false;
  const idx = p.inventory.findIndex((entry) => entry.itemId === itemId);
  if (idx === -1 || p.inventory[idx].qty < qty) return false;
  p.inventory[idx].qty -= qty;
  if (p.inventory[idx].qty <= 0) {
    p.inventory.splice(idx, 1);
  }
  if (itemId === 'red_potion') {
    syncPotionCount(p);
  }
  return true;
}

export function equipItem(p: PlayerState, itemId: string): { ok: boolean; msg: string } {
  const def = ITEMS[itemId];
  if (!def || def.category !== 'equip' || !def.slot) {
    return { ok: false, msg: 'ไอเทมนี้ไม่สามารถสวมใส่ได้' };
  }
  if (!removeItemFromInventory(p, itemId, 1)) {
    return { ok: false, msg: 'ไม่พบไอเทมในกระเป๋า' };
  }
  const slot = def.slot;
  const prevId = p.equipped[slot];
  if (prevId) {
    addItemToInventory(p, prevId, 1, false);
  }
  p.equipped[slot] = itemId;
  const stats = computeEffectiveStats(p);
  p.hp = Math.min(stats.maxHp, p.hp + (def.hpBonus ?? 0));
  return { ok: true, msg: `สวมใส่ ${def.name} แล้ว!` };
}

export function unequipSlot(p: PlayerState, slot: EquipSlot): { ok: boolean; msg: string } {
  const curId = p.equipped[slot];
  if (!curId) return { ok: false, msg: 'ช่องนี้ไม่มีอุปกรณ์สวมใส่' };
  const def = ITEMS[curId];
  p.equipped[slot] = null;
  addItemToInventory(p, curId, 1, false);
  const stats = computeEffectiveStats(p);
  p.hp = Math.min(stats.maxHp, p.hp);
  return { ok: true, msg: `ถอด ${def?.name || curId} เก็บเข้ากระเป๋า` };
}

export function getStarForceCost(currentStars: number): number {
  return 20 + currentStars * 18;
}

export function starForceSlot(p: PlayerState, slot: EquipSlot): { ok: boolean; newStars: number; msg: string } {
  const itemId = p.equipped[slot];
  if (!itemId || !ITEMS[itemId]) {
    return { ok: false, newStars: 0, msg: 'กรุณาสวมใส่อุปกรณ์ก่อนตีบวก' };
  }
  const cur = p.starLevels[itemId] ?? 0;
  if (cur >= 10) {
    return { ok: false, newStars: cur, msg: 'อัปเกรด Star Force สูงสุด 10★ แล้ว!' };
  }
  const cost = getStarForceCost(cur);
  if (p.coin < cost) {
    return { ok: false, newStars: cur, msg: `เหรียญ Meso ไม่พอ (ต้องใช้ ${cost})` };
  }
  p.coin -= cost;
  const next = cur + 1;
  p.starLevels[itemId] = next;
  const stats = computeEffectiveStats(p);
  if (slot === 'armor') {
    p.hp = Math.min(stats.maxHp, p.hp + 10);
  }
  return { ok: true, newStars: next, msg: `ตีบวก ${ITEMS[itemId].name} สำเร็จ ★${next}!` };
}

export function sellInventoryItem(
  p: PlayerState,
  itemId: string,
  sellAll = false
): { ok: boolean; earned: number; soldQty: number; msg: string } {
  const def = ITEMS[itemId];
  if (!def) return { ok: false, earned: 0, soldQty: 0, msg: 'ไม่พบไอเทม' };
  const have = getItemQty(p, itemId);
  if (have <= 0) return { ok: false, earned: 0, soldQty: 0, msg: 'ไม่มีไอเทมในกระเป๋า' };
  const qty = sellAll ? have : 1;
  removeItemFromInventory(p, itemId, qty);
  const earned = def.sellPrice * qty;
  p.coin += earned;
  return { ok: true, earned, soldQty: qty, msg: `ขาย ${def.name} x${qty} รับ +${earned} Meso` };
}

export function sellAllEtc(p: PlayerState): { earned: number; count: number } {
  let earned = 0;
  let count = 0;
  const toSell = p.inventory.filter((entry) => ITEMS[entry.itemId]?.category === 'etc');
  for (const entry of toSell) {
    const def = ITEMS[entry.itemId];
    if (!def) continue;
    earned += def.sellPrice * entry.qty;
    count += entry.qty;
    removeItemFromInventory(p, entry.itemId, entry.qty);
  }
  p.coin += earned;
  return { earned, count };
}

export function getEventMissionProgress(p: PlayerState, m: EventMissionDef): number {
  if (m.targetType === 'kills') return p.kills;
  if (m.targetType === 'bossKills') return p.bossKills;
  return p.etcCollected;
}

export function getClaimableEventCount(p: PlayerState): number {
  let count = 0;
  for (const d of DAILY_REWARDS) {
    if (d.day <= p.dailyUnlockedDay && !p.dailyClaimedDays.includes(d.day)) {
      count += 1;
    }
  }
  for (const m of EVENT_MISSIONS) {
    if (!p.eventClaimedIds.includes(m.id) && getEventMissionProgress(p, m) >= m.requiredCount) {
      count += 1;
    }
  }
  return count;
}

export function claimDailyReward(p: PlayerState, day: number): { ok: boolean; msg: string } {
  const reward = DAILY_REWARDS.find((d) => d.day === day);
  if (!reward) return { ok: false, msg: 'ไม่พบของรางวัลวันนี้' };
  if (day > p.dailyUnlockedDay) return { ok: false, msg: `ปลดล็อกวันที่ ${day} เมื่อผจญภัยต่อเนื่อง` };
  if (p.dailyClaimedDays.includes(day)) return { ok: false, msg: 'รับรางวัลวันนี้ไปแล้ว' };

  p.dailyClaimedDays.push(day);
  if (reward.coin) p.coin += reward.coin;
  if (reward.itemId) addItemToInventory(p, reward.itemId, reward.qty ?? 1, false);

  const parts: string[] = [];
  if (reward.coin) parts.push(`+${reward.coin} Meso`);
  if (reward.itemId) parts.push(`${ITEMS[reward.itemId]?.name} x${reward.qty ?? 1}`);
  return { ok: true, msg: `เช็คชื่อวันที่ ${day} สำเร็จ: ${parts.join(' & ')}` };
}

export function claimEventMission(p: PlayerState, missionId: string): { ok: boolean; msg: string } {
  const m = EVENT_MISSIONS.find((ev) => ev.id === missionId);
  if (!m) return { ok: false, msg: 'ไม่พบภารกิจกิจกรรม' };
  if (p.eventClaimedIds.includes(missionId)) return { ok: false, msg: 'รับรางวัลกิจกรรมนี้ไปแล้ว' };
  if (getEventMissionProgress(p, m) < m.requiredCount) {
    return { ok: false, msg: 'เงื่อนไขกิจกรรมยังไม่ครบ' };
  }

  p.eventClaimedIds.push(missionId);
  p.coin += m.coinReward;
  p.xp += m.xpReward;
  if (m.itemId) addItemToInventory(p, m.itemId, m.itemQty ?? 1, false);
  applyXpAndLevelUp(p);
  return {
    ok: true,
    msg: `รับรางวัลกิจกรรม "${m.title}": +${m.coinReward} Meso${m.itemId ? ` & ${ITEMS[m.itemId]?.name}` : ''}`,
  };
}

export function getEnemyDropLoot(e: Enemy, roll = Math.random()): { etcItemId: string; bonusItemId?: string } {
  let etcItemId = 'slime_jelly';
  if (e.kind === 'shroom') etcItemId = 'shroom_cap';
  else if (e.kind === 'bat') etcItemId = 'bat_wing';
  else if (e.kind === 'wolf') etcItemId = 'frost_fang';
  else if (e.kind === 'wraith') etcItemId = 'shadow_core';

  let bonusItemId: string | undefined;
  if (e.boss) {
    if (e.name === 'Forest Guardian') bonusItemId = 'maple_mail';
    else if (e.name === 'Magma Golem') bonusItemId = 'ember_greatsword';
    else if (e.name === 'Frost Wyvern') bonusItemId = 'frost_lance';
    else bonusItemId = 'abyss_edge';
  } else if (roll < 0.08) {
    bonusItemId = e.mapId === 'ember' ? 'magma_plate' : e.mapId === 'citadel' ? 'shadow_cloak' : 'maple_syrup';
  } else if (roll < 0.16) {
    bonusItemId = 'town_scroll';
  }

  return { etcItemId, bonusItemId };
}

export function getInitialInventory(): { itemId: string; qty: number }[] {
  return [
    { itemId: 'red_potion', qty: 2 },
    { itemId: 'maple_syrup', qty: 1 },
    { itemId: 'town_scroll', qty: 2 },
  ];
}
