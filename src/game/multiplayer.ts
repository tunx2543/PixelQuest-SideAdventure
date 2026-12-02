import type { EquipSlot, InventoryEntry, MapId, PlayerState, RemotePlayer, RemotePlayerWire } from './types';

export const VALID_MAP_IDS: readonly MapId[] = ['town', 'greenfield', 'ember', 'frostpeak', 'citadel'];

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
export const MAX_CHAT_LEN = 120;

export function isValidMapId(value: unknown): value is MapId {
  return typeof value === 'string' && (VALID_MAP_IDS as readonly string[]).includes(value);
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
  mapId: MapId;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  lv: number;
  xp: number;
  coin: number;
  atk: number;
  def: number;
  potions: number;
  kills: number;
  bossKills: number;
  etcCollected: number;
  questIndex: number;
  questProgress: number;
  inventory: InventoryEntry[];
  equipped: Record<EquipSlot, string | null>;
  starLevels: Record<string, number>;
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
  const cleanInventory: InventoryEntry[] = p.inventory
    .filter((entry) => entry && typeof entry.itemId === 'string' && entry.itemId.length > 0 && entry.qty >= 1)
    .slice(0, MAX_INVENTORY_ENTRIES)
    .map((entry) => ({
      itemId: entry.itemId.slice(0, 40),
      qty: Math.max(1, Math.round(entry.qty)),
    }));

  const cleanStars: Record<string, number> = {};
  const starEntries = Object.entries(p.starLevels || {}).slice(0, MAX_STAR_ENTRIES);
  for (const [k, v] of starEntries) {
    if (typeof k === 'string' && k.length > 0 && typeof v === 'number' && Number.isFinite(v) && v >= 0) {
      cleanStars[k.slice(0, 40)] = Math.min(10, Math.round(v));
    }
  }

  return {
    uid: uid.slice(0, MAX_UID_LEN),
    displayName: sanitizeDisplayName(displayName),
    mapId: isValidMapId(p.mapId) ? p.mapId : 'town',
    x: Math.round(clampNumber(p.x, 0, 5000, 520)),
    y: Math.round(clampNumber(p.y, -200, 1200, 404)),
    hp: Math.round(clampNumber(p.hp, 0, 100000, 100)),
    maxHp: Math.round(clampNumber(p.maxHp, 1, 100000, 100)),
    lv: Math.round(clampNumber(p.lv, 1, 999, 1)),
    xp: Math.round(clampNumber(p.xp, 0, 10000000, 0)),
    coin: Math.round(clampNumber(p.coin, 0, 100000000, 0)),
    atk: Math.round(clampNumber(p.atk, 1, 100000, 10)),
    def: Math.round(clampNumber(p.def, 0, 100000, 0)),
    potions: Math.round(clampNumber(p.potions, 0, 9999, 0)),
    kills: Math.round(clampNumber(p.kills, 0, 10000000, 0)),
    bossKills: Math.round(clampNumber(p.bossKills, 0, 1000000, 0)),
    etcCollected: Math.round(clampNumber(p.etcCollected, 0, 10000000, 0)),
    questIndex: Math.round(clampNumber(p.questIndex, 0, 50, 0)),
    questProgress: Math.round(clampNumber(p.questProgress, 0, 1000, 0)),
    inventory: cleanInventory,
    equipped: {
      weapon: p.equipped.weapon ? p.equipped.weapon.slice(0, 40) : null,
      armor: p.equipped.armor ? p.equipped.armor.slice(0, 40) : null,
      badge: p.equipped.badge ? p.equipped.badge.slice(0, 40) : null,
      ring: p.equipped.ring ? p.equipped.ring.slice(0, 40) : null,
    },
    starLevels: cleanStars,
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
