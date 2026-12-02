export type MapId = 'town' | 'greenfield' | 'ember' | 'frostpeak' | 'citadel' | 'arena';
export type WorldMapId = 'town' | 'greenfield' | 'ember' | 'frostpeak' | 'citadel';

export type EnemyKind = 'slime' | 'shroom' | 'bat' | 'wolf' | 'wraith';
export type EnemyBehavior = 'hopper' | 'flyer' | 'charger' | 'boss';
export type MonsterTier = 'normal' | 'elite' | 'rare' | 'miniboss' | 'worldboss';

export type ItemCategory = 'equip' | 'use' | 'etc';
export type EquipSlot = 'weapon' | 'armor' | 'badge' | 'ring';
export type ItemRarity = 'common' | 'rare' | 'epic' | 'legendary';

export type JobId = 'beginner' | 'warrior' | 'ranger' | 'mage';
export type StatKey = 'str' | 'dex' | 'vit' | 'luk';
export type SkillKey = 'slash' | 'blessing' | 'ultimate' | 'mastery';

export interface StatAllocation {
  str: number;
  dex: number;
  vit: number;
  luk: number;
}

export interface SkillLevels {
  slash: number;
  blessing: number;
  ultimate: number;
  mastery: number;
}

export interface PetInstance {
  id: string;
  lv: number;
  xp: number;
}

export interface PetDef {
  id: string;
  name: string;
  rarity: ItemRarity;
  desc: string;
  atkBonus: number;
  hpBonus: number;
  critBonus: number;
  mesoBonusPct: number;
  baseLootRadius: number;
  costCoin: number;
  colorPrimary: string;
  colorAccent: string;
}

export interface CraftRecipe {
  id: string;
  resultItemId: string;
  resultQty: number;
  coinCost: number;
  reqLv: number;
  materials: { itemId: string; qty: number }[];
  desc: string;
}

export interface ShopItemDef {
  itemId: string;
  price: number;
  qty: number;
  reqLv?: number;
}

export interface AchievementDef {
  id: string;
  title: string;
  desc: string;
  metric: 'kills' | 'bossKills' | 'lv' | 'maxStar' | 'crafts' | 'petsOwned' | 'bestArenaWave' | 'coin';
  required: number;
  rewardCoin: number;
  rewardXp: number;
  rewardTitleId?: string;
}

export interface TitleDef {
  id: string;
  name: string;
  color: string;
  atkBonus: number;
  defBonus: number;
  hpBonus: number;
  critBonus: number;
  desc: string;
}

export interface ItemDef {
  id: string;
  name: string;
  category: ItemCategory;
  rarity: ItemRarity;
  slot?: EquipSlot;
  atkBonus?: number;
  defBonus?: number;
  hpBonus?: number;
  mpBonus?: number;
  critBonus?: number;
  healHp?: number;
  healMp?: number;
  buffAtk?: number;
  buffDuration?: number;
  petXp?: number;
  warpMap?: MapId;
  sellPrice: number;
  desc: string;
  iconKey: string;
}

export interface InventoryEntry {
  itemId: string;
  qty: number;
}

export interface DailyRewardDef {
  day: number;
  title: string;
  coin?: number;
  itemId?: string;
  qty?: number;
  iconKey: string;
}

export interface EventMissionDef {
  id: string;
  title: string;
  desc: string;
  targetType: 'kills' | 'bossKills' | 'etcCollected';
  requiredCount: number;
  coinReward: number;
  xpReward: number;
  itemId?: string;
  itemQty?: number;
}

export interface Platform {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  style: 'grass' | 'wood' | 'stone' | 'snow' | 'obsidian' | 'citadel';
  tier: number;
}

export interface Ladder {
  x: number;
  topY: number;
  bottomY: number;
  w: number;
}

export interface Portal {
  id: string;
  x: number;
  y: number; // ground/platform Y where portal stands
  targetMap: MapId;
  targetPortalId: string;
  label: string;
  reqLv: number;
  variant: 'normal' | 'town' | 'hub';
}

export interface NpcDef {
  id: 'elder' | 'lily' | 'kai' | 'bronz';
  name: string;
  title: string;
  role: 'quest' | 'shop' | 'warp' | 'forge';
  x: number;
  y: number;
  face: 1 | -1;
  shirtColor: string;
  hairColor: string;
  hatColor: string;
}

export interface SpawnPoint {
  id: string;
  x: number;
  y: number; // surface Y (floor or platform top)
  patrolMinX: number;
  patrolMaxX: number;
  tier: number;
  kind: EnemyKind;
  behavior: EnemyBehavior;
  boss: boolean;
  bossName?: string;
  bossColor?: string;
  monsterTier?: MonsterTier;
  spriteKey?: string;
  displayName?: string;
  respawnSec: number;
  cooldown: number;
}

export interface MapTheme {
  skyTop: string;
  skyBottom: string;
  farHill: string;
  midHill: string;
  treeDark: string;
  treeLight: string;
  ground: string;
  groundTrim: string;
  ambientParticle: 'maple' | 'spore' | 'ember' | 'snow' | 'wisp';
  artIndex: number; // -1 for town custom art, 0..3 for mapArt
}

export interface GameMap {
  id: MapId;
  index: number;
  name: string;
  thaiName: string;
  title: string;
  range: string;
  desc: string;
  reqLv: number;
  isSafeZone: boolean;
  width: number;
  floorY: number;
  spawnX: number;
  spawnY: number;
  theme: MapTheme;
  platforms: Platform[];
  ladders: Ladder[];
  portals: Portal[];
  npcs: NpcDef[];
  spawns: SpawnPoint[];
}

export interface Enemy {
  id: string;
  spawnId: string;
  mapId: MapId;
  kind: EnemyKind;
  behavior: EnemyBehavior;
  boss: boolean;
  monsterTier?: MonsterTier;
  spriteKey?: string;
  name: string;
  color: string;
  x: number;
  y: number;
  w: number;
  h: number;
  vx: number;
  vy: number;
  baseSpeed: number;
  dir: 1 | -1;
  patrolMinX: number;
  patrolMaxX: number;
  surfaceY: number;
  baseY: number;
  hp: number;
  maxHp: number;
  atkDamage: number;
  xpReward: number;
  coinReward: number;
  alive: boolean;
  koTimer: number;
  hitFlash: number;
  hopTimer: number;
  telegraphTimer: number;
  chargeTimer: number;
  spawnAnim: number;
  phaseOffset: number;
  burnTimer?: number;
  burnDps?: number;
  slowTimer?: number;
  stunTimer?: number;
}

export interface Drop {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  type: 'coin' | 'gem' | 'potion' | 'item';
  value: number;
  itemId?: string;
  ttl: number;
}

export interface FloatingText {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  scale: number;
  life: number;
  maxLife: number;
}

export interface Particle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  life: number;
  maxLife: number;
  gravity: number;
}

export interface QuestDef {
  id: string;
  title: string;
  desc: string;
  targetType: 'any' | 'boss';
  targetBossName?: string;
  requiredCount: number;
  coinReward: number;
  xpReward: number;
  potionReward: number;
}

export interface PlayerState {
  mapId: MapId;
  x: number;
  y: number;
  w: number;
  h: number;
  vx: number;
  vy: number;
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
  face: 1 | -1;
  onGround: boolean;
  onLadder: boolean;
  tier: number;
  invuln: number;
  potions: number;
  kills: number;
  bossKills: number;
  etcCollected: number;
  craftsDone: number;
  bestArenaWave: number;
  questIndex: number;
  questProgress: number;
  dropThroughTimer: number;
  coyoteTimer: number;
  jumpBufferTimer: number;
  scaleX: number;
  scaleY: number;
  walkDist: number;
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
  feverTimer: number;
  feverCooldown: number;
  syrupTimer: number;
  blessingTimer: number;
  skill1Cooldown: number;
  skill2Cooldown: number;
  skill3Cooldown: number;
  dashCooldown: number;
  dashTimer: number;
  comboCount: number;
  comboTimer: number;
  unseenBagCount: number;
}

export type GamePhase = 'title' | 'playing' | 'paused' | 'gameover';

export interface AuthUserSummary {
  uid: string;
  displayName: string;
  email: string;
  photoURL: string;
  emailVerified: boolean;
  isGm: boolean;
}

export interface RemotePlayer {
  id: string;
  uid: string | null;
  name: string;
  isGmail: boolean;
  isGm: boolean;
  mapId: MapId;
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  vx: number;
  vy: number;
  face: 1 | -1;
  lv: number;
  cls: string;
  job?: JobId;
  activeTitle?: string | null;
  equippedPet?: string | null;
  onGround: boolean;
  onLadder: boolean;
  walkDist: number;
  attackTimer: number;
  skill1Timer: number;
  blessingActive: boolean;
  feverActive: boolean;
  chatText: string;
  chatTimer: number;
  lastUpdated: number;
}

export interface RemotePlayerWire {
  id: string;
  uid: string | null;
  name: string;
  isGmail: boolean;
  isGm: boolean;
  mapId: MapId;
  x: number;
  y: number;
  vx: number;
  vy: number;
  face: 1 | -1;
  lv: number;
  cls: string;
  job?: JobId;
  activeTitle?: string | null;
  equippedPet?: string | null;
  onGround: boolean;
  onLadder: boolean;
  walkDist: number;
  attacking: boolean;
  skill1: boolean;
  blessingActive: boolean;
  feverActive: boolean;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  name: string;
  isGmail: boolean;
  isGm: boolean;
  mapId: MapId;
  text: string;
  timestamp: number;
  channel?: 'map' | 'party';
}

export interface GmAnnouncement {
  id: string;
  senderId: string;
  name: string;
  text: string;
  timestamp: number;
}

export interface GmRosterEntry {
  id: string;
  name: string;
  isGmail: boolean;
  isGm: boolean;
  mapId: MapId;
  lv: number;
  cls: string;
}

export interface PartyMemberSummary {
  id: string;
  name: string;
  lv: number;
  cls: string;
  mapId: MapId;
  isGm: boolean;
}

export interface PartyInfo {
  code: string;
  leaderId: string;
  members: PartyMemberSummary[];
}

export interface LeaderboardEntry {
  uid: string;
  displayName: string;
  job: JobId;
  lv: number;
  powerScore: number;
  bossKills: number;
  bestArenaWave: number;
  activeTitle: string | null;
  isGm?: boolean;
  online?: boolean;
}
