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
  DAILY_REWARDS,
  EVENT_MISSIONS,
  ITEMS,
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
} from './systems';
import {
  getAuthIdToken,
  loadCloudPlayerSave,
  saveCloudPlayerSave,
  signInWithGoogle,
  signOutGoogle,
  subscribeAuth,
} from './firebase';
import {
  filterPlayersInMap,
  isGmDevEmail,
  sanitizeDisplayName,
  stepRemotePlayers,
} from './multiplayer';
import { MultiplayerClient } from './net';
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
  MapId,
  NpcDef,
  Particle,
  PlayerState,
  Portal,
  RemotePlayerWire,
  SpawnPoint,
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
const startMapId: MapId = saved.mapId && MAPS[saved.mapId] ? saved.mapId : 'town';

const initialInventory = Array.isArray(saved.inventory) && saved.inventory.length > 0
  ? saved.inventory.filter((it) => it && ITEMS[it.itemId] && it.qty > 0)
  : getInitialInventory();

if (typeof saved.potions === 'number' && !Array.isArray(saved.inventory)) {
  const red = initialInventory.find((i) => i.itemId === 'red_potion');
  if (red) red.qty = Math.max(0, saved.potions);
  else if (saved.potions > 0) initialInventory.push({ itemId: 'red_potion', qty: saved.potions });
}

const player: PlayerState = {
  mapId: startMapId,
  x: typeof saved.x === 'number' ? saved.x : MAPS[startMapId].spawnX,
  y: typeof saved.y === 'number' ? saved.y : MAPS[startMapId].spawnY,
  w: 34,
  h: 54,
  vx: 0,
  vy: 0,
  hp: typeof saved.hp === 'number' ? Math.max(1, saved.hp) : 100,
  maxHp: typeof saved.maxHp === 'number' ? saved.maxHp : 100,
  lv: typeof saved.lv === 'number' ? saved.lv : 1,
  xp: typeof saved.xp === 'number' ? saved.xp : 0,
  coin: typeof saved.coin === 'number' ? saved.coin : 0,
  atk: typeof saved.atk === 'number' ? saved.atk : 10,
  def: typeof saved.def === 'number' ? saved.def : 0,
  face: 1,
  onGround: true,
  onLadder: false,
  tier: 0,
  invuln: 0,
  potions: 2,
  kills: typeof saved.kills === 'number' ? saved.kills : 0,
  bossKills: typeof saved.bossKills === 'number' ? saved.bossKills : 0,
  etcCollected: typeof saved.etcCollected === 'number' ? saved.etcCollected : 0,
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
  dailyUnlockedDay: typeof saved.dailyUnlockedDay === 'number' ? Math.max(1, saved.dailyUnlockedDay) : 1,
  dailyClaimedDays: Array.isArray(saved.dailyClaimedDays) ? saved.dailyClaimedDays : [],
  eventClaimedIds: Array.isArray(saved.eventClaimedIds) ? saved.eventClaimedIds : [],
  feverTimer: 0,
  feverCooldown: 0,
  syrupTimer: 0,
  blessingTimer: 0,
  skill1Cooldown: 0,
  skill2Cooldown: 0,
  unseenBagCount: typeof saved.unseenBagCount === 'number' ? saved.unseenBagCount : 0,
};

syncPotionCount(player);
if (typeof saved.hp !== 'number') {
  player.hp = computeEffectiveStats(player).maxHp;
}

function getCurrentPlayerName(): string {
  return currentAuthUser ? currentAuthUser.displayName : guestName;
}

function flushCloudSave(): void {
  if (!currentAuthUser || !currentAuthUser.emailVerified) return;
  const uid = currentAuthUser.uid;
  const displayName = currentAuthUser.displayName;
  void saveCloudPlayerSave(uid, displayName, player).catch((err) => {
    console.warn('Cloud save failed:', err);
  });
}

function savePlayer(): void {
  try {
    localStorage.setItem(
      SAVE_KEY,
      JSON.stringify({
        mapId: player.mapId,
        x: Math.round(player.x),
        y: Math.round(player.y),
        hp: Math.round(player.hp),
        maxHp: player.maxHp,
        lv: player.lv,
        xp: player.xp,
        coin: player.coin,
        atk: player.atk,
        def: player.def,
        potions: player.potions,
        kills: player.kills,
        bossKills: player.bossKills,
        etcCollected: player.etcCollected,
        questIndex: player.questIndex,
        questProgress: player.questProgress,
        inventory: player.inventory,
        equipped: player.equipped,
        starLevels: player.starLevels,
        dailyUnlockedDay: player.dailyUnlockedDay,
        dailyClaimedDays: player.dailyClaimedDays,
        eventClaimedIds: player.eventClaimedIds,
        unseenBagCount: player.unseenBagCount,
      })
    );
  } catch {
    // ignore storage errors
  }
  if (currentAuthUser && currentAuthUser.emailVerified) {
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

const MONSTER_ASSET_PATHS: Record<string, string> = {
  normal_crystal_slime: '/assets/monsters/normal_crystal_slime.png',
  normal_barkhelm_shroom: '/assets/monsters/normal_barkhelm_shroom.png',
  normal_nightwing_gargoyle: '/assets/monsters/normal_nightwing_gargoyle.png',
  proto_elite_thornfang_raider: '/assets/monsters/proto_elite_thornfang_raider.png',
  rare_frostfang_direwolf: '/assets/monsters/rare_frostfang_direwolf.png',
  miniboss_magma_golem: '/assets/monsters/miniboss_magma_golem.png',
  worldboss_abyss_sovereign: '/assets/monsters/worldboss_abyss_sovereign.png',
};

Object.entries(MONSTER_ASSET_PATHS).forEach(([key, src]) => {
  const img = new Image();
  img.src = src;
  monsterSurfaces[key] = img;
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
  gravity = 320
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
    pt.size = 3 + Math.random() * 4;
    pt.color = color;
    pt.maxLife = 0.35 + Math.random() * 0.35;
    pt.life = pt.maxLife;
    pt.gravity = gravity;
  }
}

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
let eventTab: 'daily' | 'missions' = 'daily';
let bagTab: ItemCategory = 'equip';
let selectedBagItemId: string | null = null;
let selectedEquipSlot: EquipSlot = 'weapon';

let cam = Math.max(0, player.x - CANVAS_W * 0.4);
let simTime = 0;
let hitstopTimer = 0;
let trauma = 0;
let attackTimer = 0;
let attackCooldown = 0;
let skill1Timer = 0;
let nearPortal: Portal | null = null;
let nearNpc: NpcDef | null = null;
let toastTimer: number | undefined;
let lastHudKey = '';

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
    cls: getAdventurerClass(player.lv),
    onGround: player.onGround,
    onLadder: player.onLadder,
    walkDist: player.walkDist,
    attacking: attackTimer > 0,
    skill1: skill1Timer > 0,
    blessingActive: player.blessingTimer > 0,
    feverActive: player.feverTimer > 0,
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
    renderOnlineModal();
    onlineModal.style.display = 'flex';
  } else if (id === 'gm') {
    net.requestGmRoster();
    renderGmModal();
    gmModal.style.display = 'flex';
  }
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
  cam = Math.max(0, Math.min(Math.max(0, targetMap.width - viewW), player.x - viewW * 0.4));

  updateMapRespawns(targetMapId, enemies, mapSpawns[targetMapId], 0, true);
  sound.portal();
  spawnParticles(player.x + player.w / 2, player.y + player.h / 2, 16, '#80f3ff', 150, 120);
  toast(`เดินทางสู่ ${targetMap.name} (${targetMap.thaiName})`);
  net.sendState(buildLocalWireState(), true);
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
    if (def.healHp) {
      if (player.hp >= stats.maxHp) {
        toast('พลังชีวิตเต็มอยู่แล้ว');
        return;
      }
      if (!removeItemFromInventory(player, itemId, 1)) return;
      player.hp = Math.min(stats.maxHp, player.hp + def.healHp);
      sound.pickup(true);
      addFloatingText(player.x + player.w / 2, player.y - 8, `+${def.healHp} HP`, '#7bff9d', 1.05);
      spawnParticles(player.x + player.w / 2, player.y + 24, 10, '#7bff9d', 90, 60);
      toast(`ใช้ ${def.name} (+${def.healHp} HP)`);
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
    savePlayer();
  }
}

function usePotion(): void {
  if (getItemQty(player, 'red_potion') <= 0) {
    if (getItemQty(player, 'elixir') > 0) {
      useItemById('elixir');
    } else {
      toast('ไม่มียาฟื้นฟูในกระเป๋า');
    }
    return;
  }
  useItemById('red_potion');
}

function buyPotion(): void {
  const cost = 10;
  if (player.coin < cost) {
    toast('เหรียญไม่พอ (ต้องใช้ 10 Meso)');
    return;
  }
  player.coin -= cost;
  addItemToInventory(player, 'red_potion', 1, false);
  sound.pickup(false);
  toast('ซื้อยาฟื้นฟูสีแดง +1 ขวด');
  syncHud(true);
  if (activeNpc) renderNpcModal(activeNpc);
  savePlayer();
}

// === RENDER MAPLE WINDOWS ===
function renderEventModal(): void {
  document.getElementById('evTabDaily')!.classList.toggle('active', eventTab === 'daily');
  document.getElementById('evTabMissions')!.classList.toggle('active', eventTab === 'missions');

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
  } else {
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
  }
}

function renderBagModal(): void {
  document.querySelectorAll<HTMLButtonElement>('[data-bag-tab]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.bagTab === bagTab);
  });
  document.getElementById('bagMeso')!.textContent = String(player.coin);

  const itemsInTab = player.inventory.filter((entry) => ITEMS[entry.itemId]?.category === bagTab);
  if (!itemsInTab.some((e) => e.itemId === selectedBagItemId)) {
    selectedBagItemId = itemsInTab[0]?.itemId || null;
  }

  const grid = document.getElementById('bagGrid')!;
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

  const insp = document.getElementById('bagInspector')!;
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
  const body = document.getElementById('equipBody')!;
  body.innerHTML = '';

  const stats = computeEffectiveStats(player);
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

  const sfBtn = document.createElement('button');
  sfBtn.type = 'button';
  sfBtn.className = 'upgrade primary';
  sfBtn.style.flex = '1';
  sfBtn.disabled = !selItemId || selStars >= 10;
  sfBtn.textContent = selItemId
    ? selStars >= 10
      ? 'Star Force สูงสุด 10★'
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

  // Right Stat Sheet + Meso Training
  const right = document.createElement('div');
  right.className = 'stat-sheet';
  right.innerHTML = `
    <div style="font-weight:900;color:#ffe38a;margin-bottom:2px">ข้อมูลตัวละคร (Meso: ${player.coin})</div>
    <div class="stat-row"><span>คลาส</span><b>${getAdventurerClass(player.lv)}</b></div>
    <div class="stat-row"><span>พลังโจมตี (ATK)</span><b>${stats.atk} <small style="color:#8cdbff">(${player.atk}+${stats.gearAtk}${stats.buffAtk ? `+${stats.buffAtk}` : ''})</small></b></div>
    <div class="stat-row"><span>พลังป้องกัน (DEF)</span><b>${stats.def} <small style="color:#8cdbff">(${player.def}+${stats.gearDef})</small></b></div>
    <div class="stat-row"><span>พลังชีวิตสูงสุด</span><b>${stats.maxHp} <small style="color:#8cdbff">(${player.maxHp}+${stats.gearHp})</small></b></div>
    <div class="stat-row"><span>โอกาสคริติคอล</span><b>${Math.round(stats.critChance * 100)}%</b></div>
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
    const msg = err instanceof Error ? err.message : '';
    if (!msg.includes('popup-closed-by-user') && !msg.includes('cancelled-popup-request')) {
      toast('ไม่สามารถเข้าสู่ระบบด้วย Gmail ได้ กรุณาลองใหม่');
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

function renderOnlineModal(): void {
  const bar = document.getElementById('onlineAccountBar');
  if (bar) populateAuthContainer(bar, true);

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
        const right = document.createElement('span');
        right.textContent = `Lv.${rp.lv} · ${rp.cls}`;
        right.style.color = '#a8cbe8';
        right.style.fontSize = '10.5px';
        row.append(left, right);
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
      emptyChat.textContent = 'ยังไม่มีข้อความในแมพนี้ พิมพ์ทักทายเพื่อนด้านล่างได้เลย!';
      chatBox.appendChild(emptyChat);
    } else {
      for (const c of chatHistory) {
        const line = document.createElement('div');
        line.className = 'chat-msg';
        const who = document.createElement('b');
        who.textContent = `${c.isGm && !c.name.startsWith('[GM') ? '[GM] ' : ''}${c.name}: `;
        if (c.isGm) who.style.color = '#ffd659';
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
    }
    const stats = computeEffectiveStats(player);
    player.hp = stats.maxHp;
    sound.levelUp();
    toast(`GM: ตั้งเลเวลเป็น Lv.${player.lv}`);
    net.sendState(buildLocalWireState(), true);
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
  makeToolBtn('ฟื้นฟู HP เต็ม', () => {
    player.hp = computeEffectiveStats(player).maxHp;
    sound.pickup(true);
    toast('GM: ฟื้นฟู HP เต็มแล้ว');
    syncHud(true);
    savePlayer();
  });
  makeToolBtn('รีเซ็ตคูลดาวน์', () => {
    player.skill1Cooldown = 0;
    player.skill2Cooldown = 0;
    player.feverCooldown = 0;
    toast('GM: รีเซ็ตคูลดาวน์ทั้งหมด');
    syncHud(true);
  });
  makeToolBtn('ตีบวก +10★ ทั้งตัว', () => {
    const slots: EquipSlot[] = ['weapon', 'armor', 'badge', 'ring'];
    for (const s of slots) {
      const itemId = player.equipped[s];
      if (itemId) player.starLevels[itemId] = 10;
    }
    sound.levelUp();
    toast('GM: อุปกรณ์ที่สวมใส่ตีบวก +10★ แล้ว');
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
  MAP_ORDER.forEach((id) => {
    const m = MAPS[id];
    const unlocked = gmBypass || player.lv >= m.reqLv;
    const isCurrent = player.mapId === id;
    const countInMap = net.mapCounts[id] ?? 0;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `map-node${isCurrent ? ' current' : ''}`;
    btn.disabled = !unlocked;
    btn.innerHTML = `
      <b>${m.name} (${m.range}) · ${countInMap} คน</b>
      <span>${m.thaiName} — ${m.desc}</span>
      <span style="color:${isCurrent ? '#7dffb2' : unlocked ? '#ffe285' : '#ff8a9c'};font-weight:800">
        ${isCurrent ? 'กำลังอยู่ที่นี่' : unlocked ? (gmBypass && player.lv < m.reqLv ? 'GM วาร์ปอิสระ' : 'คลิกเพื่อวาร์ปทันที') : `ต้องการ Lv.${m.reqLv}`}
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
    textEl.textContent = 'สวัสดีจ้า! ต้องการซื้อยาฟื้นฟู พักผ่อนรักษาบาดแผลฟรี หรือฝึกฝนอัปเกรดไหม?';
    const stats = computeEffectiveStats(player);

    const healBtn = document.createElement('button');
    healBtn.type = 'button';
    healBtn.className = 'upgrade primary';
    healBtn.textContent = 'พักผ่อนฟื้นฟู HP เต็ม (ฟรี)';
    healBtn.onclick = () => {
      player.hp = stats.maxHp;
      sound.pickup(true);
      toast('ฟื้นฟูพลังชีวิตจนเต็มแล้ว!');
      syncHud(true);
      savePlayer();
    };
    actionsEl.appendChild(healBtn);

    const buyBtn = document.createElement('button');
    buyBtn.type = 'button';
    buyBtn.className = 'upgrade';
    buyBtn.textContent = 'ซื้อยาฟื้นฟูสีแดง +1 (10 Meso)';
    buyBtn.onclick = () => buyPotion();
    actionsEl.appendChild(buyBtn);

    const atkBtn = document.createElement('button');
    atkBtn.type = 'button';
    atkBtn.className = 'upgrade';
    atkBtn.textContent = `ฝึกฝน ATK +2 (${getAtkCost()} Meso)`;
    atkBtn.onclick = () => upgradeStat('atk');
    actionsEl.appendChild(atkBtn);

    const defBtn = document.createElement('button');
    defBtn.type = 'button';
    defBtn.className = 'upgrade';
    defBtn.textContent = `เสริมเกราะ DEF +1 (${getDefCost()} Meso)`;
    defBtn.onclick = () => upgradeStat('def');
    actionsEl.appendChild(defBtn);
  } else {
    const cls = getAdventurerClass(player.lv);
    textEl.textContent = `ข้าคืออัศวินไคร์ คลาสปัจจุบันของเจ้าคือ "${cls}" (Lv.${player.lv}) เลือกประตูมิติเพื่อเดินทางสู่สมรภูมิที่ปลดล็อกได้เลย!`;

    (['greenfield', 'ember', 'frostpeak', 'citadel'] as MapId[]).forEach((id) => {
      const m = MAPS[id];
      const unlocked = player.lv >= m.reqLv;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = unlocked ? 'upgrade primary' : 'upgrade';
      btn.disabled = !unlocked;
      btn.textContent = unlocked ? `วาปไป ${m.name} (${m.range})` : `${m.name} (ต้องการ Lv.${m.reqLv})`;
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

function performHitSweep(reachForward: number, dmgMultiplier: number, isSkill: boolean): void {
  const stats = computeEffectiveStats(player);
  const range =
    player.face > 0
      ? { l: player.x + 4, r: player.x + reachForward }
      : { l: player.x + player.w - reachForward, r: player.x + player.w - 4 };

  let hits = 0;
  let killsNow = 0;

  for (const e of enemies) {
    if (!e.alive) continue;
    const hitX = e.x + e.w > range.l && e.x < range.r;
    const hitY = Math.abs(e.y + e.h / 2 - (player.y + player.h / 2)) < (isSkill ? 96 : 76);
    if (!hitX || !hitY) continue;

    const isCrit = isSkill || Math.random() < stats.critChance;
    const dmg = Math.round(stats.atk * dmgMultiplier * (isCrit ? 1.55 : 1) + Math.random() * 2);
    e.hp -= dmg;
    e.hitFlash = 0.09;
    e.dir = player.face > 0 ? -1 : 1;
    e.x += player.face * (e.boss ? 8 : isSkill ? 24 : 16);
    hits += 1;

    addFloatingText(
      e.x + e.w / 2,
      e.y - 6,
      isCrit ? `CRIT -${dmg}!` : `-${dmg}`,
      isSkill ? '#ffca59' : isCrit ? '#ffe359' : '#ffffff',
      isCrit ? 1.25 : 1.0
    );
    spawnParticles(
      e.x + e.w / 2,
      e.y + e.h / 2,
      isCrit ? 12 : 7,
      isSkill ? '#ffb838' : isCrit ? '#ffe359' : '#9cf4ff',
      140,
      260
    );

    if (e.hp <= 0) {
      e.alive = false;
      e.koTimer = 0.35;
      e.vx = player.face * 130;
      e.vy = -170;
      killsNow += 1;
      player.kills += 1;
      if (e.boss) {
        player.bossKills += 1;
        if (player.dailyUnlockedDay < 7) player.dailyUnlockedDay += 1;
      }
      player.xp += e.xpReward * stats.xpMultiplier;
      player.coin += e.coinReward;

      // Primary meso/gem/potion drop
      drops.push({
        id: dropIdSeq++,
        x: e.x + e.w / 2 - 8,
        y: e.y + e.h / 2 - 8,
        vx: (Math.random() - 0.5) * 90,
        vy: -220,
        type: e.boss ? 'gem' : Math.random() < 0.14 ? 'potion' : 'coin',
        value: e.boss ? 12 : 2,
        ttl: 20,
      });

      // Maple monster material / rare gear drop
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
        toast(`ปราบบอส ${e.name} สำเร็จ! +${e.coinReward} Meso`);
      }

      const leveled = applyXpAndLevelUp(player);
      if (leveled > 0) {
        const newStats = computeEffectiveStats(player);
        player.hp = newStats.maxHp;
        sound.levelUp();
        document.getElementById('levelmsg')!.textContent =
          `เลเวล ${player.lv} • ATK +2 • MaxHP +14 • คลาส: ${getAdventurerClass(player.lv)}`;
        levelupModal.style.display = 'flex';
        spawnParticles(player.x + player.w / 2, player.y + 20, 24, '#ffe570', 180, 140);
        toast(`LEVEL UP! Lv.${player.lv}`);
      }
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
  attackCooldown = 0.28;
  sound.slash();
  net.sendState(buildLocalWireState(), true);
  performHitSweep(106, 1.0, false);
}

function triggerSkill1(): void {
  if (phase !== 'playing' || activeNpc || activeWin) return;
  if (player.skill1Cooldown > 0) {
    toast(`คลื่นดาบเมเปิลกำลังคูลดาวน์ (${Math.ceil(player.skill1Cooldown)}s)`);
    return;
  }
  player.skill1Cooldown = 3.5;
  skill1Timer = 0.36;
  attackCooldown = 0.28;
  sound.levelUp();
  net.sendState(buildLocalWireState(), true);
  spawnParticles(player.x + player.w / 2 + player.face * 36, player.y + 26, 14, '#ffc64f', 160, 120);
  performHitSweep(160, 1.8, true);
  syncHud(true);
}

function triggerSkill2(): void {
  if (phase !== 'playing' || activeNpc || activeWin) return;
  if (player.skill2Cooldown > 0) {
    toast(`พรเมเปิลกำลังคูลดาวน์ (${Math.ceil(player.skill2Cooldown)}s)`);
    return;
  }
  player.skill2Cooldown = 14;
  player.blessingTimer = 10;
  sound.levelUp();
  net.sendState(buildLocalWireState(), true);
  spawnParticles(player.x + player.w / 2, player.y + 24, 18, '#ffe270', 140, 80);
  addFloatingText(player.x + player.w / 2, player.y - 12, 'MAPLE BLESSING!', '#ffe270', 1.1);
  toast('เปิดใช้พรเมเปิล! เพิ่มพลังโจมตี + ออร่า 10 วินาที');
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
    if (!check.allowed) {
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
  const aliveCount = enemies.filter((e) => e.alive).length;
  const eventCount = getClaimableEventCount(player);
  const questDone = player.questProgress >= q.requiredCount;

  const cd1 = Math.ceil(player.skill1Cooldown);
  const cd2 = Math.ceil(player.skill2Cooldown);
  const key = `${Math.ceil(player.hp)}/${stats.maxHp}|${player.lv}|${player.xp}|${player.coin}|${stats.atk}|${stats.def}|${player.potions}|${player.kills}|${player.mapId}|${player.tier}|${aliveCount}|${player.questIndex}|${player.questProgress}|${nearPortal?.id || ''}|${nearNpc?.id || ''}|${eventCount}|${player.unseenBagCount}|${cd1}|${cd2}|${player.feverTimer > 0}`;
  if (!force && key === lastHudKey) return;
  lastHudKey = key;

  document.body.dataset.map = player.mapId;
  document.body.dataset.tier = String(player.tier);
  document.body.dataset.aliveEnemies = String(aliveCount);
  document.body.dataset.nearPortal = nearPortal ? nearPortal.id : '';
  document.body.dataset.nearNpc = nearNpc ? nearNpc.id : '';

  document.getElementById('classline')!.textContent = getAdventurerClass(player.lv);
  document.getElementById('zoneShort')!.textContent = m.thaiName;
  document.getElementById('hp')!.textContent = `${Math.ceil(player.hp)}/${stats.maxHp}`;
  (document.getElementById('hpbar') as HTMLElement).style.width = `${Math.max(0, Math.min(100, (100 * player.hp) / stats.maxHp))}%`;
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

  const questBadge = document.getElementById('questBadge')!;
  questBadge.classList.toggle('show', questDone);

  const cd1El = document.getElementById('skill1Cd')!;
  cd1El.textContent = cd1 > 0 ? `${cd1}s` : '';
  cd1El.classList.toggle('active', cd1 > 0);

  const cd2El = document.getElementById('skill2Cd')!;
  cd2El.textContent = cd2 > 0 ? `${cd2}s` : '';
  cd2El.classList.toggle('active', cd2 > 0);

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

  // Cooldowns & Buff Timers
  if (attackTimer > 0) attackTimer = Math.max(0, attackTimer - dtSec);
  if (attackCooldown > 0) attackCooldown = Math.max(0, attackCooldown - dtSec);
  if (skill1Timer > 0) skill1Timer = Math.max(0, skill1Timer - dtSec);
  if (player.skill1Cooldown > 0) player.skill1Cooldown = Math.max(0, player.skill1Cooldown - dtSec);
  if (player.skill2Cooldown > 0) player.skill2Cooldown = Math.max(0, player.skill2Cooldown - dtSec);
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
  if (ladder && (held.up || held.down) && !nearPortal) {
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
    const moveSpeed = player.blessingTimer > 0 ? 265 : 235;
    player.vx = 0;
    if (held.left) {
      player.vx = -moveSpeed;
      player.face = -1;
    }
    if (held.right) {
      player.vx = moveSpeed;
      player.face = 1;
    }
    player.x = Math.max(12, Math.min(map.width - player.w - 12, player.x + player.vx * dtSec));
    if (player.onGround) {
      player.walkDist += Math.abs(player.vx) * dtSec;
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

  const spawned = updateMapRespawns(player.mapId, enemies, mapSpawns[player.mapId], dtSec, false);
  for (const s of spawned) {
    spawnParticles(s.x + s.w / 2, s.y + s.h / 2, 8, '#b5f5ff', 80, 90);
  }

  const stats = computeEffectiveStats(player);

  for (const e of enemies) {
    advanceEnemyAI(e, player.x + player.w / 2, player.y + player.h / 2, dtSec, simTime);
    if (!e.alive) continue;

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

  drops = drops.filter((d) => {
    d.ttl -= dtSec;
    if (d.ttl <= 0) return false;
    d.vy += 880 * dtSec;
    d.x += d.vx * dtSec;
    const prevB = d.y + 16;
    const nextB = prevB + d.vy * dtSec;
    const col = resolvePlatformCollision(prevB, nextB, d.x, 16, 16, d.vy, map.floorY, map.platforms, false);
    d.y = col.y;
    d.vy = col.vy;
    if (col.onGround) d.vx *= 0.7;

    if (Math.abs(player.x + player.w / 2 - (d.x + 8)) < 40 && Math.abs(player.y + player.h / 2 - (d.y + 8)) < 50) {
      if (d.type === 'gem') {
        player.coin += 12;
        player.xp += 55 * stats.xpMultiplier;
        sound.pickup(true);
        addFloatingText(d.x + 8, d.y - 6, '+12 Meso +EXP', '#73ecff', 1);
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
        player.coin += d.value;
        sound.pickup(false);
        addFloatingText(d.x + 8, d.y - 6, `+${d.value} Meso`, '#ffe066', 0.95);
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

  net.sendState(buildLocalWireState());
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
    player.coin = Math.max(0, player.coin - 5);
    enterMap('town');
  } else if (enemies.length === 0) {
    updateMapRespawns(player.mapId, enemies, mapSpawns[player.mapId], 0, true);
  }
  setPhase('playing');
  net.sendIdentityAndState(buildLocalWireState());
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

  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space', 'KeyA', 'KeyD', 'KeyW', 'KeyS', 'KeyJ', 'KeyZ', 'KeyE', 'KeyH', 'Digit1', 'Digit2'].includes(e.code)) {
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
  if (net.sendChat(input.value)) {
    input.value = '';
  }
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
    bagTab = (btn.dataset.bagTab as ItemCategory) || 'equip';
    renderBagModal();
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
  const validMap: MapId = cloud.mapId && MAPS[cloud.mapId] ? cloud.mapId : 'town';
  player.mapId = validMap;
  player.x = typeof cloud.x === 'number' ? cloud.x : MAPS[validMap].spawnX;
  player.y = typeof cloud.y === 'number' ? cloud.y : MAPS[validMap].spawnY;
  player.lv = typeof cloud.lv === 'number' ? Math.max(1, cloud.lv) : player.lv;
  player.xp = typeof cloud.xp === 'number' ? Math.max(0, cloud.xp) : player.xp;
  player.coin = typeof cloud.coin === 'number' ? Math.max(0, cloud.coin) : player.coin;
  player.atk = typeof cloud.atk === 'number' ? Math.max(1, cloud.atk) : player.atk;
  player.def = typeof cloud.def === 'number' ? Math.max(0, cloud.def) : player.def;
  player.maxHp = typeof cloud.maxHp === 'number' ? Math.max(1, cloud.maxHp) : player.maxHp;
  player.kills = typeof cloud.kills === 'number' ? Math.max(0, cloud.kills) : player.kills;
  player.bossKills = typeof cloud.bossKills === 'number' ? Math.max(0, cloud.bossKills) : player.bossKills;
  player.etcCollected = typeof cloud.etcCollected === 'number' ? Math.max(0, cloud.etcCollected) : player.etcCollected;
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
  if (typeof cloud.dailyUnlockedDay === 'number') player.dailyUnlockedDay = Math.max(1, Math.min(7, cloud.dailyUnlockedDay));
  if (Array.isArray(cloud.dailyClaimedDays)) player.dailyClaimedDays = [...cloud.dailyClaimedDays];
  if (Array.isArray(cloud.eventClaimedIds)) player.eventClaimedIds = [...cloud.eventClaimedIds];
  if (typeof cloud.unseenBagCount === 'number') player.unseenBagCount = Math.max(0, cloud.unseenBagCount);
  syncPotionCount(player);
  const stats = computeEffectiveStats(player);
  player.hp = typeof cloud.hp === 'number' ? Math.max(1, Math.min(stats.maxHp, cloud.hp)) : stats.maxHp;
  enemies = [];
  drops = [];
  updateMapRespawns(player.mapId, enemies, mapSpawns[player.mapId], 0, true);
  cam = Math.max(0, Math.min(Math.max(0, MAPS[player.mapId].width - viewW), player.x - viewW * 0.4));
  syncHud(true);
}

// Subscribe to Firebase Auth (Gmail login + exclusive GM/Dev verification)
subscribeAuth((user) => {
  currentAuthUser = user;
  renderAuthContainers();
  syncOnlineBadges();

  void getAuthIdToken().then((token) => {
    net.sendIdentityAndState(buildLocalWireState(), token);
  });

  if (user && user.isGm) {
    toast('ยืนยันสิทธิ์ GM/Dev (ffsmilepay53@gmail.com) สำเร็จ! กด F9 เพื่อเปิดแผงควบคุม');
  }

  if (user && user.emailVerified) {
    void loadCloudPlayerSave(user.uid)
      .then((cloud) => {
        if (cloud) {
          applyCloudSaveData(cloud);
          void getAuthIdToken().then((token) => {
            net.sendIdentityAndState(buildLocalWireState(), token);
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
net.connect(buildLocalWireState(), null);
syncOnlineBadges();
syncHud(true);

const autostart = new URLSearchParams(window.location.search).get('autostart') === '1';
setPhase(autostart ? 'playing' : 'title');
requestAnimationFrame(loop);

void QUESTS;
