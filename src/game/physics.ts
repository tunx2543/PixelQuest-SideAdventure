import { MAPS, QUESTS } from './maps';
import type {
  Enemy,
  Ladder,
  MapId,
  NpcDef,
  Platform,
  PlayerState,
  Portal,
  QuestDef,
  SpawnPoint,
} from './types';

export function needXp(lv: number): number {
  return 35 + lv * 22;
}

export function getAdventurerClass(lv: number, job: PlayerState['job'] = 'beginner'): string {
  if (job === 'warrior') {
    if (lv >= 16) return 'ราชันย์อัศวินดาบ';
    if (lv >= 11) return 'อัศวินเพลิงมังกร';
    if (lv >= 6) return 'ขุนพลดาบเมเปิล';
    return 'นักรบดาบเหล็ก';
  }
  if (job === 'ranger') {
    if (lv >= 16) return 'จักรพรรดิสายลม';
    if (lv >= 11) return 'จอมธนูพายุเหมันต์';
    if (lv >= 6) return 'พรานเงาเมเปิล';
    return 'นักล่าสายลม';
  }
  if (job === 'mage') {
    if (lv >= 16) return 'มหาปราชญ์ดารา';
    if (lv >= 11) return 'จอมเวทอาร์คเมเปิล';
    if (lv >= 6) return 'นักเวทอัคคี';
    return 'จอมเวทเมเปิล';
  }
  if (lv >= 16) return 'จอมราชันย์เงา';
  if (lv >= 11) return 'อัศวินมังกรน้ำแข็ง';
  if (lv >= 6) return 'นักรบเพลิง';
  if (lv >= 3) return 'นักดาบเมเปิล';
  return 'นักผจญภัยฝึกหัด';
}

export interface CollisionResult {
  y: number;
  vy: number;
  onGround: boolean;
  tier: number;
}

/**
 * Resolves vertical collision against the ground floor and one-way elevated platforms.
 * Players can jump UP through one-way platforms from below and land on top when falling.
 * Holding dropThrough lets the player drop down from elevated tiers (tier > 0).
 */
export function resolvePlatformCollision(
  prevBottom: number,
  nextBottom: number,
  x: number,
  w: number,
  h: number,
  vy: number,
  floorY: number,
  platforms: Platform[],
  dropThrough: boolean
): CollisionResult {
  if (vy >= 0 && !dropThrough) {
    let bestPlat: Platform | null = null;
    for (const plat of platforms) {
      const horizOverlap = x + w - 6 > plat.x && x + 6 < plat.x + plat.w;
      if (!horizOverlap) continue;
      if (prevBottom <= plat.y + 10 && nextBottom >= plat.y) {
        if (!bestPlat || plat.y < bestPlat.y) {
          bestPlat = plat;
        }
      }
    }
    if (bestPlat) {
      return {
        y: bestPlat.y - h,
        vy: 0,
        onGround: true,
        tier: bestPlat.tier,
      };
    }
  }

  if (nextBottom >= floorY && vy >= 0) {
    return {
      y: floorY - h,
      vy: 0,
      onGround: true,
      tier: 0,
    };
  }

  return {
    y: nextBottom - h,
    vy,
    onGround: false,
    tier: 0,
  };
}

export function findOverlapLadder(
  x: number,
  y: number,
  w: number,
  h: number,
  ladders: Ladder[]
): Ladder | null {
  const cx = x + w / 2;
  const bottom = y + h;
  for (const lad of ladders) {
    const withinX = cx >= lad.x - 10 && cx <= lad.x + lad.w + 10;
    const withinY = bottom >= lad.topY - 6 && y <= lad.bottomY;
    if (withinX && withinY) return lad;
  }
  return null;
}

export function findNearestPortal(
  px: number,
  py: number,
  pw: number,
  ph: number,
  portals: Portal[]
): Portal | null {
  const cx = px + pw / 2;
  const bottom = py + ph;
  let best: Portal | null = null;
  let bestDist = Infinity;
  for (const portal of portals) {
    const dx = Math.abs(cx - portal.x);
    const dy = Math.abs(bottom - portal.y);
    if (dx <= 44 && dy <= 64) {
      const d = dx + dy;
      if (d < bestDist) {
        bestDist = d;
        best = portal;
      }
    }
  }
  return best;
}

export function canUsePortal(portal: Portal, playerLv: number): { allowed: boolean; reason?: string } {
  if (playerLv < portal.reqLv) {
    return {
      allowed: false,
      reason: `ต้องเลเวล ${portal.reqLv} เพื่อเข้าสู่ ${MAPS[portal.targetMap].name}`,
    };
  }
  return { allowed: true };
}

export function findNearestNpc(
  px: number,
  py: number,
  pw: number,
  ph: number,
  npcs: NpcDef[]
): NpcDef | null {
  const cx = px + pw / 2;
  const bottom = py + ph;
  let best: NpcDef | null = null;
  let bestDist = Infinity;
  for (const npc of npcs) {
    const dx = Math.abs(cx - npc.x);
    const dy = Math.abs(bottom - npc.y);
    if (dx <= 66 && dy <= 70) {
      const d = dx + dy;
      if (d < bestDist) {
        bestDist = d;
        best = npc;
      }
    }
  }
  return best;
}

function defaultSpriteKeyForSpawn(spawn: SpawnPoint): string | undefined {
  if (spawn.spriteKey) return spawn.spriteKey;
  if (spawn.boss) {
    if (spawn.bossName === 'Magma Golem') return 'miniboss_magma_golem';
    if (spawn.bossName === 'Abyss Knight') return 'worldboss_abyss_sovereign';
    return undefined;
  }
  if (spawn.kind === 'slime') return 'normal_crystal_slime';
  if (spawn.kind === 'shroom') return 'normal_barkhelm_shroom';
  if (spawn.kind === 'bat') return 'normal_nightwing_gargoyle';
  if (spawn.kind === 'wolf') return 'rare_frostfang_direwolf';
  return undefined;
}

export function createEnemyFromSpawn(mapId: MapId, spawn: SpawnPoint, seqId: number): Enemy {
  const mapIdx = Math.max(0, MAPS[mapId].index - 1); // 0..3 for hunting zones
  const isBoss = spawn.boss;
  const resolvedTier = spawn.monsterTier || (isBoss ? (spawn.bossName === 'Abyss Knight' ? 'worldboss' : 'miniboss') : 'normal');
  const isWorldBoss = resolvedTier === 'worldboss';
  const isElite = !isBoss && resolvedTier === 'elite';
  const isRare = !isBoss && resolvedTier === 'rare';
  const w = isWorldBoss ? 88 : isBoss ? 78 : isElite ? 58 : isRare ? 58 : spawn.kind === 'wolf' ? 50 : spawn.kind === 'slime' ? 42 : 44;
  const h = isWorldBoss ? 86 : isBoss ? 72 : isElite ? 64 : isRare ? 52 : spawn.kind === 'slime' ? 34 : 42;
  const yOffset = spawn.behavior === 'flyer' && !isBoss ? 52 : h;
  const baseSpeed = isWorldBoss
    ? 64 + mapIdx * 10
    : isBoss
      ? 58 + mapIdx * 10
      : isRare
        ? 84 + mapIdx * 12
        : isElite
          ? 68 + mapIdx * 10
          : spawn.behavior === 'charger'
            ? 76 + mapIdx * 12
            : 52 + mapIdx * 10;
  const maxHp = isWorldBoss
    ? Math.round((38 + mapIdx * 28) * 1.35)
    : isBoss
      ? 38 + mapIdx * 28
      : isRare
        ? Math.round((5 + mapIdx * 4) * 3.1)
        : isElite
          ? Math.round((5 + mapIdx * 4) * 2.4)
          : 5 + mapIdx * 4;
  const atkDamage = isWorldBoss
    ? Math.round((14 + mapIdx * 5) * 1.25)
    : isBoss
      ? 14 + mapIdx * 5
      : isRare
        ? Math.round((6 + mapIdx * 3) * 1.6)
        : isElite
          ? Math.round((6 + mapIdx * 3) * 1.4)
          : 6 + mapIdx * 3;
  const xpReward = isWorldBoss
    ? Math.round((120 + mapIdx * 45) * 1.5)
    : isBoss
      ? 120 + mapIdx * 45
      : isRare
        ? Math.round((18 + mapIdx * 8) * 3.0)
        : isElite
          ? Math.round((18 + mapIdx * 8) * 2.2)
          : 18 + mapIdx * 8;
  const coinReward = isWorldBoss
    ? Math.round((22 + mapIdx * 10) * 1.5)
    : isBoss
      ? 22 + mapIdx * 10
      : isRare
        ? Math.round((3 + mapIdx * 2) * 3.2)
        : isElite
          ? Math.round((3 + mapIdx * 2) * 2.5)
          : 3 + mapIdx * 2;

  return {
    id: `${spawn.id}_${seqId}`,
    spawnId: spawn.id,
    mapId,
    kind: spawn.kind,
    behavior: spawn.behavior,
    boss: isBoss,
    monsterTier: resolvedTier,
    spriteKey: defaultSpriteKeyForSpawn(spawn),
    name: spawn.displayName || spawn.bossName || spawn.kind,
    color: spawn.bossColor || '#75c96d',
    x: spawn.x - w / 2,
    y: spawn.y - yOffset,
    w,
    h,
    vx: baseSpeed,
    vy: 0,
    baseSpeed,
    dir: seqId % 2 === 0 ? 1 : -1,
    patrolMinX: spawn.patrolMinX,
    patrolMaxX: spawn.patrolMaxX,
    surfaceY: spawn.y,
    baseY: spawn.y - yOffset,
    hp: maxHp,
    maxHp,
    atkDamage,
    xpReward,
    coinReward,
    alive: true,
    koTimer: 0,
    hitFlash: 0,
    hopTimer: 0.6 + (seqId % 3) * 0.4,
    telegraphTimer: 0,
    chargeTimer: 0,
    spawnAnim: 0.45,
    phaseOffset: seqId * 1.1,
  };
}

let nextEnemySeq = 1;

/**
 * Ensures continuous monster spawning: if a spawn point has no living/dying enemy,
 * ticks down its cooldown and spawns a new enemy on its platform tier.
 */
export function updateMapRespawns(
  mapId: MapId,
  enemies: Enemy[],
  spawns: SpawnPoint[],
  dtSec: number,
  immediate = false
): Enemy[] {
  const created: Enemy[] = [];
  for (const sp of spawns) {
    const existing = enemies.find((e) => e.spawnId === sp.id && (e.alive || e.koTimer > 0));
    if (existing) {
      sp.cooldown = sp.respawnSec;
      continue;
    }
    if (immediate) {
      sp.cooldown = 0;
    } else {
      sp.cooldown -= dtSec;
    }
    if (sp.cooldown <= 0) {
      const fresh = createEnemyFromSpawn(mapId, sp, nextEnemySeq++);
      enemies.push(fresh);
      created.push(fresh);
      sp.cooldown = sp.respawnSec;
    }
  }
  return created;
}

export function advanceEnemyAI(
  e: Enemy,
  playerX: number,
  playerY: number,
  dtSec: number,
  simTimeSec: number
): void {
  if (!e.alive) {
    if (e.koTimer > 0) {
      e.koTimer = Math.max(0, e.koTimer - dtSec);
      e.vy += 650 * dtSec;
      e.x += e.vx * dtSec;
      e.y += e.vy * dtSec;
    }
    return;
  }

  if (e.hitFlash > 0) e.hitFlash = Math.max(0, e.hitFlash - dtSec);
  if (e.spawnAnim > 0) e.spawnAnim = Math.max(0, e.spawnAnim - dtSec);
  if (e.burnTimer && e.burnTimer > 0) e.burnTimer = Math.max(0, e.burnTimer - dtSec);
  if (e.slowTimer && e.slowTimer > 0) e.slowTimer = Math.max(0, e.slowTimer - dtSec);
  if (e.stunTimer && e.stunTimer > 0) {
    e.stunTimer = Math.max(0, e.stunTimer - dtSec);
    e.telegraphTimer = 0;
    e.chargeTimer = 0;
    return;
  }

  const speedMult = e.slowTimer && e.slowTimer > 0 ? 0.55 : 1;
  const effDt = dtSec * speedMult;
  const distX = playerX - (e.x + e.w / 2);
  const distY = Math.abs(playerY - (e.y + e.h / 2));

  if (e.behavior === 'flyer') {
    const inAggro = Math.abs(distX) < 220 && distY < 130;
    if (e.chargeTimer > 0) {
      e.chargeTimer -= dtSec;
      e.x += e.dir * e.baseSpeed * 2.2 * effDt;
    } else if (e.telegraphTimer > 0) {
      e.telegraphTimer -= dtSec;
      if (e.telegraphTimer <= 0) {
        e.chargeTimer = 0.55;
      }
    } else {
      e.x += e.dir * e.baseSpeed * effDt;
      e.y = e.baseY + Math.sin(simTimeSec * 3.4 + e.phaseOffset) * 14;
      if (inAggro) {
        e.dir = distX >= 0 ? 1 : -1;
        e.telegraphTimer = 0.35;
      }
    }
  } else if (e.behavior === 'charger' || e.behavior === 'boss') {
    const sameTier = distY < 80 && Math.abs(distX) < (e.boss ? 300 : 230);
    if (e.chargeTimer > 0) {
      e.chargeTimer -= dtSec;
      e.x += e.dir * e.baseSpeed * (e.boss ? 2.4 : 2.6) * effDt;
    } else if (e.telegraphTimer > 0) {
      e.telegraphTimer -= dtSec;
      if (e.telegraphTimer <= 0) {
        e.chargeTimer = e.boss ? 0.65 : 0.55;
      }
    } else {
      e.x += e.dir * e.baseSpeed * effDt;
      if (sameTier) {
        e.dir = distX >= 0 ? 1 : -1;
        e.telegraphTimer = e.boss ? 0.55 : 0.4;
      }
    }
    // Keep ground/platform alignment for charger/boss
    e.y = e.surfaceY - e.h;
  } else {
    // hopper (slime / shroom)
    e.x += e.dir * e.baseSpeed * effDt;
    e.hopTimer -= dtSec;
    if (e.hopTimer <= 0 && e.y + e.h >= e.surfaceY - 1) {
      e.vy = -210;
      e.hopTimer = 1.1 + (e.phaseOffset % 0.7);
    }
    e.vy += 680 * dtSec;
    e.y += e.vy * dtSec;
    if (e.y + e.h >= e.surfaceY) {
      e.y = e.surfaceY - e.h;
      e.vy = 0;
    }
  }

  // Clamp within platform patrol bounds
  if (e.x < e.patrolMinX) {
    e.x = e.patrolMinX;
    e.dir = 1;
    e.chargeTimer = 0;
  } else if (e.x + e.w > e.patrolMaxX) {
    e.x = e.patrolMaxX - e.w;
    e.dir = -1;
    e.chargeTimer = 0;
  }
}

export function applyXpAndLevelUp(p: PlayerState): number {
  let levelsGained = 0;
  while (p.xp >= needXp(p.lv)) {
    p.xp -= needXp(p.lv);
    p.lv += 1;
    p.maxHp += 14;
    p.maxMp = (p.maxMp ?? 60) + 10;
    p.atk += 2;
    if (p.lv % 2 === 0) p.def += 1;
    p.ap = (p.ap ?? 0) + 5;
    p.sp = (p.sp ?? 0) + 1;
    p.hp = p.maxHp;
    p.mp = p.maxMp;
    levelsGained += 1;
  }
  return levelsGained;
}

export function getActiveQuest(questIndex: number): QuestDef {
  return QUESTS[Math.min(questIndex, QUESTS.length - 1)];
}

export function recordKillForQuest(p: PlayerState, bossName?: string): boolean {
  const q = getActiveQuest(p.questIndex);
  if (q.targetType === 'any') {
    p.questProgress = Math.min(q.requiredCount, p.questProgress + 1);
    return p.questProgress >= q.requiredCount;
  }
  if (q.targetType === 'boss' && bossName && bossName === q.targetBossName) {
    p.questProgress = q.requiredCount;
    return true;
  }
  return false;
}

export function claimQuestReward(p: PlayerState): QuestDef | null {
  const q = getActiveQuest(p.questIndex);
  if (p.questProgress < q.requiredCount) return null;
  p.coin += q.coinReward;
  p.xp += q.xpReward;
  p.potions += q.potionReward;
  p.questProgress = 0;
  if (p.questIndex < QUESTS.length - 1) {
    p.questIndex += 1;
  }
  applyXpAndLevelUp(p);
  return q;
}
