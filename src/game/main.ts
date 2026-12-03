import { getJobVfxPalette } from './animation';
import { sound } from './audio';
import { getItemSvg } from './icons';
import { CANVAS_H, CANVAS_W, MAPS, MAP_ORDER, MONSTER_BESTIARY, QUESTS } from './maps';
import {
  advanceEnemyAI,
  applyXpAndLevelUp,
  canUsePortal,
  claimQuestReward,
  findNearestNpc,
  findNearestPortal,
  findOverlapLadder,
  getActiveQuest,
  getAdventurerClass,
  needXp,
  recordKillForQuest,
  resolvePlatformCollision,
  updateMapRespawns,
} from './physics';
import { getViewportYOffset, renderFrame } from './renderer';
import {
  ACHIEVEMENT_DEFS,
  CRAFT_RECIPES,
  SHOP_CATALOG,
  SKILL_DEFS,
  adoptPet,
  allocateApStat,
  buyShopItem,
  canCraftRecipe,
  chooseJob,
  claimAchievement,
  computePowerScore,
  craftRecipe,
  createDefaultSkillLevels,
  createDefaultStats,
  equipPet,
  equipTitle,
  feedPet,
  getAchievementProgress,
  getArenaWaveConfig,
  getClaimableAchievementCount,
  getPetLootRadius,
  getSkillInfo,
  petNeedXp,
  resetApStats,
  upgradeSkill,
} from './progression';
import {
  DAILY_REWARDS,
  EVENT_MISSIONS,
  ITEMS,
  JOB_DEFS,
  MAX_STAR_FORCE,
  PET_DEFS,
  TITLE_DEFS,
  addItemToInventory,
  claimDailyReward,
  claimEventMission,
  computeEffectiveStats,
  equipItem,
  getClaimableEventCount,
  getEnemyDropLoot,
  getEventMissionProgress,
  getInitialInventory,
  getItemQty,
  getStarForceCost,
  removeItemFromInventory,
  sellAllEtc,
  sellInventoryItem,
  starForceSlot,
  syncPotionCount,
  unequipSlot,
  useStarScroll,
} from './systems';
import {
  fetchTopLeaderboard,
  getAuthIdToken,
  loadCloudPlayerSave,
  saveCloudPlayerSave,
  signInWithGoogle,
  signOutGoogle,
  subscribeAuth,
  upsertLeaderboardEntry,
} from './firebase';
import {
  filterPlayersInMap,
  isGmDevEmail,
  sanitizeDisplayName,
  stepRemotePlayers,
} from './multiplayer';
import { MultiplayerClient, type PlayerNetMeta } from './net';
import type {
  AuthUserSummary,
  ChatMessage,
  Drop,
  Enemy,
  EquipSlot,
  FloatingText,
  GamePhase,
  GmRosterEntry,
  ItemCategory,
  JobId,
  LeaderboardEntry,
  MapId,
  NpcDef,
  Particle,
  PlayerState,
  Portal,
  RemotePlayerWire,
  SkillKey,
  SpawnPoint,
  StatKey,
} from './types';

declare global {
  interface Window {
    __PQ_ASSETS__?: {
      heroSrc: string;
      mapArtSrcs: string[];
    };
  }
}

type MapleWindowId = 'event' | 'bag' | 'equip' | 'quest' | 'world' | 'bestiary' | 'online' | 'gm';

const SAVE_KEY = 'pq-realm-save-v2';
const GUEST_NAME_KEY = 'pq-guest-name';

function getOrCreateGuestName(): string {
  try {
    const existing = sessionStorage.getItem(GUEST_NAME_KEY);
    if (existing) return sanitizeDisplayName(existing);
    const num = Math.floor(100 + Math.random() * 900);
    const created = `นักผจญภัย#${num}`;
    sessionStorage.setItem(GUEST_NAME_KEY, created);
    return created;
  } catch {
    return 'นักผจญภัย';
  }
}

const guestName = getOrCreateGuestName();
let currentAuthUser: AuthUserSummary | null = null;
let authBusy = false;
let cloudSaveDebounce: number | undefined;
let localChatText = '';
let localChatTimer = 0;
let gmBannerTimer: number | undefined;
let gmRoster: GmRosterEntry[] = [];
const chatHistory: ChatMessage[] = [];

function isCurrentUserGm(): boolean {
  return Boolean(currentAuthUser && isGmDevEmail(currentAuthUser.email, currentAuthUser.emailVerified));
}

function loadSavedPlayer(): Partial<PlayerState> {
  try {
    const raw = localStorage.getItem(SAVE_KEY) || localStorage.getItem('pq-realm-save');
    if (!raw) return {};
    return JSON.parse(raw) as Partial<PlayerState>;
  } catch {
    return {};
  }
}

const saved = loadSavedPlayer();
const startMapId: MapId =
  saved.mapId && MAPS[saved.mapId] && saved.mapId !== 'arena' ? saved.mapId : 'town';

const initialInventory = Array.isArray(saved.inventory) && saved.inventory.length > 0
  ? saved.inventory.filter((it) => it && ITEMS[it.itemId] && it.qty > 0)
  : getInitialInventory();

if (typeof saved.potions === 'number' && !Array.isArray(saved.inventory)) {
  const red = initialInventory.find((i) => i.itemId === 'red_potion');
  if (red) red.qty = Math.max(0, saved.potions);
  else if (saved.potions > 0) initialInventory.push({ itemId: 'red_potion', qty: saved.potions });
}

const savedStats = saved.stats && typeof saved.stats === 'object' ? saved.stats : createDefaultStats();
const savedSkills = saved.skillLevels && typeof saved.skillLevels === 'object' ? saved.skillLevels : createDefaultSkillLevels();

const player: PlayerState = {
  mapId: startMapId,
  x: typeof saved.x === 'number' && startMapId === saved.mapId ? saved.x : MAPS[startMapId].spawnX,
  y: typeof saved.y === 'number' && startMapId === saved.mapId ? saved.y : MAPS[startMapId].spawnY,
  w: 34,
  h: 54,
  vx: 0,
  vy: 0,
  hp: typeof saved.hp === 'number' ? Math.max(1, saved.hp) : 100,
  maxHp: typeof saved.maxHp === 'number' ? saved.maxHp : 100,
  mp: typeof saved.mp === 'number' ? Math.max(0, saved.mp) : 60,
  maxMp: typeof saved.maxMp === 'number' ? Math.max(1, saved.maxMp) : 60,
  lv: typeof saved.lv === 'number' ? saved.lv : 1,
  xp: typeof saved.xp === 'number' ? saved.xp : 0,
  coin: typeof saved.coin === 'number' ? saved.coin : 0,
  atk: typeof saved.atk === 'number' ? saved.atk : 10,
  def: typeof saved.def === 'number' ? saved.def : 0,
  job: saved.job && JOB_DEFS[saved.job] ? saved.job : 'beginner',
  ap: typeof saved.ap === 'number' ? Math.max(0, saved.ap) : 0,
  sp: typeof saved.sp === 'number' ? Math.max(0, saved.sp) : 0,
  stats: {
    str: Math.max(0, Number(savedStats.str) || 0),
    dex: Math.max(0, Number(savedStats.dex) || 0),
    vit: Math.max(0, Number(savedStats.vit) || 0),
    luk: Math.max(0, Number(savedStats.luk) || 0),
  },
  skillLevels: {
    slash: Math.max(1, Number(savedSkills.slash) || 1),
    blessing: Math.max(1, Number(savedSkills.blessing) || 1),
    ultimate: Math.max(1, Number(savedSkills.ultimate) || 1),
    mastery: Math.max(0, Number(savedSkills.mastery) || 0),
  },
  face: 1,
  onGround: true,
  onLadder: false,
  tier: 0,
  invuln: 0,
  potions: 2,
  kills: typeof saved.kills === 'number' ? saved.kills : 0,
  bossKills: typeof saved.bossKills === 'number' ? saved.bossKills : 0,
  etcCollected: typeof saved.etcCollected === 'number' ? saved.etcCollected : 0,
  craftsDone: typeof saved.craftsDone === 'number' ? Math.max(0, saved.craftsDone) : 0,
  bestArenaWave: typeof saved.bestArenaWave === 'number' ? Math.max(0, saved.bestArenaWave) : 0,
  questIndex: typeof saved.questIndex === 'number' ? saved.questIndex : 0,
  questProgress: typeof saved.questProgress === 'number' ? saved.questProgress : 0,
  dropThroughTimer: 0,
  coyoteTimer: 0,
  jumpBufferTimer: 0,
  scaleX: 1,
  scaleY: 1,
  walkDist: 0,
  inventory: initialInventory,
  equipped: {
    weapon: saved.equipped?.weapon && ITEMS[saved.equipped.weapon] ? saved.equipped.weapon : 'wooden_sword',
    armor: saved.equipped?.armor && ITEMS[saved.equipped.armor] ? saved.equipped.armor : 'traveler_tunic',
    badge: saved.equipped?.badge && ITEMS[saved.equipped.badge] ? saved.equipped.badge : null,
    ring: saved.equipped?.ring && ITEMS[saved.equipped.ring] ? saved.equipped.ring : null,
  },
  starLevels: saved.starLevels && typeof saved.starLevels === 'object' ? { ...saved.starLevels } : {},
  equippedPet: saved.equippedPet && PET_DEFS[saved.equippedPet] ? saved.equippedPet : null,
  pets: Array.isArray(saved.pets)
    ? saved.pets.filter((pt) => pt && PET_DEFS[pt.id]).map((pt) => ({ id: pt.id, lv: Math.max(1, Math.min(10, pt.lv || 1)), xp: Math.max(0, pt.xp || 0) }))
    : [],
  activeTitle: saved.activeTitle && TITLE_DEFS[saved.activeTitle] ? saved.activeTitle : null,
  unlockedTitles: Array.isArray(saved.unlockedTitles)
    ? saved.unlockedTitles.filter((id) => typeof id === 'string' && TITLE_DEFS[id])
    : [],
  claimedAchievements: Array.isArray(saved.claimedAchievements)
    ? saved.claimedAchievements.filter((id) => typeof id === 'string')
    : [],
  dailyUnlockedDay: typeof saved.dailyUnlockedDay === 'number' ? Math.max(1, saved.dailyUnlockedDay) : 1,
  dailyClaimedDays: Array.isArray(saved.dailyClaimedDays) ? saved.dailyClaimedDays : [],
  eventClaimedIds: Array.isArray(saved.eventClaimedIds) ? saved.eventClaimedIds : [],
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
  unseenBagCount: typeof saved.unseenBagCount === 'number' ? saved.unseenBagCount : 0,
};

syncPotionCount(player);
{
  const initStats = computeEffectiveStats(player);
  if (typeof saved.hp !== 'number') player.hp = initStats.maxHp;
  if (typeof saved.mp !== 'number') player.mp = initStats.maxMp;
  player.hp = Math.min(initStats.maxHp, player.hp);
  player.mp = Math.min(initStats.maxMp, player.mp);
}

function getCurrentPlayerName(): string {
  return currentAuthUser ? currentAuthUser.displayName : guestName;
}

let cloudSaveLoadedUid: string | null = null;

function flushCloudSave(): void {
  if (!currentAuthUser || !currentAuthUser.emailVerified) return;
  if (cloudSaveLoadedUid !== currentAuthUser.uid) return;
  const uid = currentAuthUser.uid;
  const displayName = currentAuthUser.displayName;
  void saveCloudPlayerSave(uid, displayName, player).catch((err) => {
    console.warn('Cloud save failed:', err);
  });
  void upsertLeaderboardEntry(uid, displayName, player, isCurrentUserGm()).catch((err) => {
    console.warn('Leaderboard sync failed:', err);
  });
}

function savePlayer(): void {
  try {
    localStorage.setItem(
      SAVE_KEY,
      JSON.stringify({
        mapId: player.mapId === 'arena' ? 'town' : player.mapId,
        x: Math.round(player.x),
        y: Math.round(player.y),
        hp: Math.round(player.hp),
        maxHp: player.maxHp,
        mp: Math.round(player.mp),
        maxMp: player.maxMp,
        lv: player.lv,
        xp: player.xp,
        coin: player.coin,
        atk: player.atk,
        def: player.def,
        job: player.job,
        ap: player.ap,
        sp: player.sp,
        stats: player.stats,
        skillLevels: player.skillLevels,
        potions: player.potions,
        kills: player.kills,
        bossKills: player.bossKills,
        etcCollected: player.etcCollected,
        craftsDone: player.craftsDone,
        bestArenaWave: player.bestArenaWave,
        questIndex: player.questIndex,
        questProgress: player.questProgress,
        inventory: player.inventory,
        equipped: player.equipped,
        starLevels: player.starLevels,
        equippedPet: player.equippedPet,
        pets: player.pets,
        activeTitle: player.activeTitle,
        unlockedTitles: player.unlockedTitles,
        claimedAchievements: player.claimedAchievements,
        dailyUnlockedDay: player.dailyUnlockedDay,
        dailyClaimedDays: player.dailyClaimedDays,
        eventClaimedIds: player.eventClaimedIds,
        unseenBagCount: player.unseenBagCount,
      })
    );
  } catch {
    // ignore storage errors
  }
  if (currentAuthUser && currentAuthUser.emailVerified && cloudSaveLoadedUid === currentAuthUser.uid) {
    if (cloudSaveDebounce !== undefined) window.clearTimeout(cloudSaveDebounce);
    cloudSaveDebounce = window.setTimeout(() => {
      cloudSaveDebounce = undefined;
      flushCloudSave();
    }, 1800);
  }
}

// Pre-baked offscreen asset canvases
let heroSurface: HTMLCanvasElement | null = null;
const mapArtSurfaces: (HTMLCanvasElement | null)[] = [];
const monsterSurfaces: Record<string, HTMLImageElement | null> = {};
const spriteSurfaces: Record<string, HTMLImageElement | null> = {};

const MONSTER_ASSET_PATHS: Record<string, string> = {
  normal_crystal_slime: '/assets/monsters/normal_crystal_slime.png',
  normal_barkhelm_shroom: '/assets/monsters/normal_barkhelm_shroom.png',
  normal_nightwing_gargoyle: '/assets/monsters/normal_nightwing_gargoyle.png',
  proto_elite_thornfang_raider: '/assets/monsters/proto_elite_thornfang_raider.png',
  rare_frostfang_direwolf: '/assets/monsters/rare_frostfang_direwolf.png',
  miniboss_magma_golem: '/assets/monsters/miniboss_magma_golem.png',
  worldboss_abyss_sovereign: '/assets/monsters/worldboss_abyss_sovereign.png',
};

const SPRITE_ASSET_PATHS: Record<string, string> = {
  hero_beginner: '/assets/sprites/hero_beginner.png',
  hero_warrior: '/assets/sprites/hero_warrior.png',
  hero_ranger: '/assets/sprites/hero_ranger.png',
  hero_mage: '/assets/sprites/hero_mage.png',
  npc_elder: '/assets/sprites/npc_elder.png',
  npc_lily: '/assets/sprites/npc_lily.png',
  npc_kai: '/assets/sprites/npc_kai.png',
  npc_bronz: '/assets/sprites/npc_bronz.png',
  pet_slime: '/assets/sprites/pet_slime.png',
  pet_shroom: '/assets/sprites/pet_shroom.png',
  pet_wolf: '/assets/sprites/pet_wolf.png',
  pet_dragon: '/assets/sprites/pet_dragon.png',
  vfx_slash_azure: '/assets/vfx/slash_azure.png',
  vfx_skill1_maple: '/assets/vfx/skill1_maple.png',
  vfx_arrow_wind: '/assets/vfx/arrow_wind.png',
  vfx_orb_arcane: '/assets/vfx/orb_arcane.png',
  vfx_warrior_cleave: '/assets/vfx/warrior_cleave.png',
  vfx_warrior_magma: '/assets/vfx/warrior_magma.png',
  vfx_warrior_ring: '/assets/vfx/warrior_ring.png',
  vfx_warrior_dragon: '/assets/vfx/warrior_dragon.png',
  vfx_mage_meteor: '/assets/vfx/mage_meteor.png',
  vfx_mage_explosion: '/assets/vfx/mage_explosion.png',
  vfx_mage_circle: '/assets/vfx/mage_circle.png',
  vfx_mage_crystals: '/assets/vfx/mage_crystals.png',
  vfx_ranger_volley: '/assets/vfx/ranger_volley.png',
  vfx_ranger_gale_arrow: '/assets/vfx/ranger_gale_arrow.png',
  vfx_ranger_impact: '/assets/vfx/ranger_impact.png',
  vfx_ranger_flash: '/assets/vfx/ranger_flash.png',
  vfx_maple_blessing: '/assets/vfx/maple_blessing.png',
  vfx_crit_flash: '/assets/vfx/crit_flash.png',
  vfx_dash_streak: '/assets/vfx/dash_streak.png',
  vfx_buff_halo: '/assets/vfx/buff_halo.png',
};

Object.entries(MONSTER_ASSET_PATHS).forEach(([key, src]) => {
  const img = new Image();
  img.src = src;
  monsterSurfaces[key] = img;
});

Object.entries(SPRITE_ASSET_PATHS).forEach(([key, src]) => {
  const img = new Image();
  img.src = src;
  spriteSurfaces[key] = img;
});

if (window.__PQ_ASSETS__) {
  const heroImg = new Image();
  heroImg.onload = () => {
    const off = document.createElement('canvas');
    off.width = 96 * 4;
    off.height = 128 * 2;
    const octx = off.getContext('2d');
    if (octx) {
      octx.imageSmoothingEnabled = false;
      octx.drawImage(heroImg, 0, 0, off.width, off.height);
      heroSurface = off;
    }
  };
  heroImg.src = window.__PQ_ASSETS__.heroSrc;

  window.__PQ_ASSETS__.mapArtSrcs.forEach((src, idx) => {
    mapArtSurfaces[idx] = null;
    const img = new Image();
    img.onload = () => {
      const off = document.createElement('canvas');
      off.width = CANVAS_W;
      off.height = CANVAS_H;
      const octx = off.getContext('2d');
      if (octx) {
        octx.globalAlpha = 0.34;
        octx.drawImage(img, 0, 0, CANVAS_W, CANVAS_H);
        mapArtSurfaces[idx] = off;
      }
    };
    img.src = src;
  });
}

// World state per map
const mapSpawns: Record<MapId, SpawnPoint[]> = {
  town: MAPS.town.spawns.map((s) => ({ ...s })),
  greenfield: MAPS.greenfield.spawns.map((s) => ({ ...s })),
  ember: MAPS.ember.spawns.map((s) => ({ ...s })),
  frostpeak: MAPS.frostpeak.spawns.map((s) => ({ ...s })),
  citadel: MAPS.citadel.spawns.map((s) => ({ ...s })),
  arena: [],
};

let enemies: Enemy[] = [];
let drops: Drop[] = [];
let dropIdSeq = 1;
const floatingTexts: FloatingText[] = [];

const PARTICLE_POOL_SIZE = 120;
const particles: Particle[] = Array.from({ length: PARTICLE_POOL_SIZE }, () => ({
  active: false,
  x: 0,
  y: 0,
  vx: 0,
  vy: 0,
  size: 4,
  color: '#fff',
  life: 0,
  maxLife: 1,
  gravity: 250,
}));
let particleCursor = 0;

function spawnParticles(
  x: number,
  y: number,
  count: number,
  color: string,
  speed = 130,
  gravity = 320,
  maxSize = 7
): void {
  for (let i = 0; i < count; i++) {
    const pt = particles[particleCursor];
    particleCursor = (particleCursor + 1) % PARTICLE_POOL_SIZE;
    const ang = -Math.PI * Math.random();
    const spd = speed * (0.4 + Math.random() * 0.8);
    pt.active = true;
    pt.x = x + (Math.random() - 0.5) * 12;
    pt.y = y + (Math.random() - 0.5) * 12;
    pt.vx = Math.cos(ang) * spd + (Math.random() - 0.5) * 60;
    pt.vy = Math.sin(ang) * spd - 40;
    const minSize = Math.min(3, maxSize);
    pt.size = minSize + Math.random() * Math.max(0.5, maxSize - minSize);
    pt.color = color;
    pt.maxLife = 0.35 + Math.random() * 0.35;
    pt.life = pt.maxLife;
    pt.gravity = gravity;
  }
}

let lastFootstepBucket = -1;

function addFloatingText(x: number, y: number, text: string, color: string, scale = 1): void {
  floatingTexts.push({
    x,
    y,
    vy: -48,
    text,
    color,
    scale,
    life: 0.9,
    maxLife: 0.9,
  });
}

const ambientParticles = Array.from({ length: 34 }, (_, i) => ({
  x: (i * 41) % 1380,
  y: (i * 29) % 720,
  vx: -18 - (i % 4) * 8,
  vy: 16 + (i % 5) * 6,
  size: 5 + (i % 4) * 2,
  phase: (i * 0.37) % 1,
}));

// Dynamic Viewport & Simulation State
let viewW = CANVAS_W;
let viewH = CANVAS_H;
let phase: GamePhase = 'title';
let activeNpc: NpcDef | null = null;
let activeWin: MapleWindowId | null = null;
let eventTab: 'daily' | 'missions' | 'achievements' = 'daily';
let bagTab: ItemCategory | 'forge' = 'equip';
let equipTab: 'gear' | 'ap' | 'class' | 'pet' = 'gear';
let onlineTab: 'chat' | 'party' | 'leaderboard' = 'chat';
let chatChannel: 'map' | 'party' = 'map';
let selectedBagItemId: string | null = null;
let selectedEquipSlot: EquipSlot = 'weapon';

let cam = Math.max(0, player.x - CANVAS_W * 0.4);
let simTime = 0;
let hitstopTimer = 0;
let trauma = 0;
let attackTimer = 0;
let attackCooldown = 0;
let skill1Timer = 0;
let skill2Timer = 0;
let skill3Timer = 0;
let petPos: { x: number; y: number } | null = null;
let arenaWave = 1;
let arenaCleared = false;
let arenaIntermissionTimer = 0;
let burnTextAcc = 0;
let nearPortal: Portal | null = null;
let nearNpc: NpcDef | null = null;
let toastTimer: number | undefined;
let lastHudKey = '';
let pendingPartyInvite: { code: string; fromName: string } | null = null;
let leaderboardEntries: LeaderboardEntry[] = [];
let leaderboardLoading = false;

const held = {
  left: false,
  right: false,
  up: false,
  down: false,
  jump: false,
  attack: false,
};
const justPressed = {
  jump: false,
  attack: false,
  interact: false,
  up: false,
};

function clearInputs(): void {
  held.left = false;
  held.right = false;
  held.up = false;
  held.down = false;
  held.jump = false;
  held.attack = false;
  justPressed.jump = false;
  justPressed.attack = false;
  justPressed.interact = false;
  justPressed.up = false;
}

// DOM References
const canvas = document.getElementById('game') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;
ctx.imageSmoothingEnabled = false;

function syncCanvasViewport(): void {
  const cw = Math.max(320, window.innerWidth);
  const ch = Math.max(240, window.innerHeight);
  const aspect = cw / ch;
  if (aspect >= 1) {
    viewH = CANVAS_H;
    viewW = Math.max(540, Math.min(1380, Math.round(CANVAS_H * aspect)));
  } else {
    viewW = 480;
    viewH = Math.max(CANVAS_H, Math.min(1080, Math.round(480 / Math.max(0.35, aspect))));
  }
  if (canvas.width !== viewW || canvas.height !== viewH) {
    canvas.width = viewW;
    canvas.height = viewH;
    ctx.imageSmoothingEnabled = false;
  }
  const maxCam = Math.max(0, MAPS[player.mapId].width - viewW);
  cam = Math.max(0, Math.min(maxCam, cam));
}

syncCanvasViewport();
window.addEventListener('resize', syncCanvasViewport);
if (typeof ResizeObserver !== 'undefined') {
  const wrap = document.querySelector('.canvas-wrap');
  if (wrap) {
    const ro = new ResizeObserver(() => syncCanvasViewport());
    ro.observe(wrap);
  }
}

const titleOverlay = document.getElementById('titleOverlay') as HTMLElement;
const pauseModal = document.getElementById('pauseModal') as HTMLElement;
const gameoverModal = document.getElementById('gameoverModal') as HTMLElement;
const npcModal = document.getElementById('npcModal') as HTMLElement;
const levelupModal = document.getElementById('levelup') as HTMLElement;
const eventModal = document.getElementById('eventModal') as HTMLElement;
const bagModal = document.getElementById('bagModal') as HTMLElement;
const equipModal = document.getElementById('equipModal') as HTMLElement;
const questModal = document.getElementById('questModal') as HTMLElement;
const worldModal = document.getElementById('worldModal') as HTMLElement;
const bestiaryModal = document.getElementById('bestiaryModal') as HTMLElement;
const onlineModal = document.getElementById('onlineModal') as HTMLElement;
const gmModal = document.getElementById('gmModal') as HTMLElement;

const interactBtn = document.getElementById('interactBtn') as HTMLButtonElement;
const interactLabel = document.getElementById('interactLabel') as HTMLElement;
const townBtn = document.getElementById('townBtn') as HTMLButtonElement;
const muteBtn = document.getElementById('muteBtn') as HTMLButtonElement;
const pauseBtn = document.getElementById('pauseBtn') as HTMLButtonElement;

function buildLocalWireState(): RemotePlayerWire {
  return {
    id: net.getSelfId() || 'local',
    uid: currentAuthUser?.uid || null,
    name: getCurrentPlayerName(),
    isGmail: Boolean(currentAuthUser),
    isGm: isCurrentUserGm(),
    mapId: player.mapId,
    x: player.x,
    y: player.y,
    vx: player.vx,
    vy: player.vy,
    face: player.face,
    lv: player.lv,
    cls: getAdventurerClass(player.lv, player.job),
    job: player.job,
    activeTitle: player.activeTitle,
    equippedPet: player.equippedPet,
    onGround: player.onGround,
    onLadder: player.onLadder,
    walkDist: player.walkDist,
    attacking: attackTimer > 0,
    skill1: skill1Timer > 0,
    blessingActive: player.blessingTimer > 0,
    feverActive: player.feverTimer > 0,
  };
}

function getNetMeta(): PlayerNetMeta {
  return {
    powerScore: computePowerScore(player),
    bossKills: player.bossKills,
    bestArenaWave: player.bestArenaWave,
  };
}

function showGmBanner(senderName: string, text: string): void {
  const el = document.getElementById('gmBanner');
  if (!el) return;
  el.textContent = `[GM ประกาศ · ${senderName}] ${text}`;
  el.style.display = 'block';
  if (gmBannerTimer !== undefined) window.clearTimeout(gmBannerTimer);
  gmBannerTimer = window.setTimeout(() => {
    el.style.display = 'none';
  }, 6000);
}

function renderPartyInviteBanner(): void {
  const banner = document.getElementById('partyInviteBanner');
  const txt = document.getElementById('partyInviteText');
  if (!banner || !txt) return;
  if (!pendingPartyInvite) {
    banner.style.display = 'none';
    return;
  }
  txt.textContent = `${pendingPartyInvite.fromName} ชวนเข้าปาร์ตี้ [${pendingPartyInvite.code}]`;
  banner.style.display = 'flex';
}

const net = new MultiplayerClient({
  onStatusChange: () => {
    syncOnlineBadges();
    if (activeWin === 'online') renderOnlineModal();
  },
  onMapCounts: () => {
    syncOnlineBadges();
    if (activeWin === 'online') renderOnlineModal();
  },
  onChat: (msg) => {
    chatHistory.push(msg);
    if (chatHistory.length > 40) chatHistory.shift();
    if (msg.senderId === net.getSelfId()) {
      localChatText = msg.text;
      localChatTimer = 4.8;
    }
    if (activeWin === 'online') renderOnlineModal();
  },
  onGmAnnounce: (announce) => {
    showGmBanner(announce.name, announce.text);
    chatHistory.push({
      id: announce.id,
      senderId: announce.senderId,
      name: `[GM ประกาศ] ${announce.name}`,
      isGmail: true,
      isGm: true,
      mapId: player.mapId,
      text: announce.text,
      timestamp: announce.timestamp,
    });
    if (chatHistory.length > 40) chatHistory.shift();
    if (activeWin === 'online') renderOnlineModal();
  },
  onGmRoster: (players) => {
    gmRoster = players;
    if (activeWin === 'gm' && isCurrentUserGm()) renderGmModal();
  },
  onGmStatus: () => {
    syncOnlineBadges();
    if (activeWin === 'gm' && isCurrentUserGm()) renderGmModal();
  },
  onPartyState: (party) => {
    if (!party && chatChannel === 'party') {
      chatChannel = 'map';
    }
    if (activeWin === 'online') renderOnlineModal();
    syncHud(true);
  },
  onPartyInvite: (invite) => {
    pendingPartyInvite = invite;
    renderPartyInviteBanner();
    sound.npc();
    toast(`${invite.fromName} ชวนคุณเข้าปาร์ตี้!`);
  },
});

function syncOnlineBadges(): void {
  const isGm = isCurrentUserGm();
  const inThisMap = (net.mapCounts[player.mapId] ?? 0) || (net.connected ? 1 : 0);
  const total = net.totalOnline || (net.connected ? 1 : 0);
  document.body.dataset.onlineConnected = String(net.connected);
  document.body.dataset.onlineCount = String(total);
  document.body.dataset.mapOnlineCount = String(inThisMap);
  document.body.dataset.authStatus = currentAuthUser ? 'gmail' : 'guest';
  document.body.dataset.isGm = String(isGm);

  const dockGmBtn = document.getElementById('dockGmBtn');
  if (dockGmBtn) {
    dockGmBtn.style.display = isGm ? 'flex' : 'none';
  }
  if (!isGm && activeWin === 'gm') {
    closeAllMapleWindows();
  }

  const countText = document.getElementById('onlineCountText');
  if (countText) {
    countText.textContent = net.connected ? `แมพนี้ ${inThisMap} · ออนไลน์ ${total}` : 'กำลังเชื่อมต่อ...';
  }
  const dot = document.getElementById('onlineDot');
  if (dot) dot.classList.toggle('offline', !net.connected);

  const titleLabel = document.getElementById('titleOnlineLabel');
  if (titleLabel) {
    titleLabel.textContent = net.connected
      ? `ออนไลน์ตอนนี้: ${total} คน (เซิร์ฟเวอร์พร้อม)`
      : 'กำลังเชื่อมต่อเซิร์ฟเวอร์ออนไลน์...';
  }
  const titleDot = document.getElementById('titleOnlineDot');
  if (titleDot) titleDot.classList.toggle('offline', !net.connected);
}

function toast(msg: string): void {
  const el = document.getElementById('toast')!;
  el.textContent = msg;
  el.style.opacity = '1';
  if (toastTimer !== undefined) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    el.style.opacity = '0';
  }, 1900);
}

function setPhase(next: GamePhase): void {
  phase = next;
  document.body.dataset.state = next;
  titleOverlay.style.display = next === 'title' ? 'flex' : 'none';
  pauseModal.style.display = next === 'paused' ? 'flex' : 'none';
  gameoverModal.style.display = next === 'gameover' ? 'flex' : 'none';
  if (next === 'playing') {
    clearInputs();
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    canvas.focus?.();
  }
}

function closeAllMapleWindows(): void {
  activeWin = null;
  eventModal.style.display = 'none';
  bagModal.style.display = 'none';
  equipModal.style.display = 'none';
  questModal.style.display = 'none';
  worldModal.style.display = 'none';
  bestiaryModal.style.display = 'none';
  onlineModal.style.display = 'none';
  gmModal.style.display = 'none';
}

function openMapleWindow(id: MapleWindowId): void {
  if (phase !== 'playing') return;
  if (id === 'gm' && !isCurrentUserGm()) {
    toast('สิทธิ์นี้สำหรับ GM/Dev (ffsmilepay53@gmail.com) เท่านั้น');
    return;
  }
  if (activeWin === id) {
    closeAllMapleWindows();
    return;
  }
  closeNpcModal();
  closeAllMapleWindows();
  clearInputs();
  activeWin = id;
  sound.npc();

  if (id === 'event') {
    renderEventModal();
    eventModal.style.display = 'flex';
  } else if (id === 'bag') {
    player.unseenBagCount = 0;
    renderBagModal();
    bagModal.style.display = 'flex';
    syncHud(true);
    savePlayer();
  } else if (id === 'equip') {
    renderEquipModal();
    equipModal.style.display = 'flex';
  } else if (id === 'quest') {
    renderQuestModal();
    questModal.style.display = 'flex';
  } else if (id === 'world') {
    renderWorldModal();
    worldModal.style.display = 'flex';
  } else if (id === 'bestiary') {
    renderBestiaryModal();
    bestiaryModal.style.display = 'flex';
  } else if (id === 'online') {
    if (onlineTab === 'leaderboard') void refreshLeaderboard();
    renderOnlineModal();
    onlineModal.style.display = 'flex';
  } else if (id === 'gm') {
    net.requestGmRoster();
    renderGmModal();
    gmModal.style.display = 'flex';
  }
}

function spawnArenaWave(waveNum: number): void {
  const cfg = getArenaWaveConfig(waveNum);
  const waveSpawns = cfg.spawns.map((s) => ({ ...s }));
  mapSpawns.arena = waveSpawns;
  enemies = [];
  updateMapRespawns('arena', enemies, waveSpawns, 0, true);
  toast(cfg.title);
  addFloatingText(player.x + player.w / 2, player.y - 26, `ARENA WAVE ${waveNum}/5!`, '#ffe270', 1.3);
}

function enterMap(targetMapId: MapId, targetPortalId?: string): void {
  const targetMap = MAPS[targetMapId];
  player.mapId = targetMapId;
  enemies = [];
  drops = [];
  floatingTexts.length = 0;

  if (targetPortalId) {
    const arrPortal = targetMap.portals.find((pt) => pt.id === targetPortalId);
    if (arrPortal) {
      player.x = Math.max(20, Math.min(targetMap.width - player.w - 20, arrPortal.x - player.w / 2));
      player.y = arrPortal.y - player.h;
    } else {
      player.x = targetMap.spawnX;
      player.y = targetMap.spawnY;
    }
  } else {
    player.x = targetMap.spawnX;
    player.y = targetMap.spawnY;
  }

  player.vx = 0;
  player.vy = 0;
  player.onGround = true;
  player.onLadder = false;
  player.tier = 0;
  if (player.equippedPet) {
    petPos = { x: player.x - player.face * 30, y: player.y + player.h - 18 };
  }
  cam = Math.max(0, Math.min(Math.max(0, targetMap.width - viewW), player.x - viewW * 0.4));

  if (targetMapId === 'arena') {
    arenaWave = 1;
    arenaCleared = false;
    arenaIntermissionTimer = 0;
    spawnArenaWave(1);
  } else {
    updateMapRespawns(targetMapId, enemies, mapSpawns[targetMapId], 0, true);
    toast(`เดินทางสู่ ${targetMap.name} (${targetMap.thaiName})`);
  }

  sound.portal();
  spawnParticles(player.x + player.w / 2, player.y + player.h / 2, 16, '#80f3ff', 150, 120);
  net.sendState(buildLocalWireState(), true, getNetMeta());
  syncOnlineBadges();
  syncHud(true);
  savePlayer();
}

function getAtkCost(): number {
  return 15 + player.atk;
}
function getDefCost(): number {
  return 15 + player.def * 3;
}
function getHpCost(): number {
  return 15 + Math.floor((player.maxHp - 100) / 5);
}

function upgradeStat(stat: 'atk' | 'def' | 'hp'): void {
  const cost = stat === 'atk' ? getAtkCost() : stat === 'def' ? getDefCost() : getHpCost();
  if (player.coin < cost) {
    toast('เหรียญ Meso ไม่พอ!');
    return;
  }
  player.coin -= cost;
  if (stat === 'atk') player.atk += 2;
  if (stat === 'def') player.def += 1;
  if (stat === 'hp') {
    player.maxHp += 20;
    const stats = computeEffectiveStats(player);
    player.hp = Math.min(stats.maxHp, player.hp + 20);
  }
  sound.pickup(false);
  toast(`ฝึกฝนเพิ่ม ${stat.toUpperCase()} สำเร็จ!`);
  syncHud(true);
  if (activeNpc) renderNpcModal(activeNpc);
  if (activeWin === 'equip') renderEquipModal();
  savePlayer();
}

function useItemById(itemId: string): void {
  const def = ITEMS[itemId];
  if (!def) return;
  if (def.category === 'equip') {
    const res = equipItem(player, itemId);
    sound.pickup(res.ok);
    toast(res.msg);
    syncHud(true);
    if (activeWin === 'bag') renderBagModal();
    if (activeWin === 'equip') renderEquipModal();
    savePlayer();
    return;
  }
  if (def.category === 'use') {
    const stats = computeEffectiveStats(player);
    if (def.healHp || def.healMp) {
      const needHp = (def.healHp ?? 0) > 0 && player.hp < stats.maxHp;
      const needMp = (def.healMp ?? 0) > 0 && player.mp < stats.maxMp;
      if (!needHp && !needMp) {
        toast('พลังชีวิตและมานาเต็มอยู่แล้ว');
        return;
      }
      if (!removeItemFromInventory(player, itemId, 1)) return;
      if (def.healHp) {
        player.hp = Math.min(stats.maxHp, player.hp + def.healHp);
        addFloatingText(player.x + player.w / 2, player.y - 8, `+${def.healHp} HP`, '#7bff9d', 1.05);
      }
      if (def.healMp) {
        player.mp = Math.min(stats.maxMp, player.mp + def.healMp);
        addFloatingText(player.x + player.w / 2, player.y - 22, `+${def.healMp} MP`, '#7de8ff', 1.0);
      }
      sound.pickup(true);
      spawnParticles(player.x + player.w / 2, player.y + 24, 10, def.healMp && !def.healHp ? '#7de8ff' : '#7bff9d', 90, 60);
      toast(`ใช้ ${def.name} สำเร็จ`);
    } else if (def.petXp) {
      const targetPetId = player.equippedPet || player.pets[0]?.id;
      if (!targetPetId) {
        toast('กรุณารับเลี้ยงสัตว์เลี้ยงในเมนู [C] -> สัตว์เลี้ยง ก่อน');
        return;
      }
      const res = feedPet(player, targetPetId, true);
      if (res.ok) sound.petFeed();
      toast(res.msg);
    } else if (itemId === 'star_scroll') {
      const res = useStarScroll(player, selectedEquipSlot);
      sound.pickup(res.ok);
      toast(res.msg);
    } else if (def.buffAtk && def.buffDuration) {
      if (!removeItemFromInventory(player, itemId, 1)) return;
      player.syrupTimer = def.buffDuration;
      sound.levelUp();
      spawnParticles(player.x + player.w / 2, player.y + 24, 16, '#ffd659', 120, 90);
      toast(`${def.name}: ATK +${def.buffAtk} (${def.buffDuration} วิ)`);
    } else if (def.warpMap) {
      if (!removeItemFromInventory(player, itemId, 1)) return;
      closeAllMapleWindows();
      enterMap(def.warpMap);
      return;
    }
    syncHud(true);
    if (activeWin === 'bag') renderBagModal();
    if (activeWin === 'equip') renderEquipModal();
    savePlayer();
  }
}

function usePotion(): void {
  if (getItemQty(player, 'red_potion') > 0) {
    useItemById('red_potion');
  } else if (getItemQty(player, 'elixir') > 0) {
    useItemById('elixir');
  } else if (getItemQty(player, 'hero_elixir') > 0) {
    useItemById('hero_elixir');
  } else if (getItemQty(player, 'mana_potion') > 0) {
    useItemById('mana_potion');
  } else {
    toast('ไม่มียาฟื้นฟูในกระเป๋า');
  }
}

function buyPotion(): void {
  const res = buyShopItem(player, 'red_potion');
  sound.pickup(res.ok);
  toast(res.msg);
  syncHud(true);
  if (activeNpc) renderNpcModal(activeNpc);
  savePlayer();
}

// === RENDER MAPLE WINDOWS ===
function renderEventModal(): void {
  document.getElementById('evTabDaily')!.classList.toggle('active', eventTab === 'daily');
  document.getElementById('evTabMissions')!.classList.toggle('active', eventTab === 'missions');
  document.getElementById('evTabAchievements')!.classList.toggle('active', eventTab === 'achievements');

  const feverBtn = document.getElementById('feverActivateBtn') as HTMLButtonElement;
  const feverDesc = document.getElementById('feverDesc')!;
  if (player.feverTimer > 0) {
    feverDesc.textContent = `กำลังทำงาน: เหลือ ${Math.ceil(player.feverTimer)} วินาที (EXP x2 & ATK +6)`;
    feverBtn.disabled = true;
    feverBtn.textContent = 'กำลังใช้งาน';
  } else if (player.feverCooldown > 0) {
    feverDesc.textContent = `รอคูลดาวน์อีก ${Math.ceil(player.feverCooldown)} วินาที`;
    feverBtn.disabled = true;
    feverBtn.textContent = `รอ ${Math.ceil(player.feverCooldown)}s`;
  } else {
    feverDesc.textContent = 'เปิดพลังบัฟ Maple Fever ได้ฟรี 25 วินาที!';
    feverBtn.disabled = false;
    feverBtn.textContent = 'เปิดบัฟ Fever';
  }

  const body = document.getElementById('eventContent')!;
  body.innerHTML = '';

  if (eventTab === 'daily') {
    const grid = document.createElement('div');
    grid.className = 'daily-grid';
    DAILY_REWARDS.forEach((d) => {
      const claimed = player.dailyClaimedDays.includes(d.day);
      const claimable = d.day <= player.dailyUnlockedDay && !claimed;
      const card = document.createElement('div');
      card.className = `daily-card${claimable ? ' claimable' : ''}${claimed ? ' claimed' : ''}`;
      const rewardName = d.itemId ? ITEMS[d.itemId]?.name || '' : '';
      const rewardText = [d.coin ? `${d.coin} Meso` : '', rewardName ? `${rewardName}${d.qty && d.qty > 1 ? ` x${d.qty}` : ''}` : '']
        .filter(Boolean)
        .join(' + ');

      card.innerHTML = `
        <div class="daily-day">วันที่ ${d.day}</div>
        <div class="daily-icon">${getItemSvg(d.iconKey)}</div>
        <div class="daily-label">${rewardText}</div>
      `;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = claimable ? 'upgrade primary' : 'upgrade';
      btn.style.width = '100%';
      btn.style.padding = '4px 6px';
      btn.style.fontSize = '10.5px';
      if (claimed) {
        btn.disabled = true;
        btn.textContent = 'รับแล้ว ✓';
      } else if (claimable) {
        btn.textContent = 'รับรางวัล!';
        btn.onclick = () => {
          const res = claimDailyReward(player, d.day);
          if (res.ok) {
            sound.levelUp();
            toast(res.msg);
            syncHud(true);
            renderEventModal();
            savePlayer();
          }
        };
      } else {
        btn.disabled = true;
        btn.textContent = 'วันถัดไป';
      }
      card.appendChild(btn);
      grid.appendChild(card);
    });
    body.appendChild(grid);
  } else if (eventTab === 'missions') {
    const list = document.createElement('div');
    list.style.display = 'flex';
    list.style.flexDirection = 'column';
    list.style.gap = '8px';

    EVENT_MISSIONS.forEach((m) => {
      const prog = Math.min(m.requiredCount, getEventMissionProgress(player, m));
      const claimed = player.eventClaimedIds.includes(m.id);
      const ready = prog >= m.requiredCount && !claimed;

      const card = document.createElement('div');
      card.className = `mission-card${ready ? ' ready' : ''}`;
      const itemText = m.itemId ? ` · ${ITEMS[m.itemId]?.name}${m.itemQty && m.itemQty > 1 ? ` x${m.itemQty}` : ''}` : '';
      card.innerHTML = `
        <div class="mission-meta">
          <b>${m.title}</b>
          <p>${m.desc}</p>
          <div style="font-size:11px;color:#ffe285;font-weight:800">ความคืบหน้า: ${prog}/${m.requiredCount} · รางวัล: ${m.coinReward} Meso · ${m.xpReward} EXP${itemText}</div>
        </div>
      `;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = ready ? 'upgrade primary' : 'upgrade';
      if (claimed) {
        btn.disabled = true;
        btn.textContent = 'รับแล้ว ✓';
      } else if (ready) {
        btn.textContent = 'รับรางวัล';
        btn.onclick = () => {
          const res = claimEventMission(player, m.id);
          if (res.ok) {
            sound.levelUp();
            toast(res.msg);
            syncHud(true);
            renderEventModal();
            savePlayer();
          }
        };
      } else {
        btn.disabled = true;
        btn.textContent = `${prog}/${m.requiredCount}`;
      }
      card.appendChild(btn);
      list.appendChild(card);
    });
    body.appendChild(list);
  } else {
    // Achievements & Equippable Titles
    const titleBox = document.createElement('div');
    titleBox.className = 'gm-section';
    const titleHead = document.createElement('div');
    titleHead.className = 'gm-section-title';
    titleHead.textContent = `ฉายาที่ปลดล็อก (${player.unlockedTitles.length}/${Object.keys(TITLE_DEFS).length}) — คลิกเพื่อสวมใส่รับโบนัส`;
    titleBox.appendChild(titleHead);

    const titleGrid = document.createElement('div');
    titleGrid.className = 'sub-grid-2';

    const noneBtn = document.createElement('button');
    noneBtn.type = 'button';
    noneBtn.className = `rp-card${!player.activeTitle ? ' active' : ''}`;
    noneBtn.style.textAlign = 'left';
    noneBtn.style.cursor = 'pointer';
    noneBtn.style.color = '#e6f1ff';
    const nTitle = document.createElement('b');
    nTitle.textContent = 'ไม่แสดงฉายา';
    const nDesc = document.createElement('span');
    nDesc.style.fontSize = '11px';
    nDesc.style.color = '#9eb8d8';
    nDesc.textContent = 'ถอดฉายาที่สวมใส่อยู่';
    noneBtn.append(nTitle, nDesc);
    noneBtn.onclick = () => {
      const res = equipTitle(player, null);
      toast(res.msg);
      net.sendState(buildLocalWireState(), true, getNetMeta());
      syncHud(true);
      renderEventModal();
      savePlayer();
    };
    titleGrid.appendChild(noneBtn);

    Object.values(TITLE_DEFS).forEach((tDef) => {
      const unlocked = player.unlockedTitles.includes(tDef.id);
      const isEq = player.activeTitle === tDef.id;
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `rp-card${isEq ? ' active' : ''}`;
      card.style.textAlign = 'left';
      card.style.cursor = unlocked ? 'pointer' : 'not-allowed';
      card.style.opacity = unlocked ? '1' : '0.52';
      card.disabled = !unlocked;

      const tHead = document.createElement('b');
      tHead.style.color = tDef.color;
      tHead.style.fontSize = '12px';
      tHead.textContent = `${tDef.name}${isEq ? ' ✓' : ''}`;
      const tStat = document.createElement('span');
      tStat.style.fontSize = '10.5px';
      tStat.style.color = '#cbe4ff';
      tStat.textContent = `ATK +${tDef.atkBonus} · DEF +${tDef.defBonus} · HP +${tDef.hpBonus} · CRIT +${Math.round(tDef.critBonus * 100)}%`;
      const tHint = document.createElement('span');
      tHint.style.fontSize = '10px';
      tHint.style.color = '#94b2d6';
      tHint.textContent = unlocked ? 'คลิกเพื่อสวมใส่' : `ปลดล็อก: ${tDef.desc}`;
      card.append(tHead, tStat, tHint);
      card.onclick = () => {
        const res = equipTitle(player, tDef.id);
        if (res.ok) sound.pickup(true);
        toast(res.msg);
        net.sendState(buildLocalWireState(), true, getNetMeta());
        syncHud(true);
        renderEventModal();
        savePlayer();
      };
      titleGrid.appendChild(card);
    });
    titleBox.appendChild(titleGrid);
    body.appendChild(titleBox);

    const achList = document.createElement('div');
    achList.style.display = 'flex';
    achList.style.flexDirection = 'column';
    achList.style.gap = '7px';
    achList.style.marginTop = '8px';

    ACHIEVEMENT_DEFS.forEach((ach) => {
      const prog = Math.min(ach.required, getAchievementProgress(player, ach));
      const claimed = player.claimedAchievements.includes(ach.id);
      const ready = prog >= ach.required && !claimed;
      const card = document.createElement('div');
      card.className = `mission-card${ready ? ' ready' : ''}`;

      const meta = document.createElement('div');
      meta.className = 'mission-meta';
      const b = document.createElement('b');
      b.textContent = ach.title;
      const p = document.createElement('p');
      p.textContent = ach.desc;
      const rw = document.createElement('div');
      rw.style.fontSize = '11px';
      rw.style.color = '#ffe285';
      rw.style.fontWeight = '800';
      const titleReward = ach.rewardTitleId && TITLE_DEFS[ach.rewardTitleId] ? ` · ฉายา "${TITLE_DEFS[ach.rewardTitleId].name}"` : '';
      rw.textContent = `${prog}/${ach.required} · ${ach.rewardCoin} Meso · ${ach.rewardXp} EXP${titleReward}`;
      meta.append(b, p, rw);

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = ready ? 'upgrade primary' : 'upgrade';
      if (claimed) {
        btn.disabled = true;
        btn.textContent = 'สำเร็จแล้ว ✓';
      } else if (ready) {
        btn.textContent = 'รับรางวัล!';
        btn.onclick = () => {
          const res = claimAchievement(player, ach.id);
          if (res.ok) {
            sound.levelUp();
            toast(res.msg);
            net.sendState(buildLocalWireState(), true, getNetMeta());
            syncHud(true);
            renderEventModal();
            savePlayer();
          }
        };
      } else {
        btn.disabled = true;
        btn.textContent = `${prog}/${ach.required}`;
      }
      card.append(meta, btn);
      achList.appendChild(card);
    });
    body.appendChild(achList);
  }
}

function renderBagModal(): void {
  document.querySelectorAll<HTMLButtonElement>('[data-bag-tab]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.bagTab === bagTab);
  });
  document.getElementById('bagMeso')!.textContent = String(player.coin);

  const grid = document.getElementById('bagGrid')!;
  const insp = document.getElementById('bagInspector')!;
  const forgeView = document.getElementById('bagForgeView')!;

  if (bagTab === 'forge') {
    grid.style.display = 'none';
    insp.style.display = 'none';
    forgeView.style.display = 'flex';
    forgeView.innerHTML = '';

    CRAFT_RECIPES.forEach((rec) => {
      const outDef = ITEMS[rec.resultItemId];
      const check = canCraftRecipe(player, rec);
      const card = document.createElement('div');
      card.className = `mission-card${check.ok ? ' ready' : ''}`;

      const left = document.createElement('div');
      left.style.display = 'flex';
      left.style.alignItems = 'center';
      left.style.gap = '10px';
      left.style.flex = '1';
      left.style.minWidth = '0';

      const iconBox = document.createElement('div');
      iconBox.className = 'insp-icon';
      iconBox.innerHTML = getItemSvg(outDef?.iconKey || 'sword_maple');

      const meta = document.createElement('div');
      meta.className = 'mission-meta';
      const title = document.createElement('b');
      title.textContent = `${outDef?.name || rec.resultItemId}${rec.resultQty > 1 ? ` x${rec.resultQty}` : ''} (Lv.${rec.reqLv}+)`;
      const desc = document.createElement('p');
      desc.textContent = rec.desc;

      const matRow = document.createElement('div');
      matRow.style.display = 'flex';
      matRow.style.flexWrap = 'wrap';
      matRow.style.gap = '4px';

      rec.materials.forEach((m) => {
        const have = getItemQty(player, m.itemId);
        const chip = document.createElement('span');
        chip.className = `mat-chip ${have >= m.qty ? 'ok' : 'miss'}`;
        chip.textContent = `${ITEMS[m.itemId]?.name || m.itemId} ${have}/${m.qty}`;
        matRow.appendChild(chip);
      });
      const coinChip = document.createElement('span');
      coinChip.className = `mat-chip ${player.coin >= rec.coinCost ? 'ok' : 'miss'}`;
      coinChip.textContent = `${rec.coinCost} Meso`;
      matRow.appendChild(coinChip);

      meta.append(title, desc, matRow);
      left.append(iconBox, meta);

      const craftBtn = document.createElement('button');
      craftBtn.type = 'button';
      craftBtn.className = check.ok ? 'upgrade primary' : 'upgrade';
      craftBtn.disabled = !check.ok;
      craftBtn.textContent = check.ok ? 'หลอมสร้าง!' : check.reason || 'ไม่พอ';
      craftBtn.onclick = () => {
        const res = craftRecipe(player, rec.id);
        if (res.ok) sound.craft();
        toast(res.msg);
        syncHud(true);
        renderBagModal();
        savePlayer();
      };

      card.append(left, craftBtn);
      forgeView.appendChild(card);
    });
    return;
  }

  grid.style.display = 'grid';
  insp.style.display = 'flex';
  forgeView.style.display = 'none';

  const itemsInTab = player.inventory.filter((entry) => ITEMS[entry.itemId]?.category === bagTab);
  if (!itemsInTab.some((e) => e.itemId === selectedBagItemId)) {
    selectedBagItemId = itemsInTab[0]?.itemId || null;
  }

  grid.innerHTML = '';

  const minSlots = Math.max(12, Math.ceil(itemsInTab.length / 6) * 6);
  for (let i = 0; i < minSlots; i++) {
    const entry = itemsInTab[i];
    const slot = document.createElement('button');
    slot.type = 'button';
    slot.className = 'bag-slot';
    if (entry && ITEMS[entry.itemId]) {
      const def = ITEMS[entry.itemId];
      slot.classList.add(`rarity-${def.rarity}`);
      if (entry.itemId === selectedBagItemId) slot.classList.add('selected');
      slot.innerHTML = `${getItemSvg(def.iconKey)}<span class="slot-qty">${entry.qty}</span>`;
      slot.onclick = () => {
        selectedBagItemId = entry.itemId;
        renderBagModal();
      };
    } else {
      slot.disabled = true;
      slot.style.opacity = '0.35';
    }
    grid.appendChild(slot);
  }

  insp.innerHTML = '';

  if (selectedBagItemId && ITEMS[selectedBagItemId]) {
    const def = ITEMS[selectedBagItemId];
    const stars = player.starLevels[def.id] ?? 0;
    const bonusParts: string[] = [];
    if (def.atkBonus) bonusParts.push(`ATK +${def.atkBonus}`);
    if (def.defBonus) bonusParts.push(`DEF +${def.defBonus}`);
    if (def.hpBonus) bonusParts.push(`HP +${def.hpBonus}`);
    if (def.critBonus) bonusParts.push(`CRIT +${Math.round(def.critBonus * 100)}%`);

    const left = document.createElement('div');
    left.className = 'insp-left';
    left.innerHTML = `
      <div class="insp-icon">${getItemSvg(def.iconKey)}</div>
      <div class="insp-text">
        <b>${def.name}${stars > 0 ? ` ★${stars}` : ''}</b>
        <p>${bonusParts.length > 0 ? `${bonusParts.join(' · ')} — ` : ''}${def.desc}</p>
      </div>
    `;
    insp.appendChild(left);

    const actions = document.createElement('div');
    actions.style.display = 'flex';
    actions.style.gap = '6px';
    actions.style.flexShrink = '0';

    if (def.category === 'equip') {
      const eqBtn = document.createElement('button');
      eqBtn.type = 'button';
      eqBtn.className = 'upgrade primary';
      eqBtn.textContent = 'สวมใส่';
      eqBtn.onclick = () => useItemById(def.id);
      actions.appendChild(eqBtn);
    } else if (def.category === 'use') {
      const useBtn = document.createElement('button');
      useBtn.type = 'button';
      useBtn.className = 'upgrade primary';
      useBtn.textContent = 'ใช้งาน';
      useBtn.onclick = () => useItemById(def.id);
      actions.appendChild(useBtn);
    }

    const sellBtn = document.createElement('button');
    sellBtn.type = 'button';
    sellBtn.className = 'upgrade';
    sellBtn.textContent = `ขาย (+${def.sellPrice})`;
    sellBtn.onclick = () => {
      const res = sellInventoryItem(player, def.id, false);
      sound.pickup(false);
      toast(res.msg);
      syncHud(true);
      renderBagModal();
      savePlayer();
    };
    actions.appendChild(sellBtn);

    if (bagTab === 'etc' && itemsInTab.length > 0) {
      const sellAllBtn = document.createElement('button');
      sellAllBtn.type = 'button';
      sellAllBtn.className = 'upgrade primary';
      sellAllBtn.textContent = 'ขายทั้งหมด';
      sellAllBtn.onclick = () => {
        const res = sellAllEtc(player);
        if (res.count > 0) {
          sound.pickup(true);
          toast(`ขายวัตถุดิบ ${res.count} ชิ้น รับ +${res.earned} Meso!`);
          syncHud(true);
          renderBagModal();
          savePlayer();
        }
      };
      actions.appendChild(sellAllBtn);
    }
    insp.appendChild(actions);
  } else {
    insp.innerHTML = `<span style="color:#9eb8d8;font-size:12px">ยังไม่มีไอเทมในหมวดนี้ — ออกล่ามอนสเตอร์หรือเช็คชื่อกิจกรรมเพื่อรับไอเทม!</span>`;
  }
}

function renderEquipModal(): void {
  document.querySelectorAll<HTMLButtonElement>('[data-equip-tab]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.equipTab === equipTab);
  });
  const body = document.getElementById('equipBody')!;
  body.innerHTML = '';

  const stats = computeEffectiveStats(player);

  if (equipTab === 'gear') {
    const layout = document.createElement('div');
    layout.className = 'equip-layout';

    const slotsCol = document.createElement('div');
    slotsCol.style.display = 'flex';
    slotsCol.style.flexDirection = 'column';
    slotsCol.style.gap = '8px';

    const grid = document.createElement('div');
    grid.className = 'equip-slots-grid';
    const slotLabels: { slot: EquipSlot; label: string }[] = [
      { slot: 'weapon', label: 'อาวุธ (Weapon)' },
      { slot: 'armor', label: 'ชุดเกราะ (Armor)' },
      { slot: 'badge', label: 'ตราสัญลักษณ์ (Badge)' },
      { slot: 'ring', label: 'แหวน (Ring)' },
    ];

    slotLabels.forEach(({ slot, label }) => {
      const itemId = player.equipped[slot];
      const def = itemId ? ITEMS[itemId] : null;
      const stars = itemId ? player.starLevels[itemId] ?? 0 : 0;
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `eq-slot${selectedEquipSlot === slot ? ' selected' : ''}`;
      card.innerHTML = `
        <small>${label}</small>
        ${def ? getItemSvg(def.iconKey) : '<div style="width:34px;height:34px;border:1px dashed #4a6385;border-radius:8px"></div>'}
        <b>${def ? `${def.name}${stars > 0 ? ` ★${stars}` : ''}` : 'ว่าง'}</b>
      `;
      card.onclick = () => {
        selectedEquipSlot = slot;
        renderEquipModal();
      };
      grid.appendChild(card);
    });
    slotsCol.appendChild(grid);

    const selItemId = player.equipped[selectedEquipSlot];
    const selStars = selItemId ? player.starLevels[selItemId] ?? 0 : 0;
    const sfCost = getStarForceCost(selStars);

    const sfRow = document.createElement('div');
    sfRow.style.display = 'flex';
    sfRow.style.gap = '6px';
    sfRow.style.flexWrap = 'wrap';

    const sfBtn = document.createElement('button');
    sfBtn.type = 'button';
    sfBtn.className = 'upgrade primary';
    sfBtn.style.flex = '1';
    sfBtn.disabled = !selItemId || selStars >= MAX_STAR_FORCE;
    sfBtn.textContent = selItemId
      ? selStars >= MAX_STAR_FORCE
        ? `Star Force สูงสุด ${MAX_STAR_FORCE}★`
        : `ตีบวก Star Force (${sfCost} Meso)`
      : 'เลือกช่องที่มีอุปกรณ์';
    sfBtn.onclick = () => {
      const res = starForceSlot(player, selectedEquipSlot);
      sound.pickup(res.ok);
      toast(res.msg);
      syncHud(true);
      renderEquipModal();
      savePlayer();
    };
    sfRow.appendChild(sfBtn);

    const scrollQty = getItemQty(player, 'star_scroll');
    if (scrollQty > 0 && selItemId && selStars < MAX_STAR_FORCE) {
      const scrBtn = document.createElement('button');
      scrBtn.type = 'button';
      scrBtn.className = 'upgrade';
      scrBtn.textContent = `ใช้คัมภีร์ ★ (${scrollQty})`;
      scrBtn.onclick = () => {
        const res = useStarScroll(player, selectedEquipSlot);
        sound.levelUp();
        toast(res.msg);
        syncHud(true);
        renderEquipModal();
        savePlayer();
      };
      sfRow.appendChild(scrBtn);
    }

    if (selItemId) {
      const unBtn = document.createElement('button');
      unBtn.type = 'button';
      unBtn.className = 'upgrade';
      unBtn.textContent = 'ถอด';
      unBtn.onclick = () => {
        const res = unequipSlot(player, selectedEquipSlot);
        toast(res.msg);
        syncHud(true);
        renderEquipModal();
        savePlayer();
      };
      sfRow.appendChild(unBtn);
    }
    slotsCol.appendChild(sfRow);
    layout.appendChild(slotsCol);

    const right = document.createElement('div');
    right.className = 'stat-sheet';
    right.innerHTML = `
      <div style="font-weight:900;color:#ffe38a;margin-bottom:2px">ข้อมูลตัวละคร (พลังรบ ${computePowerScore(player)} · Meso: ${player.coin})</div>
      <div class="stat-row"><span>คลาสอาชีพ</span><b>${getAdventurerClass(player.lv, player.job)}</b></div>
      <div class="stat-row"><span>พลังโจมตี (ATK)</span><b>${stats.atk} <small style="color:#8cdbff">(${player.atk}+${stats.gearAtk}${stats.buffAtk ? `+${stats.buffAtk}` : ''})</small></b></div>
      <div class="stat-row"><span>พลังป้องกัน (DEF)</span><b>${stats.def} <small style="color:#8cdbff">(${player.def}+${stats.gearDef})</small></b></div>
      <div class="stat-row"><span>พลังชีวิต / มานา</span><b>${stats.maxHp} HP / ${stats.maxMp} MP</b></div>
      <div class="stat-row"><span>คริติคอล / โบนัส Meso</span><b>${Math.round(stats.critChance * 100)}% / x${stats.mesoMult.toFixed(2)}</b></div>
    `;

    const trainRow = document.createElement('div');
    trainRow.style.display = 'flex';
    trainRow.style.gap = '6px';
    trainRow.style.marginTop = '4px';

    const tAtk = document.createElement('button');
    tAtk.type = 'button';
    tAtk.className = 'upgrade';
    tAtk.style.flex = '1';
    tAtk.textContent = `+2 ATK (${getAtkCost()})`;
    tAtk.onclick = () => upgradeStat('atk');

    const tDef = document.createElement('button');
    tDef.type = 'button';
    tDef.className = 'upgrade';
    tDef.style.flex = '1';
    tDef.textContent = `+1 DEF (${getDefCost()})`;
    tDef.onclick = () => upgradeStat('def');

    const tHp = document.createElement('button');
    tHp.type = 'button';
    tHp.className = 'upgrade';
    tHp.style.flex = '1';
    tHp.textContent = `+20 HP (${getHpCost()})`;
    tHp.onclick = () => upgradeStat('hp');

    trainRow.append(tAtk, tDef, tHp);
    right.appendChild(trainRow);
    layout.appendChild(right);
    body.appendChild(layout);
    return;
  }

  if (equipTab === 'ap') {
    const head = document.createElement('div');
    head.className = 'rp-card active';
    const row = document.createElement('div');
    row.className = 'rp-card-row';
    const info = document.createElement('div');
    info.innerHTML = `<b style="color:#ffe38a;font-size:13px">แต้มสถานะคงเหลือ: ${player.ap} AP</b><div style="font-size:11px;color:#b8d4f5">รับ +5 AP ทุกครั้งที่เลเวลอัป</div>`;
    const rstBtn = document.createElement('button');
    rstBtn.type = 'button';
    rstBtn.className = 'upgrade';
    rstBtn.textContent = 'รีเซ็ต AP (200 Meso)';
    rstBtn.onclick = () => {
      const res = resetApStats(player, 200);
      toast(res.msg);
      syncHud(true);
      renderEquipModal();
      savePlayer();
    };
    row.append(info, rstBtn);
    head.appendChild(row);
    body.appendChild(head);

    const apMeta: { key: StatKey; title: string; effect: string }[] = [
      { key: 'str', title: 'STR (พละกำลัง)', effect: '+2 ATK ต่อ 1 แต้ม' },
      { key: 'dex', title: 'DEX (ความคล่องตัว)', effect: '+1 ATK, +1% CRIT, +1.5 Speed ต่อ 1 แต้ม' },
      { key: 'vit', title: 'VIT (ความอึด)', effect: '+12 MaxHP, +0.5 DEF ต่อ 1 แต้ม' },
      { key: 'luk', title: 'LUK (โชคลาภ)', effect: '+2% CRIT, +2% โบนัส Meso ต่อ 1 แต้ม' },
    ];
    apMeta.forEach((st) => {
      const apRow = document.createElement('div');
      apRow.className = 'ap-row';
      const val = player.stats[st.key] || 0;
      const metaDiv = document.createElement('div');
      metaDiv.innerHTML = `<b style="color:#ffe38a;font-size:12.5px">${st.title}: <span style="color:#85e8ff">${val}</span></b><div style="font-size:11px;color:#b8d4f5">${st.effect}</div>`;
      const plusBtn = document.createElement('button');
      plusBtn.type = 'button';
      plusBtn.className = 'upgrade primary';
      plusBtn.disabled = player.ap <= 0;
      plusBtn.textContent = '+1';
      plusBtn.onclick = () => {
        const res = allocateApStat(player, st.key);
        if (res.ok) sound.pickup(false);
        toast(res.msg);
        syncHud(true);
        renderEquipModal();
        savePlayer();
      };
      apRow.append(metaDiv, plusBtn);
      body.appendChild(apRow);
    });
    return;
  }

  if (equipTab === 'class') {
    const jobSec = document.createElement('div');
    jobSec.className = 'gm-section';
    const jTitle = document.createElement('div');
    jTitle.className = 'gm-section-title';
    jTitle.textContent = `สายอาชีพ (Job Advancement) — คลาสปัจจุบัน: ${JOB_DEFS[player.job].thaiName}`;
    jobSec.appendChild(jTitle);

    const jGrid = document.createElement('div');
    jGrid.className = 'sub-grid-2';
    (['beginner', 'warrior', 'ranger', 'mage'] as JobId[]).forEach((jid) => {
      const def = JOB_DEFS[jid];
      const active = player.job === jid;
      const card = document.createElement('div');
      card.className = `rp-card${active ? ' active' : ''}`;
      card.innerHTML = `
        <b style="color:${def.accentColor};font-size:12.5px">${def.thaiName}${active ? ' ✓' : ''}</b>
        <span style="font-size:10.5px;color:#c7dcf5">${def.desc}</span>
      `;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = active ? 'upgrade' : 'upgrade primary';
      btn.disabled = active || player.lv < def.reqLv;
      btn.textContent = active ? 'สายปัจจุบัน' : player.lv < def.reqLv ? `ต้องการ Lv.${def.reqLv}` : 'เปลี่ยนสายอาชีพ';
      btn.onclick = () => {
        const res = chooseJob(player, jid);
        if (res.ok) sound.levelUp();
        toast(res.msg);
        net.sendState(buildLocalWireState(), true, getNetMeta());
        syncHud(true);
        renderEquipModal();
        savePlayer();
      };
      card.appendChild(btn);
      jGrid.appendChild(card);
    });
    jobSec.appendChild(jGrid);
    body.appendChild(jobSec);

    const spSec = document.createElement('div');
    spSec.className = 'gm-section';
    const spHead = document.createElement('div');
    spHead.className = 'gm-section-title';
    spHead.textContent = `สกิลและการอัปเกรด (แต้ม SP คงเหลือ: ${player.sp})`;
    spSec.appendChild(spHead);

    SKILL_DEFS.forEach((sk) => {
      const curLv = player.skillLevels[sk.key] ?? 0;
      const info = getSkillInfo(player, sk.key);
      const row = document.createElement('div');
      row.className = 'ap-row';
      const metaDiv = document.createElement('div');
      metaDiv.innerHTML = `
        <b style="color:#ffe38a;font-size:12px">[${sk.hotkey}] ${sk.key === 'ultimate' ? info.label : sk.name} (Lv.${curLv}/${sk.maxLv})</b>
        <div style="font-size:10.5px;color:#b8d4f5">${sk.desc}${info.mpCost > 0 ? ` · ใช้ ${info.mpCost} MP · CD ${info.cooldown.toFixed(1)}s` : ''}</div>
      `;
      const upBtn = document.createElement('button');
      upBtn.type = 'button';
      upBtn.className = 'upgrade primary';
      upBtn.disabled = player.sp <= 0 || curLv >= sk.maxLv;
      upBtn.textContent = curLv >= sk.maxLv ? 'MAX' : 'อัป +1 SP';
      upBtn.onclick = () => {
        const res = upgradeSkill(player, sk.key as SkillKey);
        if (res.ok) sound.levelUp();
        toast(res.msg);
        syncHud(true);
        renderEquipModal();
        savePlayer();
      };
      row.append(metaDiv, upBtn);
      spSec.appendChild(row);
    });
    body.appendChild(spSec);
    return;
  }

  // Pet Tab
  const snackCount = getItemQty(player, 'pet_snack');
  const petHeader = document.createElement('div');
  petHeader.className = 'rp-card active';
  petHeader.innerHTML = `<b style="color:#ffe38a;font-size:12.5px">สัตว์เลี้ยงคู่หู (Auto-Loot &amp; โบนัสสเตตัส)</b><div style="font-size:11px;color:#cbe4ff">สัตว์เลี้ยงจะวิ่งตามเก็บไอเทมดรอปให้อัตโนมัติ! ขนมสัตว์เลี้ยงที่มี: <b>${snackCount}</b> ชิ้น</div>`;
  body.appendChild(petHeader);

  const petGrid = document.createElement('div');
  petGrid.className = 'sub-grid-2';
  Object.values(PET_DEFS).forEach((pDef) => {
    const owned = player.pets.find((pt) => pt.id === pDef.id);
    const isEq = player.equippedPet === pDef.id;
    const card = document.createElement('div');
    card.className = `rp-card${isEq ? ' active' : ''}`;

    const topRow = document.createElement('div');
    topRow.style.display = 'flex';
    topRow.style.alignItems = 'center';
    topRow.style.gap = '8px';
    const swatch = document.createElement('div');
    swatch.className = 'pet-swatch';
    swatch.style.background = pDef.colorPrimary;
    swatch.style.color = '#0b1526';
    swatch.textContent = owned ? `Lv.${owned.lv}` : 'PET';

    const txt = document.createElement('div');
    txt.innerHTML = `<b style="color:#ffe38a;font-size:12px">${pDef.name}</b><div style="font-size:10.5px;color:#9ed7ff">ATK+${pDef.atkBonus} · HP+${pDef.hpBonus} · Meso+${pDef.mesoBonusPct}% · รัศมี ${pDef.baseLootRadius}px</div>`;
    topRow.append(swatch, txt);

    const desc = document.createElement('div');
    desc.style.fontSize = '10.5px';
    desc.style.color = '#c5daf2';
    desc.textContent = owned
      ? owned.lv >= 10
        ? `${pDef.desc} (Lv.10 MAX!)`
        : `${pDef.desc} (EXP ${owned.xp}/${petNeedXp(owned.lv)})`
      : pDef.desc;

    const btnRow = document.createElement('div');
    btnRow.style.display = 'flex';
    btnRow.style.gap = '5px';

    if (!owned) {
      const buyBtn = document.createElement('button');
      buyBtn.type = 'button';
      buyBtn.className = 'upgrade primary';
      buyBtn.style.flex = '1';
      buyBtn.disabled = player.coin < pDef.costCoin;
      buyBtn.textContent = `รับเลี้ยง (${pDef.costCoin} Meso)`;
      buyBtn.onclick = () => {
        const res = adoptPet(player, pDef.id);
        if (res.ok) sound.petFeed();
        toast(res.msg);
        net.sendState(buildLocalWireState(), true, getNetMeta());
        syncHud(true);
        renderEquipModal();
        savePlayer();
      };
      btnRow.appendChild(buyBtn);
    } else {
      const eqBtn = document.createElement('button');
      eqBtn.type = 'button';
      eqBtn.className = isEq ? 'upgrade' : 'upgrade primary';
      eqBtn.style.flex = '1';
      eqBtn.textContent = isEq ? 'พักสัตว์เลี้ยง' : 'เรียกใช้งาน';
      eqBtn.onclick = () => {
        const res = equipPet(player, isEq ? null : pDef.id);
        toast(res.msg);
        net.sendState(buildLocalWireState(), true, getNetMeta());
        syncHud(true);
        renderEquipModal();
        savePlayer();
      };

      const feedBtn = document.createElement('button');
      feedBtn.type = 'button';
      feedBtn.className = 'upgrade';
      feedBtn.disabled = owned.lv >= 10;
      feedBtn.textContent = owned.lv >= 10 ? 'MAX' : snackCount > 0 ? 'ป้อนขนม' : 'ให้อาหาร (30)';
      feedBtn.onclick = () => {
        const res = feedPet(player, pDef.id, true);
        if (res.ok) sound.petFeed();
        toast(res.msg);
        syncHud(true);
        renderEquipModal();
        savePlayer();
      };
      btnRow.append(eqBtn, feedBtn);
    }

    card.append(topRow, desc, btnRow);
    petGrid.appendChild(card);
  });
  body.appendChild(petGrid);
}

function renderQuestModal(): void {
  const body = document.getElementById('questBody')!;
  const q = getActiveQuest(player.questIndex);
  const done = player.questProgress >= q.requiredCount;
  body.innerHTML = `
    <div class="npc-quest-card">
      <div style="font-size:15px;font-weight:900;color:#ffe38a">${q.title}</div>
      <div style="margin:6px 0">${q.desc}</div>
      <div class="npc-prog">ความคืบหน้า: <b>${player.questProgress}/${q.requiredCount}</b></div>
      <div style="margin-top:6px;color:#a8e5ff">รางวัล: ${q.coinReward} Meso · ${q.xpReward} EXP · ยาแดง x${q.potionReward}</div>
    </div>
  `;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'upgrade primary';
  btn.style.width = '100%';
  if (done) {
    btn.textContent = player.mapId === 'town' ? 'ไปคุยผู้เฒ่าเมเปิลเพื่อรับรางวัล' : 'วาร์ปกลับหมู่บ้านเพื่อส่งเควส';
    btn.onclick = () => {
      closeAllMapleWindows();
      if (player.mapId !== 'town') {
        enterMap('town');
      } else {
        const elder = MAPS.town.npcs.find((n) => n.id === 'elder');
        if (elder) openNpcModal(elder);
      }
    };
  } else {
    btn.textContent = 'ออกล่าต่อ';
    btn.onclick = () => closeAllMapleWindows();
  }
  body.appendChild(btn);
}

function createGoogleIconSvg(): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', '18');
  svg.setAttribute('height', '18');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const paths = [
    { fill: '#4285F4', d: 'M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.5c-.3 1.5-1.1 2.7-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.7z' },
    { fill: '#34A853', d: 'M12 24c3.2 0 6-1.1 8-3l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.8-5H1.2v3.1C3.2 21.3 7.3 24 12 24z' },
    { fill: '#FBBC05', d: 'M5.2 14.2c-.2-.7-.4-1.4-.4-2.2s.1-1.5.4-2.2V6.7H1.2C.4 8.3 0 10.1 0 12s.4 3.7 1.2 5.3l4-3.1z' },
    { fill: '#EA4335', d: 'M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4C17.9 1.2 15.2 0 12 0 7.3 0 3.2 2.7 1.2 6.7l4 3.1c1-2.9 3.7-5 6.8-5z' },
  ];
  for (const p of paths) {
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('fill', p.fill);
    path.setAttribute('d', p.d);
    svg.appendChild(path);
  }
  return svg;
}

async function handleGoogleLoginClick(): Promise<void> {
  if (authBusy) return;
  authBusy = true;
  renderAuthContainers();
  try {
    const user = await signInWithGoogle();
    toast(`ยินดีต้อนรับ ${user.displayName} (${user.email})`);
  } catch (err) {
    console.error('Google sign-in error:', err);
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';
    const msg = err instanceof Error ? err.message : '';
    const combined = `${code} ${msg}`;
    if (combined.includes('popup-closed-by-user') || combined.includes('cancelled-popup-request')) {
      // User closed popup voluntarily
    } else if (combined.includes('unauthorized-domain')) {
      toast('โดเมนนี้ยังไม่อยู่ใน Authorized domains ของ Firebase Auth');
    } else if (combined.includes('popup-blocked')) {
      toast('เบราว์เซอร์บล็อกหน้าต่างป๊อปอัป กรุณาอนุญาตป๊อปอัปแล้วลองใหม่');
    } else if (combined.includes('operation-not-allowed')) {
      toast('ยังไม่ได้เปิดใช้งาน Google Sign-In ใน Firebase Console');
    } else {
      toast(`ไม่สามารถเข้าสู่ระบบด้วย Gmail ได้${code ? ` (${code})` : ' กรุณาลองใหม่'}`);
    }
  } finally {
    authBusy = false;
    renderAuthContainers();
  }
}

async function handleGoogleLogoutClick(): Promise<void> {
  if (authBusy) return;
  authBusy = true;
  flushCloudSave();
  try {
    await signOutGoogle();
    toast('ออกจากระบบแล้ว (เล่นต่อในโหมดผู้เยี่ยมชมได้)');
  } catch {
    toast('ออกจากระบบไม่สำเร็จ');
  } finally {
    authBusy = false;
    renderAuthContainers();
  }
}

function populateAuthContainer(container: HTMLElement, compact: boolean): void {
  container.innerHTML = '';
  if (currentAuthUser) {
    const row = document.createElement('div');
    row.className = 'auth-user-row';

    const info = document.createElement('div');
    info.className = 'auth-user-info';

    if (currentAuthUser.photoURL) {
      const img = document.createElement('img');
      img.className = 'auth-avatar';
      img.src = currentAuthUser.photoURL;
      img.alt = currentAuthUser.displayName;
      img.referrerPolicy = 'no-referrer';
      info.appendChild(img);
    } else {
      const badge = document.createElement('div');
      badge.className = 'auth-avatar';
      badge.textContent = currentAuthUser.displayName.charAt(0).toUpperCase();
      info.appendChild(badge);
    }

    const textWrap = document.createElement('div');
    textWrap.style.minWidth = '0';
    const nameEl = document.createElement('div');
    nameEl.className = 'auth-name';
    nameEl.textContent = currentAuthUser.displayName;
    if (currentAuthUser.isGm) {
      const gmTag = document.createElement('span');
      gmTag.className = 'gm-pill';
      gmTag.style.marginLeft = '6px';
      gmTag.textContent = 'GM/DEV';
      nameEl.appendChild(gmTag);
    }
    const emailEl = document.createElement('div');
    emailEl.className = 'auth-email';
    emailEl.textContent = compact
      ? `Gmail: ${currentAuthUser.email}`
      : `${currentAuthUser.email} • ${currentAuthUser.isGm ? 'สิทธิ์ GM/Dev ยืนยันแล้ว' : 'ซิงค์คลาวด์แล้ว'}`;
    textWrap.append(nameEl, emailEl);
    info.appendChild(textWrap);

    const outBtn = document.createElement('button');
    outBtn.type = 'button';
    outBtn.className = 'upgrade';
    outBtn.textContent = 'ออกจากระบบ';
    outBtn.disabled = authBusy;
    outBtn.onclick = () => void handleGoogleLogoutClick();

    row.append(info, outBtn);
    container.appendChild(row);
  } else {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'google-btn';
    btn.id = compact ? 'onlineGoogleLoginBtn' : 'googleLoginBtn';
    btn.setAttribute('data-testid', compact ? 'online-google-login-btn' : 'google-login-btn');
    btn.disabled = authBusy;
    btn.appendChild(createGoogleIconSvg());
    const span = document.createElement('span');
    span.textContent = authBusy
      ? 'กำลังเชื่อมต่อบัญชี Gmail...'
      : compact
      ? 'เข้าสู่ระบบด้วย Gmail เพื่อเซฟตัวละคร'
      : 'เข้าสู่ระบบด้วย Gmail (Google)';
    btn.appendChild(span);
    btn.onclick = () => void handleGoogleLoginClick();
    container.appendChild(btn);
  }
}

function renderAuthContainers(): void {
  const titleAuth = document.getElementById('titleAuthContent');
  if (titleAuth) populateAuthContainer(titleAuth, false);
  const onlineBar = document.getElementById('onlineAccountBar');
  if (onlineBar) populateAuthContainer(onlineBar, true);
  const startBtn = document.getElementById('startAdventureBtn');
  if (startBtn) {
    startBtn.textContent = currentAuthUser
      ? currentAuthUser.isGm
        ? 'เริ่มผจญภัยออนไลน์ [GM/Dev]'
        : 'เริ่มผจญภัยออนไลน์'
      : 'เริ่มผจญภัย (โหมดผู้เยี่ยมชม)';
  }
}

async function refreshLeaderboard(): Promise<void> {
  leaderboardLoading = true;
  if (activeWin === 'online' && onlineTab === 'leaderboard') renderOnlineModal();
  const merged = new Map<string, LeaderboardEntry>();
  const addEntry = (e: LeaderboardEntry) => {
    const key = e.uid || e.displayName;
    const prev = merged.get(key);
    if (!prev || e.powerScore > prev.powerScore) {
      merged.set(key, e);
    }
  };
  try {
    const res = await fetch('/api/leaderboard');
    if (res.ok) {
      const json = (await res.json()) as { entries?: LeaderboardEntry[] };
      if (Array.isArray(json.entries)) json.entries.forEach(addEntry);
    }
  } catch {
    // ignore fetch failures
  }
  try {
    const cloudEntries = await fetchTopLeaderboard(20);
    cloudEntries.forEach(addEntry);
  } catch {
    // ignore firestore errors
  }
  // Always include self locally so solo/guest sees current standing
  addEntry({
    uid: currentAuthUser?.uid || `local_${net.getSelfId() || 'hero'}`,
    displayName: getCurrentPlayerName(),
    job: player.job,
    lv: player.lv,
    powerScore: computePowerScore(player),
    bossKills: player.bossKills,
    bestArenaWave: player.bestArenaWave,
    activeTitle: player.activeTitle,
    isGm: isCurrentUserGm(),
  });
  leaderboardEntries = Array.from(merged.values())
    .sort((a, b) => b.powerScore - a.powerScore || b.lv - a.lv)
    .slice(0, 20);
  leaderboardLoading = false;
  if (activeWin === 'online' && onlineTab === 'leaderboard') renderOnlineModal();
}

function renderOnlineModal(): void {
  const bar = document.getElementById('onlineAccountBar');
  if (bar) populateAuthContainer(bar, true);

  document.querySelectorAll<HTMLButtonElement>('[data-online-tab]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.onlineTab === onlineTab);
  });

  const chatView = document.getElementById('onlineChatView')!;
  const partyView = document.getElementById('onlinePartyView')!;
  const lbView = document.getElementById('onlineLeaderboardView')!;

  chatView.style.display = onlineTab === 'chat' ? 'grid' : 'none';
  partyView.style.display = onlineTab === 'party' ? 'flex' : 'none';
  lbView.style.display = onlineTab === 'leaderboard' ? 'flex' : 'none';

  const chToggle = document.getElementById('chatChannelToggle');
  if (chToggle) {
    chToggle.textContent = chatChannel === 'party' && net.party ? 'ช่อง: ปาร์ตี้' : 'ช่อง: แมพ';
  }

  if (onlineTab === 'party') {
    partyView.style.flexDirection = 'column';
    partyView.style.gap = '8px';
    partyView.innerHTML = '';

    const box = document.createElement('div');
    box.className = 'gm-section';
    const title = document.createElement('div');
    title.className = 'gm-section-title';
    title.textContent = net.party
      ? `ปาร์ตี้ของคุณ [รหัส: ${net.party.code}] (${net.party.members.length}/4 คน · Co-op +10% EXP/เพื่อนในแมพ)`
      : 'ยังไม่ได้เข้าร่วมปาร์ตี้ (ตั้งปาร์ตี้รับโบนัส +10% EXP ต่อเพื่อนร่วมแมพ!)';
    box.appendChild(title);

    if (!net.party) {
      const createBtn = document.createElement('button');
      createBtn.type = 'button';
      createBtn.className = 'upgrade primary';
      createBtn.textContent = 'สร้างปาร์ตี้ใหม่';
      createBtn.onclick = () => {
        net.createParty();
        toast('สร้างปาร์ตี้แล้ว! แชร์รหัสให้เพื่อนหรือกดเชิญจากรายชื่อผู้เล่น');
      };

      const joinForm = document.createElement('form');
      joinForm.className = 'chat-form';
      const codeInput = document.createElement('input');
      codeInput.type = 'text';
      codeInput.maxLength = 12;
      codeInput.className = 'chat-input';
      codeInput.placeholder = 'กรอกรหัสปาร์ตี้เพื่อเข้าร่วม (เช่น P1234)';
      const joinBtn = document.createElement('button');
      joinBtn.type = 'submit';
      joinBtn.className = 'upgrade';
      joinBtn.textContent = 'เข้าร่วม';
      joinForm.onsubmit = (ev) => {
        ev.preventDefault();
        if (net.joinParty(codeInput.value)) {
          toast('ส่งคำขอเข้าร่วมปาร์ตี้แล้ว');
        }
      };
      joinForm.append(codeInput, joinBtn);
      box.append(createBtn, joinForm);
    } else {
      const mList = document.createElement('div');
      mList.className = 'online-list-box';
      net.party.members.forEach((m) => {
        const row = document.createElement('div');
        row.className = 'online-player-row';
        const left = document.createElement('span');
        left.textContent = `${m.id === net.party!.leaderId ? '👑 ' : ''}${m.name}`;
        left.style.color = '#ffe594';
        const right = document.createElement('span');
        right.textContent = `Lv.${m.lv} · ${MAPS[m.mapId]?.name || m.mapId}`;
        right.style.color = '#9be8ff';
        row.append(left, right);
        mList.appendChild(row);
      });
      const leaveBtn = document.createElement('button');
      leaveBtn.type = 'button';
      leaveBtn.className = 'upgrade';
      leaveBtn.textContent = 'ออกจากปาร์ตี้';
      leaveBtn.onclick = () => {
        net.leaveParty();
        toast('ออกจากปาร์ตี้แล้ว');
      };
      box.append(mList, leaveBtn);
    }
    partyView.appendChild(box);
    return;
  }

  if (onlineTab === 'leaderboard') {
    lbView.style.flexDirection = 'column';
    lbView.style.gap = '7px';
    lbView.innerHTML = '';

    const topRow = document.createElement('div');
    topRow.className = 'rp-card-row';
    const lbl = document.createElement('span');
    lbl.style.fontSize = '12px';
    lbl.style.fontWeight = '900';
    lbl.style.color = '#ffe38a';
    lbl.textContent = leaderboardLoading ? 'กำลังโหลดอันดับพลัง...' : `ทำเนียบผู้กล้า Top ${leaderboardEntries.length}`;
    const refBtn = document.createElement('button');
    refBtn.type = 'button';
    refBtn.className = 'upgrade';
    refBtn.style.padding = '4px 10px';
    refBtn.style.fontSize = '11px';
    refBtn.textContent = 'รีเฟรช';
    refBtn.onclick = () => void refreshLeaderboard();
    topRow.append(lbl, refBtn);
    lbView.appendChild(topRow);

    const list = document.createElement('div');
    list.className = 'rank-list';
    leaderboardEntries.forEach((entry, idx) => {
      const row = document.createElement('div');
      row.className = `rank-row${idx === 0 ? ' top1' : idx === 1 ? ' top2' : idx === 2 ? ' top3' : ''}`;
      const rankEl = document.createElement('b');
      rankEl.style.color = idx === 0 ? '#ffd659' : idx === 1 ? '#b8dcff' : '#e69d67';
      rankEl.textContent = `#${idx + 1}`;

      const info = document.createElement('div');
      const nameB = document.createElement('b');
      nameB.style.color = entry.isGm ? '#ffd659' : '#eef6ff';
      const titleTag = entry.activeTitle && TITLE_DEFS[entry.activeTitle] ? `[${TITLE_DEFS[entry.activeTitle].name}] ` : '';
      nameB.textContent = `${entry.isGm ? '[GM] ' : ''}${titleTag}${entry.displayName}`;
      const sub = document.createElement('div');
      sub.style.fontSize = '10.5px';
      sub.style.color = '#9ec0e6';
      const jobName = JOB_DEFS[entry.job]?.name || 'Beginner';
      sub.textContent = `Lv.${entry.lv} ${jobName} · Boss ${entry.bossKills} · Arena W${entry.bestArenaWave}`;
      info.append(nameB, sub);

      const scoreEl = document.createElement('b');
      scoreEl.style.color = '#8ef5cf';
      scoreEl.textContent = `${entry.powerScore} CP`;

      row.append(rankEl, info, scoreEl);
      list.appendChild(row);
    });
    lbView.appendChild(list);
    return;
  }

  // Default Chat & Online Players view
  const map = MAPS[player.mapId];
  const peersInMap = filterPlayersInMap(net.remotePlayers.values(), player.mapId, net.getSelfId() || undefined);
  const titleEl = document.getElementById('onlineMapListTitle');
  if (titleEl) {
    titleEl.textContent = `ผู้เล่นใน ${map.name} (${peersInMap.length + 1} คน)`;
  }

  const listEl = document.getElementById('onlinePlayerList');
  if (listEl) {
    listEl.innerHTML = '';

    const selfRow = document.createElement('div');
    selfRow.className = 'online-player-row';
    selfRow.style.border = isCurrentUserGm() ? '1px solid #ffd659' : '1px solid #ffe285';
    const selfLeft = document.createElement('span');
    selfLeft.textContent = `${isCurrentUserGm() ? '[GM] ' : '★ '}${getCurrentPlayerName()} (คุณ)`;
    selfLeft.style.color = '#ffe594';
    selfLeft.style.fontWeight = '800';
    const selfRight = document.createElement('span');
    selfRight.textContent = `Lv.${player.lv}`;
    selfRight.style.color = '#9be8ff';
    selfRow.append(selfLeft, selfRight);
    listEl.appendChild(selfRow);

    if (peersInMap.length === 0) {
      const empty = document.createElement('div');
      empty.style.fontSize = '11px';
      empty.style.color = '#9eb8d8';
      empty.style.padding = '6px 4px';
      empty.textContent = 'ยังไม่มีผู้เล่นคนอื่นในแมพนี้ ชวนเพื่อนเข้าลิงก์เดียวกันเพื่อเจอกันในแมพได้เลย!';
      listEl.appendChild(empty);
    } else {
      for (const rp of peersInMap) {
        const row = document.createElement('div');
        row.className = 'online-player-row';
        if (rp.isGm) row.style.border = '1px solid rgba(255, 214, 89, 0.7)';
        const left = document.createElement('span');
        left.textContent = `${rp.isGm ? '[GM] ' : rp.isGmail ? '● ' : ''}${rp.name}`;
        left.style.color = rp.isGm ? '#ffd659' : rp.isGmail ? '#7de8ff' : '#e6f1ff';
        left.style.fontWeight = '700';

        const rightWrap = document.createElement('div');
        rightWrap.style.display = 'flex';
        rightWrap.style.alignItems = 'center';
        rightWrap.style.gap = '4px';
        const right = document.createElement('span');
        right.textContent = `Lv.${rp.lv}`;
        right.style.color = '#a8cbe8';
        right.style.fontSize = '10.5px';
        rightWrap.appendChild(right);

        const invBtn = document.createElement('button');
        invBtn.type = 'button';
        invBtn.className = 'map-pill-btn';
        invBtn.style.fontSize = '9.5px';
        invBtn.style.padding = '1px 5px';
        invBtn.textContent = '+ปาร์ตี้';
        invBtn.onclick = () => {
          if (!net.party) net.createParty();
          net.inviteToParty(rp.id);
          toast(`ส่งคำเชิญปาร์ตี้ให้ ${rp.name} แล้ว`);
        };
        rightWrap.appendChild(invBtn);

        row.append(left, rightWrap);
        listEl.appendChild(row);
      }
    }

    const otherMapsWrap = document.createElement('div');
    otherMapsWrap.style.marginTop = '6px';
    otherMapsWrap.style.paddingTop = '6px';
    otherMapsWrap.style.borderTop = '1px dashed rgba(130, 160, 200, 0.25)';
    otherMapsWrap.style.fontSize = '10.5px';
    otherMapsWrap.style.color = '#a8c6e8';
    const summary = MAP_ORDER.map((id) => `${MAPS[id].name}: ${net.mapCounts[id] ?? 0}`).join(' · ');
    otherMapsWrap.textContent = `ทั้งโลก (${net.totalOnline}): ${summary}`;
    listEl.appendChild(otherMapsWrap);
  }

  const chatBox = document.getElementById('chatMessages');
  if (chatBox) {
    chatBox.innerHTML = '';
    if (chatHistory.length === 0) {
      const emptyChat = document.createElement('div');
      emptyChat.style.color = '#86a2c4';
      emptyChat.style.fontSize = '11.5px';
      emptyChat.textContent = 'ยังไม่มีข้อความ พิมพ์ทักทายเพื่อนด้านล่างได้เลย!';
      chatBox.appendChild(emptyChat);
    } else {
      for (const c of chatHistory) {
        const line = document.createElement('div');
        line.className = 'chat-msg';
        const who = document.createElement('b');
        const chTag = c.channel === 'party' ? '[ปาร์ตี้] ' : '';
        who.textContent = `${chTag}${c.isGm && !c.name.startsWith('[GM') ? '[GM] ' : ''}${c.name}: `;
        if (c.isGm) who.style.color = '#ffd659';
        else if (c.channel === 'party') who.style.color = '#8ef5cf';
        const body = document.createElement('span');
        body.textContent = c.text;
        line.append(who, body);
        chatBox.appendChild(line);
      }
      chatBox.scrollTop = chatBox.scrollHeight;
    }
  }
}

function renderGmModal(): void {
  if (!isCurrentUserGm()) return;
  const body = document.getElementById('gmBody');
  if (!body) return;
  body.innerHTML = '';

  // 1. Warp All Maps (GM Bypass)
  const warpSec = document.createElement('div');
  warpSec.className = 'gm-section';
  const warpTitle = document.createElement('div');
  warpTitle.className = 'gm-section-title';
  warpTitle.textContent = 'วาร์ปอิสระทุกแมพ (GM Bypass)';
  const warpGrid = document.createElement('div');
  warpGrid.className = 'gm-btn-grid';
  for (const id of MAP_ORDER) {
    const m = MAPS[id];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = player.mapId === id ? 'upgrade primary' : 'upgrade';
    btn.textContent = `${m.name} (${net.mapCounts[id] ?? 0})`;
    btn.onclick = () => {
      closeAllMapleWindows();
      if (player.mapId !== id) enterMap(id);
    };
    warpGrid.appendChild(btn);
  }
  warpSec.append(warpTitle, warpGrid);
  body.appendChild(warpSec);

  // 2. Character & Dev Tools
  const toolSec = document.createElement('div');
  toolSec.className = 'gm-section';
  const toolTitle = document.createElement('div');
  toolTitle.className = 'gm-section-title';
  toolTitle.textContent = 'คำสั่งผู้พัฒนา (Dev / QA Tools)';
  const toolGrid = document.createElement('div');
  toolGrid.className = 'gm-btn-grid';

  const makeToolBtn = (label: string, onClick: () => void, primary = false) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = primary ? 'upgrade primary' : 'upgrade';
    b.textContent = label;
    b.onclick = onClick;
    toolGrid.appendChild(b);
  };

  const grantLevels = (delta: number) => {
    for (let i = 0; i < delta; i++) {
      player.lv = Math.min(999, player.lv + 1);
      player.atk += 2;
      player.maxHp += 14;
      player.maxMp += 10;
      player.ap += 5;
      player.sp += 1;
    }
    const stats = computeEffectiveStats(player);
    player.hp = stats.maxHp;
    player.mp = stats.maxMp;
    sound.levelUp();
    toast(`GM: ตั้งเลเวลเป็น Lv.${player.lv} (+AP/+SP)`);
    net.sendState(buildLocalWireState(), true, getNetMeta());
    syncHud(true);
    savePlayer();
  };

  makeToolBtn('+1 Level', () => grantLevels(1), true);
  makeToolBtn('+10 Level', () => grantLevels(10));
  makeToolBtn('+1,000 Meso', () => {
    player.coin += 1000;
    sound.pickup(true);
    toast('GM: เพิ่ม +1,000 Meso');
    syncHud(true);
    savePlayer();
  });
  makeToolBtn('+10,000 Meso', () => {
    player.coin += 10000;
    sound.pickup(true);
    toast('GM: เพิ่ม +10,000 Meso');
    syncHud(true);
    savePlayer();
  });
  makeToolBtn('ฟื้นฟู HP/MP เต็ม', () => {
    const st = computeEffectiveStats(player);
    player.hp = st.maxHp;
    player.mp = st.maxMp;
    sound.pickup(true);
    toast('GM: ฟื้นฟู HP & MP เต็มแล้ว');
    syncHud(true);
    savePlayer();
  });
  makeToolBtn('รีเซ็ตคูลดาวน์', () => {
    player.skill1Cooldown = 0;
    player.skill2Cooldown = 0;
    player.skill3Cooldown = 0;
    player.dashCooldown = 0;
    player.feverCooldown = 0;
    toast('GM: รีเซ็ตคูลดาวน์ทั้งหมด');
    syncHud(true);
  });
  makeToolBtn(`ตีบวก +${MAX_STAR_FORCE}★ ทั้งตัว`, () => {
    const slots: EquipSlot[] = ['weapon', 'armor', 'badge', 'ring'];
    for (const s of slots) {
      const itemId = player.equipped[s];
      if (itemId) player.starLevels[itemId] = MAX_STAR_FORCE;
    }
    sound.levelUp();
    toast(`GM: อุปกรณ์ที่สวมใส่ตีบวก +${MAX_STAR_FORCE}★ แล้ว`);
    syncHud(true);
    savePlayer();
  });
  makeToolBtn('ปลดเช็คชื่อ 7 วัน', () => {
    player.dailyUnlockedDay = 7;
    toast('GM: ปลดล็อกรางวัลเช็คชื่อครบ 7 วัน');
    syncHud(true);
    savePlayer();
  });

  toolSec.append(toolTitle, toolGrid);
  body.appendChild(toolSec);

  // 3. Item Spawner
  const spawnSec = document.createElement('div');
  spawnSec.className = 'gm-section';
  const spawnTitle = document.createElement('div');
  spawnTitle.className = 'gm-section-title';
  spawnTitle.textContent = 'เสกไอเทมเข้ากระเป๋า (Item Spawner)';
  const spawnRow = document.createElement('div');
  spawnRow.className = 'chat-form';
  const select = document.createElement('select');
  select.className = 'chat-input';
  for (const item of Object.values(ITEMS)) {
    const opt = document.createElement('option');
    opt.value = item.id;
    opt.textContent = `${item.name} [${item.rarity}]`;
    select.appendChild(opt);
  }
  const spawnBtn = document.createElement('button');
  spawnBtn.type = 'button';
  spawnBtn.className = 'upgrade primary';
  spawnBtn.textContent = 'เสกไอเทม';
  spawnBtn.onclick = () => {
    const itemId = select.value;
    if (ITEMS[itemId]) {
      addItemToInventory(player, itemId, 1, true);
      sound.pickup(true);
      toast(`GM: เสก ${ITEMS[itemId].name} เข้ากระเป๋าแล้ว`);
      syncHud(true);
      savePlayer();
    }
  };
  spawnRow.append(select, spawnBtn);
  spawnSec.append(spawnTitle, spawnRow);
  body.appendChild(spawnSec);

  // 4. Server-wide Announcement
  const annSec = document.createElement('div');
  annSec.className = 'gm-section';
  const annTitle = document.createElement('div');
  annTitle.className = 'gm-section-title';
  annTitle.textContent = 'ประกาศ GM ทั่วทั้งเซิร์ฟเวอร์ (ทุกแมพ)';
  const annForm = document.createElement('form');
  annForm.className = 'chat-form';
  const annInput = document.createElement('input');
  annInput.type = 'text';
  annInput.maxLength = 120;
  annInput.className = 'chat-input';
  annInput.placeholder = 'พิมพ์ประกาศถึงผู้เล่นทุกคน...';
  const annBtn = document.createElement('button');
  annBtn.type = 'submit';
  annBtn.className = 'upgrade primary';
  annBtn.textContent = 'ประกาศ';
  annForm.onsubmit = (ev) => {
    ev.preventDefault();
    if (net.sendGmAnnounce(annInput.value)) {
      annInput.value = '';
      toast('ส่งประกาศ GM ทั่วเซิร์ฟเวอร์แล้ว');
    }
  };
  annForm.append(annInput, annBtn);
  annSec.append(annTitle, annForm);
  body.appendChild(annSec);

  // 5. Server Live Roster
  const rosSec = document.createElement('div');
  rosSec.className = 'gm-section';
  const rosHead = document.createElement('div');
  rosHead.style.display = 'flex';
  rosHead.style.justifyContent = 'space-between';
  rosHead.style.alignItems = 'center';
  const rosTitle = document.createElement('div');
  rosTitle.className = 'gm-section-title';
  rosTitle.textContent = `ผู้เล่นออนไลน์ทั้งเซิร์ฟเวอร์ (${gmRoster.length || net.totalOnline} คน)`;
  const refBtn = document.createElement('button');
  refBtn.type = 'button';
  refBtn.className = 'upgrade';
  refBtn.style.padding = '3px 8px';
  refBtn.style.fontSize = '11px';
  refBtn.textContent = 'รีเฟรช';
  refBtn.onclick = () => net.requestGmRoster();
  rosHead.append(rosTitle, refBtn);

  const rosList = document.createElement('div');
  rosList.className = 'online-list-box';
  rosList.style.maxHeight = '140px';
  for (const r of gmRoster) {
    const row = document.createElement('div');
    row.className = 'online-player-row';
    const left = document.createElement('span');
    left.textContent = `${r.isGm ? '[GM] ' : ''}${r.name}`;
    left.style.color = r.isGm ? '#ffd659' : '#e6f1ff';
    const right = document.createElement('span');
    right.textContent = `${MAPS[r.mapId]?.name || r.mapId} · Lv.${r.lv}`;
    right.style.color = '#9be8ff';
    row.append(left, right);
    rosList.appendChild(row);
  }
  rosSec.append(rosHead, rosList);
  body.appendChild(rosSec);
}

function renderWorldModal(): void {
  const grid = document.getElementById('worldGrid')!;
  grid.innerHTML = '';
  const gmBypass = isCurrentUserGm();
  [...MAP_ORDER, 'arena' as MapId].forEach((id) => {
    const m = MAPS[id];
    const unlocked = gmBypass || player.lv >= m.reqLv;
    const isCurrent = player.mapId === id;
    const countInMap = net.mapCounts[id] ?? 0;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `map-node${isCurrent ? ' current' : ''}`;
    if (id === 'arena') {
      btn.style.gridColumn = '1 / -1';
      btn.style.borderColor = '#d47cff';
    }
    btn.disabled = !unlocked;
    btn.innerHTML = `
      <b>${m.name} (${m.range}) · ${countInMap} คน</b>
      <span>${m.thaiName} — ${m.desc}</span>
      <span style="color:${isCurrent ? '#7dffb2' : unlocked ? '#ffe285' : '#ff8a9c'};font-weight:800">
        ${isCurrent ? 'กำลังอยู่ที่นี่' : unlocked ? (gmBypass && player.lv < m.reqLv ? 'GM วาร์ปอิสระ' : id === 'arena' ? `เข้าสู่ดันเจี้ยนอารีนา (สถิติสูงสุด Wave ${player.bestArenaWave}/5)` : 'คลิกเพื่อวาร์ปทันที') : `ต้องการ Lv.${m.reqLv}`}
      </span>
    `;
    btn.onclick = () => {
      if (!unlocked) return;
      closeAllMapleWindows();
      if (!isCurrent) enterMap(id);
    };
    grid.appendChild(btn);
  });
}

function renderBestiaryModal(): void {
  const grid = document.getElementById('bestiaryGrid')!;
  grid.innerHTML = '';
  MONSTER_BESTIARY.forEach((entry) => {
    const card = document.createElement('div');
    card.className = `bestiary-card tier-${entry.tier}`;

    const badge = document.createElement('span');
    badge.className = `tier-badge ${entry.tier}`;
    badge.textContent = entry.tierLabel;

    const stage = document.createElement('div');
    stage.className = 'bestiary-stage';
    const img = document.createElement('img');
    img.src = entry.spriteUrl;
    img.alt = entry.name;
    img.referrerPolicy = 'no-referrer';
    stage.appendChild(img);

    const title = document.createElement('div');
    title.style.fontSize = '13px';
    title.style.fontWeight = '900';
    title.style.color = '#ffe79e';
    title.textContent = entry.name;

    const realm = document.createElement('div');
    realm.style.fontSize = '11px';
    realm.style.fontWeight = '800';
    realm.style.color = '#8cd6ff';
    realm.textContent = entry.realm;

    const desc = document.createElement('div');
    desc.style.fontSize = '11px';
    desc.style.color = '#cbd8ec';
    desc.style.lineHeight = '1.35';
    desc.textContent = entry.desc;

    const animRow = document.createElement('div');
    animRow.className = 'anim-chip-row';
    entry.animReady.forEach((st) => {
      const chip = document.createElement('span');
      chip.className = 'anim-chip';
      chip.textContent = st;
      animRow.appendChild(chip);
    });

    card.append(badge, stage, title, realm, desc, animRow);
    grid.appendChild(card);
  });
}

function closeNpcModal(): void {
  activeNpc = null;
  npcModal.style.display = 'none';
  if (document.activeElement instanceof HTMLElement) {
    document.activeElement.blur();
  }
}

function renderNpcModal(npc: NpcDef): void {
  const nameEl = document.getElementById('npcName')!;
  const roleEl = document.getElementById('npcRole')!;
  const textEl = document.getElementById('npcText')!;
  const actionsEl = document.getElementById('npcActions')!;

  nameEl.textContent = npc.name;
  roleEl.textContent = npc.title;
  actionsEl.innerHTML = '';

  if (npc.role === 'quest') {
    const q = getActiveQuest(player.questIndex);
    const done = player.questProgress >= q.requiredCount;
    textEl.textContent = done
      ? `ยอดเยี่ยมมากนักผจญภัย! ภารกิจ "${q.title}" สำเร็จแล้ว มารับรางวัลได้เลย!`
      : `ยินดีต้อนรับสู่หมู่บ้านใบเมเปิล! ภารกิจปัจจุบัน: "${q.title}" — ${q.desc} (${player.questProgress}/${q.requiredCount})`;

    const box = document.createElement('div');
    box.className = 'npc-quest-card';
    box.innerHTML = `<div><b>${q.title}</b></div><div>${q.desc}</div><div class="npc-prog">ความคืบหน้า: <b>${player.questProgress}/${q.requiredCount}</b> • รางวัล: ${q.coinReward} Meso · EXP ${q.xpReward} · ยา x${q.potionReward}</div>`;
    actionsEl.appendChild(box);

    if (done) {
      const claimBtn = document.createElement('button');
      claimBtn.type = 'button';
      claimBtn.className = 'upgrade primary';
      claimBtn.textContent = `รับรางวัลภารกิจ (+${q.coinReward} Meso)`;
      claimBtn.onclick = () => {
        const prevPotions = player.potions;
        const reward = claimQuestReward(player);
        if (reward) {
          const gainedPotions = Math.max(0, player.potions - prevPotions);
          if (gainedPotions > 0) addItemToInventory(player, 'red_potion', gainedPotions, false);
          sound.levelUp();
          toast(`สำเร็จภารกิจ! ได้รับ ${reward.coinReward} Meso & EXP ${reward.xpReward}`);
          syncHud(true);
          savePlayer();
          renderNpcModal(npc);
        }
      };
      actionsEl.appendChild(claimBtn);
    }
  } else if (npc.role === 'shop') {
    textEl.textContent = `สวัสดีจ้า! มี Meso ${player.coin} เหรียญ — พักผ่อนฟรี หรือเลือกซื้อยา มานา และคัมภีร์เสริมดาวได้เลย!`;
    const stats = computeEffectiveStats(player);

    const healBtn = document.createElement('button');
    healBtn.type = 'button';
    healBtn.className = 'upgrade primary';
    healBtn.textContent = 'พักผ่อนฟื้นฟู HP & MP เต็ม (ฟรี)';
    healBtn.onclick = () => {
      player.hp = stats.maxHp;
      player.mp = stats.maxMp;
      sound.pickup(true);
      toast('ฟื้นฟูพลังชีวิตและมานาจนเต็มแล้ว!');
      syncHud(true);
      savePlayer();
    };
    actionsEl.appendChild(healBtn);

    const shopGrid = document.createElement('div');
    shopGrid.style.display = 'grid';
    shopGrid.style.gridTemplateColumns = '1fr 1fr';
    shopGrid.style.gap = '6px';
    shopGrid.style.maxHeight = '210px';
    shopGrid.style.overflowY = 'auto';

    SHOP_CATALOG.forEach((entry) => {
      const def = ITEMS[entry.itemId];
      if (!def) return;
      const locked = Boolean(entry.reqLv && player.lv < entry.reqLv);
      const buyBtn = document.createElement('button');
      buyBtn.type = 'button';
      buyBtn.className = 'upgrade';
      buyBtn.style.fontSize = '11px';
      buyBtn.style.padding = '6px 8px';
      buyBtn.disabled = locked || player.coin < entry.price;
      buyBtn.textContent = locked
        ? `${def.name} (Lv.${entry.reqLv})`
        : `${def.name} (${entry.price})`;
      buyBtn.onclick = () => {
        const res = buyShopItem(player, entry.itemId);
        sound.pickup(res.ok);
        toast(res.msg);
        syncHud(true);
        renderNpcModal(npc);
        savePlayer();
      };
      shopGrid.appendChild(buyBtn);
    });
    actionsEl.appendChild(shopGrid);
  } else if (npc.role === 'forge') {
    textEl.textContent = `ข้าคือช่างตีเหล็กบรอนซ์! นำวัตถุดิบจากมอนสเตอร์มาหลอมสร้างอาวุธ เครื่องประดับ และคัมภีร์ระดับสูงได้ที่นี่ (Meso: ${player.coin})`;

    const forgeList = document.createElement('div');
    forgeList.style.display = 'flex';
    forgeList.style.flexDirection = 'column';
    forgeList.style.gap = '6px';
    forgeList.style.maxHeight = '210px';
    forgeList.style.overflowY = 'auto';

    CRAFT_RECIPES.forEach((rec) => {
      const outDef = ITEMS[rec.resultItemId];
      const check = canCraftRecipe(player, rec);
      const matsTxt = rec.materials
        .map((m) => `${ITEMS[m.itemId]?.name} ${getItemQty(player, m.itemId)}/${m.qty}`)
        .join(' · ');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = check.ok ? 'upgrade primary' : 'upgrade';
      btn.style.fontSize = '11.5px';
      btn.style.textAlign = 'left';
      btn.disabled = !check.ok;
      btn.textContent = `${outDef?.name} (${rec.coinCost} Meso) — ${matsTxt}`;
      btn.onclick = () => {
        const res = craftRecipe(player, rec.id);
        if (res.ok) sound.craft();
        toast(res.msg);
        syncHud(true);
        renderNpcModal(npc);
        savePlayer();
      };
      forgeList.appendChild(btn);
    });
    actionsEl.appendChild(forgeList);

    const sfOpenBtn = document.createElement('button');
    sfOpenBtn.type = 'button';
    sfOpenBtn.className = 'upgrade';
    sfOpenBtn.textContent = 'เปิดหน้าต่างตีบวก Star Force (สูงสุด 12★)';
    sfOpenBtn.onclick = () => {
      closeNpcModal();
      equipTab = 'gear';
      openMapleWindow('equip');
    };
    actionsEl.appendChild(sfOpenBtn);
  } else {
    const cls = getAdventurerClass(player.lv, player.job);
    textEl.textContent = `ข้าคืออัศวินไคร์ คลาสปัจจุบันของเจ้าคือ "${cls}" (Lv.${player.lv}) เปลี่ยนสายอาชีพที่ Lv.3+ หรือเข้าท้าทายสมรภูมิ Maple Arena!`;

    if (player.lv >= 3) {
      const jobRow = document.createElement('div');
      jobRow.style.display = 'flex';
      jobRow.style.gap = '6px';
      (['warrior', 'ranger', 'mage'] as JobId[]).forEach((jid) => {
        const def = JOB_DEFS[jid];
        const jBtn = document.createElement('button');
        jBtn.type = 'button';
        jBtn.className = player.job === jid ? 'upgrade primary' : 'upgrade';
        jBtn.style.flex = '1';
        jBtn.style.fontSize = '11px';
        jBtn.disabled = player.job === jid;
        jBtn.textContent = player.job === jid ? `${def.name} ✓` : `สาย ${def.name}`;
        jBtn.onclick = () => {
          const res = chooseJob(player, jid);
          if (res.ok) sound.levelUp();
          toast(res.msg);
          net.sendState(buildLocalWireState(), true, getNetMeta());
          syncHud(true);
          renderNpcModal(npc);
          savePlayer();
        };
        jobRow.appendChild(jBtn);
      });
      actionsEl.appendChild(jobRow);
    }

    (['greenfield', 'ember', 'frostpeak', 'citadel', 'arena'] as MapId[]).forEach((id) => {
      const m = MAPS[id];
      const unlocked = isCurrentUserGm() || player.lv >= m.reqLv;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = unlocked ? 'upgrade primary' : 'upgrade';
      btn.disabled = !unlocked;
      btn.textContent = unlocked
        ? id === 'arena'
          ? `ท้าทาย Maple Arena Boss Rush (Wave 1–5)`
          : `วาปไป ${m.name} (${m.range})`
        : `${m.name} (ต้องการ Lv.${m.reqLv})`;
      btn.onclick = () => {
        closeNpcModal();
        enterMap(id);
      };
      actionsEl.appendChild(btn);
    });
  }
}

function openNpcModal(npc: NpcDef): void {
  closeAllMapleWindows();
  activeNpc = npc;
  clearInputs();
  sound.npc();
  renderNpcModal(npc);
  npcModal.style.display = 'flex';
}

function handleEnemyDefeated(e: Enemy, knockDir: number, stats: ReturnType<typeof computeEffectiveStats>): void {
  e.alive = false;
  e.koTimer = 0.35;
  e.vx = knockDir * 130;
  e.vy = -170;
  player.kills += 1;
  if (e.boss) {
    player.bossKills += 1;
    if (player.dailyUnlockedDay < 7) player.dailyUnlockedDay += 1;
  }

  // Party Co-op XP bonus (+10% per party member currently in the same map)
  const selfId = net.getSelfId();
  const partyInMap = net.party
    ? net.party.members.filter((m) => m.id !== selfId && m.mapId === player.mapId).length
    : 0;
  const partyBonus = 1 + Math.min(0.4, partyInMap * 0.1);

  player.xp += Math.round(e.xpReward * stats.xpMultiplier * partyBonus);
  player.coin += Math.round(e.coinReward * stats.mesoMult);

  drops.push({
    id: dropIdSeq++,
    x: e.x + e.w / 2 - 8,
    y: e.y + e.h / 2 - 8,
    vx: (Math.random() - 0.5) * 90,
    vy: -220,
    type: e.boss ? 'gem' : Math.random() < 0.16 ? 'potion' : 'coin',
    value: e.boss ? 12 : 2,
    ttl: 20,
  });

  const loot = getEnemyDropLoot(e);
  drops.push({
    id: dropIdSeq++,
    x: e.x + e.w / 2,
    y: e.y + e.h / 2 - 10,
    vx: (Math.random() - 0.5) * 110,
    vy: -240,
    type: 'item',
    value: 1,
    itemId: loot.etcItemId,
    ttl: 24,
  });

  if (loot.bonusItemId) {
    drops.push({
      id: dropIdSeq++,
      x: e.x + e.w / 2 + 8,
      y: e.y + e.h / 2 - 10,
      vx: (Math.random() - 0.5) * 120,
      vy: -260,
      type: 'item',
      value: 1,
      itemId: loot.bonusItemId,
      ttl: 28,
    });
  }

  const qDone = recordKillForQuest(player, e.boss ? e.name : undefined);
  if (qDone) {
    toast('ภารกิจสำเร็จ! กลับไปส่งเควสกับผู้เฒ่าเมเปิลได้');
  } else if (e.boss) {
    toast(`ปราบบอส ${e.name} สำเร็จ! +${Math.round(e.coinReward * stats.mesoMult)} Meso`);
  }

  const leveled = applyXpAndLevelUp(player);
  if (leveled > 0) {
    const newStats = computeEffectiveStats(player);
    player.hp = newStats.maxHp;
    player.mp = newStats.maxMp;
    sound.levelUp();
    document.getElementById('levelmsg')!.textContent =
      `เลเวล ${player.lv} • รับ +${leveled * 5} AP & +${leveled} SP! • คลาส: ${getAdventurerClass(player.lv, player.job)}`;
    levelupModal.style.display = 'flex';
    spawnParticles(player.x + player.w / 2, player.y + 20, 24, '#ffe570', 180, 140);
    toast(`LEVEL UP! Lv.${player.lv} (+5 AP, +1 SP)`);
  }
}

function performHitSweep(
  reachForward: number,
  dmgMultiplier: number,
  isSkill: boolean,
  options?: { isUltimate?: boolean; omnidirectional?: boolean }
): void {
  const stats = computeEffectiveStats(player);
  const range = options?.omnidirectional
    ? { l: player.x - reachForward * 0.65, r: player.x + player.w + reachForward * 0.65 }
    : player.face > 0
      ? { l: player.x + 4, r: player.x + reachForward }
      : { l: player.x + player.w - reachForward, r: player.x + player.w - 4 };

  let hits = 0;
  let killsNow = 0;

  for (const e of enemies) {
    if (!e.alive) continue;
    const hitX = e.x + e.w > range.l && e.x < range.r;
    const hitY = Math.abs(e.y + e.h / 2 - (player.y + player.h / 2)) < (isSkill ? 110 : 76);
    if (!hitX || !hitY) continue;

    player.comboCount = Math.min(999, (player.comboCount || 0) + 1);
    player.comboTimer = 4.2;

    const isCrit = isSkill || Math.random() < stats.critChance;
    const comboMult = stats.skillDmgMult;
    const dmg = Math.round(stats.atk * dmgMultiplier * comboMult * (isCrit ? 1.55 : 1) + Math.random() * 2);
    e.hp -= dmg;
    e.hitFlash = 0.09;
    e.dir = player.face > 0 ? -1 : 1;
    e.x += player.face * (e.boss ? 8 : isSkill ? 24 : 16);
    hits += 1;

    if (options?.isUltimate) {
      if (player.job === 'mage') {
        e.burnTimer = 4;
        e.burnDps = Math.max(4, Math.round(stats.atk * 0.45));
        addFloatingText(e.x + e.w / 2, e.y - 22, 'BURN!', '#ff7d3b', 0.95);
      } else if (player.job === 'ranger') {
        e.slowTimer = 4;
        addFloatingText(e.x + e.w / 2, e.y - 22, 'FROST SLOW!', '#7de8ff', 0.95);
      } else {
        e.stunTimer = 2.2;
        addFloatingText(e.x + e.w / 2, e.y - 22, 'STUN!', '#ffe270', 0.95);
      }
    }

    addFloatingText(
      e.x + e.w / 2,
      e.y - 6,
      isCrit ? `CRIT -${dmg}!` : `-${dmg}`,
      options?.isUltimate ? '#e08aff' : isSkill ? '#ffca59' : isCrit ? '#ffe359' : '#ffffff',
      options?.isUltimate ? 1.35 : isCrit ? 1.25 : 1.0
    );
    spawnParticles(
      e.x + e.w / 2,
      e.y + e.h / 2,
      isCrit ? 12 : 7,
      options?.isUltimate ? '#c77dff' : isSkill ? '#ffb838' : isCrit ? '#ffe359' : '#9cf4ff',
      140,
      260
    );

    if (e.hp <= 0) {
      killsNow += 1;
      handleEnemyDefeated(e, player.face, stats);
    }
  }

  if (hits > 0) {
    hitstopTimer = killsNow > 0 ? 0.05 : 0.03;
    trauma = Math.min(1, trauma + (killsNow > 0 ? 0.45 : 0.25));
    if (killsNow > 0) sound.kill();
    else sound.hit(false);
    syncHud(true);
    savePlayer();
  }
}

function triggerAttack(): void {
  if (attackCooldown > 0 || activeNpc || activeWin) return;
  attackTimer = 0.24;
  attackCooldown = player.job === 'ranger' ? 0.23 : 0.28;
  sound.slash();
  net.sendState(buildLocalWireState(), true, getNetMeta());
  const pal = getJobVfxPalette(player.job);
  const fxX = player.x + player.w / 2 + player.face * 30;
  const fxY = player.y + 24;
  spawnParticles(fxX, fxY, 5, pal.slashOuter, 125, 90);
  spawnParticles(fxX, fxY, 3, pal.slashCore, 150, 70);
  const reach = player.job === 'ranger' ? 148 : 108;
  performHitSweep(reach, 1.0, false);
}

function triggerSkill1(): void {
  if (phase !== 'playing' || activeNpc || activeWin) return;
  if (player.skill1Cooldown > 0) {
    toast(`คลื่นดาบเมเปิลกำลังคูลดาวน์ (${Math.ceil(player.skill1Cooldown)}s)`);
    return;
  }
  const info = getSkillInfo(player, 'slash');
  if (player.mp < info.mpCost) {
    toast(`มานาไม่พอ (ต้องการ ${info.mpCost} MP)`);
    return;
  }
  player.mp -= info.mpCost;
  player.skill1Cooldown = info.cooldown;
  skill1Timer = 0.36;
  attackCooldown = 0.28;
  sound.levelUp();
  net.sendState(buildLocalWireState(), true, getNetMeta());
  const pal = getJobVfxPalette(player.job);
  spawnParticles(player.x + player.w / 2 + player.face * 36, player.y + 26, 12, pal.skill1Outer, 165, 110);
  spawnParticles(player.x + player.w / 2 + player.face * 44, player.y + 24, 6, pal.skill1Core, 190, 80);
  performHitSweep(170, info.dmgMult, true);
  syncHud(true);
}

function triggerSkill2(): void {
  if (phase !== 'playing' || activeNpc || activeWin) return;
  if (player.skill2Cooldown > 0) {
    toast(`พรเมเปิลกำลังคูลดาวน์ (${Math.ceil(player.skill2Cooldown)}s)`);
    return;
  }
  const info = getSkillInfo(player, 'blessing');
  if (player.mp < info.mpCost) {
    toast(`มานาไม่พอ (ต้องการ ${info.mpCost} MP)`);
    return;
  }
  player.mp -= info.mpCost;
  player.skill2Cooldown = info.cooldown;
  player.blessingTimer = info.duration;
  skill2Timer = 0.75;
  sound.levelUp();
  net.sendState(buildLocalWireState(), true, getNetMeta());
  spawnParticles(player.x + player.w / 2, player.y + 24, 18, '#ffe270', 140, 80);
  addFloatingText(player.x + player.w / 2, player.y - 12, 'MAPLE BLESSING!', '#ffe270', 1.1);
  toast(`เปิดใช้พรเมเปิล! เพิ่มพลังโจมตี + ความเร็ว ${info.duration} วิ`);
  syncHud(true);
}

function triggerSkill3(): void {
  if (phase !== 'playing' || activeNpc || activeWin) return;
  if (player.skill3Cooldown > 0) {
    toast(`ท่าไม้ตายกำลังคูลดาวน์ (${Math.ceil(player.skill3Cooldown)}s)`);
    return;
  }
  const info = getSkillInfo(player, 'ultimate');
  if (player.mp < info.mpCost) {
    toast(`มานาไม่พอ (ต้องการ ${info.mpCost} MP)`);
    return;
  }
  player.mp -= info.mpCost;
  player.skill3Cooldown = info.cooldown;
  skill3Timer = 0.72;
  attackCooldown = 0.34;
  sound.ultimate();
  net.sendState(buildLocalWireState(), true, getNetMeta());
  const pal = getJobVfxPalette(player.job);
  const fxColor = JOB_DEFS[player.job]?.accentColor || pal.ultPrimary;
  spawnParticles(player.x + player.w / 2, player.y + 22, 18, pal.ultPrimary, 210, 120);
  spawnParticles(player.x + player.w / 2 + player.face * 36, player.y + 20, 12, pal.ultSecondary, 230, 100);
  addFloatingText(player.x + player.w / 2, player.y - 38, `${info.label.toUpperCase()}!`, fxColor, 1.25);
  performHitSweep(220, info.dmgMult, true, {
    isUltimate: true,
    omnidirectional: player.job === 'mage' || player.job === 'beginner',
  });
  syncHud(true);
}

function triggerDash(): void {
  if (phase !== 'playing' || activeNpc || activeWin) return;
  if (player.dashCooldown > 0) {
    toast(`พุ่งตัวหลบกำลังคูลดาวน์ (${player.dashCooldown.toFixed(1)}s)`);
    return;
  }
  player.dashCooldown = 2.2;
  player.dashTimer = 0.18;
  player.invuln = Math.max(player.invuln, 0.26);
  player.onLadder = false;
  sound.dash();
  spawnParticles(player.x + player.w / 2, player.y + player.h / 2, 10, '#80f3ff', 130, 80);
  syncHud(true);
}

function handleInteract(): boolean {
  if (phase !== 'playing') return false;
  if (activeNpc) {
    closeNpcModal();
    return true;
  }
  if (nearNpc) {
    openNpcModal(nearNpc);
    return true;
  }
  if (nearPortal) {
    const check = canUsePortal(nearPortal, player.lv);
    if (!check.allowed && !isCurrentUserGm()) {
      toast(check.reason || 'เลเวลยังไม่ถึง');
      return true;
    }
    enterMap(nearPortal.targetMap, nearPortal.targetPortalId);
    return true;
  }
  return false;
}

function syncHud(force = false): void {
  const m = MAPS[player.mapId];
  const stats = computeEffectiveStats(player);
  const xpNeed = needXp(player.lv);
  const q = getActiveQuest(player.questIndex);
  const aliveEnemies = enemies.filter((e) => e.alive);
  const aliveCount = aliveEnemies.length;
  const eventCount = getClaimableEventCount(player) + getClaimableAchievementCount(player);
  const unspentCount = (player.ap || 0) + (player.sp || 0);
  const questDone = player.questProgress >= q.requiredCount;
  const activeBoss = aliveEnemies.find((e) => e.boss || e.monsterTier === 'miniboss' || e.monsterTier === 'worldboss');

  const cd1 = Math.ceil(player.skill1Cooldown);
  const cd2 = Math.ceil(player.skill2Cooldown);
  const cd3 = Math.ceil(player.skill3Cooldown);
  const cdDash = Math.ceil(player.dashCooldown);
  const key = `${Math.ceil(player.hp)}/${stats.maxHp}|${Math.ceil(player.mp)}/${stats.maxMp}|${player.lv}|${player.xp}|${player.coin}|${stats.atk}|${stats.def}|${player.job}|${player.activeTitle || ''}|${unspentCount}|${player.potions}|${player.kills}|${player.mapId}|${player.tier}|${aliveCount}|${activeBoss ? Math.ceil(activeBoss.hp) : 0}|${arenaWave}|${arenaCleared}|${player.comboCount}|${player.questIndex}|${player.questProgress}|${nearPortal?.id || ''}|${nearNpc?.id || ''}|${eventCount}|${player.unseenBagCount}|${cd1}|${cd2}|${cd3}|${cdDash}|${player.feverTimer > 0}`;
  if (!force && key === lastHudKey) return;
  lastHudKey = key;

  document.body.dataset.map = player.mapId;
  document.body.dataset.tier = String(player.tier);
  document.body.dataset.aliveEnemies = String(aliveCount);
  document.body.dataset.nearPortal = nearPortal ? nearPortal.id : '';
  document.body.dataset.nearNpc = nearNpc ? nearNpc.id : '';

  document.getElementById('classline')!.textContent = getAdventurerClass(player.lv, player.job);
  document.getElementById('zoneShort')!.textContent = m.thaiName;
  document.getElementById('hp')!.textContent = `${Math.ceil(player.hp)}/${stats.maxHp}`;
  (document.getElementById('hpbar') as HTMLElement).style.width = `${Math.max(0, Math.min(100, (100 * player.hp) / stats.maxHp))}%`;
  document.getElementById('mp')!.textContent = `${Math.ceil(player.mp)}/${stats.maxMp}`;
  (document.getElementById('mpbar') as HTMLElement).style.width = `${Math.max(0, Math.min(100, (100 * player.mp) / stats.maxMp))}%`;
  document.getElementById('atk')!.textContent = String(stats.atk);
  document.getElementById('def')!.textContent = String(stats.def);
  document.getElementById('crit')!.textContent = `${Math.round(stats.critChance * 100)}%`;
  document.getElementById('lv')!.textContent = String(player.lv);
  document.getElementById('xp')!.textContent = `${player.xp}/${xpNeed}`;
  (document.getElementById('expbar') as HTMLElement).style.width = `${Math.min(100, (100 * player.xp) / xpNeed)}%`;
  document.getElementById('coin')!.textContent = String(player.coin);
  document.getElementById('kills')!.textContent = String(player.kills);
  document.getElementById('potions')!.textContent = String(player.potions);
  document.getElementById('mapname')!.textContent = m.name;

  const titleChip = document.getElementById('titleChip') as HTMLElement;
  if (titleChip) {
    if (player.activeTitle && TITLE_DEFS[player.activeTitle]) {
      titleChip.textContent = TITLE_DEFS[player.activeTitle].name;
      titleChip.style.display = 'inline-block';
    } else {
      titleChip.style.display = 'none';
    }
  }

  const feverChip = document.getElementById('feverChip') as HTMLElement;
  feverChip.style.display = player.feverTimer > 0 ? 'inline-block' : 'none';

  document.getElementById('questMini')!.textContent = questDone
    ? `ภารกิจ: ${q.title} (พร้อมส่ง!)`
    : `ภารกิจ: ${q.title} (${player.questProgress}/${q.requiredCount})`;

  const eventBadge = document.getElementById('eventBadge')!;
  eventBadge.textContent = String(eventCount);
  eventBadge.classList.toggle('show', eventCount > 0);

  const bagBadge = document.getElementById('bagBadge')!;
  bagBadge.textContent = String(player.unseenBagCount);
  bagBadge.classList.toggle('show', player.unseenBagCount > 0);

  const equipBadge = document.getElementById('equipBadge');
  if (equipBadge) {
    equipBadge.textContent = String(unspentCount);
    equipBadge.classList.toggle('show', unspentCount > 0);
  }

  const questBadge = document.getElementById('questBadge')!;
  questBadge.classList.toggle('show', questDone);

  const cd1El = document.getElementById('skill1Cd')!;
  cd1El.textContent = cd1 > 0 ? `${cd1}s` : '';
  cd1El.classList.toggle('active', cd1 > 0);

  const cd2El = document.getElementById('skill2Cd')!;
  cd2El.textContent = cd2 > 0 ? `${cd2}s` : '';
  cd2El.classList.toggle('active', cd2 > 0);

  const s3Label = document.getElementById('skill3Label');
  if (s3Label) s3Label.textContent = player.job === 'mage' ? 'อุกกาบาต' : player.job === 'ranger' ? 'พายุศร' : player.job === 'warrior' ? 'ฟันพสุธา' : 'ไม้ตาย';
  const cd3El = document.getElementById('skill3Cd');
  if (cd3El) {
    cd3El.textContent = cd3 > 0 ? `${cd3}s` : '';
    cd3El.classList.toggle('active', cd3 > 0);
  }

  const dashCdEl = document.getElementById('dashCd');
  if (dashCdEl) {
    dashCdEl.textContent = cdDash > 0 ? `${cdDash}s` : '';
    dashCdEl.classList.toggle('active', cdDash > 0);
  }

  const arenaHudChip = document.getElementById('arenaHudChip');
  if (arenaHudChip) {
    if (player.mapId === 'arena') {
      arenaHudChip.style.display = 'block';
      arenaHudChip.textContent = arenaCleared
        ? 'Maple Arena เคลียร์ครบทั้ง 5 เวฟแล้ว! ✓'
        : `Arena Wave ${arenaWave}/5 · ศัตรูเหลือ ${aliveCount} ตัว`;
    } else {
      arenaHudChip.style.display = 'none';
    }
  }

  const bossHudBar = document.getElementById('bossHudBar');
  if (bossHudBar) {
    if (activeBoss) {
      bossHudBar.style.display = 'flex';
      document.getElementById('bossHudName')!.textContent = activeBoss.name;
      document.getElementById('bossHudHp')!.textContent = `${Math.max(0, Math.ceil(activeBoss.hp))}/${activeBoss.maxHp}`;
      (document.getElementById('bossHudFill') as HTMLElement).style.width = `${Math.max(0, Math.min(100, (100 * activeBoss.hp) / activeBoss.maxHp))}%`;
    } else {
      bossHudBar.style.display = 'none';
    }
  }

  const comboChip = document.getElementById('comboChip');
  if (comboChip) {
    if (player.comboCount >= 2 && player.comboTimer > 0) {
      comboChip.style.display = 'block';
      comboChip.textContent = `${player.comboCount} HIT COMBO!`;
    } else {
      comboChip.style.display = 'none';
    }
  }

  townBtn.style.display = player.mapId === 'town' ? 'none' : 'inline-flex';
  if (nearNpc) {
    interactBtn.disabled = false;
    interactBtn.classList.add('ready-glow');
    interactLabel.textContent = `คุย: ${nearNpc.name}`;
  } else if (nearPortal) {
    interactBtn.disabled = false;
    interactBtn.classList.add('ready-glow');
    interactLabel.textContent = `วาป: ${MAPS[nearPortal.targetMap].name}`;
  } else {
    interactBtn.disabled = true;
    interactBtn.classList.remove('ready-glow');
    interactLabel.textContent = 'NPC / วาป';
  }
}

function updateAmbient(dtSec: number): void {
  for (const ap of ambientParticles) {
    ap.x += ap.vx * dtSec;
    ap.y += ap.vy * dtSec;
    if (ap.x < -20) ap.x = viewW + 15;
    if (ap.y > viewH + 20) {
      ap.y = -15;
      ap.x = Math.random() * viewW;
    }
  }
}

function updateSimulation(dtSec: number): void {
  const map = MAPS[player.mapId];
  simTime += dtSec;
  updateAmbient(dtSec);
  stepRemotePlayers(net.remotePlayers, dtSec);
  if (localChatTimer > 0) {
    localChatTimer = Math.max(0, localChatTimer - dtSec);
    if (localChatTimer === 0) localChatText = '';
  }

  if (trauma > 0) trauma = Math.max(0, trauma - dtSec * 2.4);

  if (phase === 'title') {
    cam = (Math.sin(simTime * 0.25) * 0.5 + 0.5) * Math.max(0, map.width - viewW);
    return;
  }

  if (phase !== 'playing' || activeNpc || activeWin) return;

  if (hitstopTimer > 0) {
    hitstopTimer = Math.max(0, hitstopTimer - dtSec);
    return;
  }

  // Cooldowns, MP Regen, Dash & Buff Timers
  const statsNow = computeEffectiveStats(player);
  player.mp = Math.min(statsNow.maxMp, player.mp + (2.5 + Math.floor(statsNow.maxMp * 0.02)) * dtSec);

  if (attackTimer > 0) attackTimer = Math.max(0, attackTimer - dtSec);
  if (attackCooldown > 0) attackCooldown = Math.max(0, attackCooldown - dtSec);
  if (skill1Timer > 0) skill1Timer = Math.max(0, skill1Timer - dtSec);
  if (skill2Timer > 0) skill2Timer = Math.max(0, skill2Timer - dtSec);
  if (skill3Timer > 0) skill3Timer = Math.max(0, skill3Timer - dtSec);
  if (player.skill1Cooldown > 0) player.skill1Cooldown = Math.max(0, player.skill1Cooldown - dtSec);
  if (player.skill2Cooldown > 0) player.skill2Cooldown = Math.max(0, player.skill2Cooldown - dtSec);
  if (player.skill3Cooldown > 0) player.skill3Cooldown = Math.max(0, player.skill3Cooldown - dtSec);
  if (player.dashCooldown > 0) player.dashCooldown = Math.max(0, player.dashCooldown - dtSec);
  if (player.dashTimer > 0) player.dashTimer = Math.max(0, player.dashTimer - dtSec);
  if (player.comboTimer > 0) {
    player.comboTimer = Math.max(0, player.comboTimer - dtSec);
    if (player.comboTimer === 0) player.comboCount = 0;
  }
  if (player.blessingTimer > 0) player.blessingTimer = Math.max(0, player.blessingTimer - dtSec);
  if (player.syrupTimer > 0) player.syrupTimer = Math.max(0, player.syrupTimer - dtSec);
  if (player.feverTimer > 0) player.feverTimer = Math.max(0, player.feverTimer - dtSec);
  if (player.feverCooldown > 0) player.feverCooldown = Math.max(0, player.feverCooldown - dtSec);
  if (player.invuln > 0) player.invuln = Math.max(0, player.invuln - dtSec);
  if (player.dropThroughTimer > 0) player.dropThroughTimer = Math.max(0, player.dropThroughTimer - dtSec);
  if (player.coyoteTimer > 0) player.coyoteTimer = Math.max(0, player.coyoteTimer - dtSec);
  if (player.jumpBufferTimer > 0) player.jumpBufferTimer = Math.max(0, player.jumpBufferTimer - dtSec);

  player.scaleX += (1 - player.scaleX) * Math.min(1, dtSec * 14);
  player.scaleY += (1 - player.scaleY) * Math.min(1, dtSec * 14);

  nearNpc = findNearestNpc(player.x, player.y, player.w, player.h, map.npcs);
  nearPortal = findNearestPortal(player.x, player.y, player.w, player.h, map.portals);

  if (justPressed.interact) {
    justPressed.interact = false;
    if (handleInteract()) return;
  }
  if (justPressed.up && nearPortal) {
    justPressed.up = false;
    if (handleInteract()) return;
  }
  justPressed.up = false;

  if (justPressed.jump) {
    justPressed.jump = false;
    if (held.down && player.onGround && player.tier > 0) {
      player.dropThroughTimer = 0.24;
      player.onGround = false;
      player.y += 4;
      player.vy = 90;
    } else {
      player.jumpBufferTimer = 0.12;
    }
  }

  const ladder = findOverlapLadder(player.x, player.y, player.w, player.h, map.ladders);
  if (ladder && (held.up || held.down) && !nearPortal && player.dashTimer <= 0) {
    player.onLadder = true;
    player.vx = 0;
    player.vy = 0;
    player.x = ladder.x + ladder.w / 2 - player.w / 2;
    if (held.up) player.y -= 170 * dtSec;
    if (held.down) player.y += 170 * dtSec;
    player.walkDist += 170 * dtSec;
    if (player.y + player.h <= ladder.topY) {
      player.y = ladder.topY - player.h;
      player.onLadder = false;
      player.onGround = true;
    } else if (player.y + player.h >= ladder.bottomY) {
      player.y = ladder.bottomY - player.h;
      player.onLadder = false;
      player.onGround = true;
    }
  } else {
    if (!ladder) player.onLadder = false;
  }

  if (!player.onLadder) {
    if (player.dashTimer > 0) {
      player.vx = player.face * 540;
      if (Math.random() < 0.45) {
        spawnParticles(player.x + player.w / 2, player.y + player.h / 2, 1, '#7de8ff', 40, 20);
      }
    } else {
      const moveSpeed = statsNow.moveSpeed;
      player.vx = 0;
      if (held.left) {
        player.vx = -moveSpeed;
        player.face = -1;
      }
      if (held.right) {
        player.vx = moveSpeed;
        player.face = 1;
      }
    }
    player.x = Math.max(12, Math.min(map.width - player.w - 12, player.x + player.vx * dtSec));
    if (player.onGround) {
      player.walkDist += Math.abs(player.vx) * dtSec;
      if (Math.abs(player.vx) > 80) {
        const stepBucket = Math.floor(player.walkDist / 44);
        if (stepBucket !== lastFootstepBucket) {
          lastFootstepBucket = stepBucket;
          spawnParticles(
            player.x + player.w / 2 - player.face * 8,
            player.y + player.h - 2,
            2,
            '#d9cbb8',
            38,
            130,
            3.6
          );
        }
      }
    }

    if (player.jumpBufferTimer > 0 && (player.onGround || player.coyoteTimer > 0)) {
      player.vy = -670;
      player.onGround = false;
      player.coyoteTimer = 0;
      player.jumpBufferTimer = 0;
      player.scaleX = 0.84;
      player.scaleY = 1.18;
      sound.jump();
      spawnParticles(player.x + player.w / 2, player.y + player.h, 5, '#e8f5ff', 70, 120);
    }

    if (!held.jump && !held.up && player.vy < -560) {
      player.vy = -560;
    }

    const prevBottom = player.y + player.h;
    player.vy = Math.min(820, player.vy + 1680 * dtSec);
    const nextBottom = prevBottom + player.vy * dtSec;

    const wasGround = player.onGround;
    const col = resolvePlatformCollision(
      prevBottom,
      nextBottom,
      player.x,
      player.w,
      player.h,
      player.vy,
      map.floorY,
      map.platforms,
      player.dropThroughTimer > 0
    );
    player.y = col.y;
    player.vy = col.vy;
    player.onGround = col.onGround;
    player.tier = col.tier;

    if (player.onGround) {
      player.coyoteTimer = 0.1;
      if (!wasGround) {
        player.scaleX = 1.2;
        player.scaleY = 0.82;
      }
    }
  } else if (player.jumpBufferTimer > 0) {
    player.onLadder = false;
    player.vy = -580;
    player.jumpBufferTimer = 0;
    sound.jump();
  }

  if (held.attack || justPressed.attack) {
    justPressed.attack = false;
    triggerAttack();
  }

  // Smooth pet follower & Arena wave progression
  if (player.equippedPet && PET_DEFS[player.equippedPet]) {
    const targetPetX = player.x + (player.face > 0 ? -30 : player.w + 30);
    const targetPetY = player.y + player.h - 18;
    if (!petPos) {
      petPos = { x: targetPetX, y: targetPetY };
    } else {
      petPos.x += (targetPetX - petPos.x) * Math.min(1, dtSec * 8);
      petPos.y += (targetPetY - petPos.y) * Math.min(1, dtSec * 8);
    }
  } else {
    petPos = null;
  }

  if (player.mapId === 'arena') {
    if (!arenaCleared && enemies.length === 0) {
      if (arenaIntermissionTimer <= 0) {
        const cfg = getArenaWaveConfig(arenaWave);
        player.coin += cfg.rewardCoin;
        player.xp += cfg.rewardXp;
        if (cfg.rewardItemId) addItemToInventory(player, cfg.rewardItemId, 1, true);
        player.bestArenaWave = Math.max(player.bestArenaWave, arenaWave);
        applyXpAndLevelUp(player);
        sound.levelUp();
        if (arenaWave >= 5) {
          arenaCleared = true;
          toast(`พิชิต Maple Arena ทั้ง 5 เวฟสำเร็จ! +${cfg.rewardCoin} Meso!`);
        } else {
          toast(`ผ่านเวฟ ${arenaWave}! +${cfg.rewardCoin} Meso · เตรียมรับเวฟถัดไป...`);
          arenaWave += 1;
          arenaIntermissionTimer = 1.6;
        }
        savePlayer();
        syncHud(true);
      } else {
        arenaIntermissionTimer = Math.max(0, arenaIntermissionTimer - dtSec);
        if (arenaIntermissionTimer === 0 && !arenaCleared) {
          spawnArenaWave(arenaWave);
        }
      }
    }
  } else {
    const spawned = updateMapRespawns(player.mapId, enemies, mapSpawns[player.mapId], dtSec, false);
    for (const s of spawned) {
      spawnParticles(s.x + s.w / 2, s.y + s.h / 2, 8, '#b5f5ff', 80, 90);
    }
  }

  const stats = computeEffectiveStats(player);
  burnTextAcc += dtSec;
  const showBurnPop = burnTextAcc >= 0.45;
  if (showBurnPop) burnTextAcc = 0;

  for (const e of enemies) {
    advanceEnemyAI(e, player.x + player.w / 2, player.y + player.h / 2, dtSec, simTime);
    if (!e.alive) continue;

    if (e.burnTimer && e.burnTimer > 0 && e.burnDps) {
      const bDmg = e.burnDps * dtSec;
      e.hp -= bDmg;
      if (showBurnPop) {
        addFloatingText(e.x + e.w / 2, e.y - 8, `-${Math.max(1, Math.round(e.burnDps * 0.45))}`, '#ff8a45', 0.9);
      }
      if (e.hp <= 0) {
        handleEnemyDefeated(e, player.face, stats);
        continue;
      }
    }

    const overlapX = Math.abs(player.x + player.w / 2 - (e.x + e.w / 2)) < (player.w + e.w) * 0.36;
    const overlapY = Math.abs(player.y + player.h / 2 - (e.y + e.h / 2)) < (player.h + e.h) * 0.42;
    if (overlapX && overlapY && player.invuln <= 0) {
      const dmg = Math.max(2, e.atkDamage - stats.def);
      player.hp = Math.max(0, player.hp - dmg);
      player.invuln = 0.95;
      player.vy = -260;
      trauma = Math.min(1, trauma + 0.5);
      sound.hurt();
      addFloatingText(player.x + player.w / 2, player.y - 10, `-${dmg}`, '#ff6378', 1.1);
      spawnParticles(player.x + player.w / 2, player.y + 24, 10, '#ff6378', 130, 260);

      if (player.hp <= 0) {
        savePlayer();
        document.getElementById('goStats')!.textContent =
          `เลเวล ${player.lv} • กำจัดมอนสเตอร์ ${player.kills} ตัว • แผนที่ ${map.name}`;
        setPhase('gameover');
        return;
      }
      syncHud(true);
    }
  }

  enemies = enemies.filter((e) => e.alive || e.koTimer > 0);

  const lootRadius = getPetLootRadius(player);
  drops = drops.filter((d) => {
    d.ttl -= dtSec;
    if (d.ttl <= 0) return false;

    const dxP = player.x + player.w / 2 - (d.x + 8);
    const dyP = player.y + player.h / 2 - (d.y + 8);
    const dist = Math.hypot(dxP, dyP);

    if (lootRadius > 0 && dist < lootRadius && dist > 1) {
      d.x += (dxP / dist) * 280 * dtSec;
      d.y += (dyP / dist) * 280 * dtSec;
      d.vy = 0;
    } else {
      d.vy += 880 * dtSec;
      d.x += d.vx * dtSec;
      const prevB = d.y + 16;
      const nextB = prevB + d.vy * dtSec;
      const col = resolvePlatformCollision(prevB, nextB, d.x, 16, 16, d.vy, map.floorY, map.platforms, false);
      d.y = col.y;
      d.vy = col.vy;
      if (col.onGround) d.vx *= 0.7;
    }

    if (Math.abs(player.x + player.w / 2 - (d.x + 8)) < 42 && Math.abs(player.y + player.h / 2 - (d.y + 8)) < 52) {
      if (d.type === 'gem') {
        const gain = Math.round(12 * stats.mesoMult);
        player.coin += gain;
        player.xp += 55 * stats.xpMultiplier;
        sound.pickup(true);
        addFloatingText(d.x + 8, d.y - 6, `+${gain} Meso +EXP`, '#73ecff', 1);
      } else if (d.type === 'potion') {
        addItemToInventory(player, 'red_potion', 1, true);
        sound.pickup(true);
        addFloatingText(d.x + 8, d.y - 6, '+1 ยาแดง', '#ff8aa1', 1);
      } else if (d.type === 'item' && d.itemId && ITEMS[d.itemId]) {
        const def = ITEMS[d.itemId];
        addItemToInventory(player, d.itemId, 1, true);
        if (def.category === 'etc') player.etcCollected += 1;
        sound.pickup(true);
        addFloatingText(d.x + 8, d.y - 6, `+${def.name}`, '#ffe48f', 0.95);
      } else {
        const gain = Math.round(d.value * stats.mesoMult);
        player.coin += gain;
        sound.pickup(false);
        addFloatingText(d.x + 8, d.y - 6, `+${gain} Meso`, '#ffe066', 0.95);
      }
      applyXpAndLevelUp(player);
      syncHud(true);
      savePlayer();
      return false;
    }
    return true;
  });

  for (const pt of particles) {
    if (!pt.active) continue;
    pt.life -= dtSec;
    if (pt.life <= 0) {
      pt.active = false;
      continue;
    }
    pt.vy += pt.gravity * dtSec;
    pt.x += pt.vx * dtSec;
    pt.y += pt.vy * dtSec;
  }

  for (let i = floatingTexts.length - 1; i >= 0; i--) {
    const ft = floatingTexts[i];
    ft.life -= dtSec;
    ft.y += ft.vy * dtSec;
    ft.vy *= 0.94;
    if (ft.life <= 0) floatingTexts.splice(i, 1);
  }

  const targetCam = Math.max(0, Math.min(Math.max(0, map.width - viewW), player.x - viewW * 0.42));
  cam += (targetCam - cam) * Math.min(1, dtSec * 10);

  net.sendState(buildLocalWireState(), false, getNetMeta());
  syncHud(false);
}

let lastTime = 0;
function loop(now: number): void {
  const rawDt = lastTime ? (now - lastTime) / 1000 : 0.016;
  lastTime = now;
  const dt = Math.min(rawDt, 0.05);

  updateSimulation(dt);

  const shakeAmp = trauma * trauma * 10;
  const shakeX = shakeAmp > 0.2 ? (Math.random() - 0.5) * shakeAmp : 0;
  const shakeY = shakeAmp > 0.2 ? (Math.random() - 0.5) * shakeAmp : 0;
  const q = getActiveQuest(player.questIndex);
  const stats = computeEffectiveStats(player);

  renderFrame({
    ctx,
    viewW,
    viewH,
    map: MAPS[player.mapId],
    cam,
    simTime,
    shakeX,
    shakeY,
    heroSurface,
    mapArtSurfaces,
    monsterSurfaces,
    spriteSurfaces,
    player,
    remotePlayers: Array.from(net.remotePlayers.values()),
    localPlayerName: getCurrentPlayerName(),
    localIsGmail: Boolean(currentAuthUser),
    localIsGm: isCurrentUserGm(),
    localChatText,
    enemies,
    drops,
    floatingTexts,
    particles,
    ambientParticles,
    attackTimer,
    skill1Timer,
    skill2Timer,
    skill3Timer,
    petPos,
    effectiveMaxHp: stats.maxHp,
    nearPortal,
    nearNpc,
    questReady: player.questProgress >= q.requiredCount,
    showHudHints: phase === 'playing',
  });

  requestAnimationFrame(loop);
}

function startGame(): void {
  const stats = computeEffectiveStats(player);
  if (phase === 'gameover') {
    player.hp = stats.maxHp;
    player.mp = stats.maxMp;
    player.coin = Math.max(0, player.coin - 5);
    enterMap('town');
  } else if (player.mapId === 'arena' && enemies.length === 0) {
    spawnArenaWave(arenaWave);
  } else if (enemies.length === 0) {
    updateMapRespawns(player.mapId, enemies, mapSpawns[player.mapId], 0, true);
  }
  setPhase('playing');
  net.sendIdentityAndState(buildLocalWireState(), undefined, getNetMeta());
  syncOnlineBadges();
  syncHud(true);
}

// Keyboard listeners
window.addEventListener('keydown', (e) => {
  const activeEl = document.activeElement;
  const isTyping = activeEl instanceof HTMLInputElement || activeEl instanceof HTMLTextAreaElement;

  if (e.code === 'Escape') {
    if (activeWin) {
      closeAllMapleWindows();
      return;
    }
    if (activeNpc) {
      closeNpcModal();
      return;
    }
  }

  if (isTyping) return;

  if (phase === 'title' && (e.code === 'Enter' || e.code === 'Space')) {
    e.preventDefault();
    startGame();
    return;
  }

  if (e.code === 'KeyM') {
    toggleMuteUi();
    return;
  }

  if (e.code === 'Escape' || e.code === 'KeyP') {
    if (activeWin) {
      closeAllMapleWindows();
      return;
    }
    if (activeNpc) {
      closeNpcModal();
      return;
    }
    if (phase === 'playing') {
      clearInputs();
      setPhase('paused');
      return;
    }
    if (phase === 'paused') {
      setPhase('playing');
      return;
    }
  }

  if (phase !== 'playing') return;

  // MapleStory System Hotkeys
  if (e.code === 'KeyV' && !e.repeat) {
    openMapleWindow('event');
    return;
  }
  if (e.code === 'KeyI' && !e.repeat) {
    openMapleWindow('bag');
    return;
  }
  if (e.code === 'KeyC' && !e.repeat) {
    openMapleWindow('equip');
    return;
  }
  if (e.code === 'KeyQ' && !e.repeat) {
    openMapleWindow('quest');
    return;
  }
  if (e.code === 'KeyG' && !e.repeat) {
    openMapleWindow('world');
    return;
  }
  if (e.code === 'KeyB' && !e.repeat) {
    openMapleWindow('bestiary');
    return;
  }
  if (e.code === 'KeyT' && !e.repeat) {
    openMapleWindow('online');
    return;
  }
  if (e.code === 'F9' && !e.repeat && isCurrentUserGm()) {
    e.preventDefault();
    openMapleWindow('gm');
    return;
  }
  if (e.code === 'Enter' && !activeWin && !activeNpc && !e.repeat) {
    e.preventDefault();
    openMapleWindow('online');
    (document.getElementById('chatInput') as HTMLInputElement | null)?.focus();
    return;
  }

  if (activeWin || activeNpc) return;

  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space', 'ShiftLeft', 'ShiftRight', 'KeyA', 'KeyD', 'KeyW', 'KeyS', 'KeyJ', 'KeyZ', 'KeyE', 'KeyH', 'Digit1', 'Digit2', 'Digit3'].includes(e.code)) {
    e.preventDefault();
  }

  if (e.code === 'ArrowLeft' || e.code === 'KeyA') held.left = true;
  if (e.code === 'ArrowRight' || e.code === 'KeyD') held.right = true;
  if (e.code === 'ArrowDown' || e.code === 'KeyS') held.down = true;
  if (e.code === 'ArrowUp' || e.code === 'KeyW') {
    if (!held.up) justPressed.up = true;
    held.up = true;
    if (!nearPortal && !findOverlapLadder(player.x, player.y, player.w, player.h, MAPS[player.mapId].ladders)) {
      if (!e.repeat) justPressed.jump = true;
    }
  }
  if (e.code === 'Space') {
    if (!e.repeat) justPressed.jump = true;
    held.jump = true;
  }
  if (e.code === 'KeyJ' || e.code === 'KeyZ') {
    if (!e.repeat) justPressed.attack = true;
    held.attack = true;
  }
  if (e.code === 'KeyE' && !e.repeat) {
    justPressed.interact = true;
  }
  if (e.code === 'KeyH' && !e.repeat) {
    usePotion();
  }
  if (e.code === 'Digit1' && !e.repeat) {
    triggerSkill1();
  }
  if (e.code === 'Digit2' && !e.repeat) {
    triggerSkill2();
  }
  if (e.code === 'Digit3' && !e.repeat) {
    triggerSkill3();
  }
  if ((e.code === 'ShiftLeft' || e.code === 'ShiftRight') && !e.repeat) {
    triggerDash();
  }
});

window.addEventListener('keyup', (e) => {
  if (e.code === 'ArrowLeft' || e.code === 'KeyA') held.left = false;
  if (e.code === 'ArrowRight' || e.code === 'KeyD') held.right = false;
  if (e.code === 'ArrowDown' || e.code === 'KeyS') held.down = false;
  if (e.code === 'ArrowUp' || e.code === 'KeyW') held.up = false;
  if (e.code === 'Space') held.jump = false;
  if (e.code === 'KeyJ' || e.code === 'KeyZ') held.attack = false;
});

window.addEventListener('blur', clearInputs);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) clearInputs();
});

canvas.addEventListener('click', (e) => {
  if (phase !== 'playing' || activeWin || activeNpc) return;
  const rect = canvas.getBoundingClientRect();
  const yOff = getViewportYOffset(viewH);
  const wx = ((e.clientX - rect.left) / rect.width) * viewW + cam;
  const wy = ((e.clientY - rect.top) / rect.height) * viewH - yOff;
  const map = MAPS[player.mapId];

  for (const npc of map.npcs) {
    if (Math.abs(wx - npc.x) < 40 && Math.abs(wy - (npc.y - 30)) < 50) {
      openNpcModal(npc);
      return;
    }
  }
  for (const pt of map.portals) {
    if (Math.abs(wx - pt.x) < 40 && Math.abs(wy - (pt.y - 45)) < 55) {
      const check = canUsePortal(pt, player.lv);
      if (!check.allowed) {
        toast(check.reason || 'เลเวลยังไม่ถึง');
      } else {
        enterMap(pt.targetMap, pt.targetPortalId);
      }
      return;
    }
  }
});

// Wire UI Buttons & MapleStory System Dock
document.querySelectorAll<HTMLElement>('[data-start="true"]').forEach((btn) => {
  btn.addEventListener('click', () => startGame());
});

document.getElementById('dockEventBtn')!.addEventListener('click', (e) => {
  openMapleWindow('event');
  (e.currentTarget as HTMLElement).blur();
});
document.getElementById('dockBagBtn')!.addEventListener('click', (e) => {
  openMapleWindow('bag');
  (e.currentTarget as HTMLElement).blur();
});
document.getElementById('dockEquipBtn')!.addEventListener('click', (e) => {
  openMapleWindow('equip');
  (e.currentTarget as HTMLElement).blur();
});
document.getElementById('dockQuestBtn')!.addEventListener('click', (e) => {
  openMapleWindow('quest');
  (e.currentTarget as HTMLElement).blur();
});
document.getElementById('dockMapBtn')!.addEventListener('click', (e) => {
  openMapleWindow('world');
  (e.currentTarget as HTMLElement).blur();
});
document.getElementById('dockBestiaryBtn')!.addEventListener('click', (e) => {
  openMapleWindow('bestiary');
  (e.currentTarget as HTMLElement).blur();
});
document.getElementById('dockOnlineBtn')!.addEventListener('click', (e) => {
  openMapleWindow('online');
  (e.currentTarget as HTMLElement).blur();
});
document.getElementById('dockGmBtn')!.addEventListener('click', (e) => {
  openMapleWindow('gm');
  (e.currentTarget as HTMLElement).blur();
});
document.getElementById('onlineHudPill')!.addEventListener('click', (e) => {
  openMapleWindow('online');
  (e.currentTarget as HTMLElement).blur();
});
document.getElementById('mapBadgeBtn')!.addEventListener('click', (e) => {
  openMapleWindow('world');
  (e.currentTarget as HTMLElement).blur();
});

document.getElementById('chatForm')!.addEventListener('submit', (e) => {
  e.preventDefault();
  const input = document.getElementById('chatInput') as HTMLInputElement;
  if (!input) return;
  const sent =
    chatChannel === 'party' && net.party
      ? net.sendPartyChat(input.value)
      : net.sendChat(input.value);
  if (sent) {
    input.value = '';
  }
});

document.getElementById('chatChannelToggle')?.addEventListener('click', () => {
  if (!net.party) {
    toast('กรุณาสร้างหรือเข้าร่วมปาร์ตี้ก่อนสลับแชทปาร์ตี้');
    chatChannel = 'map';
  } else {
    chatChannel = chatChannel === 'map' ? 'party' : 'map';
  }
  renderOnlineModal();
});

document.getElementById('acceptInviteBtn')?.addEventListener('click', () => {
  if (pendingPartyInvite) {
    net.joinParty(pendingPartyInvite.code);
    toast(`เข้าร่วมปาร์ตี้ของ ${pendingPartyInvite.fromName} แล้ว!`);
    pendingPartyInvite = null;
    renderPartyInviteBanner();
  }
});

document.getElementById('declineInviteBtn')?.addEventListener('click', () => {
  pendingPartyInvite = null;
  renderPartyInviteBanner();
});

document.querySelectorAll<HTMLButtonElement>('[data-close-win]').forEach((btn) => {
  btn.addEventListener('click', () => closeAllMapleWindows());
});

[eventModal, bagModal, equipModal, questModal, worldModal, bestiaryModal, onlineModal, gmModal].forEach((modalEl) => {
  modalEl.addEventListener('click', (ev) => {
    if (ev.target === modalEl) closeAllMapleWindows();
  });
});

document.getElementById('evTabDaily')!.addEventListener('click', () => {
  eventTab = 'daily';
  renderEventModal();
});
document.getElementById('evTabMissions')!.addEventListener('click', () => {
  eventTab = 'missions';
  renderEventModal();
});
document.getElementById('evTabAchievements')!.addEventListener('click', () => {
  eventTab = 'achievements';
  renderEventModal();
});
document.getElementById('feverActivateBtn')!.addEventListener('click', () => {
  if (player.feverTimer > 0 || player.feverCooldown > 0) return;
  player.feverTimer = 25;
  player.feverCooldown = 45;
  sound.levelUp();
  toast('เปิด Maple Fever Time! EXP x2 & ATK +6 (25 วินาที)');
  syncHud(true);
  renderEventModal();
});

document.querySelectorAll<HTMLButtonElement>('[data-bag-tab]').forEach((btn) => {
  btn.addEventListener('click', () => {
    bagTab = (btn.dataset.bagTab as ItemCategory | 'forge') || 'equip';
    renderBagModal();
  });
});

document.querySelectorAll<HTMLButtonElement>('[data-equip-tab]').forEach((btn) => {
  btn.addEventListener('click', () => {
    equipTab = (btn.dataset.equipTab as 'gear' | 'ap' | 'class' | 'pet') || 'gear';
    renderEquipModal();
  });
});

document.querySelectorAll<HTMLButtonElement>('[data-online-tab]').forEach((btn) => {
  btn.addEventListener('click', () => {
    onlineTab = (btn.dataset.onlineTab as 'chat' | 'party' | 'leaderboard') || 'chat';
    if (onlineTab === 'leaderboard') void refreshLeaderboard();
    renderOnlineModal();
  });
});

document.getElementById('skill1Btn')!.addEventListener('click', (e) => {
  triggerSkill1();
  (e.currentTarget as HTMLElement).blur();
});
document.getElementById('skill2Btn')!.addEventListener('click', (e) => {
  triggerSkill2();
  (e.currentTarget as HTMLElement).blur();
});
document.getElementById('skill3Btn')!.addEventListener('click', (e) => {
  triggerSkill3();
  (e.currentTarget as HTMLElement).blur();
});
document.getElementById('dashBtn')!.addEventListener('click', (e) => {
  triggerDash();
  (e.currentTarget as HTMLElement).blur();
});
document.getElementById('potion')!.addEventListener('click', (e) => {
  usePotion();
  (e.currentTarget as HTMLElement).blur();
});

document.getElementById('resumeBtn')!.addEventListener('click', () => setPhase('playing'));
document.getElementById('pauseTownBtn')!.addEventListener('click', () => {
  setPhase('playing');
  enterMap('town');
});
document.getElementById('toTitleBtn')!.addEventListener('click', () => setPhase('title'));
document.getElementById('npcCloseBtn')!.addEventListener('click', () => closeNpcModal());

function toggleMuteUi(): void {
  sound.muted = !sound.muted;
  muteBtn.classList.toggle('muted', sound.muted);
  muteBtn.setAttribute('aria-pressed', String(sound.muted));
  muteBtn.title = sound.muted ? 'เปิดเสียง [M]' : 'ปิดเสียง [M]';
}

muteBtn.addEventListener('click', (e) => {
  toggleMuteUi();
  (e.currentTarget as HTMLElement).blur();
});

pauseBtn.addEventListener('click', (e) => {
  closeAllMapleWindows();
  if (phase === 'playing') {
    clearInputs();
    setPhase('paused');
  } else if (phase === 'paused') {
    setPhase('playing');
  }
  (e.currentTarget as HTMLElement).blur();
});

townBtn.addEventListener('click', (e) => {
  if (phase === 'playing') {
    closeNpcModal();
    closeAllMapleWindows();
    enterMap('town');
  }
  (e.currentTarget as HTMLElement).blur();
});

interactBtn.addEventListener('click', (e) => {
  handleInteract();
  (e.currentTarget as HTMLElement).blur();
});

document.getElementById('levelupClose')!.addEventListener('click', () => {
  levelupModal.style.display = 'none';
});

// Prevent long-press text selection & copy/context popup across touch & desktop play
window.addEventListener('contextmenu', (e) => e.preventDefault());
window.addEventListener('selectstart', (e) => e.preventDefault());
window.addEventListener('dragstart', (e) => e.preventDefault());

const landscapeBtn = document.getElementById('landscapeBtn');
if (landscapeBtn) {
  landscapeBtn.addEventListener('click', async (e) => {
    (e.currentTarget as HTMLElement).blur();
    try {
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
      }
      const orient = screen.orientation as unknown as { lock?: (mode: string) => Promise<void> };
      if (orient && typeof orient.lock === 'function') {
        await orient.lock('landscape');
      } else {
        toast('กรุณาหมุนอุปกรณ์เป็นแนวนอนเพื่อเล่นเต็มจอ');
      }
    } catch {
      toast('กรุณาหมุนอุปกรณ์เป็นแนวนอนเพื่อเล่นเต็มจอ');
    }
  });
}

// Multi-touch safe arcade controls (pointer + touch fallback without copy callout)
const activeCtrlPointers = new Map<number, string>();
function pressCtrlKey(k: string | undefined): void {
  if (!k) return;
  if (k === 'left') held.left = true;
  if (k === 'right') held.right = true;
  if (k === 'down') held.down = true;
  if (k === 'jump') {
    justPressed.jump = true;
    held.jump = true;
  }
  if (k === 'attack') {
    justPressed.attack = true;
    held.attack = true;
  }
  if (k === 'interact') {
    justPressed.interact = true;
  }
}

function releaseCtrlKey(k: string | undefined): void {
  if (!k) return;
  if (k === 'left') held.left = false;
  if (k === 'right') held.right = false;
  if (k === 'down') held.down = false;
  if (k === 'jump') held.jump = false;
  if (k === 'attack') held.attack = false;
}

document.querySelectorAll<HTMLButtonElement>('.ctrl').forEach((btn) => {
  const k = btn.dataset.key;
  const onPointerDown = (ev: PointerEvent) => {
    ev.preventDefault();
    window.getSelection()?.removeAllRanges();
    if (k) activeCtrlPointers.set(ev.pointerId, k);
    pressCtrlKey(k);
  };
  const onPointerUp = (ev: PointerEvent) => {
    ev.preventDefault();
    const mapped = activeCtrlPointers.get(ev.pointerId) || k;
    activeCtrlPointers.delete(ev.pointerId);
    releaseCtrlKey(mapped);
  };
  const suppressTouch = (ev: TouchEvent) => {
    ev.preventDefault();
  };
  btn.addEventListener('pointerdown', onPointerDown);
  btn.addEventListener('pointerup', onPointerUp);
  btn.addEventListener('pointerleave', onPointerUp);
  btn.addEventListener('pointercancel', onPointerUp);
  btn.addEventListener('touchstart', suppressTouch, { passive: false });
  btn.addEventListener('touchend', suppressTouch, { passive: false });
  btn.addEventListener('touchcancel', suppressTouch, { passive: false });
  btn.addEventListener('contextmenu', (ev) => ev.preventDefault());
});

function applyCloudSaveData(cloud: Partial<PlayerState>): void {
  const validMap: MapId =
    cloud.mapId && MAPS[cloud.mapId] && cloud.mapId !== 'arena' ? cloud.mapId : 'town';
  player.mapId = validMap;
  player.x = typeof cloud.x === 'number' ? cloud.x : MAPS[validMap].spawnX;
  player.y = typeof cloud.y === 'number' ? cloud.y : MAPS[validMap].spawnY;
  player.lv = typeof cloud.lv === 'number' ? Math.max(1, cloud.lv) : player.lv;
  player.xp = typeof cloud.xp === 'number' ? Math.max(0, cloud.xp) : player.xp;
  player.coin = typeof cloud.coin === 'number' ? Math.max(0, cloud.coin) : player.coin;
  player.atk = typeof cloud.atk === 'number' ? Math.max(1, cloud.atk) : player.atk;
  player.def = typeof cloud.def === 'number' ? Math.max(0, cloud.def) : player.def;
  player.maxHp = typeof cloud.maxHp === 'number' ? Math.max(1, cloud.maxHp) : player.maxHp;
  player.maxMp = typeof cloud.maxMp === 'number' ? Math.max(1, cloud.maxMp) : player.maxMp;
  player.job = cloud.job && JOB_DEFS[cloud.job] ? cloud.job : player.job;
  player.ap = typeof cloud.ap === 'number' ? Math.max(0, cloud.ap) : player.ap;
  player.sp = typeof cloud.sp === 'number' ? Math.max(0, cloud.sp) : player.sp;
  if (cloud.stats && typeof cloud.stats === 'object') {
    player.stats = {
      str: Math.max(0, Number(cloud.stats.str) || 0),
      dex: Math.max(0, Number(cloud.stats.dex) || 0),
      vit: Math.max(0, Number(cloud.stats.vit) || 0),
      luk: Math.max(0, Number(cloud.stats.luk) || 0),
    };
  }
  if (cloud.skillLevels && typeof cloud.skillLevels === 'object') {
    player.skillLevels = {
      slash: Math.max(1, Number(cloud.skillLevels.slash) || 1),
      blessing: Math.max(1, Number(cloud.skillLevels.blessing) || 1),
      ultimate: Math.max(1, Number(cloud.skillLevels.ultimate) || 1),
      mastery: Math.max(0, Number(cloud.skillLevels.mastery) || 0),
    };
  }
  player.kills = typeof cloud.kills === 'number' ? Math.max(0, cloud.kills) : player.kills;
  player.bossKills = typeof cloud.bossKills === 'number' ? Math.max(0, cloud.bossKills) : player.bossKills;
  player.etcCollected = typeof cloud.etcCollected === 'number' ? Math.max(0, cloud.etcCollected) : player.etcCollected;
  player.craftsDone = typeof cloud.craftsDone === 'number' ? Math.max(0, cloud.craftsDone) : player.craftsDone;
  player.bestArenaWave = typeof cloud.bestArenaWave === 'number' ? Math.max(0, cloud.bestArenaWave) : player.bestArenaWave;
  player.questIndex = typeof cloud.questIndex === 'number' ? Math.max(0, cloud.questIndex) : player.questIndex;
  player.questProgress = typeof cloud.questProgress === 'number' ? Math.max(0, cloud.questProgress) : player.questProgress;
  if (Array.isArray(cloud.inventory) && cloud.inventory.length > 0) {
    player.inventory = cloud.inventory.filter((it) => it && ITEMS[it.itemId] && it.qty > 0);
  }
  if (cloud.equipped) {
    player.equipped = {
      weapon: cloud.equipped.weapon && ITEMS[cloud.equipped.weapon] ? cloud.equipped.weapon : null,
      armor: cloud.equipped.armor && ITEMS[cloud.equipped.armor] ? cloud.equipped.armor : null,
      badge: cloud.equipped.badge && ITEMS[cloud.equipped.badge] ? cloud.equipped.badge : null,
      ring: cloud.equipped.ring && ITEMS[cloud.equipped.ring] ? cloud.equipped.ring : null,
    };
  }
  if (cloud.starLevels && typeof cloud.starLevels === 'object') {
    player.starLevels = { ...cloud.starLevels };
  }
  player.equippedPet = cloud.equippedPet && PET_DEFS[cloud.equippedPet] ? cloud.equippedPet : null;
  if (Array.isArray(cloud.pets)) {
    player.pets = cloud.pets
      .filter((pt) => pt && PET_DEFS[pt.id])
      .map((pt) => ({ id: pt.id, lv: Math.max(1, Math.min(10, pt.lv || 1)), xp: Math.max(0, pt.xp || 0) }));
  }
  player.activeTitle = cloud.activeTitle && TITLE_DEFS[cloud.activeTitle] ? cloud.activeTitle : null;
  if (Array.isArray(cloud.unlockedTitles)) {
    player.unlockedTitles = cloud.unlockedTitles.filter((t) => typeof t === 'string' && TITLE_DEFS[t]);
  }
  if (Array.isArray(cloud.claimedAchievements)) {
    player.claimedAchievements = cloud.claimedAchievements.filter((a) => typeof a === 'string');
  }
  if (typeof cloud.dailyUnlockedDay === 'number') player.dailyUnlockedDay = Math.max(1, Math.min(7, cloud.dailyUnlockedDay));
  if (Array.isArray(cloud.dailyClaimedDays)) player.dailyClaimedDays = [...cloud.dailyClaimedDays];
  if (Array.isArray(cloud.eventClaimedIds)) player.eventClaimedIds = [...cloud.eventClaimedIds];
  if (typeof cloud.unseenBagCount === 'number') player.unseenBagCount = Math.max(0, cloud.unseenBagCount);
  syncPotionCount(player);
  const stats = computeEffectiveStats(player);
  player.hp = typeof cloud.hp === 'number' ? Math.max(1, Math.min(stats.maxHp, cloud.hp)) : stats.maxHp;
  player.mp = typeof cloud.mp === 'number' ? Math.max(0, Math.min(stats.maxMp, cloud.mp)) : stats.maxMp;
  enemies = [];
  drops = [];
  updateMapRespawns(player.mapId, enemies, mapSpawns[player.mapId], 0, true);
  cam = Math.max(0, Math.min(Math.max(0, MAPS[player.mapId].width - viewW), player.x - viewW * 0.4));
  syncHud(true);
}

// Subscribe to Firebase Auth (Gmail login + exclusive GM/Dev verification)
subscribeAuth((user) => {
  currentAuthUser = user;
  if (!user) {
    cloudSaveLoadedUid = null;
    if (cloudSaveDebounce !== undefined) {
      window.clearTimeout(cloudSaveDebounce);
      cloudSaveDebounce = undefined;
    }
  }
  renderAuthContainers();
  syncOnlineBadges();

  void getAuthIdToken().then((token) => {
    net.sendIdentityAndState(buildLocalWireState(), token, getNetMeta());
  });

  if (user && user.isGm) {
    toast('ยืนยันสิทธิ์ GM/Dev (ffsmilepay53@gmail.com) สำเร็จ! กด F9 เพื่อเปิดแผงควบคุม');
  }

  if (user && user.emailVerified) {
    const authUid = user.uid;
    void loadCloudPlayerSave(authUid)
      .then((cloud) => {
        if (!currentAuthUser || currentAuthUser.uid !== authUid) return;
        cloudSaveLoadedUid = authUid;
        if (cloud) {
          applyCloudSaveData(cloud);
          void getAuthIdToken().then((token) => {
            net.sendIdentityAndState(buildLocalWireState(), token, getNetMeta());
          });
          toast(`โหลดข้อมูลคลาวด์ของ ${user.displayName} แล้ว`);
        } else {
          flushCloudSave();
        }
      })
      .catch((err) => {
        console.warn('Cloud load error:', err);
      });
  }
  if (activeWin === 'online') renderOnlineModal();
  if (activeWin === 'gm' && isCurrentUserGm()) renderGmModal();
});

// Boot
renderAuthContainers();
updateMapRespawns(player.mapId, enemies, mapSpawns[player.mapId], 0, true);
net.connect(buildLocalWireState(), null, getNetMeta());
syncOnlineBadges();
syncHud(true);

const autostart = new URLSearchParams(window.location.search).get('autostart') === '1';
setPhase(autostart ? 'playing' : 'title');
requestAnimationFrame(loop);

void QUESTS;
