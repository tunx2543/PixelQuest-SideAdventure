import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';
import firebaseConfig from './firebase-applet-config.json';
import { verifyFirebaseIdToken } from './src/game/gmAuth';
import {
  clampNumber,
  computeMapCounts,
  filterPlayersInMap,
  sanitizeChatText,
  sanitizeWirePlayer,
} from './src/game/multiplayer';
import type { MapId, PartyInfo, RemotePlayerWire } from './src/game/types';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface ClientSession {
  id: string;
  ws: WebSocket;
  player: RemotePlayerWire;
  verifiedGm: boolean;
  verifiedUid: string | null;
  partyCode: string | null;
  powerScore: number;
  bossKills: number;
  bestArenaWave: number;
  lastChatAt: number;
  lastAnnounceAt: number;
  isAlive: boolean;
}

interface PartyRoom {
  code: string;
  leaderId: string;
  memberIds: Set<string>;
}

const sessions = new Map<WebSocket, ClientSession>();
const parties = new Map<string, PartyRoom>();
let seqCounter = 1;

function getAllPlayers(): RemotePlayerWire[] {
  return Array.from(sessions.values()).map((s) => s.player);
}

function findSessionById(id: string): ClientSession | undefined {
  for (const s of sessions.values()) {
    if (s.id === id) return s;
  }
  return undefined;
}

function sendJson(ws: WebSocket, payload: unknown): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastToMap(mapId: MapId, payload: unknown, excludeId?: string): void {
  const raw = JSON.stringify(payload);
  for (const sess of sessions.values()) {
    if (sess.player.mapId === mapId && sess.id !== excludeId && sess.ws.readyState === WebSocket.OPEN) {
      sess.ws.send(raw);
    }
  }
}

function broadcastAll(payload: unknown, excludeId?: string): void {
  const raw = JSON.stringify(payload);
  for (const sess of sessions.values()) {
    if (sess.id !== excludeId && sess.ws.readyState === WebSocket.OPEN) {
      sess.ws.send(raw);
    }
  }
}

function generatePartyCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 16; attempt++) {
    let code = '';
    for (let i = 0; i < 6; i++) {
      code += chars[Math.floor(Math.random() * chars.length)];
    }
    if (!parties.has(code)) return code;
  }
  return `P${Date.now().toString(36).toUpperCase().slice(-5)}`;
}

function sanitizePartyCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const code = raw.trim().toUpperCase();
  return /^[A-Z0-9]{4,8}$/.test(code) ? code : null;
}

function buildPartyInfo(room: PartyRoom): PartyInfo {
  const members = [];
  for (const memberId of room.memberIds) {
    const sess = findSessionById(memberId);
    if (!sess) continue;
    members.push({
      id: sess.id,
      name: sess.player.name,
      lv: sess.player.lv,
      cls: sess.player.cls,
      mapId: sess.player.mapId,
      isGm: sess.verifiedGm,
    });
  }
  return {
    code: room.code,
    leaderId: room.leaderId,
    members,
  };
}

function broadcastPartyState(code: string): void {
  const room = parties.get(code);
  if (!room) return;
  const info = buildPartyInfo(room);
  for (const memberId of room.memberIds) {
    const sess = findSessionById(memberId);
    if (sess) {
      sendJson(sess.ws, { type: 'party:state', party: info });
    }
  }
}

function removeSessionFromParty(session: ClientSession): void {
  const code = session.partyCode;
  if (!code) return;
  session.partyCode = null;
  sendJson(session.ws, { type: 'party:state', party: null });

  const room = parties.get(code);
  if (!room) return;
  room.memberIds.delete(session.id);

  if (room.memberIds.size === 0) {
    parties.delete(code);
    return;
  }

  if (room.leaderId === session.id) {
    const nextLeader = room.memberIds.values().next().value;
    if (nextLeader) room.leaderId = nextLeader;
  }
  broadcastPartyState(code);
}

function createPartyForSession(session: ClientSession): PartyRoom {
  if (session.partyCode) {
    const existing = parties.get(session.partyCode);
    if (existing) return existing;
    session.partyCode = null;
  }
  const code = generatePartyCode();
  const room: PartyRoom = {
    code,
    leaderId: session.id,
    memberIds: new Set([session.id]),
  };
  parties.set(code, room);
  session.partyCode = code;
  broadcastPartyState(code);
  return room;
}

function applyMetaToSession(session: ClientSession, rawMeta: unknown): void {
  if (!rawMeta || typeof rawMeta !== 'object') return;
  const m = rawMeta as Record<string, unknown>;
  session.powerScore = Math.round(clampNumber(m.powerScore, 0, 10000000, session.powerScore));
  session.bossKills = Math.round(clampNumber(m.bossKills, 0, 1000000, session.bossKills));
  session.bestArenaWave = Math.round(clampNumber(m.bestArenaWave, 0, 10, session.bestArenaWave));
}

async function applyAuthToken(session: ClientSession, authToken: unknown): Promise<void> {
  if (authToken === null || authToken === '') {
    const changed = session.verifiedGm || session.verifiedUid !== null;
    session.verifiedGm = false;
    session.verifiedUid = null;
    session.player.isGm = false;
    if (changed) {
      sendJson(session.ws, { type: 'gm:status', isGm: false });
      broadcastToMap(session.player.mapId, { type: 'player:updated', player: session.player }, session.id);
      if (session.partyCode) broadcastPartyState(session.partyCode);
    }
    return;
  }

  if (typeof authToken !== 'string') return;
  const verified = await verifyFirebaseIdToken(authToken, firebaseConfig.projectId);
  if (!sessions.has(session.ws)) return;

  if (!verified) {
    session.verifiedGm = false;
    session.verifiedUid = null;
    session.player.isGm = false;
    sendJson(session.ws, { type: 'gm:status', isGm: false });
    return;
  }

  session.verifiedUid = verified.uid;
  session.verifiedGm = verified.isGm;
  session.player.uid = verified.uid;
  session.player.isGmail = true;
  session.player.isGm = verified.isGm;
  sendJson(session.ws, { type: 'gm:status', isGm: session.verifiedGm });
  broadcastToMap(session.player.mapId, { type: 'player:updated', player: session.player }, session.id);
  if (session.partyCode) broadcastPartyState(session.partyCode);
}

async function startServer(): Promise<void> {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;
  const HOST = '0.0.0.0';

  app.get('/api/online', (_req, res) => {
    const players = getAllPlayers();
    const mapCounts = computeMapCounts(players);
    res.json({
      totalOnline: players.length,
      mapCounts,
      players: players.map((p) => ({
        id: p.id,
        name: p.name,
        isGmail: p.isGmail,
        isGm: p.isGm,
        mapId: p.mapId,
        lv: p.lv,
        cls: p.cls,
        job: p.job ?? 'beginner',
        activeTitle: p.activeTitle ?? null,
      })),
    });
  });

  app.get('/api/leaderboard', (_req, res) => {
    const ranked = Array.from(sessions.values())
      .map((s) => ({
        uid: s.verifiedUid || s.id,
        displayName: s.player.name,
        job: s.player.job ?? 'beginner',
        lv: s.player.lv,
        powerScore: s.powerScore || s.player.lv * 100,
        bossKills: s.bossKills,
        bestArenaWave: s.bestArenaWave,
        activeTitle: s.player.activeTitle ?? null,
        isGm: s.verifiedGm,
        online: true,
      }))
      .sort((a, b) => b.powerScore - a.powerScore || b.lv - a.lv)
      .slice(0, 20);
    res.json({ leaderboard: ranked });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    const id = `p_${Date.now().toString(36)}_${seqCounter++}`;
    const defaultPlayer: RemotePlayerWire = {
      id,
      uid: null,
      name: 'นักผจญภัย',
      isGmail: false,
      isGm: false,
      mapId: 'town',
      x: 520,
      y: 404,
      vx: 0,
      vy: 0,
      face: 1,
      lv: 1,
      cls: 'นักผจญภัยฝึกหัด',
      job: 'beginner',
      activeTitle: null,
      equippedPet: null,
      onGround: true,
      onLadder: false,
      walkDist: 0,
      attacking: false,
      skill1: false,
      blessingActive: false,
      feverActive: false,
    };

    const session: ClientSession = {
      id,
      ws,
      player: defaultPlayer,
      verifiedGm: false,
      verifiedUid: null,
      partyCode: null,
      powerScore: 100,
      bossKills: 0,
      bestArenaWave: 0,
      lastChatAt: 0,
      lastAnnounceAt: 0,
      isAlive: true,
    };
    sessions.set(ws, session);

    const initialPlayers = getAllPlayers();
    const initialCounts = computeMapCounts(initialPlayers);
    sendJson(ws, {
      type: 'world:welcome',
      selfId: id,
      players: filterPlayersInMap(initialPlayers, session.player.mapId, id),
      mapCounts: initialCounts,
      totalOnline: initialPlayers.length,
    });
    broadcastToMap(
      session.player.mapId,
      {
        type: 'player:joined',
        player: session.player,
        mapCounts: initialCounts,
        totalOnline: initialPlayers.length,
      },
      id
    );
    broadcastAll(
      {
        type: 'world:counts',
        mapCounts: initialCounts,
        totalOnline: initialPlayers.length,
      },
      id
    );

    ws.on('pong', () => {
      session.isAlive = true;
    });

    ws.on('message', (data) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(data)) as Record<string, unknown>;
      } catch {
        return;
      }

      if (msg.type === 'player:join' || msg.type === 'player:state') {
        const prevMap = session.player.mapId;
        const prevLv = session.player.lv;
        const prevCls = session.player.cls;
        const clean = sanitizeWirePlayer(msg.player, id, session.player, false);
        if (!clean) return;
        clean.id = id;
        clean.isGm = session.verifiedGm; // Server-authoritative only
        if (session.verifiedUid) {
          clean.uid = session.verifiedUid;
        }
        session.player = clean;
        applyMetaToSession(session, msg.meta);

        if (msg.type === 'player:join' && 'authToken' in msg) {
          void applyAuthToken(session, msg.authToken);
        }

        if (session.partyCode && (prevMap !== clean.mapId || prevLv !== clean.lv || prevCls !== clean.cls)) {
          broadcastPartyState(session.partyCode);
        }

        if (prevMap !== clean.mapId) {
          const players = getAllPlayers();
          const mapCounts = computeMapCounts(players);
          broadcastToMap(
            prevMap,
            {
              type: 'player:left',
              id,
              mapCounts,
              totalOnline: players.length,
            },
            id
          );
          sendJson(ws, {
            type: 'world:welcome',
            selfId: id,
            players: filterPlayersInMap(players, clean.mapId, id),
            mapCounts,
            totalOnline: players.length,
          });
          broadcastToMap(
            clean.mapId,
            {
              type: 'player:joined',
              player: clean,
              mapCounts,
              totalOnline: players.length,
            },
            id
          );
          broadcastAll(
            {
              type: 'world:counts',
              mapCounts,
              totalOnline: players.length,
            },
            id
          );
        } else if (msg.type === 'player:join') {
          const players = getAllPlayers();
          const mapCounts = computeMapCounts(players);
          broadcastToMap(
            clean.mapId,
            {
              type: 'player:joined',
              player: clean,
              mapCounts,
              totalOnline: players.length,
            },
            id
          );
        } else {
          broadcastToMap(
            clean.mapId,
            {
              type: 'player:updated',
              player: clean,
            },
            id
          );
        }
      } else if (msg.type === 'player:chat') {
        const now = Date.now();
        if (now - session.lastChatAt < 300) return;
        const text = sanitizeChatText(msg.text);
        if (!text) return;
        session.lastChatAt = now;

        broadcastToMap(session.player.mapId, {
          type: 'player:chat',
          id: `c_${now.toString(36)}_${seqCounter++}`,
          senderId: id,
          name: session.player.name,
          isGmail: session.player.isGmail,
          isGm: session.verifiedGm,
          mapId: session.player.mapId,
          text,
          timestamp: now,
          channel: 'map',
        });
      } else if (msg.type === 'party:create') {
        createPartyForSession(session);
      } else if (msg.type === 'party:join') {
        const code = sanitizePartyCode(msg.code);
        if (!code) return;
        const room = parties.get(code);
        if (!room || room.memberIds.size >= 4) return;
        if (session.partyCode && session.partyCode !== code) {
          removeSessionFromParty(session);
        }
        room.memberIds.add(session.id);
        session.partyCode = code;
        broadcastPartyState(code);
      } else if (msg.type === 'party:leave') {
        removeSessionFromParty(session);
      } else if (msg.type === 'party:invite') {
        const targetId = typeof msg.targetId === 'string' ? msg.targetId : '';
        if (!targetId || targetId === session.id) return;
        const target = findSessionById(targetId);
        if (!target) return;
        const room = createPartyForSession(session);
        if (room.memberIds.size >= 4) return;
        sendJson(target.ws, {
          type: 'party:invite',
          code: room.code,
          fromName: session.player.name,
        });
      } else if (msg.type === 'party:chat') {
        if (!session.partyCode) return;
        const room = parties.get(session.partyCode);
        if (!room) return;
        const now = Date.now();
        if (now - session.lastChatAt < 250) return;
        const text = sanitizeChatText(msg.text);
        if (!text) return;
        session.lastChatAt = now;
        const payload = {
          type: 'player:chat',
          id: `pc_${now.toString(36)}_${seqCounter++}`,
          senderId: id,
          name: session.player.name,
          isGmail: session.player.isGmail,
          isGm: session.verifiedGm,
          mapId: session.player.mapId,
          text,
          timestamp: now,
          channel: 'party',
        };
        for (const memberId of room.memberIds) {
          const memberSess = findSessionById(memberId);
          if (memberSess) sendJson(memberSess.ws, payload);
        }
      } else if (msg.type === 'gm:announce') {
        if (!session.verifiedGm) return;
        const now = Date.now();
        if (now - session.lastAnnounceAt < 500) return;
        const text = sanitizeChatText(msg.text);
        if (!text) return;
        session.lastAnnounceAt = now;

        broadcastAll({
          type: 'gm:announce',
          id: `gm_${now.toString(36)}_${seqCounter++}`,
          senderId: id,
          name: session.player.name,
          text,
          timestamp: now,
        });
      } else if (msg.type === 'gm:roster') {
        if (!session.verifiedGm) return;
        const players = getAllPlayers().map((p) => ({
          id: p.id,
          name: p.name,
          isGmail: p.isGmail,
          isGm: p.isGm,
          mapId: p.mapId,
          lv: p.lv,
          cls: p.cls,
        }));
        sendJson(ws, { type: 'gm:roster', players });
      }
    });

    ws.on('close', () => {
      const prevMap = session.player.mapId;
      removeSessionFromParty(session);
      sessions.delete(ws);
      const players = getAllPlayers();
      const mapCounts = computeMapCounts(players);
      broadcastToMap(prevMap, {
        type: 'player:left',
        id,
        mapCounts,
        totalOnline: players.length,
      });
      broadcastAll({
        type: 'world:counts',
        mapCounts,
        totalOnline: players.length,
      });
    });
  });

  const heartbeat = setInterval(() => {
    for (const [ws, sess] of sessions.entries()) {
      if (!sess.isAlive) {
        ws.terminate();
        continue;
      }
      sess.isAlive = false;
      ws.ping();
    }
  }, 25000);

  wss.on('close', () => {
    clearInterval(heartbeat);
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, HOST, () => {
    console.log(`Server listening on http://${HOST}:${PORT}`);
  });
}

void startServer();

