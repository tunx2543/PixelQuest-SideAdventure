import {
  HERO_CELL_SIZE,
  computeDashAfterimages,
  getJobSpriteKey,
  getJobVfxPalette,
  getJobVfxSprites,
  selectHeroAnimPose,
  type HeroAnimPose,
} from './animation';
import { CANVAS_H, CANVAS_W } from './maps';
import { PET_DEFS, TITLE_DEFS } from './systems';
import type {
  Drop,
  Enemy,
  FloatingText,
  GameMap,
  JobId,
  Ladder,
  NpcDef,
  Particle,
  Platform,
  PlayerState,
  Portal,
  RemotePlayer,
} from './types';

export interface RenderContext {
  ctx: CanvasRenderingContext2D;
  viewW: number;
  viewH: number;
  map: GameMap;
  cam: number;
  simTime: number;
  shakeX: number;
  shakeY: number;
  heroSurface: HTMLCanvasElement | null;
  mapArtSurfaces: (HTMLCanvasElement | null)[];
  monsterSurfaces: Record<string, HTMLImageElement | HTMLCanvasElement | null>;
  spriteSurfaces: Record<string, HTMLImageElement | null>;
  player: PlayerState;
  remotePlayers: RemotePlayer[];
  localPlayerName: string;
  localIsGmail: boolean;
  localIsGm: boolean;
  localChatText: string;
  enemies: Enemy[];
  drops: Drop[];
  floatingTexts: FloatingText[];
  particles: Particle[];
  ambientParticles: { x: number; y: number; vx: number; vy: number; size: number; phase: number }[];
  attackTimer: number;
  skill1Timer: number;
  skill2Timer: number;
  skill3Timer: number;
  petPos: { x: number; y: number } | null;
  effectiveMaxHp: number;
  nearPortal: Portal | null;
  nearNpc: NpcDef | null;
  questReady: boolean;
  showHudHints: boolean;
}

function isImgReady(img: HTMLImageElement | null | undefined): img is HTMLImageElement {
  return Boolean(img && img.complete && img.naturalWidth > 0);
}

let dashTintCanvas: HTMLCanvasElement | null = null;
function getDashTintCanvas(): HTMLCanvasElement {
  if (!dashTintCanvas) {
    dashTintCanvas = document.createElement('canvas');
    dashTintCanvas.width = HERO_CELL_SIZE;
    dashTintCanvas.height = HERO_CELL_SIZE;
  }
  return dashTintCanvas;
}

function drawHeroSpriteFrame(
  ctx: CanvasRenderingContext2D,
  sheet: HTMLImageElement,
  pose: HeroAnimPose,
  cx: number,
  bottomY: number,
  face: 1 | -1,
  scaleX: number,
  scaleY: number,
  tintColor?: string
): void {
  const sx = pose.col * HERO_CELL_SIZE;
  const sy = pose.row * HERO_CELL_SIZE;
  const drawSize = 86;
  const footAnchorY = 80;

  ctx.save();
  ctx.translate(cx, bottomY + pose.bobY);
  ctx.scale(face * scaleX * pose.stretchX, scaleY * pose.stretchY);
  if (pose.tiltRad !== 0) ctx.rotate(pose.tiltRad);
  ctx.imageSmoothingEnabled = false;

  if (tintColor) {
    const off = getDashTintCanvas();
    const octx = off.getContext('2d');
    if (octx) {
      octx.clearRect(0, 0, HERO_CELL_SIZE, HERO_CELL_SIZE);
      octx.globalCompositeOperation = 'source-over';
      octx.imageSmoothingEnabled = false;
      octx.drawImage(sheet, sx, sy, HERO_CELL_SIZE, HERO_CELL_SIZE, 0, 0, HERO_CELL_SIZE, HERO_CELL_SIZE);
      octx.globalCompositeOperation = 'source-atop';
      octx.fillStyle = tintColor;
      octx.fillRect(0, 0, HERO_CELL_SIZE, HERO_CELL_SIZE);
      octx.globalCompositeOperation = 'source-over';
      ctx.drawImage(off, 0, 0, HERO_CELL_SIZE, HERO_CELL_SIZE, -drawSize / 2, -footAnchorY, drawSize, drawSize);
      ctx.restore();
      return;
    }
  }

  ctx.drawImage(sheet, sx, sy, HERO_CELL_SIZE, HERO_CELL_SIZE, -drawSize / 2, -footAnchorY, drawSize, drawSize);
  ctx.restore();
}

function drawVfxSprite(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | null | undefined,
  cx: number,
  cy: number,
  drawW: number,
  drawH: number,
  face: 1 | -1,
  alpha = 1,
  rotRad = 0,
  anchorBottom = false
): void {
  if (!isImgReady(img) || alpha <= 0.01) return;
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  ctx.translate(cx, cy);
  ctx.scale(face, 1);
  if (rotRad !== 0) ctx.rotate(rotRad);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  const yOff = anchorBottom ? -drawH : -drawH / 2;
  ctx.drawImage(img, -drawW / 2, yOff, drawW, drawH);
  ctx.restore();
}

function drawCrescentSlash(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  face: 1 | -1,
  radius: number,
  thickness: number,
  startAngle: number,
  endAngle: number,
  outerColor: string,
  coreColor: string,
  alpha: number
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(face, 1);
  ctx.globalAlpha = alpha;

  // Tapered crescent blade arc polygon
  const steps = 16;
  ctx.beginPath();
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const a = startAngle + (endAngle - startAngle) * t;
    const rOuter = radius + Math.sin(t * Math.PI) * (thickness * 0.55);
    const px = Math.cos(a) * rOuter;
    const py = Math.sin(a) * rOuter * 0.85;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  for (let i = steps; i >= 0; i--) {
    const t = i / steps;
    const a = startAngle + (endAngle - startAngle) * t;
    const rInner = radius - Math.sin(t * Math.PI) * (thickness * 0.52);
    const px = Math.cos(a) * rInner;
    const py = Math.sin(a) * rInner * 0.85;
    ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = outerColor;
  ctx.fill();

  // Bright inner energy edge
  ctx.beginPath();
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const a = startAngle + (endAngle - startAngle) * t;
    const rOuter = radius + Math.sin(t * Math.PI) * (thickness * 0.24);
    const px = Math.cos(a) * rOuter;
    const py = Math.sin(a) * rOuter * 0.85;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  for (let i = steps; i >= 0; i--) {
    const t = i / steps;
    const a = startAngle + (endAngle - startAngle) * t;
    const rInner = radius - Math.sin(t * Math.PI) * (thickness * 0.16);
    const px = Math.cos(a) * rInner;
    const py = Math.sin(a) * rInner * 0.85;
    ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = coreColor;
  ctx.fill();
  ctx.restore();
}

function drawCombatVfx(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  face: 1 | -1,
  job: JobId | undefined,
  simTime: number,
  attackTimer: number,
  skill1Timer: number,
  skill2Timer: number,
  skill3Timer: number,
  spriteSurfaces: Record<string, HTMLImageElement | null>
): void {
  const pal = getJobVfxPalette(job);
  const vfx = getJobVfxSprites(job);
  const cx = x + w / 2;
  const midY = y + h * 0.52;
  const groundY = y + h;

  // Skill 2: Maple Blessing cast pillar + enchantment halo crest
  if (skill2Timer > 0) {
    const p2 = Math.max(0, Math.min(1, 1 - skill2Timer / 0.75));
    const pillarAlpha = Math.sin(Math.min(1, p2 * 1.1) * Math.PI) * 0.72;
    const haloScale = 0.75 + p2 * 0.6;
    drawVfxSprite(
      ctx,
      spriteSurfaces[vfx.skill2Halo],
      cx,
      midY - 6,
      118 * haloScale,
      118 * haloScale,
      1,
      (1 - p2) * 0.68,
      simTime * 2.4
    );
    drawVfxSprite(
      ctx,
      spriteSurfaces[vfx.skill2Pillar],
      cx,
      groundY + 6,
      114 * (0.9 + p2 * 0.16),
      146 * (0.88 + p2 * 0.2),
      1,
      pillarAlpha,
      0,
      true
    );
  }

  // Skill 3: Class Ultimate 2D Graphic Art Sequence
  if (skill3Timer > 0) {
    const prog = Math.max(0, Math.min(1, 1 - skill3Timer / 0.72));
    const fadeTail = prog > 0.78 ? Math.max(0, 1 - (prog - 0.78) / 0.22) : 1;

    if (job === 'mage') {
      const impactX = cx + face * 94;
      const circleImg = spriteSurfaces[vfx.ultGround];
      if (isImgReady(circleImg)) {
        ctx.save();
        ctx.translate(impactX, groundY - 4);
        ctx.scale(1, 0.36);
        ctx.rotate(simTime * 2.8);
        ctx.globalAlpha = Math.min(0.95, 0.35 + prog * 1.6) * fadeTail;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        const cSize = 186 + prog * 34;
        ctx.drawImage(circleImg, -cSize / 2, -cSize / 2, cSize, cSize);
        ctx.restore();
      }

      // Descending blazing star meteor comet
      const metProg = Math.min(1, prog / 0.38);
      if (prog < 0.44) {
        const startX = impactX - face * 116;
        const startY = y - 165;
        const mx = startX + (impactX - startX) * metProg;
        const my = startY + (groundY - 46 - startY) * metProg;
        const mScale = 0.88 + metProg * 0.28;
        drawVfxSprite(
          ctx,
          spriteSurfaces[vfx.ultMain],
          mx,
          my,
          144 * mScale,
          144 * mScale,
          face,
          prog < 0.36 ? 0.98 : Math.max(0, 1 - (prog - 0.36) / 0.08)
        );
      }

      // Inferno detonation plume + arcane crystal eruption + impact star flare
      if (prog >= 0.34) {
        const exp = (prog - 0.34) / 0.66;
        const pop = Math.min(1, exp * 3.2);
        const burstAlpha = exp > 0.7 ? Math.max(0, 1 - (exp - 0.7) / 0.3) : 1;
        drawVfxSprite(
          ctx,
          spriteSurfaces.vfx_mage_crystals,
          impactX,
          groundY + 6,
          164 * (0.7 + pop * 0.35),
          126 * (0.55 + pop * 0.48),
          face,
          burstAlpha * 0.92,
          0,
          true
        );
        drawVfxSprite(
          ctx,
          spriteSurfaces[vfx.ultImpact],
          impactX,
          groundY + 8,
          208 * (0.65 + pop * 0.4),
          208 * (0.6 + pop * 0.45),
          face,
          burstAlpha
        , 0, true);
        if (exp < 0.42) {
          drawVfxSprite(
            ctx,
            spriteSurfaces[vfx.hitFlash],
            impactX,
            groundY - 38,
            136 * (0.7 + exp * 1.4),
            136 * (0.7 + exp * 1.4),
            1,
            (1 - exp / 0.42) * 0.95,
            exp * 0.8
          );
        }
      }
      return;
    }

    if (job === 'ranger') {
      // Bow release sonic wind cone at hero
      if (prog < 0.5) {
        const fp = prog / 0.5;
        drawVfxSprite(
          ctx,
          spriteSurfaces.vfx_ranger_flash,
          cx + face * (26 + fp * 22),
          midY - 8,
          112 * (0.75 + fp * 0.4),
          112 * (0.75 + fp * 0.4),
          face,
          (1 - fp) * 0.95,
          -0.25
        );
      }

      // Multi-wave diagonal Tempest Arrow Volleys + piercing gale arrows
      for (let wIdx = 0; wIdx < 2; wIdx++) {
        const delay = wIdx * 0.16;
        const vp = Math.max(0, Math.min(1, (prog - delay) / 0.68));
        if (vp <= 0) continue;
        const vx = cx + face * (56 + wIdx * 78) + face * vp * 26;
        const vy = y - 105 + vp * 120;
        const vAlpha = vp > 0.72 ? Math.max(0, 1 - (vp - 0.72) / 0.28) : Math.min(1, vp * 4);
        drawVfxSprite(
          ctx,
          spriteSurfaces[vfx.ultMain],
          vx,
          vy,
          172,
          172,
          face,
          vAlpha
        );
        drawVfxSprite(
          ctx,
          spriteSurfaces[vfx.ultGround],
          vx + face * 26,
          vy - 10,
          114,
          114,
          face,
          vAlpha * 0.9
        );
      }

      // Twin frost-wind cyclone impacts on ground
      if (prog > 0.28) {
        const ip = (prog - 0.28) / 0.72;
        const iAlpha = ip > 0.68 ? Math.max(0, 1 - (ip - 0.68) / 0.32) : Math.min(1, ip * 3.2);
        const pop = 0.7 + Math.min(1, ip * 2.5) * 0.35;
        drawVfxSprite(
          ctx,
          spriteSurfaces[vfx.ultImpact],
          cx + face * 74,
          groundY + 6,
          144 * pop,
          112 * pop,
          face,
          iAlpha,
          0,
          true
        );
        drawVfxSprite(
          ctx,
          spriteSurfaces[vfx.ultImpact],
          cx + face * 156,
          groundY + 6,
          132 * pop,
          104 * pop,
          -face as 1 | -1,
          iAlpha * 0.9,
          0,
          true
        );
      }
      return;
    }

    if (job === 'warrior') {
      const slamX = cx + face * 74;
      // Blazing Dragon Spirit aura flare behind Warrior
      drawVfxSprite(
        ctx,
        spriteSurfaces.vfx_warrior_dragon,
        cx,
        groundY + 6,
        142 * (0.86 + prog * 0.2),
        134 * (0.86 + prog * 0.2),
        face,
        (prog < 0.6 ? 0.92 : Math.max(0, 1 - (prog - 0.6) / 0.4)) * fadeTail,
        0,
        true
      );

      // Colossal crimson-gold greatsword cleave sweep
      if (prog < 0.72) {
        const sp = prog / 0.72;
        drawVfxSprite(
          ctx,
          spriteSurfaces[vfx.ultMain],
          cx + face * (42 + sp * 28),
          midY - 12,
          184 * (0.88 + sp * 0.22),
          184 * (0.88 + sp * 0.22),
          face,
          sp > 0.6 ? Math.max(0, 1 - (sp - 0.6) / 0.4) : 0.98,
          -0.25 + sp * 0.42
        );
      }

      // Ground fiery shockwave ring + volcanic magma eruption
      if (prog > 0.2) {
        const gp = (prog - 0.2) / 0.8;
        const gAlpha = gp > 0.68 ? Math.max(0, 1 - (gp - 0.68) / 0.32) : 0.98;
        drawVfxSprite(
          ctx,
          spriteSurfaces[vfx.ultGround],
          slamX,
          groundY - 4,
          150 + gp * 110,
          72 + gp * 42,
          face,
          gAlpha
        );
        drawVfxSprite(
          ctx,
          spriteSurfaces[vfx.ultImpact],
          slamX + face * 12,
          groundY + 8,
          178 * (0.72 + Math.min(1, gp * 2.4) * 0.32),
          178 * (0.55 + Math.min(1, gp * 2.4) * 0.48),
          face,
          gAlpha,
          0,
          true
        );
      }
      return;
    }

    // Beginner Super Star / Cross Slash Ultimate
    drawVfxSprite(
      ctx,
      spriteSurfaces.vfx_buff_halo,
      cx,
      midY - 6,
      142 * (0.8 + prog * 0.45),
      142 * (0.8 + prog * 0.45),
      1,
      fadeTail * 0.88,
      simTime * 3
    );
    drawVfxSprite(
      ctx,
      spriteSurfaces.vfx_slash_azure,
      cx + face * (46 + prog * 36),
      midY - 8,
      154,
      154,
      face,
      fadeTail,
      -0.2 + prog * 0.4
    );
    drawVfxSprite(
      ctx,
      spriteSurfaces.vfx_skill1_maple,
      cx - face * (26 + prog * 28),
      midY - 8,
      138,
      128,
      -face as 1 | -1,
      fadeTail * 0.9
    );
    if (prog > 0.22 && prog < 0.72) {
      drawVfxSprite(ctx, spriteSurfaces[vfx.hitFlash], cx + face * 64, midY - 6, 128, 128, 1, fadeTail, prog);
    }
    return;
  }

  // Skill 1: Maple Flame Crescent Wave Projectile
  if (skill1Timer > 0) {
    const progress = Math.max(0, Math.min(1, 1 - skill1Timer / 0.36));
    const waveX = cx + face * (30 + progress * 116);
    const alpha = progress > 0.72 ? Math.max(0, 1 - (progress - 0.72) / 0.28) : 0.98;
    const scale = 0.85 + Math.sin(progress * Math.PI) * 0.26;
    const waveImg = spriteSurfaces[vfx.skill1];
    if (isImgReady(waveImg)) {
      drawVfxSprite(ctx, waveImg, waveX, midY - 4, 134 * scale, 118 * scale, face, alpha);
      if (progress < 0.55) {
        drawVfxSprite(
          ctx,
          spriteSurfaces.vfx_ranger_flash,
          cx + face * 22,
          midY - 4,
          78,
          78,
          face,
          (1 - progress / 0.55) * 0.65
        );
      }
      return;
    }
    drawCrescentSlash(ctx, waveX, midY, face, 46 + progress * 10, 20, -1.28, 1.28, pal.skill1Outer, pal.skill1Core, alpha);
    return;
  }

  // Basic Attack per Job Class
  if (attackTimer > 0) {
    const progress = Math.max(0, Math.min(1, 1 - attackTimer / 0.24));
    const alpha = progress > 0.72 ? Math.max(0, 1 - (progress - 0.72) / 0.28) : 0.98;

    if (job === 'ranger') {
      if (progress < 0.45 && vfx.basicMuzzle) {
        drawVfxSprite(
          ctx,
          spriteSurfaces[vfx.basicMuzzle],
          cx + face * 24,
          midY - 4,
          72,
          72,
          face,
          (1 - progress / 0.45) * 0.9
        );
      }
      const arrowX = cx + face * (28 + progress * 122);
      const arrowImg = spriteSurfaces[vfx.basicAttack];
      if (isImgReady(arrowImg)) {
        drawVfxSprite(ctx, arrowImg, arrowX, midY - 4, 96, 66, face, alpha);
        return;
      }
    } else if (job === 'mage') {
      const boltX = cx + face * (26 + progress * 94);
      const orbImg = spriteSurfaces[vfx.basicAttack];
      if (isImgReady(orbImg)) {
        const size = 66 + Math.sin(progress * Math.PI) * 18;
        drawVfxSprite(ctx, orbImg, boltX, midY - 4, size, size, face, alpha, simTime * 9);
        return;
      }
    } else {
      const slashImg = spriteSurfaces[vfx.basicAttack];
      if (isImgReady(slashImg)) {
        const size = job === 'warrior' ? 114 : 106;
        drawVfxSprite(
          ctx,
          slashImg,
          cx + face * (30 + progress * 18),
          midY - 6,
          size,
          size,
          face,
          alpha,
          -0.22 + progress * 0.4
        );
        return;
      }
    }

    // Fallback while sprite finishes decoding
    const sweepOffset = -0.35 + progress * 0.65;
    drawCrescentSlash(
      ctx,
      cx + face * (22 + progress * 14),
      midY - 2,
      face,
      40 + progress * 6,
      17,
      -1.35 + sweepOffset,
      1.05 + sweepOffset,
      pal.slashOuter,
      pal.slashCore,
      alpha
    );
  }
}

function rrect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

function drawMapleCloud(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number, alpha: number): void {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(x, y, 22 * scale, 0, Math.PI * 2);
  ctx.arc(x + 20 * scale, y - 8 * scale, 26 * scale, 0, Math.PI * 2);
  ctx.arc(x + 44 * scale, y - 2 * scale, 20 * scale, 0, Math.PI * 2);
  ctx.arc(x + 22 * scale, y + 6 * scale, 22 * scale, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawMapleTreeCanopy(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  dark: string,
  light: string
): void {
  ctx.fillStyle = dark;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.arc(cx - r * 0.65, cy + r * 0.2, r * 0.72, 0, Math.PI * 2);
  ctx.arc(cx + r * 0.65, cy + r * 0.2, r * 0.72, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = light;
  ctx.beginPath();
  ctx.arc(cx - r * 0.15, cy - r * 0.22, r * 0.76, 0, Math.PI * 2);
  ctx.arc(cx + r * 0.45, cy - r * 0.05, r * 0.55, 0, Math.PI * 2);
  ctx.arc(cx - r * 0.52, cy + r * 0.04, r * 0.52, 0, Math.PI * 2);
  ctx.fill();
}

export function getViewportYOffset(viewH: number): number {
  if (viewH <= CANVAS_H) return 0;
  return Math.max(0, viewH - CANVAS_H - Math.min(82, Math.round((viewH - CANVAS_H) * 0.16)));
}

function drawBackground(rc: RenderContext): void {
  const { ctx, viewW, viewH, map, cam, simTime, mapArtSurfaces } = rc;
  const { theme } = map;
  const yOff = getViewportYOffset(viewH);

  // Sky gradient across full viewport
  const sky = ctx.createLinearGradient(0, 0, 0, viewH);
  sky.addColorStop(0, theme.skyTop);
  sky.addColorStop(1, theme.skyBottom);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, viewW, viewH);

  // Softly blend pre-baked realm art across full width with mirrored seamless tiling
  const artSurface = theme.artIndex >= 0 ? mapArtSurfaces[theme.artIndex] : null;
  if (artSurface) {
    const rawShift = cam * 0.18;
    const firstTile = Math.floor(rawShift / CANVAS_W);
    const startX = -(rawShift % CANVAS_W);
    for (let tileIdx = firstTile, ax = startX; ax < viewW; tileIdx++, ax += CANVAS_W) {
      if (Math.abs(tileIdx) % 2 === 1) {
        ctx.save();
        ctx.translate(ax + CANVAS_W, yOff);
        ctx.scale(-1, 1);
        ctx.drawImage(artSurface, 0, 0);
        ctx.restore();
      } else {
        ctx.drawImage(artSurface, ax, yOff);
      }
    }
    if (yOff > 0) {
      const topBlend = ctx.createLinearGradient(0, yOff, 0, yOff + 110);
      topBlend.addColorStop(0, theme.skyTop);
      topBlend.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = topBlend;
      ctx.fillRect(0, yOff, viewW, 110);
    }
  }

  // Sun or Moon
  ctx.save();
  if (map.id === 'town' || map.id === 'greenfield') {
    const sunX = Math.min(viewW - 90, viewW * 0.82) - cam * 0.04;
    ctx.fillStyle = 'rgba(255, 248, 200, 0.85)';
    ctx.beginPath();
    ctx.arc(sunX, 88 + yOff * 0.35, 36, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 240, 165, 0.22)';
    ctx.beginPath();
    ctx.arc(sunX, 88 + yOff * 0.35, 56, 0, Math.PI * 2);
    ctx.fill();
  } else if (map.id === 'citadel') {
    const moonX = Math.min(viewW - 90, viewW * 0.8) - cam * 0.05;
    ctx.fillStyle = 'rgba(232, 210, 255, 0.82)';
    ctx.beginPath();
    ctx.arc(moonX, 86 + yOff * 0.35, 32, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Drifting clouds
  for (let i = 0; i < 8; i++) {
    const span = viewW + 180;
    const cx = ((((i * 230 + simTime * (9 + (i % 3) * 3) - cam * 0.12) % span) + span) % span) - 90;
    const cy = 58 + (i % 3) * 36 + yOff * 0.3;
    drawMapleCloud(ctx, cx, cy, 0.8 + (i % 2) * 0.25, map.id === 'ember' || map.id === 'citadel' ? 0.16 : 0.72);
  }

  // Far mountain ridge (0.18x parallax)
  ctx.fillStyle = theme.farHill;
  ctx.beginPath();
  ctx.moveTo(0, viewH);
  for (let sx = -60; sx <= viewW + 120; sx += 120) {
    const worldSample = sx + cam * 0.18;
    const peak = 285 + yOff + Math.sin(worldSample * 0.0045) * 48 + Math.cos(worldSample * 0.011) * 20;
    ctx.lineTo(sx, peak);
  }
  ctx.lineTo(viewW, viewH);
  ctx.closePath();
  ctx.fill();

  // Mid hills (0.36x parallax)
  ctx.fillStyle = theme.midHill;
  ctx.beginPath();
  ctx.moveTo(0, viewH);
  for (let sx = -40; sx <= viewW + 80; sx += 80) {
    const worldSample = sx + cam * 0.36;
    const ridge = 352 + yOff + Math.sin(worldSample * 0.007 + 1.2) * 32;
    ctx.lineTo(sx, ridge);
  }
  ctx.lineTo(viewW, viewH);
  ctx.closePath();
  ctx.fill();

  // Midground trees / spires (0.45x parallax)
  const treeCount = Math.ceil(viewW / 210) + 3;
  for (let i = 0; i < treeCount; i++) {
    const tx = i * 210 - (cam * 0.45) % 210;
    const baseY = 390 + yOff + Math.sin(i * 1.9) * 14;
    if (map.id === 'ember') {
      ctx.fillStyle = theme.treeDark;
      ctx.beginPath();
      ctx.moveTo(tx - 24, baseY + 60);
      ctx.lineTo(tx, baseY - 58);
      ctx.lineTo(tx + 28, baseY + 60);
      ctx.fill();
    } else if (map.id === 'citadel') {
      ctx.fillStyle = theme.treeDark;
      ctx.fillRect(tx - 16, baseY - 60, 32, 120);
      ctx.beginPath();
      ctx.moveTo(tx - 22, baseY - 60);
      ctx.lineTo(tx, baseY - 96);
      ctx.lineTo(tx + 22, baseY - 60);
      ctx.fill();
    } else {
      ctx.fillStyle = '#5c3c29';
      ctx.fillRect(tx - 6, baseY - 22, 12, 70);
      drawMapleTreeCanopy(ctx, tx, baseY - 34, 32, theme.treeDark, theme.treeLight);
    }
  }
}

function drawTownScenery(ctx: CanvasRenderingContext2D, floorY: number, simTime: number): void {
  // Left Cottage + Merchant Lily Stall
  ctx.fillStyle = '#d9c3a3';
  ctx.fillRect(145, floorY - 125, 195, 125);
  // Timber beams
  ctx.fillStyle = '#6f4830';
  ctx.fillRect(145, floorY - 125, 10, 125);
  ctx.fillRect(330, floorY - 125, 10, 125);
  ctx.fillRect(145, floorY - 72, 195, 8);
  // Roof
  ctx.fillStyle = '#c4503d';
  ctx.beginPath();
  ctx.moveTo(130, floorY - 122);
  ctx.lineTo(242, floorY - 188);
  ctx.lineTo(356, floorY - 122);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#752920';
  ctx.lineWidth = 3;
  ctx.stroke();
  // Warm cottage window
  ctx.fillStyle = '#ffe58c';
  ctx.fillRect(175, floorY - 108, 36, 28);
  ctx.strokeStyle = '#6f4830';
  ctx.lineWidth = 3;
  ctx.strokeRect(175, floorY - 108, 36, 28);
  // Striped Merchant Awning
  for (let i = 0; i < 6; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#e85f6b' : '#fff5df';
    ctx.fillRect(225 + i * 20, floorY - 66, 20, 18);
  }
  ctx.fillStyle = '#754c32';
  ctx.fillRect(230, floorY - 48, 8, 48);
  ctx.fillRect(326, floorY - 48, 8, 48);
  ctx.fillStyle = '#a36b46';
  ctx.fillRect(225, floorY - 26, 118, 26);

  // Giant Maple Tree in center plaza (behind Elder Maple)
  ctx.fillStyle = '#6b442b';
  ctx.fillRect(632, floorY - 280, 48, 280);
  ctx.fillStyle = '#53321e';
  ctx.fillRect(632, floorY - 280, 14, 280);
  // Roots
  ctx.beginPath();
  ctx.moveTo(610, floorY);
  ctx.lineTo(638, floorY - 35);
  ctx.lineTo(676, floorY - 35);
  ctx.lineTo(705, floorY);
  ctx.closePath();
  ctx.fillStyle = '#6b442b';
  ctx.fill();
  // Lush Maple Canopy
  drawMapleTreeCanopy(ctx, 656, floorY - 295, 92, '#b84023', '#f28735');
  drawMapleTreeCanopy(ctx, 590, floorY - 235, 58, '#c74d28', '#ffa73b');
  drawMapleTreeCanopy(ctx, 730, floorY - 242, 62, '#a83920', '#eb6f30');

  // Stone Plaza Fountain (between tree and tower)
  ctx.fillStyle = '#9aa8b8';
  ctx.fillRect(830, floorY - 22, 76, 22);
  ctx.fillStyle = '#bcc8d6';
  ctx.fillRect(824, floorY - 28, 88, 8);
  ctx.fillRect(858, floorY - 58, 20, 32);
  // Animated water jet
  const jet = Math.sin(simTime * 7) * 3;
  ctx.fillStyle = '#75d6ff';
  ctx.beginPath();
  ctx.arc(868, floorY - 64 + jet, 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillRect(838, floorY - 26, 60, 4);

  // Right Knight Stone Tower
  ctx.fillStyle = '#7e8ba1';
  ctx.fillRect(1010, floorY - 195, 165, 195);
  ctx.fillStyle = '#5d687d';
  ctx.fillRect(1010, floorY - 195, 18, 195);
  // Battlements
  for (let i = 0; i < 5; i++) {
    ctx.fillStyle = '#94a2b8';
    ctx.fillRect(1010 + i * 36, floorY - 214, 22, 20);
  }
  // Royal Banner
  ctx.fillStyle = '#3c68b0';
  ctx.fillRect(1078, floorY - 165, 32, 54);
  ctx.fillStyle = '#ffd666';
  ctx.beginPath();
  ctx.arc(1094, floorY - 142, 8, 0, Math.PI * 2);
  ctx.fill();

  // Warm Street Lanterns (spaced cleanly away from NPCs)
  const lanternXs = [110, 495, 795, 1240, 1420];
  for (const lx of lanternXs) {
    ctx.fillStyle = '#384354';
    ctx.fillRect(lx - 3, floorY - 84, 6, 84);
    ctx.fillRect(lx - 10, floorY - 84, 20, 5);
    ctx.fillStyle = 'rgba(255, 225, 120, 0.25)';
    ctx.beginPath();
    ctx.arc(lx, floorY - 72, 24 + Math.sin(simTime * 4 + lx) * 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffe585';
    ctx.fillRect(lx - 5, floorY - 78, 10, 12);
  }
}

function drawGroundAndPlatforms(ctx: CanvasRenderingContext2D, map: GameMap, simTime: number): void {
  const { floorY, width, theme } = map;

  // Main Ground Floor
  ctx.fillStyle = theme.ground;
  ctx.fillRect(0, floorY, width, CANVAS_H - floorY + 260);

  // Subtle brick/soil pattern on ground
  for (let gx = 0; gx < width; gx += 48) {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.14)';
    ctx.fillRect(gx + 6, floorY + 24, 18, 8);
    ctx.fillRect(gx + 26, floorY + 46, 16, 8);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.fillRect(gx + 8, floorY + 22, 14, 3);
  }

  // Overhanging ground trim (grass / snow / lava crust)
  ctx.fillStyle = theme.groundTrim;
  ctx.fillRect(0, floorY - 3, width, 13);
  ctx.fillStyle = 'rgba(255,255,255,0.25)';
  ctx.fillRect(0, floorY - 3, width, 3);
  for (let gx = 0; gx < width; gx += 24) {
    ctx.fillStyle = theme.groundTrim;
    ctx.fillRect(gx + 4, floorY + 8, 8, 6);
    ctx.fillRect(gx + 15, floorY + 8, 5, 4);
  }

  // Elevated Multi-Tier Platforms
  for (const plat of map.platforms) {
    drawMaplePlatform(ctx, plat, simTime);
  }

  // Ladders / Ropes
  for (const lad of map.ladders) {
    drawLadder(ctx, lad);
  }
}

function drawMaplePlatform(ctx: CanvasRenderingContext2D, p: Platform, simTime: number): void {
  let body = '#7b5539';
  let cap = '#62bd5b';
  let highlight = '#9de88b';

  if (p.style === 'wood') {
    body = '#85583a';
    cap = '#ba8554';
    highlight = '#e2b581';
  } else if (p.style === 'stone') {
    body = '#5f6c82';
    cap = '#93a3bd';
    highlight = '#c5d3e8';
  } else if (p.style === 'obsidian') {
    body = '#382530';
    cap = '#d4633b';
    highlight = '#ff9c69';
  } else if (p.style === 'snow') {
    body = '#59788f';
    cap = '#e3f7ff';
    highlight = '#ffffff';
  } else if (p.style === 'citadel') {
    body = '#302847';
    cap = '#8e5ebf';
    highlight = '#c79df2';
  }

  // Soft drop shadow beneath platform
  ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
  rrect(ctx, p.x + 3, p.y + 6, p.w, p.h + 10, 6);
  ctx.fill();

  // Platform base body
  ctx.fillStyle = body;
  rrect(ctx, p.x, p.y + 4, p.w, p.h + 6, 6);
  ctx.fill();

  // Top walkable cap
  ctx.fillStyle = cap;
  rrect(ctx, p.x - 3, p.y, p.w + 6, 11, 5);
  ctx.fill();

  // Crisp top highlight so walkable tier is unmistakable
  ctx.fillStyle = highlight;
  ctx.fillRect(p.x + 3, p.y + 1, p.w - 6, 3);

  // Hanging tufts / icicles / wood planks
  for (let tx = p.x + 12; tx < p.x + p.w - 14; tx += 26) {
    if (p.style === 'grass') {
      ctx.fillStyle = cap;
      ctx.fillRect(tx, p.y + 10, 7, 5);
      // Tiny swaying blade / flower
      if (tx % 52 === 0) {
        ctx.fillStyle = '#ffe570';
        ctx.fillRect(tx + 2, p.y - 4 + Math.sin(simTime * 3 + tx) * 0.8, 3, 3);
      }
    } else if (p.style === 'snow') {
      ctx.fillStyle = '#b4ebff';
      ctx.beginPath();
      ctx.moveTo(tx, p.y + 10);
      ctx.lineTo(tx + 4, p.y + 20);
      ctx.lineTo(tx + 8, p.y + 10);
      ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.2)';
      ctx.fillRect(tx, p.y + 11, 2, p.h - 2);
    }
  }
}

function drawLadder(ctx: CanvasRenderingContext2D, lad: Ladder): void {
  const x = lad.x;
  // Side rails
  ctx.fillStyle = '#613c24';
  ctx.fillRect(x, lad.topY, 4, lad.bottomY - lad.topY);
  ctx.fillRect(x + lad.w - 4, lad.topY, 4, lad.bottomY - lad.topY);
  // Rungs
  ctx.fillStyle = '#b88254';
  for (let ry = lad.topY + 12; ry < lad.bottomY - 6; ry += 18) {
    ctx.fillRect(x + 2, ry, lad.w - 4, 4);
  }
}

function drawPortals(
  ctx: CanvasRenderingContext2D,
  portals: Portal[],
  playerLv: number,
  nearPortal: Portal | null,
  simTime: number,
  showTags: boolean
): void {
  for (const portal of portals) {
    const isNear = nearPortal?.id === portal.id;
    const unlocked = playerLv >= portal.reqLv;
    const pulse = Math.sin(simTime * 5) * 3;
    const baseColor = portal.variant === 'town'
      ? '#64f0a8'
      : portal.variant === 'hub'
      ? '#ffca59'
      : '#5ad8ff';

    ctx.save();
    // Ground aura
    ctx.fillStyle = unlocked ? baseColor : '#ff6b7b';
    ctx.globalAlpha = isNear ? 0.45 : 0.25;
    ctx.beginPath();
    ctx.ellipse(portal.x, portal.y - 4, 34 + pulse, 10, 0, 0, Math.PI * 2);
    ctx.fill();

    // Swirling MapleStory vertical portal rings
    ctx.globalAlpha = unlocked ? (isNear ? 0.92 : 0.72) : 0.45;
    ctx.strokeStyle = unlocked ? baseColor : '#ff7b8a';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.ellipse(portal.x, portal.y - 44, 22 + pulse * 0.5, 40 + pulse, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = unlocked ? baseColor : '#874857';
    ctx.globalAlpha = isNear ? 0.45 : 0.28;
    ctx.beginPath();
    ctx.ellipse(portal.x, portal.y - 44, 18, 34, 0, 0, Math.PI * 2);
    ctx.fill();

    // Inner bright core
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(portal.x, portal.y - 44, 8 + Math.cos(simTime * 7) * 2, 22, 0, 0, Math.PI * 2);
    ctx.fill();

    // Orbiting sparks
    for (let s = 0; s < 4; s++) {
      const ang = simTime * 3.5 + s * (Math.PI / 2);
      const sx = portal.x + Math.cos(ang) * 20;
      const sy = portal.y - 44 + Math.sin(ang) * 32;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(sx - 2, sy - 2, 4, 4);
    }

    // Floating Destination Tag (only during active gameplay)
    if (showTags) {
      const tagText = unlocked
        ? (isNear ? `[↑ / E] ${portal.label}` : portal.label)
        : `[Lv.${portal.reqLv}] ${portal.label}`;
      ctx.font = 'bold 12px system-ui, sans-serif';
      const tw = Math.max(106, ctx.measureText(tagText).width + 18);
      ctx.globalAlpha = isNear ? 0.96 : 0.84;
      ctx.fillStyle = isNear ? '#162844' : '#101b2de0';
      rrect(ctx, portal.x - tw / 2, portal.y - 114, tw, 24, 12);
      ctx.fill();
      ctx.strokeStyle = unlocked ? (isNear ? '#ffe380' : baseColor) : '#ff7a89';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = isNear ? '#fff2aa' : '#eef6ff';
      ctx.textAlign = 'center';
      ctx.fillText(tagText, portal.x, portal.y - 98);
    }
    ctx.restore();
  }
}

function drawNpcs(
  ctx: CanvasRenderingContext2D,
  npcs: NpcDef[],
  nearNpc: NpcDef | null,
  questReady: boolean,
  simTime: number,
  showTags: boolean,
  spriteSurfaces: Record<string, HTMLImageElement | null>
): void {
  for (const npc of npcs) {
    const isNear = nearNpc?.id === npc.id;
    const breath = Math.sin(simTime * 3.1 + npc.x * 0.05);
    const x = npc.x;
    const npcSprite = spriteSurfaces[`npc_${npc.id}`];

    ctx.save();
    // Soft ground shadow beneath NPC feet
    ctx.fillStyle = 'rgba(0,0,0,0.32)';
    ctx.beginPath();
    ctx.ellipse(x, npc.y - 2, 18, 5.5, 0, 0, Math.PI * 2);
    ctx.fill();

    if (isImgReady(npcSprite)) {
      const size = 82;
      const sx = 1 - breath * 0.012;
      const sy = 1 + breath * 0.018;
      ctx.save();
      ctx.translate(x, npc.y);
      ctx.scale(npc.face * sx, sy);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(npcSprite, -size / 2, -size + 4, size, size);
      ctx.restore();

      // Subtle atmospheric role accent sparkles (non-obtrusive)
      if (npc.id === 'bronz') {
        const spark = (simTime * 2.4) % 1;
        ctx.fillStyle = `rgba(255, 178, 74, ${(1 - spark) * 0.75})`;
        ctx.fillRect(x - 14 + npc.face * 4, npc.y - 24 - spark * 18, 3, 3);
      } else if (npc.id === 'elder') {
        ctx.fillStyle = `rgba(255, 206, 94, ${(0.45 + Math.sin(simTime * 5) * 0.25).toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(x + npc.face * 20, npc.y - 52, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      const y = npc.y + breath * 1.4;
      ctx.fillStyle = npc.shirtColor;
      rrect(ctx, x - 12, y - 34, 24, 24, 6);
      ctx.fill();
      ctx.fillStyle = '#38324a';
      ctx.fillRect(x - 8, y - 11, 6, 11);
      ctx.fillRect(x + 2, y - 11, 6, 11);
      ctx.fillStyle = '#f5cfb0';
      rrect(ctx, x - 11, y - 54, 22, 21, 7);
      ctx.fill();
    }

    if (showTags) {
      // Floating Quest / Role Bubble above head (vector-drawn icons so Linux Chromium always renders crisply)
      const badgeY = npc.y - 82 + Math.sin(simTime * 5) * 3;
      ctx.fillStyle =
        npc.role === 'quest'
          ? questReady
            ? '#ffe26a'
            : '#ff9947'
          : npc.role === 'shop'
            ? '#ffd95e'
            : npc.role === 'forge'
              ? '#ff7d3b'
              : '#75e6ff';
      ctx.beginPath();
      ctx.arc(x, badgeY, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#1b263b';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = '#131d2e';
      if (npc.role === 'quest') {
        ctx.font = '900 14px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(questReady ? '?' : '!', x, badgeY + 5);
      } else if (npc.role === 'shop') {
        // Potion / Shop bottle + coin vector icon
        ctx.fillStyle = '#e04260';
        ctx.fillRect(x - 4, badgeY - 2, 8, 7);
        ctx.fillStyle = '#131d2e';
        ctx.fillRect(x - 2, badgeY - 6, 4, 4);
        ctx.fillStyle = '#fff9d6';
        ctx.fillRect(x - 2, badgeY, 2, 3);
      } else if (npc.role === 'forge') {
        // Anvil/hammer vector icon
        ctx.fillStyle = '#131d2e';
        ctx.fillRect(x - 5, badgeY - 5, 10, 4);
        ctx.fillRect(x - 1.5, badgeY - 1, 3, 7);
      } else {
        // Warp compass/portal star vector icon
        ctx.strokeStyle = '#131d2e';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(x, badgeY, 5.5, 0, Math.PI * 1.5);
        ctx.stroke();
        ctx.fillStyle = '#131d2e';
        ctx.fillRect(x - 1.5, badgeY - 1.5, 3, 3);
      }

      // Classic MapleStory yellow NPC Name Tag
      const label = isNear ? `[E] คุย: ${npc.name}` : npc.name;
      ctx.font = 'bold 11px system-ui, sans-serif';
      const nw = Math.max(76, ctx.measureText(label).width + 14);
      ctx.fillStyle = isNear ? 'rgba(20, 38, 66, 0.95)' : 'rgba(13, 22, 38, 0.85)';
      rrect(ctx, x - nw / 2, npc.y + 4, nw, 20, 6);
      ctx.fill();
      ctx.strokeStyle = isNear ? '#ffe073' : '#536d91';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.fillStyle = '#ffe378';
      ctx.textAlign = 'center';
      ctx.fillText(label, x, npc.y + 18);
    }
    ctx.restore();
  }
}

function drawSlimeSprite(ctx: CanvasRenderingContext2D, e: Enemy, x: number, y: number, simTime: number): void {
  const isEmber = e.mapId === 'ember';
  const isFrost = e.mapId === 'frostpeak';
  const bodyColor = isEmber ? '#ef5d37' : isFrost ? '#62d7f7' : '#45c7f0';
  const shadeColor = isEmber ? '#a82816' : isFrost ? '#2b88ad' : '#1b89b5';
  const hiColor = isEmber ? '#ffb066' : isFrost ? '#dcffff' : '#a8f0ff';

  const hopSquash = e.y + e.h < e.surfaceY - 2 ? 0.9 : 1 + Math.sin(simTime * 7 + e.phaseOffset) * 0.06;
  const cx = x + e.w / 2;
  const bottom = y + e.h;

  ctx.save();
  ctx.translate(cx, bottom);
  ctx.scale(e.dir * (2 - hopSquash), hopSquash);
  ctx.translate(-e.w / 2, -e.h);

  // Outer slime silhouette dome
  ctx.fillStyle = bodyColor;
  ctx.strokeStyle = '#142236';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(4, e.h - 2);
  ctx.quadraticCurveTo(1, e.h * 0.45, e.w * 0.28, 8);
  ctx.quadraticCurveTo(e.w * 0.5, 2, e.w * 0.74, 8);
  ctx.quadraticCurveTo(e.w - 1, e.h * 0.45, e.w - 4, e.h - 2);
  ctx.quadraticCurveTo(e.w * 0.5, e.h + 1, 4, e.h - 2);
  ctx.closePath();
  ctx.fill();

  // Bottom jelly shadow rim
  ctx.fillStyle = shadeColor;
  ctx.beginPath();
  ctx.ellipse(e.w * 0.5, e.h - 5, e.w * 0.39, 4.5, 0, 0, Math.PI);
  ctx.fill();
  ctx.stroke();

  // Maple-style bouncy curl / crystal / flame crest on top
  ctx.fillStyle = isEmber ? '#ffd257' : isFrost ? '#c9fbff' : '#ffe478';
  ctx.beginPath();
  ctx.moveTo(e.w * 0.44, 5);
  ctx.quadraticCurveTo(e.w * 0.52, -7, e.w * 0.66, -3);
  ctx.quadraticCurveTo(e.w * 0.58, 3, e.w * 0.56, 6);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#142236';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // Glossy specular shine
  ctx.fillStyle = hiColor;
  ctx.beginPath();
  ctx.ellipse(e.w * 0.32, 11, 5, 3, -0.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(e.w * 0.24, 16, 2, 0, Math.PI * 2);
  ctx.fill();

  // Rosy cheeks + expressive eyes + mouth (facing +X in local space)
  ctx.fillStyle = 'rgba(255, 115, 145, 0.55)';
  ctx.beginPath();
  ctx.ellipse(e.w * 0.36, 20, 3.2, 2, 0, 0, Math.PI * 2);
  ctx.ellipse(e.w * 0.78, 20, 3.2, 2, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#121d2b';
  ctx.beginPath();
  ctx.ellipse(e.w * 0.45, 16, 2.5, 3.4, 0, 0, Math.PI * 2);
  ctx.ellipse(e.w * 0.72, 16, 2.5, 3.4, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(e.w * 0.45 - 1, 13.8, 1.8, 1.8);
  ctx.fillRect(e.w * 0.72 - 1, 13.8, 1.8, 1.8);

  // Cute 'w' smile
  ctx.strokeStyle = '#121d2b';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(e.w * 0.55, 19.5, 2.2, 0, Math.PI);
  ctx.arc(e.w * 0.62, 19.5, 2.2, 0, Math.PI);
  ctx.stroke();

  ctx.restore();
}

function drawShroomSprite(ctx: CanvasRenderingContext2D, e: Enemy, x: number, y: number, simTime: number): void {
  const squash = e.y + e.h < e.surfaceY - 2 ? 0.92 : 1 + Math.sin(simTime * 6 + e.phaseOffset) * 0.04;
  const cx = x + e.w / 2;
  const bottom = y + e.h;

  ctx.save();
  ctx.translate(cx, bottom);
  ctx.scale(e.dir * (2 - squash), squash);
  ctx.translate(-e.w / 2, -e.h);

  // Stubby mushroom feet
  ctx.fillStyle = '#e5c8a1';
  ctx.strokeStyle = '#361f14';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.ellipse(e.w * 0.34, e.h - 2, 5, 3, 0, 0, Math.PI * 2);
  ctx.ellipse(e.w * 0.66, e.h - 2, 5, 3, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Plump cream stem body
  ctx.fillStyle = '#fff3d6';
  ctx.beginPath();
  ctx.moveTo(10, 17);
  ctx.lineTo(e.w - 10, 17);
  ctx.quadraticCurveTo(e.w - 6, e.h - 2, e.w * 0.5, e.h - 2);
  ctx.quadraticCurveTo(6, e.h - 2, 10, 17);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#edd2ac';
  ctx.fillRect(10, 18, e.w - 20, 4);
  ctx.stroke();

  // Broad iconic Orange Mushroom cap with curved overhang
  ctx.fillStyle = '#f27229';
  ctx.beginPath();
  ctx.moveTo(1, 18);
  ctx.quadraticCurveTo(3, 1, e.w * 0.5, 1);
  ctx.quadraticCurveTo(e.w - 3, 1, e.w - 1, 18);
  ctx.quadraticCurveTo(e.w * 0.5, 22, 1, 18);
  ctx.closePath();
  ctx.fill();

  // Warm upper cap gradient highlight + darker underside rim
  ctx.fillStyle = '#ffa647';
  ctx.beginPath();
  ctx.ellipse(e.w * 0.45, 7, e.w * 0.28, 4.5, -0.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#b84214';
  ctx.beginPath();
  ctx.ellipse(e.w * 0.5, 18, e.w * 0.42, 2.5, 0, 0, Math.PI);
  ctx.fill();
  ctx.strokeStyle = '#361f14';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(1, 18);
  ctx.quadraticCurveTo(3, 1, e.w * 0.5, 1);
  ctx.quadraticCurveTo(e.w - 3, 1, e.w - 1, 18);
  ctx.quadraticCurveTo(e.w * 0.5, 22, 1, 18);
  ctx.stroke();

  // Cream mushroom cap spots
  ctx.fillStyle = '#ffe6b5';
  ctx.beginPath();
  ctx.ellipse(11, 10, 3.8, 2.8, -0.3, 0, Math.PI * 2);
  ctx.ellipse(e.w - 11, 11, 3.2, 2.5, 0.3, 0, Math.PI * 2);
  ctx.ellipse(e.w * 0.54, 6, 3.5, 2.2, 0, 0, Math.PI * 2);
  ctx.fill();

  // Rosy cheeks, shiny Maple eyes, and cheeky smile
  ctx.fillStyle = 'rgba(255, 120, 120, 0.5)';
  ctx.beginPath();
  ctx.arc(e.w * 0.36, 29, 2.6, 0, Math.PI * 2);
  ctx.arc(e.w * 0.78, 29, 2.6, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#241612';
  ctx.beginPath();
  ctx.ellipse(e.w * 0.44, 26, 2.3, 3.2, 0, 0, Math.PI * 2);
  ctx.ellipse(e.w * 0.70, 26, 2.3, 3.2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(e.w * 0.44 - 1, 23.8, 1.7, 1.8);
  ctx.fillRect(e.w * 0.70 - 1, 23.8, 1.7, 1.8);

  // Determined brow + smile
  ctx.strokeStyle = '#241612';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(e.w * 0.38, 21.5);
  ctx.lineTo(e.w * 0.49, 23);
  ctx.moveTo(e.w * 0.76, 21.5);
  ctx.lineTo(e.w * 0.65, 23);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(e.w * 0.57, 29, 3, 0.15, Math.PI - 0.15);
  ctx.stroke();

  ctx.restore();
}

function drawBatSprite(ctx: CanvasRenderingContext2D, e: Enemy, x: number, y: number, simTime: number): void {
  const isFrost = e.mapId === 'frostpeak';
  const isEmber = e.mapId === 'ember';
  const wingFill = isFrost ? '#5ea4cc' : isEmber ? '#c24354' : '#7b4c94';
  const wingDark = isFrost ? '#326382' : isEmber ? '#781d2c' : '#47255c';
  const bodyFill = isFrost ? '#355c7d' : isEmber ? '#5e2330' : '#4a295e';
  const eyeColor = e.telegraphTimer > 0 ? '#ff4057' : isFrost ? '#a8f6ff' : '#ffe366';

  const flap = Math.sin(simTime * 17 + e.phaseOffset) * 8;
  const cx = x + e.w / 2;
  const cy = y + e.h / 2;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(e.dir, 1);

  // Scalloped left & right bat wings with membrane & rib outline
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.scale(side, 1);
    ctx.fillStyle = wingFill;
    ctx.strokeStyle = '#1b1124';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(7, -2);
    ctx.quadraticCurveTo(18, -15 + flap, 27, -6 + flap);
    ctx.quadraticCurveTo(22, 2 + flap * 0.6, 23, 8 + flap * 0.5);
    ctx.quadraticCurveTo(16, 4, 14, 9);
    ctx.quadraticCurveTo(10, 5, 7, 7);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Inner wing rib
    ctx.strokeStyle = wingDark;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(8, -1);
    ctx.lineTo(22, -4 + flap * 0.8);
    ctx.stroke();
    ctx.restore();
  }

  // Pointed bat ears
  ctx.fillStyle = bodyFill;
  ctx.strokeStyle = '#1b1124';
  ctx.lineWidth = 1.8;
  for (const ex of [-6, 6]) {
    ctx.beginPath();
    ctx.moveTo(ex - 4, -8);
    ctx.lineTo(ex + (ex > 0 ? 3 : -3), -19);
    ctx.lineTo(ex + 4, -7);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Fuzzy round bat torso/head
  ctx.fillStyle = bodyFill;
  ctx.beginPath();
  ctx.ellipse(0, 1, 11.5, 11, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Belly patch
  ctx.fillStyle = wingFill;
  ctx.beginPath();
  ctx.ellipse(2, 4, 6.5, 6, 0, 0, Math.PI * 2);
  ctx.fill();

  // Glowing eyes + sharp white fangs
  ctx.fillStyle = eyeColor;
  ctx.beginPath();
  ctx.ellipse(-2, -2, 2.5, 2.8, -0.2, 0, Math.PI * 2);
  ctx.ellipse(6, -2, 2.5, 2.8, 0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#180e1c';
  ctx.fillRect(-1.5, -2.5, 1.5, 2);
  ctx.fillRect(6, -2.5, 1.5, 2);

  // Fangs
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(0, 4);
  ctx.lineTo(1.5, 8);
  ctx.lineTo(3, 4);
  ctx.moveTo(4, 4);
  ctx.lineTo(5.5, 8);
  ctx.lineTo(7, 4);
  ctx.fill();

  ctx.restore();
}

function drawWolfSprite(ctx: CanvasRenderingContext2D, e: Enemy, x: number, y: number, simTime: number): void {
  const isEmber = e.mapId === 'ember';
  const isCitadel = e.mapId === 'citadel';
  const furMain = isEmber ? '#523438' : isCitadel ? '#56457a' : '#8ec4de';
  const furLight = isEmber ? '#eb7444' : isCitadel ? '#987ed1' : '#e4f7ff';
  const furDark = isEmber ? '#2e1b20' : isCitadel ? '#34274f' : '#4a7a99';
  const eyeCol = e.telegraphTimer > 0 ? '#ff3d54' : isEmber ? '#ffd15c' : isCitadel ? '#ff88f7' : '#2cf2ff';

  const stride = Math.sin(simTime * (e.chargeTimer > 0 ? 22 : 13) + e.phaseOffset) * 5;
  const cx = x + e.w / 2;
  const bottom = y + e.h;

  ctx.save();
  ctx.translate(cx, bottom);
  ctx.scale(e.dir, 1);
  ctx.translate(-e.w / 2, -e.h);

  ctx.strokeStyle = '#171a29';
  ctx.lineWidth = 1.9;

  // Bushy wagging tail
  const wag = Math.sin(simTime * 10 + e.phaseOffset) * 3;
  ctx.fillStyle = furMain;
  ctx.beginPath();
  ctx.moveTo(6, 17);
  ctx.quadraticCurveTo(-8, 8 + wag, -5, 22 + wag);
  ctx.quadraticCurveTo(2, 24, 9, 22);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Back legs
  ctx.fillStyle = furDark;
  ctx.fillRect(8 - stride * 0.5, e.h - 12, 6, 12);
  ctx.strokeRect(8 - stride * 0.5, e.h - 12, 6, 12);
  ctx.fillRect(e.w - 16 + stride * 0.5, e.h - 12, 6, 12);
  ctx.strokeRect(e.w - 16 + stride * 0.5, e.h - 12, 6, 12);

  // Quadruped wolf torso
  ctx.fillStyle = furMain;
  rrect(ctx, 6, 13, e.w - 14, 16, 7);
  ctx.fill();
  ctx.stroke();

  // Front legs
  ctx.fillStyle = furLight;
  ctx.fillRect(10 + stride * 0.6, e.h - 12, 6, 12);
  ctx.strokeRect(10 + stride * 0.6, e.h - 12, 6, 12);
  ctx.fillRect(e.w - 18 - stride * 0.6, e.h - 12, 6, 12);
  ctx.strokeRect(e.w - 18 - stride * 0.6, e.h - 12, 6, 12);

  // Fluffy chest ruff/mane
  ctx.fillStyle = furLight;
  ctx.beginPath();
  ctx.moveTo(e.w - 18, 12);
  ctx.lineTo(e.w - 8, 18);
  ctx.lineTo(e.w - 14, 27);
  ctx.lineTo(e.w - 22, 24);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Wolf head + pointed snout
  ctx.fillStyle = furMain;
  ctx.beginPath();
  ctx.moveTo(e.w - 20, 6);
  ctx.lineTo(e.w - 6, 5);
  ctx.lineTo(e.w + 3, 12);
  ctx.lineTo(e.w + 1, 18);
  ctx.lineTo(e.w - 18, 19);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Swept-back wolf ears
  ctx.fillStyle = furDark;
  ctx.beginPath();
  ctx.moveTo(e.w - 17, 6);
  ctx.lineTo(e.w - 22, -4);
  ctx.lineTo(e.w - 11, 5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Nose, fangs & fierce glowing eye
  ctx.fillStyle = '#141724';
  ctx.fillRect(e.w, 11, 4, 3);
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(e.w - 4, 17);
  ctx.lineTo(e.w - 2.5, 20.5);
  ctx.lineTo(e.w - 1, 17);
  ctx.fill();

  ctx.fillStyle = eyeCol;
  ctx.beginPath();
  ctx.moveTo(e.w - 12, 9);
  ctx.lineTo(e.w - 7, 10.5);
  ctx.lineTo(e.w - 11, 12);
  ctx.closePath();
  ctx.fill();

  ctx.restore();
}

function drawWraithSprite(ctx: CanvasRenderingContext2D, e: Enemy, x: number, y: number, simTime: number): void {
  const isFrost = e.mapId === 'frostpeak';
  const cloakMain = isFrost ? '#4b7ca6' : '#563980';
  const cloakLight = isFrost ? '#8dd8f7' : '#9672cf';
  const eyeCol = e.telegraphTimer > 0 ? '#ff5978' : isFrost ? '#d4fbff' : '#f2c4ff';

  const sway = Math.sin(simTime * 5 + e.phaseOffset) * 3;
  const cx = x + e.w / 2;
  const cy = y + e.h / 2;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(e.dir, 1);
  ctx.translate(-e.w / 2, -e.h / 2);

  // Spectral tattered cloak with animated tail wisps
  ctx.fillStyle = cloakMain;
  ctx.strokeStyle = '#1b112e';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(9, 14);
  ctx.quadraticCurveTo(e.w * 0.5, -2, e.w - 9, 14);
  ctx.lineTo(e.w - 5, e.h - 4);
  ctx.lineTo(e.w * 0.72, e.h - 10 + sway * 0.5);
  ctx.lineTo(e.w * 0.5, e.h + 1 - sway * 0.4);
  ctx.lineTo(e.w * 0.28, e.h - 9 + sway * 0.5);
  ctx.lineTo(5, e.h - 4);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Hood & glowing shadowy inner void
  ctx.fillStyle = cloakLight;
  ctx.beginPath();
  ctx.ellipse(e.w * 0.52, 12, 11, 11, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#18102b';
  ctx.beginPath();
  ctx.ellipse(e.w * 0.56, 13, 7, 8, 0, 0, Math.PI * 2);
  ctx.fill();

  // Glowing spectral eyes
  ctx.fillStyle = eyeCol;
  ctx.beginPath();
  ctx.ellipse(e.w * 0.50, 12, 2.2, 3, -0.2, 0, Math.PI * 2);
  ctx.ellipse(e.w * 0.66, 12, 2.2, 3, 0.2, 0, Math.PI * 2);
  ctx.fill();

  // Orbiting arcane soul orb
  const ox = e.w * 0.5 + Math.cos(simTime * 4 + e.phaseOffset) * 18;
  const oy = e.h * 0.55 + Math.sin(simTime * 4 + e.phaseOffset) * 6;
  ctx.fillStyle = eyeCol;
  ctx.beginPath();
  ctx.arc(ox, oy, 3.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawBossSprite(ctx: CanvasRenderingContext2D, e: Enemy, x: number, y: number, simTime: number): void {
  const cx = x + e.w / 2;
  const bottom = y + e.h;

  ctx.save();
  ctx.translate(cx, bottom);
  ctx.scale(e.dir, 1);
  ctx.translate(-e.w / 2, -e.h);

  ctx.strokeStyle = '#1b1126';
  ctx.lineWidth = 2.4;

  if (e.name === 'Forest Guardian') {
    // Giant Crowned Elder Mushmom / Forest Spirit
    ctx.fillStyle = '#fdf0d5';
    rrect(ctx, 16, 26, e.w - 32, e.h - 26, 12);
    ctx.fill();
    ctx.stroke();

    // Mossy leafy collar
    ctx.fillStyle = '#48a856';
    ctx.beginPath();
    ctx.ellipse(e.w / 2, 32, e.w * 0.36, 8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Huge vibrant forest cap
    ctx.fillStyle = '#3d9954';
    ctx.beginPath();
    ctx.moveTo(4, 30);
    ctx.quadraticCurveTo(6, 4, e.w / 2, 4);
    ctx.quadraticCurveTo(e.w - 6, 4, e.w - 4, 30);
    ctx.quadraticCurveTo(e.w / 2, 37, 4, 30);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Glowing amber runes/spots on cap
    ctx.fillStyle = '#a8f078';
    ctx.beginPath();
    ctx.arc(22, 18, 5, 0, Math.PI * 2);
    ctx.arc(e.w - 22, 19, 4.5, 0, Math.PI * 2);
    ctx.fill();

    // Golden Forest Crown
    ctx.fillStyle = '#ffd954';
    ctx.beginPath();
    ctx.moveTo(e.w / 2 - 14, 8);
    ctx.lineTo(e.w / 2 - 16, -6);
    ctx.lineTo(e.w / 2 - 6, 1);
    ctx.lineTo(e.w / 2, -9);
    ctx.lineTo(e.w / 2 + 6, 1);
    ctx.lineTo(e.w / 2 + 16, -6);
    ctx.lineTo(e.w / 2 + 14, 8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Fierce eyes + beard/vines
    ctx.fillStyle = '#241812';
    ctx.fillRect(e.w * 0.42, 42, 6, 8);
    ctx.fillRect(e.w * 0.64, 42, 6, 8);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(e.w * 0.42 + 1, 43, 2.5, 3);
    ctx.fillRect(e.w * 0.64 + 1, 43, 2.5, 3);
  } else if (e.name === 'Magma Golem') {
    // Hulking Obsidian Golem with molten lava core & floating fists
    const punch = Math.sin(simTime * 5 + e.phaseOffset) * 4;
    // Left/Right jagged shoulder pauldrons & torso
    ctx.fillStyle = '#472c32';
    ctx.beginPath();
    ctx.moveTo(12, 22);
    ctx.lineTo(24, 6);
    ctx.lineTo(e.w - 24, 6);
    ctx.lineTo(e.w - 12, 22);
    ctx.lineTo(e.w - 16, e.h);
    ctx.lineTo(16, e.h);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Glowing molten magma core & cracks
    ctx.fillStyle = '#ff7b29';
    ctx.beginPath();
    ctx.moveTo(e.w / 2, 28);
    ctx.lineTo(e.w / 2 + 12, 42);
    ctx.lineTo(e.w / 2, 56);
    ctx.lineTo(e.w / 2 - 12, 42);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ffe56b';
    ctx.beginPath();
    ctx.arc(e.w / 2, 42, 5, 0, Math.PI * 2);
    ctx.fill();

    // Twin volcanic horns
    ctx.fillStyle = '#ff6a33';
    ctx.beginPath();
    ctx.moveTo(22, 10);
    ctx.lineTo(14, -6);
    ctx.lineTo(30, 8);
    ctx.moveTo(e.w - 22, 10);
    ctx.lineTo(e.w - 14, -6);
    ctx.lineTo(e.w - 30, 8);
    ctx.fill();
    ctx.stroke();

    // Floating heavy magma fists
    ctx.fillStyle = '#5c383f';
    rrect(ctx, -2, 32 + punch, 16, 20, 5);
    ctx.fill();
    ctx.stroke();
    rrect(ctx, e.w - 10, 32 - punch, 18, 22, 5);
    ctx.fill();
    ctx.stroke();

    // Glowing visor eyes
    ctx.fillStyle = '#ffe46b';
    ctx.fillRect(e.w * 0.38, 16, 8, 5);
    ctx.fillRect(e.w * 0.62, 16, 8, 5);
  } else if (e.name === 'Frost Wyvern') {
    // Winged Ice Dragon Boss
    const wingFlap = Math.sin(simTime * 8 + e.phaseOffset) * 8;
    // Crystalline ice wing
    ctx.fillStyle = '#6bd3f2';
    ctx.beginPath();
    ctx.moveTo(26, 28);
    ctx.lineTo(2, 2 + wingFlap);
    ctx.lineTo(10, 26 + wingFlap * 0.6);
    ctx.lineTo(0, 40 + wingFlap * 0.4);
    ctx.lineTo(24, 46);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Spiked dragon tail
    ctx.fillStyle = '#3f83a8';
    ctx.beginPath();
    ctx.moveTo(16, 54);
    ctx.lineTo(-4, 62);
    ctx.lineTo(18, 66);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Armored Wyvern body
    ctx.fillStyle = '#55a6cc';
    rrect(ctx, 18, 24, e.w - 32, e.h - 24, 12);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#c9f5ff';
    rrect(ctx, 32, 34, 24, 30, 8);
    ctx.fill();

    // Horned Dragon Head & Snout
    ctx.fillStyle = '#73ccf0';
    ctx.beginPath();
    ctx.moveTo(e.w - 36, 10);
    ctx.lineTo(e.w - 14, 6);
    ctx.lineTo(e.w + 4, 18);
    ctx.lineTo(e.w - 2, 28);
    ctx.lineTo(e.w - 34, 28);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Ice horns + glowing eye + fangs
    ctx.fillStyle = '#e6fcff';
    ctx.beginPath();
    ctx.moveTo(e.w - 30, 8);
    ctx.lineTo(e.w - 42, -8);
    ctx.lineTo(e.w - 20, 7);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#132a42';
    ctx.fillRect(e.w - 18, 14, 7, 5);
    ctx.fillStyle = '#a8fbff';
    ctx.fillRect(e.w - 16, 15, 4, 3);
  } else {
    // Abyss Knight (Shadow Citadel Dark Knight Boss)
    const capeWave = Math.sin(simTime * 7 + e.phaseOffset) * 5;
    // Tattered royal-violet cape
    ctx.fillStyle = '#62318c';
    ctx.beginPath();
    ctx.moveTo(22, 24);
    ctx.lineTo(4, e.h - 4 + capeWave * 0.5);
    ctx.lineTo(18, e.h - 10);
    ctx.lineTo(30, e.h - 2);
    ctx.lineTo(36, 30);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Dark Plate Armor Torso
    ctx.fillStyle = '#362d4d';
    rrect(ctx, 20, 22, e.w - 40, e.h - 22, 9);
    ctx.fill();
    ctx.stroke();
    // Armor trim
    ctx.fillStyle = '#a878e6';
    ctx.fillRect(26, 30, e.w - 52, 5);

    // Horned Dark Helm
    ctx.fillStyle = '#473c66';
    rrect(ctx, 24, 4, e.w - 48, 22, 8);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#d19eff';
    ctx.beginPath();
    ctx.moveTo(26, 10);
    ctx.lineTo(14, -7);
    ctx.lineTo(32, 6);
    ctx.moveTo(e.w - 26, 10);
    ctx.lineTo(e.w - 14, -7);
    ctx.lineTo(e.w - 32, 6);
    ctx.fill();
    ctx.stroke();

    // Glowing Magenta Visor Slit
    ctx.fillStyle = '#181124';
    ctx.fillRect(30, 12, e.w - 60, 7);
    ctx.fillStyle = '#ff6be6';
    ctx.fillRect(34, 14, 7, 3);
    ctx.fillRect(e.w - 41, 14, 7, 3);

    // Dark Greatsword held forward
    ctx.fillStyle = '#c4b8ff';
    ctx.beginPath();
    ctx.moveTo(e.w - 16, 46);
    ctx.lineTo(e.w + 8, 18);
    ctx.lineTo(e.w + 12, 24);
    ctx.lineTo(e.w - 10, 52);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  ctx.restore();
}

function drawCustomMonsterSprite(
  ctx: CanvasRenderingContext2D,
  e: Enemy,
  x: number,
  y: number,
  simTime: number,
  sprite: HTMLImageElement | HTMLCanvasElement,
  isHitFlash: boolean
): { targetH: number } {
  const natW = sprite instanceof HTMLImageElement ? sprite.naturalWidth : sprite.width;
  const natH = sprite instanceof HTMLImageElement ? sprite.naturalHeight : sprite.height;
  if (!natW || !natH) return { targetH: e.h };

  const tier = e.monsterTier || (e.boss ? 'miniboss' : 'normal');
  const targetH =
    tier === 'worldboss'
      ? 132
      : tier === 'miniboss' || e.boss
        ? 116
        : tier === 'elite'
          ? 94
          : tier === 'rare'
            ? 74
            : e.kind === 'slime'
              ? 52
              : e.kind === 'bat'
                ? 68
                : 62;
  const targetW = Math.round(targetH * (natW / natH));
  const cx = x + e.w / 2;
  const bottom = y + e.h;

  // Tier ground aura beneath feet (enhances tier identity without obscuring silhouette)
  if (e.alive && tier !== 'normal') {
    const pulse = 0.22 + Math.sin(simTime * 5 + e.phaseOffset) * 0.08;
    ctx.save();
    if (tier === 'worldboss') {
      ctx.fillStyle = `rgba(176, 86, 255, ${(pulse + 0.06).toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(cx, e.surfaceY - 2, targetW * 0.48, 9, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 212, 92, 0.85)';
      ctx.lineWidth = 2;
      ctx.stroke();
    } else if (tier === 'miniboss') {
      ctx.fillStyle = `rgba(255, 134, 56, ${pulse.toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(cx, e.surfaceY - 2, targetW * 0.44, 8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 216, 102, 0.72)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    } else if (tier === 'rare') {
      ctx.fillStyle = `rgba(74, 214, 255, ${pulse.toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(cx, e.surfaceY - 2, targetW * 0.44, 7, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(175, 244, 255, 0.72)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    } else if (tier === 'elite') {
      ctx.fillStyle = `rgba(110, 231, 135, ${pulse.toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(cx, e.surfaceY - 2, targetW * 0.44, 7, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 224, 118, 0.58)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    ctx.restore();
  }

  const moving = Math.abs(e.vx) > 4;
  const breathe = Math.sin(simTime * 4.2 + e.phaseOffset) * 0.025;
  const walkBounce =
    e.behavior === 'flyer' && e.alive
      ? Math.sin(simTime * 7.5 + e.phaseOffset) * 5
      : moving && e.alive
        ? Math.abs(Math.sin(simTime * 9.5 + e.phaseOffset)) * 3.5
        : 0;
  let sx = 1 - breathe * 0.6;
  let sy = 1 + breathe;
  let lean = 0;

  if (e.telegraphTimer > 0) {
    sx = 1.07;
    sy = 0.91;
    lean = -0.07;
  } else if (e.chargeTimer > 0) {
    sx = 1.04;
    sy = 0.96;
    lean = 0.09;
  }

  ctx.save();
  ctx.translate(cx, bottom - walkBounce);
  ctx.scale(e.dir * sx, sy);
  if (lean !== 0) ctx.rotate(lean);
  if (isHitFlash) {
    ctx.filter = 'brightness(3.2) contrast(1.4)';
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(sprite, -targetW / 2, -targetH + 4, targetW, targetH);
  ctx.restore();
  return { targetH };
}

function drawEnemies(
  ctx: CanvasRenderingContext2D,
  enemies: Enemy[],
  simTime: number,
  monsterSurfaces: Record<string, HTMLImageElement | HTMLCanvasElement | null>,
  spriteSurfaces: Record<string, HTMLImageElement | null>
): void {
  for (const e of enemies) {
    if (!e.alive && e.koTimer <= 0) continue;

    ctx.save();
    if (!e.alive) {
      ctx.globalAlpha = Math.max(0, e.koTimer / 0.35);
      ctx.translate(e.x + e.w / 2, e.y + e.h / 2);
      ctx.rotate(e.dir * 0.6);
      ctx.translate(-(e.x + e.w / 2), -(e.y + e.h / 2));
    } else if (e.spawnAnim > 0) {
      const s = 1 - e.spawnAnim / 0.45;
      ctx.globalAlpha = 0.4 + s * 0.6;
    }

    const customSprite = e.spriteKey ? monsterSurfaces[e.spriteKey] || null : null;
    const isSpriteReady =
      customSprite &&
      (customSprite instanceof HTMLCanvasElement || (customSprite.complete && customSprite.naturalWidth > 0));
    const bob = e.behavior === 'hopper' || isSpriteReady ? 0 : Math.sin(simTime * 6 + e.phaseOffset) * 2.5;
    const x = e.x;
    const y = e.y + bob;

    // Ground shadow for monsters
    if (e.alive) {
      ctx.fillStyle = 'rgba(0,0,0,0.24)';
      ctx.beginPath();
      ctx.ellipse(x + e.w / 2, e.surfaceY - 2, e.w * 0.42, 5, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Telegraph ring before charger/flyer/boss lunge
    if (e.alive && e.telegraphTimer > 0) {
      ctx.strokeStyle = '#ff596c';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(x + e.w / 2, y + e.h / 2, e.w * 0.72, 0, Math.PI * 2);
      ctx.stroke();
    }

    let renderedSpriteH = e.h;
    if (isSpriteReady) {
      renderedSpriteH = drawCustomMonsterSprite(ctx, e, x, y, simTime, customSprite, e.hitFlash > 0).targetH;
    } else if (e.hitFlash > 0) {
      ctx.fillStyle = '#ffffff';
      rrect(ctx, x, y, e.w, e.h, 12);
      ctx.fill();
    } else if (e.boss) {
      drawBossSprite(ctx, e, x, y, simTime);
    } else if (e.kind === 'slime') {
      drawSlimeSprite(ctx, e, x, y, simTime);
    } else if (e.kind === 'shroom') {
      drawShroomSprite(ctx, e, x, y, simTime);
    } else if (e.kind === 'bat') {
      drawBatSprite(ctx, e, x, y, simTime);
    } else if (e.kind === 'wolf') {
      drawWolfSprite(ctx, e, x, y, simTime);
    } else {
      drawWraithSprite(ctx, e, x, y, simTime);
    }

    // Crisp 2D graphic starburst impact flash when enemy is hit
    if (e.hitFlash > 0) {
      const fProg = Math.min(1, e.hitFlash / 0.14);
      const flashSize = Math.max(66, Math.min(118, e.w * 1.45)) * (0.85 + fProg * 0.3);
      drawVfxSprite(
        ctx,
        spriteSurfaces.vfx_crit_flash,
        x + e.w / 2,
        y + e.h * 0.45,
        flashSize,
        flashSize,
        1,
        Math.min(0.95, fProg * 1.25),
        e.phaseOffset
      );
    }

    // HP Bar & Tier Badge
    if (e.alive) {
      const tier = e.monsterTier || (e.boss ? 'miniboss' : 'normal');
      const bw = tier === 'worldboss' ? 96 : e.boss ? 80 : tier === 'elite' || tier === 'rare' ? 56 : 38;
      const bx = x + e.w / 2 - bw / 2;
      const by = isSpriteReady ? y + e.h - renderedSpriteH - 6 : y - 12;
      ctx.fillStyle = '#1d1424';
      ctx.fillRect(bx - 1, by - 1, bw + 2, 6);
      ctx.fillStyle =
        tier === 'worldboss'
          ? '#d65cff'
          : tier === 'rare'
            ? '#47d7ff'
            : tier === 'elite'
              ? '#4be384'
              : '#ff5468';
      ctx.fillRect(bx, by, bw * Math.max(0, e.hp / e.maxHp), 4);
      if (tier === 'worldboss') {
        ctx.font = 'bold 12px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#180c24';
        ctx.fillText(`[WORLD BOSS] ${e.name}`, x + e.w / 2 + 1, by - 7);
        ctx.fillStyle = '#ffd966';
        ctx.fillText(`[WORLD BOSS] ${e.name}`, x + e.w / 2, by - 8);
      } else if (e.boss) {
        ctx.font = 'bold 12px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#181020';
        ctx.fillText(`★ ${e.name}`, x + e.w / 2 + 1, by - 7);
        ctx.fillStyle = '#ffe57a';
        ctx.fillText(`★ ${e.name}`, x + e.w / 2, by - 8);
      } else if (tier === 'rare') {
        ctx.font = 'bold 11px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#091826';
        ctx.fillText(`[RARE] ${e.name}`, x + e.w / 2 + 1, by - 6);
        ctx.fillStyle = '#8ef0ff';
        ctx.fillText(`[RARE] ${e.name}`, x + e.w / 2, by - 7);
      } else if (tier === 'elite') {
        ctx.font = 'bold 11px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#0d1520';
        ctx.fillText(`[ELITE] ${e.name}`, x + e.w / 2 + 1, by - 6);
        ctx.fillStyle = '#9cffb4';
        ctx.fillText(`[ELITE] ${e.name}`, x + e.w / 2, by - 7);
      }

      // Status Effects (Burn, Frost Slow, Stun)
      const cxE = x + e.w / 2;
      if (e.burnTimer && e.burnTimer > 0) {
        ctx.fillStyle = '#ff7b29';
        const fOff = Math.sin(simTime * 16 + e.phaseOffset) * 3;
        ctx.beginPath();
        ctx.arc(cxE - 8, y + 6 + fOff, 4, 0, Math.PI * 2);
        ctx.arc(cxE + 8, y + 8 - fOff, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
      if (e.slowTimer && e.slowTimer > 0) {
        ctx.strokeStyle = '#73e8ff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(cxE, e.surfaceY - 3, e.w * 0.48, 7, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      if (e.stunTimer && e.stunTimer > 0) {
        for (let s = 0; s < 3; s++) {
          const ang = simTime * 7 + (s * Math.PI * 2) / 3;
          const sx = cxE + Math.cos(ang) * 14;
          const sy = by - 14 + Math.sin(ang) * 4;
          ctx.fillStyle = '#ffe56b';
          ctx.fillRect(sx - 2, sy - 2, 4, 4);
        }
      }
    }
    ctx.restore();
  }
}

function drawDrops(ctx: CanvasRenderingContext2D, drops: Drop[], simTime: number): void {
  for (const d of drops) {
    const bob = Math.sin(simTime * 6 + d.id) * 2.5;
    const x = d.x;
    const y = d.y + bob;
    ctx.save();
    if (d.type === 'gem') {
      ctx.fillStyle = '#6ce8ff';
      ctx.beginPath();
      ctx.moveTo(x + 8, y);
      ctx.lineTo(x + 16, y + 8);
      ctx.lineTo(x + 8, y + 16);
      ctx.lineTo(x, y + 8);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x + 6, y + 4, 3, 5);
    } else if (d.type === 'potion') {
      ctx.fillStyle = '#ff5f7e';
      rrect(ctx, x + 2, y + 4, 12, 12, 4);
      ctx.fill();
      ctx.fillStyle = '#d9e8ff';
      ctx.fillRect(x + 5, y, 6, 4);
    } else if (d.type === 'item') {
      const id = d.itemId || '';
      if (id === 'slime_jelly') {
        ctx.fillStyle = '#4ad2f7';
        ctx.beginPath();
        ctx.arc(x + 8, y + 9, 6.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#14314a';
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.fillStyle = '#d4faff';
        ctx.fillRect(x + 5, y + 5, 3, 3);
      } else if (id === 'shroom_cap') {
        ctx.fillStyle = '#f27229';
        ctx.beginPath();
        ctx.arc(x + 8, y + 10, 7, Math.PI, 0);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#422211';
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.fillStyle = '#ffe5ad';
        ctx.fillRect(x + 6, y + 5, 3, 2);
      } else if (id === 'bat_wing') {
        ctx.fillStyle = '#8e5ab5';
        ctx.beginPath();
        ctx.moveTo(x + 1, y + 11);
        ctx.quadraticCurveTo(x + 8, y + 1, x + 15, y + 9);
        ctx.lineTo(x + 11, y + 13);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#241433';
        ctx.lineWidth = 1.3;
        ctx.stroke();
      } else if (id === 'frost_fang') {
        ctx.fillStyle = '#bdf2ff';
        ctx.beginPath();
        ctx.moveTo(x + 4, y + 2);
        ctx.lineTo(x + 13, y + 6);
        ctx.lineTo(x + 7, y + 15);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#295770';
        ctx.lineWidth = 1.3;
        ctx.stroke();
      } else if (id === 'shadow_core') {
        ctx.fillStyle = '#9964e8';
        ctx.beginPath();
        ctx.moveTo(x + 8, y + 1);
        ctx.lineTo(x + 14, y + 8);
        ctx.lineTo(x + 8, y + 15);
        ctx.lineTo(x + 2, y + 8);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#f4c7ff';
        ctx.fillRect(x + 6.5, y + 5.5, 3, 4);
      } else {
        // Rare loot pouch / scroll / gear box
        ctx.fillStyle = '#d9843b';
        rrect(ctx, x + 2, y + 4, 12, 11, 3);
        ctx.fill();
        ctx.strokeStyle = '#ffe385';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.fillStyle = '#ffe385';
        ctx.fillRect(x + 5, y + 2, 6, 3);
      }
    } else {
      // Maple meso-style gold coin
      ctx.fillStyle = '#ffd242';
      ctx.beginPath();
      ctx.arc(x + 8, y + 8, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#a87213';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = '#fff5b5';
      ctx.fillRect(x + 6, y + 4, 3, 7);
    }
    ctx.restore();
  }
}

function drawPlayer(rc: RenderContext): void {
  const { ctx, player: p, heroSurface, spriteSurfaces, attackTimer, skill1Timer, skill2Timer, skill3Timer, simTime } = rc;
  ctx.save();

  // Blink when invulnerable after taking damage
  if (p.invuln > 0 && Math.floor(simTime * 20) % 2 === 0) {
    ctx.globalAlpha = 0.48;
  }

  const cx = p.x + p.w / 2;
  const bottomY = p.y + p.h;
  const pal = getJobVfxPalette(p.job);

  // Ground shadow directly beneath hero feet
  ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
  ctx.beginPath();
  ctx.ellipse(cx, bottomY - 1, 17, 4.8, 0, 0, Math.PI * 2);
  ctx.fill();

  // Evolving level-tier aura beneath hero (no boxy fillRect attachments)
  if (p.lv >= 16) {
    ctx.save();
    ctx.globalAlpha = 0.34 + Math.sin(simTime * 4.5) * 0.1;
    ctx.strokeStyle = '#d8a5ff';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.ellipse(cx, bottomY - 2, 26, 7.5, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  } else if (p.lv >= 11) {
    ctx.save();
    ctx.globalAlpha = 0.26 + Math.sin(simTime * 4) * 0.08;
    ctx.strokeStyle = '#58eaff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(cx, bottomY - 2, 22, 6.5, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  const pose = selectHeroAnimPose({
    onGround: p.onGround,
    onLadder: p.onLadder,
    vx: p.vx,
    vy: p.vy,
    walkDist: p.walkDist,
    attackTimer,
    skill1Timer,
    skill3Timer,
    skill3Duration: 0.72,
    dashTimer: p.dashTimer,
    simTime,
  });

  const jobSheet = spriteSurfaces[getJobSpriteKey(p.job)] || spriteSurfaces.hero_beginner;

  // Sprite-based ghost afterimage trail + 2D sonic wind slipstream during Dash
  if (p.dashTimer > 0) {
    const dashIntensity = Math.min(1, p.dashTimer / 0.18);
    drawVfxSprite(
      ctx,
      spriteSurfaces.vfx_dash_streak,
      cx - p.face * 18,
      p.y + p.h * 0.52,
      128,
      86,
      p.face,
      0.85 * dashIntensity
    );
    if (isImgReady(jobSheet)) {
      const ghosts = computeDashAfterimages(p.face, p.dashTimer);
      for (const g of ghosts) {
        ctx.save();
        ctx.globalAlpha = g.alpha;
        drawHeroSpriteFrame(ctx, jobSheet, pose, cx + g.offsetX, bottomY + g.offsetY, p.face, p.scaleX, p.scaleY, pal.dashTint);
        ctx.restore();
      }
    }
  }

  // Primary animated 2D Pixel Art Hero Character
  if (isImgReady(jobSheet)) {
    drawHeroSpriteFrame(ctx, jobSheet, pose, cx, bottomY, p.face, p.scaleX, p.scaleY);
  } else if (heroSurface) {
    ctx.save();
    ctx.translate(cx, bottomY);
    ctx.scale(p.scaleX, p.scaleY);
    ctx.translate(-cx, -bottomY);
    const fallbackFrame = pose.frameIndex % 8;
    const sx = (fallbackFrame % 4) * 96;
    const sy = Math.floor(fallbackFrame / 4) * 128;
    ctx.save();
    if (p.face < 0) {
      ctx.translate(2 * p.x + 38, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(heroSurface, sx, sy, 96, 128, p.x - 29, p.y - 52, 96, 128);
    ctx.restore();
    ctx.restore();
  }

  // Subtle active buff aura shimmer while Maple Blessing / Fever / Syrup is active
  if ((p.blessingTimer > 0 || p.feverTimer > 0 || p.syrupTimer > 0) && skill2Timer <= 0) {
    drawVfxSprite(
      ctx,
      spriteSurfaces.vfx_maple_blessing,
      cx,
      bottomY + 4,
      84,
      106,
      1,
      0.28 + Math.sin(simTime * 5) * 0.08,
      0,
      true
    );
  }

  // Exclusive GM/Dev Aura
  if (rc.localIsGm) {
    ctx.save();
    ctx.globalAlpha = 0.45 + Math.sin(simTime * 5) * 0.12;
    ctx.strokeStyle = '#ffd659';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.ellipse(cx, bottomY - 2, 27, 8.5, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Dynamic 2D graphic combat & skill VFX
  drawCombatVfx(
    ctx,
    p.x,
    p.y,
    p.w,
    p.h,
    p.face,
    p.job,
    simTime,
    attackTimer,
    skill1Timer,
    skill2Timer,
    skill3Timer,
    spriteSurfaces
  );

  ctx.restore();
}

const PET_SPRITE_KEYS: Record<string, string> = {
  slime_pet: 'pet_slime',
  shroom_pet: 'pet_shroom',
  wolf_pet: 'pet_wolf',
  dragon_pet: 'pet_dragon',
};

function drawPetCompanion(
  ctx: CanvasRenderingContext2D,
  petId: string | null | undefined,
  x: number,
  y: number,
  face: 1 | -1,
  simTime: number,
  spriteSurfaces: Record<string, HTMLImageElement | null>
): void {
  if (!petId || !PET_DEFS[petId]) return;
  const def = PET_DEFS[petId];
  const hop = Math.abs(Math.sin(simTime * 5.6 + x * 0.03));
  const bob = petId === 'dragon_pet' ? Math.sin(simTime * 6.5) * 4.5 : -hop * 5;
  const px = x;
  const py = y + bob;

  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.beginPath();
  ctx.ellipse(px, y + 13, 12 * (1 - hop * 0.14), 3.6, 0, 0, Math.PI * 2);
  ctx.fill();

  const spriteKey = PET_SPRITE_KEYS[petId];
  const petSprite = spriteKey ? spriteSurfaces[spriteKey] : null;
  if (isImgReady(petSprite)) {
    const size = petId === 'dragon_pet' ? 44 : petId === 'wolf_pet' ? 40 : 36;
    const tilt = Math.sin(simTime * 6.2) * 0.04;
    ctx.translate(px, py + 12);
    ctx.scale(face, 1);
    ctx.rotate(tilt);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(petSprite, -size / 2, -size, size, size);
    ctx.restore();
    return;
  }

  // Fallback only while image decodes
  ctx.translate(px, py);
  ctx.scale(face, 1);
  ctx.fillStyle = def.colorPrimary;
  ctx.beginPath();
  ctx.arc(0, 3, 9.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawPlayerNameTag(
  ctx: CanvasRenderingContext2D,
  cx: number,
  bottomY: number,
  lv: number,
  name: string,
  isGmail: boolean,
  isLocal: boolean,
  isGm = false,
  activeTitleId: string | null = null
): void {
  ctx.save();
  const label = isGm ? `[GM] Lv.${lv} ${name}` : `Lv.${lv} ${name}`;
  ctx.font = 'bold 11px system-ui, sans-serif';
  const dotSpace = 12;
  const tw = Math.max(58, ctx.measureText(label).width + 16 + dotSpace);
  const tagX = cx - tw / 2;
  const tagY = bottomY + 5;

  ctx.fillStyle = isGm
    ? 'rgba(46, 20, 68, 0.94)'
    : isLocal
    ? 'rgba(18, 34, 60, 0.88)'
    : 'rgba(14, 24, 42, 0.84)';
  rrect(ctx, tagX, tagY, tw, 19, 6);
  ctx.fill();
  ctx.strokeStyle = isGm ? '#ffd659' : isLocal ? '#ffe278' : isGmail ? '#7de8ff' : '#738eb2';
  ctx.lineWidth = isGm ? 1.6 : 1.2;
  ctx.stroke();

  // Online / Gmail / GM status dot
  ctx.fillStyle = isGm ? '#ffd659' : isGmail ? '#4de88e' : '#94a3b8';
  ctx.beginPath();
  ctx.arc(tagX + 9, tagY + 9.5, 3.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = isGm ? '#ffe685' : isLocal ? '#fff6bd' : '#eaf4ff';
  ctx.textAlign = 'left';
  ctx.fillText(label, tagX + 16, tagY + 13.5);

  // Equippable Title medal pill beneath name tag
  if (activeTitleId && TITLE_DEFS[activeTitleId]) {
    const tDef = TITLE_DEFS[activeTitleId];
    ctx.font = 'bold 9.5px system-ui, sans-serif';
    const titleStr = `« ${tDef.name} »`;
    const mw = Math.max(54, ctx.measureText(titleStr).width + 12);
    ctx.fillStyle = 'rgba(12, 18, 32, 0.86)';
    rrect(ctx, cx - mw / 2, tagY + 21, mw, 15, 5);
    ctx.fill();
    ctx.fillStyle = tDef.color;
    ctx.textAlign = 'center';
    ctx.fillText(titleStr, cx, tagY + 31.5);
  }
  ctx.restore();
}

function drawSpeechBubble(ctx: CanvasRenderingContext2D, cx: number, topY: number, text: string): void {
  if (!text) return;
  ctx.save();
  ctx.font = 'bold 11.5px system-ui, sans-serif';
  const paddingX = 10;
  const bw = Math.min(210, Math.max(48, ctx.measureText(text).width + paddingX * 2));
  const bh = 24;
  const bx = cx - bw / 2;
  const by = topY - 34;

  ctx.fillStyle = 'rgba(255, 252, 242, 0.96)';
  rrect(ctx, bx, by, bw, bh, 8);
  ctx.fill();
  ctx.strokeStyle = '#2d4163';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // Tail triangle
  ctx.fillStyle = 'rgba(255, 252, 242, 0.96)';
  ctx.beginPath();
  ctx.moveTo(cx - 5, by + bh - 1);
  ctx.lineTo(cx, by + bh + 6);
  ctx.lineTo(cx + 5, by + bh - 1);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#182438';
  ctx.textAlign = 'center';
  const display = text.length > 28 ? `${text.slice(0, 27)}…` : text;
  ctx.fillText(display, cx, by + 16);
  ctx.restore();
}

function drawRemotePlayers(rc: RenderContext): void {
  const { ctx, remotePlayers, heroSurface, spriteSurfaces, simTime, map, showHudHints } = rc;
  const w = 34;
  const h = 54;

  for (const rp of remotePlayers) {
    if (rp.mapId !== map.id) continue;

    ctx.save();
    const cx = rp.x + w / 2;
    const bottomY = rp.y + h;

    // Ground shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.24)';
    ctx.beginPath();
    ctx.ellipse(cx, bottomY - 1, 16, 4.4, 0, 0, Math.PI * 2);
    ctx.fill();

    const pose = selectHeroAnimPose({
      onGround: rp.onGround,
      onLadder: rp.onLadder,
      vx: rp.vx,
      vy: rp.vy,
      walkDist: rp.walkDist,
      attackTimer: rp.attackTimer,
      skill1Timer: rp.skill1Timer,
      skill3Timer: 0,
      dashTimer: 0,
      simTime,
    });

    const rpSheet = spriteSurfaces[getJobSpriteKey(rp.job)] || spriteSurfaces.hero_beginner;
    if (isImgReady(rpSheet)) {
      drawHeroSpriteFrame(ctx, rpSheet, pose, cx, bottomY, rp.face, 1, 1);
    } else if (heroSurface) {
      const fallbackFrame = pose.frameIndex % 8;
      const sx = (fallbackFrame % 4) * 96;
      const sy = Math.floor(fallbackFrame / 4) * 128;
      ctx.save();
      if (rp.face < 0) {
        ctx.translate(2 * rp.x + 38, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(heroSurface, sx, sy, 96, 128, rp.x - 29, rp.y - 52, 96, 128);
      ctx.restore();
    }

    if (rp.blessingActive || rp.feverActive || rp.isGm) {
      ctx.save();
      ctx.globalAlpha = rp.isGm ? 0.38 : 0.26;
      ctx.strokeStyle = rp.isGm ? '#ffd659' : rp.feverActive ? '#ff9f43' : '#ffe36e';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.ellipse(cx, bottomY - 3, rp.isGm ? 25 : 22, 7, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    drawCombatVfx(ctx, rp.x, rp.y, w, h, rp.face, rp.job, simTime, rp.attackTimer, rp.skill1Timer, 0, 0, spriteSurfaces);

    if (rp.equippedPet) {
      drawPetCompanion(ctx, rp.equippedPet, cx - rp.face * 30, bottomY - 18, rp.face, simTime, spriteSurfaces);
    }

    if (showHudHints) {
      drawPlayerNameTag(
        ctx,
        cx,
        bottomY,
        rp.lv,
        rp.name,
        rp.isGmail,
        false,
        rp.isGm,
        rp.activeTitle ?? null
      );
      if (rp.chatText && rp.chatTimer > 0) {
        drawSpeechBubble(ctx, cx, rp.y, rp.chatText);
      }
    }

    ctx.restore();
  }
}

export function renderFrame(rc: RenderContext): void {
  const { ctx, viewW, viewH, map, cam, shakeX, shakeY, player, spriteSurfaces } = rc;
  const yOff = getViewportYOffset(viewH);

  drawBackground(rc);

  ctx.save();
  ctx.translate(-Math.round(cam) + shakeX, yOff + shakeY);

  if (map.id === 'town') {
    drawTownScenery(ctx, map.floorY, rc.simTime);
  }
  drawGroundAndPlatforms(ctx, map, rc.simTime);
  drawPortals(ctx, map.portals, player.lv, rc.nearPortal, rc.simTime, rc.showHudHints);
  drawNpcs(ctx, map.npcs, rc.nearNpc, rc.questReady, rc.simTime, rc.showHudHints, spriteSurfaces);
  drawDrops(ctx, rc.drops, rc.simTime);
  drawEnemies(ctx, rc.enemies, rc.simTime, rc.monsterSurfaces, spriteSurfaces);
  drawRemotePlayers(rc);
  if (player.equippedPet && rc.petPos) {
    drawPetCompanion(ctx, player.equippedPet, rc.petPos.x, rc.petPos.y, player.face, rc.simTime, spriteSurfaces);
  }
  drawPlayer(rc);
  if (rc.showHudHints) {
    drawPlayerNameTag(
      ctx,
      player.x + player.w / 2,
      player.y + player.h,
      player.lv,
      rc.localPlayerName,
      rc.localIsGmail,
      true,
      rc.localIsGm,
      player.activeTitle
    );
    if (rc.localChatText) {
      drawSpeechBubble(ctx, player.x + player.w / 2, player.y, rc.localChatText);
    }
  }

  // World particles & crisp combat sparks
  for (const pt of rc.particles) {
    if (!pt.active) continue;
    ctx.save();
    ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
    ctx.fillStyle = pt.color;
    if (pt.size >= 4.5) {
      ctx.translate(pt.x, pt.y);
      ctx.rotate(pt.life * 6);
      ctx.fillRect(-pt.size / 2, -pt.size / 2, pt.size, pt.size);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-pt.size * 0.22, -pt.size * 0.22, pt.size * 0.44, pt.size * 0.44);
    } else {
      ctx.fillRect(pt.x - pt.size / 2, pt.y - pt.size / 2, pt.size, pt.size);
    }
    ctx.restore();
  }
  for (const ft of rc.floatingTexts) {
    ctx.save();
    const alpha = Math.min(1, (ft.life / ft.maxLife) * 1.4);
    ctx.globalAlpha = alpha;
    ctx.font = `900 ${Math.round(16 * ft.scale)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#181024';
    ctx.strokeText(ft.text, ft.x, ft.y);
    ctx.fillStyle = ft.color;
    ctx.fillText(ft.text, ft.x, ft.y);
    ctx.restore();
  }

  ctx.restore();

  // Screen-space ambient particles (scaled across viewW x viewH)
  ctx.save();
  for (const ap of rc.ambientParticles) {
    const px = (ap.x / CANVAS_W) * viewW;
    const py = (ap.y / CANVAS_H) * viewH;
    if (map.theme.ambientParticle === 'maple') {
      ctx.fillStyle = ap.phase > 0.5 ? '#eb5f34' : '#f5a638';
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(ap.phase * 4);
      ctx.fillRect(-ap.size / 2, -ap.size / 2, ap.size, ap.size * 0.7);
      ctx.restore();
    } else if (map.theme.ambientParticle === 'ember') {
      ctx.fillStyle = 'rgba(255, 160, 75, 0.75)';
      ctx.fillRect(px, py, ap.size * 0.7, ap.size * 0.7);
    } else if (map.theme.ambientParticle === 'snow') {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.beginPath();
      ctx.arc(px, py, ap.size * 0.45, 0, Math.PI * 2);
      ctx.fill();
    } else if (map.theme.ambientParticle === 'wisp') {
      ctx.fillStyle = 'rgba(186, 130, 255, 0.55)';
      ctx.beginPath();
      ctx.arc(px, py, ap.size * 0.5, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(255, 250, 195, 0.65)';
      ctx.beginPath();
      ctx.arc(px, py, ap.size * 0.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();

  // Subtle low-HP vignette
  if (rc.showHudHints && player.hp / Math.max(1, rc.effectiveMaxHp) <= 0.3) {
    const pulse = 0.22 + Math.sin(rc.simTime * 6) * 0.08;
    const vig = ctx.createRadialGradient(
      viewW / 2,
      viewH / 2,
      viewW * 0.25,
      viewW / 2,
      viewH / 2,
      viewW * 0.62
    );
    vig.addColorStop(0, 'rgba(180, 20, 40, 0)');
    vig.addColorStop(1, `rgba(190, 20, 40, ${pulse.toFixed(2)})`);
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, viewW, viewH);
  }
}
