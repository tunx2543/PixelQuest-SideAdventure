import type {
  EquipSlot,
  InventoryEntry,
  JobId,
  MapId,
  PetInstance,
  PlayerState,
  RemotePlayer,
  RemotePlayerWire,
  SkillLevels,
  StatAllocation,
  WorldMapId,
} from './types';

export const VALID_MAP_IDS: readonly MapId[] = ['town', 'greenfield', 'ember', 'frostpeak', 'citadel', 'arena'];
export const SAVABLE_MAP_IDS: readonly WorldMapId[] = ['town', 'greenfield', 'ember', 'frostpeak', 'citadel'];
export const VALID_JOB_IDS: readonly JobId[] = ['beginner', 'warrior', 'ranger', 'mage'];

// Exclusive GM/Dev identity (only verified ffsmilepay53@gmail.com)
export const GM_DEV_EMAIL = 'ffsmilepay53@gmail.com';

export function isGmDevEmail(email: unknown, emailVerified: unknown): boolean {
  return emailVerified === true && typeof email === 'string' && email.trim().toLowerCase() === GM_DEV_EMAIL;
}

// Blueprint volumetric constraints (kept in sync with firebase-blueprint.json & firestore.rules)
export const MAX_DISPLAY_NAME_LEN = 40;
export const MAX_UID_LEN = 128;
export const MAX_INVENTORY_ENTRIES = 40;
export const MAX_DAILY_CLAIMED = 7;
export const MAX_EVENT_CLAIMED = 10;
export const MAX_STAR_ENTRIES = 40;
export const MAX_STAR_FORCE_SAVE = 12;
export const MAX_PETS_OWNED = 10;
export const MAX_TITLES_UNLOCKED = 20;
export const MAX_ACHIEVEMENTS_CLAIMED = 30;
export const MAX_CHAT_LEN = 120;

export function isValidMapId(value: unknown): value is MapId {
  return typeof value === 'string' && (VALID_MAP_IDS as readonly string[]).includes(value);
}

export function isSavableMapId(value: unknown): value is WorldMapId {
  return typeof value === 'string' && (SAVABLE_MAP_IDS as readonly string[]).includes(value);
}

export function isValidJobId(value: unknown): value is JobId {
  return typeof value === 'string' && (VALID_JOB_IDS as readonly string[]).includes(value);
}

export function sanitizeDisplayName(raw: unknown, fallback = 'นักผจญภัย'): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.replace(/[\r\n\t\x00-\x1f\x7f]/g, ' ').trim();
  if (!cleaned) return fallback;
  return cleaned.slice(0, MAX_DISPLAY_NAME_LEN);
}

export function sanitizeChatText(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.replace(/[\r\n\t\x00-\x1f\x7f]/g, ' ').trim();
  return cleaned.slice(0, MAX_CHAT_LEN);
}

export function clampNumber(val: unknown, min: number, max: number, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, val));
}

function sanitizeOptionalId(raw: unknown, fallback: string | null): string | null {
  if (raw === null) return null;
  if (typeof raw === 'string') {
    const cleaned = raw.replace(/[\r\n\t\x00-\x1f\x7f]/g, '').trim();
    return cleaned.length > 0 ? cleaned.slice(0, 40) : null;
  }
  return fallback;
}

export function sanitizeWirePlayer(
  raw: unknown,
  fallbackId: string,
  prev?: RemotePlayerWire,
  trustServerFields = false
): RemotePlayerWire | null {
  if (!raw || typeof raw !== 'object') return null;
  const d = raw as Record<string, unknown>;
  const mapId = isValidMapId(d.mapId) ? d.mapId : prev?.mapId ?? 'town';
  const uid =
    typeof d.uid === 'string' && /^[a-zA-Z0-9_\-]{1,128}$/.test(d.uid)
      ? d.uid
      : prev?.uid ?? null;
  const job: JobId = isValidJobId(d.job) ? d.job : prev?.job ?? 'beginner';
  const activeTitle = sanitizeOptionalId(d.activeTitle, prev?.activeTitle ?? null);
  const equippedPet = sanitizeOptionalId(d.equippedPet, prev?.equippedPet ?? null);

  return {
    id: typeof d.id === 'string' && /^[a-zA-Z0-9_\-]{1,128}$/.test(d.id) ? d.id : fallbackId,
    uid,
    name: sanitizeDisplayName(d.name, prev?.name ?? 'นักผจญภัย'),
    isGmail: typeof d.isGmail === 'boolean' ? d.isGmail : Boolean(prev?.isGmail),
    isGm: trustServerFields ? Boolean(d.isGm) : false,
    mapId,
    x: clampNumber(d.x, 0, 5000, prev?.x ?? 520),
    y: clampNumber(d.y, -200, 1200, prev?.y ?? 404),
    vx: clampNumber(d.vx, -1200, 1200, 0),
    vy: clampNumber(d.vy, -1500, 1500, 0),
    face: d.face === -1 ? -1 : 1,
    lv: Math.round(clampNumber(d.lv, 1, 999, prev?.lv ?? 1)),
    cls: sanitizeDisplayName(d.cls, prev?.cls ?? 'นักผจญภัยฝึกหัด'),
    job,
    activeTitle,
    equippedPet,
    onGround: typeof d.onGround === 'boolean' ? d.onGround : true,
    onLadder: typeof d.onLadder === 'boolean' ? d.onLadder : false,
    walkDist: clampNumber(d.walkDist, 0, 1e9, prev?.walkDist ?? 0),
    attacking: Boolean(d.attacking),
    skill1: Boolean(d.skill1),
    blessingActive: Boolean(d.blessingActive),
    feverActive: Boolean(d.feverActive),
  };
}

export function createRemotePlayerFromWire(w: RemotePlayerWire, nowMs = Date.now()): RemotePlayer {
  return {
    id: w.id,
    uid: w.uid,
    name: w.name,
    isGmail: w.isGmail,
    isGm: Boolean(w.isGm),
    mapId: w.mapId,
    x: w.x,
    y: w.y,
    targetX: w.x,
    targetY: w.y,
    vx: w.vx,
    vy: w.vy,
    face: w.face,
    lv: w.lv,
    cls: w.cls,
    job: w.job ?? 'beginner',
    activeTitle: w.activeTitle ?? null,
    equippedPet: w.equippedPet ?? null,
    onGround: w.onGround,
    onLadder: w.onLadder,
    walkDist: w.walkDist,
    attackTimer: w.attacking ? 0.24 : 0,
    skill1Timer: w.skill1 ? 0.36 : 0,
    blessingActive: w.blessingActive,
    feverActive: w.feverActive,
    chatText: '',
    chatTimer: 0,
    lastUpdated: nowMs,
  };
}

export function applyWireUpdateToRemote(
  existing: RemotePlayer,
  w: RemotePlayerWire,
  nowMs = Date.now()
): RemotePlayer {
  const mapChanged = existing.mapId !== w.mapId;
  existing.uid = w.uid;
  existing.name = w.name;
  existing.isGmail = w.isGmail;
  existing.isGm = Boolean(w.isGm);
  existing.mapId = w.mapId;
  existing.targetX = w.x;
  existing.targetY = w.y;
  if (mapChanged || Math.hypot(w.x - existing.x, w.y - existing.y) > 260) {
    existing.x = w.x;
    existing.y = w.y;
  }
  existing.vx = w.vx;
  existing.vy = w.vy;
  existing.face = w.face;
  existing.lv = w.lv;
  existing.cls = w.cls;
  existing.job = w.job ?? 'beginner';
  existing.activeTitle = w.activeTitle ?? null;
  existing.equippedPet = w.equippedPet ?? null;
  existing.onGround = w.onGround;
  existing.onLadder = w.onLadder;
  existing.walkDist = w.walkDist;
  if (w.attacking) existing.attackTimer = 0.24;
  if (w.skill1) existing.skill1Timer = 0.36;
  existing.blessingActive = w.blessingActive;
  existing.feverActive = w.feverActive;
  existing.lastUpdated = nowMs;
  return existing;
}

export function stepRemotePlayers(
  remotes: Map<string, RemotePlayer>,
  dtSec: number
): void {
  const blend = Math.min(1, dtSec * 15);
  for (const rp of remotes.values()) {
    rp.x += (rp.targetX - rp.x) * blend;
    rp.y += (rp.targetY - rp.y) * blend;
    if (rp.attackTimer > 0) rp.attackTimer = Math.max(0, rp.attackTimer - dtSec);
    if (rp.skill1Timer > 0) rp.skill1Timer = Math.max(0, rp.skill1Timer - dtSec);
    if (rp.chatTimer > 0) {
      rp.chatTimer = Math.max(0, rp.chatTimer - dtSec);
      if (rp.chatTimer === 0) rp.chatText = '';
    }
  }
}

export function computeMapCounts(players: Iterable<{ mapId: MapId }>): Record<MapId, number> {
  const counts: Record<MapId, number> = {
    town: 0,
    greenfield: 0,
    ember: 0,
    frostpeak: 0,
    citadel: 0,
    arena: 0,
  };
  for (const p of players) {
    if (isValidMapId(p.mapId)) {
      counts[p.mapId] += 1;
    }
  }
  return counts;
}

export function filterPlayersInMap<T extends { id: string; mapId: MapId }>(
  players: Iterable<T>,
  mapId: MapId,
  excludeId?: string
): T[] {
  const result: T[] = [];
  for (const p of players) {
    if (p.mapId === mapId && p.id !== excludeId) {
      result.push(p);
    }
  }
  return result;
}

export interface SanitizedCloudSave {
  uid: string;
  displayName: string;
  mapId: WorldMapId;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  mp: number;
  maxMp: number;
  lv: number;
  xp: number;
  coin: number;
  atk: number;
  def: number;
  job: JobId;
  ap: number;
  sp: number;
  stats: StatAllocation;
  skillLevels: SkillLevels;
  potions: number;
  kills: number;
  bossKills: number;
  etcCollected: number;
  craftsDone: number;
  bestArenaWave: number;
  questIndex: number;
  questProgress: number;
  inventory: InventoryEntry[];
  equipped: Record<EquipSlot, string | null>;
  starLevels: Record<string, number>;
  equippedPet: string | null;
  pets: PetInstance[];
  activeTitle: string | null;
  unlockedTitles: string[];
  claimedAchievements: string[];
  dailyUnlockedDay: number;
  dailyClaimedDays: number[];
  eventClaimedIds: string[];
  unseenBagCount: number;
}

export function buildSanitizedCloudSave(
  uid: string,
  displayName: string,
  p: PlayerState
): SanitizedCloudSave {
  const cleanInventory: InventoryEntry[] = (p.inventory || [])
    .filter((entry) => entry && typeof entry.itemId === 'string' && entry.itemId.length > 0 && typeof entry.qty === 'number' && Number.isFinite(entry.qty) && entry.qty >= 1)
    .slice(0, MAX_INVENTORY_ENTRIES)
    .map((entry) => ({
      itemId: entry.itemId.slice(0, 40),
      qty: Math.max(1, Math.round(entry.qty)),
    }));

  const cleanStars: Record<string, number> = {};
  const starEntries = Object.entries(p.starLevels || {}).slice(0, MAX_STAR_ENTRIES);
  for (const [k, v] of starEntries) {
    if (typeof k === 'string' && k.length > 0 && typeof v === 'number' && Number.isFinite(v) && v >= 0) {
      cleanStars[k.slice(0, 40)] = Math.min(MAX_STAR_FORCE_SAVE, Math.round(v));
    }
  }

  const cleanPets: PetInstance[] = (p.pets || [])
    .filter((pt) => pt && typeof pt.id === 'string' && pt.id.length > 0)
    .slice(0, MAX_PETS_OWNED)
    .map((pt) => ({
      id: pt.id.slice(0, 40),
      lv: Math.round(clampNumber(pt.lv, 1, 10, 1)),
      xp: Math.round(clampNumber(pt.xp, 0, 5000, 0)),
    }));

  const cleanTitles = (p.unlockedTitles || [])
    .filter((t) => typeof t === 'string' && t.length > 0)
    .map((t) => t.slice(0, 40))
    .slice(0, MAX_TITLES_UNLOCKED);

  const cleanAchievements = (p.claimedAchievements || [])
    .filter((a) => typeof a === 'string' && a.length > 0)
    .map((a) => a.slice(0, 40))
    .slice(0, MAX_ACHIEVEMENTS_CLAIMED);

  // Coerce transient arena instance back to Maple Village for persistent save
  const savableMapId: WorldMapId = isSavableMapId(p.mapId) ? p.mapId : 'town';

  return {
    uid: uid.slice(0, MAX_UID_LEN),
    displayName: sanitizeDisplayName(displayName),
    mapId: savableMapId,
    x: Math.round(clampNumber(savableMapId === p.mapId ? p.x : 520, 0, 5000, 520)),
    y: Math.round(clampNumber(savableMapId === p.mapId ? p.y : 404, -200, 1200, 404)),
    hp: Math.round(clampNumber(p.hp, 0, 100000, 100)),
    maxHp: Math.round(clampNumber(p.maxHp, 1, 100000, 100)),
    mp: Math.round(clampNumber(p.mp, 0, 100000, 60)),
    maxMp: Math.round(clampNumber(p.maxMp, 1, 100000, 60)),
    lv: Math.round(clampNumber(p.lv, 1, 999, 1)),
    xp: Math.round(clampNumber(p.xp, 0, 10000000, 0)),
    coin: Math.round(clampNumber(p.coin, 0, 100000000, 0)),
    atk: Math.round(clampNumber(p.atk, 1, 100000, 10)),
    def: Math.round(clampNumber(p.def, 0, 100000, 0)),
    job: isValidJobId(p.job) ? p.job : 'beginner',
    ap: Math.round(clampNumber(p.ap, 0, 5000, 0)),
    sp: Math.round(clampNumber(p.sp, 0, 1000, 0)),
    stats: {
      str: Math.round(clampNumber(p.stats?.str, 0, 2000, 0)),
      dex: Math.round(clampNumber(p.stats?.dex, 0, 2000, 0)),
      vit: Math.round(clampNumber(p.stats?.vit, 0, 2000, 0)),
      luk: Math.round(clampNumber(p.stats?.luk, 0, 2000, 0)),
    },
    skillLevels: {
      slash: Math.round(clampNumber(p.skillLevels?.slash, 1, 10, 1)),
      blessing: Math.round(clampNumber(p.skillLevels?.blessing, 1, 10, 1)),
      ultimate: Math.round(clampNumber(p.skillLevels?.ultimate, 1, 10, 1)),
      mastery: Math.round(clampNumber(p.skillLevels?.mastery, 0, 10, 0)),
    },
    potions: Math.round(clampNumber(p.potions, 0, 9999, 0)),
    kills: Math.round(clampNumber(p.kills, 0, 10000000, 0)),
    bossKills: Math.round(clampNumber(p.bossKills, 0, 1000000, 0)),
    etcCollected: Math.round(clampNumber(p.etcCollected, 0, 10000000, 0)),
    craftsDone: Math.round(clampNumber(p.craftsDone, 0, 1000000, 0)),
    bestArenaWave: Math.round(clampNumber(p.bestArenaWave, 0, 10, 0)),
    questIndex: Math.round(clampNumber(p.questIndex, 0, 50, 0)),
    questProgress: Math.round(clampNumber(p.questProgress, 0, 1000, 0)),
    inventory: cleanInventory,
    equipped: {
      weapon: typeof p.equipped?.weapon === 'string' && p.equipped.weapon ? p.equipped.weapon.slice(0, 40) : null,
      armor: typeof p.equipped?.armor === 'string' && p.equipped.armor ? p.equipped.armor.slice(0, 40) : null,
      badge: typeof p.equipped?.badge === 'string' && p.equipped.badge ? p.equipped.badge.slice(0, 40) : null,
      ring: typeof p.equipped?.ring === 'string' && p.equipped.ring ? p.equipped.ring.slice(0, 40) : null,
    },
    starLevels: cleanStars,
    equippedPet: typeof p.equippedPet === 'string' && p.equippedPet ? p.equippedPet.slice(0, 40) : null,
    pets: cleanPets,
    activeTitle: typeof p.activeTitle === 'string' && p.activeTitle ? p.activeTitle.slice(0, 40) : null,
    unlockedTitles: cleanTitles,
    claimedAchievements: cleanAchievements,
    dailyUnlockedDay: Math.round(clampNumber(p.dailyUnlockedDay, 1, 7, 1)),
    dailyClaimedDays: (p.dailyClaimedDays || [])
      .filter((d) => typeof d === 'number' && Number.isInteger(d) && d >= 1 && d <= 7)
      .slice(0, MAX_DAILY_CLAIMED),
    eventClaimedIds: (p.eventClaimedIds || [])
      .filter((id) => typeof id === 'string' && id.length > 0)
      .map((id) => id.slice(0, 40))
      .slice(0, MAX_EVENT_CLAIMED),
    unseenBagCount: Math.round(clampNumber(p.unseenBagCount, 0, 9999, 0)),
  };
}

