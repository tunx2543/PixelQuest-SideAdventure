import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';
import firebaseConfig from './firebase-applet-config.json';
import { verifyFirebaseIdToken } from './src/game/gmAuth';
import {
  computeMapCounts,
  filterPlayersInMap,
  sanitizeChatText,
  sanitizeWirePlayer,
} from './src/game/multiplayer';
import type { MapId, RemotePlayerWire } from './src/game/types';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface ClientSession {
  id: string;
  ws: WebSocket;
  player: RemotePlayerWire;
  verifiedGm: boolean;
  verifiedUid: string | null;
  lastChatAt: number;
  lastAnnounceAt: number;
  isAlive: boolean;
}

const sessions = new Map<WebSocket, ClientSession>();
let seqCounter = 1;

function getAllPlayers(): RemotePlayerWire[] {
  return Array.from(sessions.values()).map((s) => s.player);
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

async function applyAuthToken(session: ClientSession, authToken: unknown): Promise<void> {
  if (authToken === null || authToken === '') {
    const changed = session.verifiedGm || session.verifiedUid !== null;
    session.verifiedGm = false;
    session.verifiedUid = null;
    session.player.isGm = false;
    if (changed) {
      sendJson(session.ws, { type: 'gm:status', isGm: false });
      broadcastToMap(session.player.mapId, { type: 'player:updated', player: session.player }, session.id);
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
      })),
    });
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
        const clean = sanitizeWirePlayer(msg.player, id, session.player, false);
        if (!clean) return;
        clean.id = id;
        clean.isGm = session.verifiedGm; // Server-authoritative only
        if (session.verifiedUid) {
          clean.uid = session.verifiedUid;
        }
        session.player = clean;

        if (msg.type === 'player:join' && 'authToken' in msg) {
          void applyAuthToken(session, msg.authToken);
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
        });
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
