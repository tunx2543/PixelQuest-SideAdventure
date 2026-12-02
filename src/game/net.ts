import {
  applyWireUpdateToRemote,
  createRemotePlayerFromWire,
  isValidJobId,
  isValidMapId,
  sanitizeChatText,
  sanitizeDisplayName,
  sanitizeWirePlayer,
} from './multiplayer';
import type {
  ChatMessage,
  GmAnnouncement,
  GmRosterEntry,
  MapId,
  PartyInfo,
  PartyMemberSummary,
  RemotePlayer,
  RemotePlayerWire,
} from './types';

export interface PlayerNetMeta {
  powerScore: number;
  bossKills: number;
  bestArenaWave: number;
}

export interface NetCallbacks {
  onStatusChange: (connected: boolean, selfId: string | null) => void;
  onMapCounts: (counts: Record<MapId, number>, totalOnline: number) => void;
  onChat: (msg: ChatMessage) => void;
  onGmAnnounce?: (announce: GmAnnouncement) => void;
  onGmRoster?: (players: GmRosterEntry[]) => void;
  onGmStatus?: (isGm: boolean) => void;
  onPartyState?: (party: PartyInfo | null) => void;
  onPartyInvite?: (invite: { code: string; fromName: string }) => void;
}

export class MultiplayerClient {
  private ws: WebSocket | null = null;
  private reconnectTimer: number | undefined;
  private reconnectDelay = 800;
  private closedByUser = false;
  private selfId: string | null = null;
  private lastJoinPayload: RemotePlayerWire | null = null;
  private lastAuthToken: string | null = null;
  private lastMeta: PlayerNetMeta | undefined;
  private lastSentAt = 0;

  public connected = false;
  public serverVerifiedGm = false;
  public party: PartyInfo | null = null;
  public readonly remotePlayers = new Map<string, RemotePlayer>();
  public mapCounts: Record<MapId, number> = {
    town: 0,
    greenfield: 0,
    ember: 0,
    frostpeak: 0,
    citadel: 0,
    arena: 0,
  };
  public totalOnline = 0;

  constructor(private readonly callbacks: NetCallbacks) {}

  public getSelfId(): string | null {
    return this.selfId;
  }

  public connect(initialState: RemotePlayerWire, authToken: string | null = null, meta?: PlayerNetMeta): void {
    this.closedByUser = false;
    this.lastJoinPayload = initialState;
    this.lastAuthToken = authToken;
    if (meta) this.lastMeta = meta;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/ws`;

    try {
      const socket = new WebSocket(url);
      this.ws = socket;

      socket.onopen = () => {
        this.connected = true;
        this.reconnectDelay = 800;
        if (this.lastJoinPayload) {
          this.sendRaw({
            type: 'player:join',
            player: this.lastJoinPayload,
            authToken: this.lastAuthToken,
            meta: this.lastMeta,
          });
        }
        this.callbacks.onStatusChange(true, this.selfId);
      };

      socket.onmessage = (ev) => {
        this.handleMessage(String(ev.data));
      };

      socket.onclose = () => {
        this.connected = false;
        this.serverVerifiedGm = false;
        this.party = null;
        this.ws = null;
        this.callbacks.onPartyState?.(null);
        this.callbacks.onStatusChange(false, this.selfId);
        if (!this.closedByUser) {
          this.scheduleReconnect();
        }
      };

      socket.onerror = () => {
        // Error leads into onclose which triggers backoff reconnect
      };
    } catch {
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer !== undefined) return;
    const delay = this.reconnectDelay;
    this.reconnectDelay = Math.min(6000, Math.round(this.reconnectDelay * 1.5));
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = undefined;
      if (!this.closedByUser && this.lastJoinPayload) {
        this.connect(this.lastJoinPayload, this.lastAuthToken, this.lastMeta);
      }
    }, delay);
  }

  public disconnect(): void {
    this.closedByUser = true;
    if (this.reconnectTimer !== undefined) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = undefined;
    }
    this.remotePlayers.clear();
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.connected = false;
    this.serverVerifiedGm = false;
    this.party = null;
    this.callbacks.onPartyState?.(null);
    this.callbacks.onStatusChange(false, null);
  }

  private sendRaw(payload: unknown): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  public sendIdentityAndState(state: RemotePlayerWire, authToken?: string | null, meta?: PlayerNetMeta): void {
    this.lastJoinPayload = state;
    if (authToken !== undefined) {
      this.lastAuthToken = authToken;
    }
    if (meta) this.lastMeta = meta;
    this.sendRaw({
      type: 'player:join',
      player: state,
      authToken: this.lastAuthToken,
      meta: this.lastMeta,
    });
  }

  public sendState(state: RemotePlayerWire, force = false, meta?: PlayerNetMeta): void {
    this.lastJoinPayload = state;
    if (meta) this.lastMeta = meta;
    const now = performance.now();
    if (!force && now - this.lastSentAt < 55) return;
    this.lastSentAt = now;
    this.sendRaw({ type: 'player:state', player: state, meta: this.lastMeta });
  }

  public sendChat(rawText: string): boolean {
    const text = sanitizeChatText(rawText);
    if (!text) return false;
    this.sendRaw({ type: 'player:chat', text });
    return true;
  }

  public sendPartyChat(rawText: string): boolean {
    const text = sanitizeChatText(rawText);
    if (!text) return false;
    this.sendRaw({ type: 'party:chat', text });
    return true;
  }

  public createParty(): void {
    this.sendRaw({ type: 'party:create' });
  }

  public joinParty(rawCode: string): boolean {
    const code = rawCode.trim().toUpperCase();
    if (!/^[A-Z0-9]{4,8}$/.test(code)) return false;
    this.sendRaw({ type: 'party:join', code });
    return true;
  }

  public leaveParty(): void {
    this.sendRaw({ type: 'party:leave' });
  }

  public inviteToParty(targetId: string): void {
    if (!targetId) return;
    this.sendRaw({ type: 'party:invite', targetId });
  }

  public sendGmAnnounce(rawText: string): boolean {
    const text = sanitizeChatText(rawText);
    if (!text) return false;
    this.sendRaw({ type: 'gm:announce', text });
    return true;
  }

  public requestGmRoster(): void {
    this.sendRaw({ type: 'gm:roster' });
  }

  private handleMessage(raw: string): void {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return;
    }

    const type = msg.type;
    if (type === 'world:welcome') {
      if (typeof msg.selfId === 'string') {
        this.selfId = msg.selfId;
      }
      this.remotePlayers.clear();
      if (Array.isArray(msg.players)) {
        for (const rawPlayer of msg.players) {
          const clean = sanitizeWirePlayer(rawPlayer, '', undefined, true);
          if (!clean || clean.id === this.selfId) continue;
          this.remotePlayers.set(clean.id, createRemotePlayerFromWire(clean));
        }
      }
      this.applyCounts(msg.mapCounts, msg.totalOnline);
      this.callbacks.onStatusChange(true, this.selfId);
      return;
    }

    if (type === 'player:joined' || type === 'player:updated') {
      const clean = sanitizeWirePlayer(msg.player, '', undefined, true);
      if (!clean || clean.id === this.selfId) {
        if (msg.mapCounts) this.applyCounts(msg.mapCounts, msg.totalOnline);
        return;
      }
      const existing = this.remotePlayers.get(clean.id);
      if (existing) {
        applyWireUpdateToRemote(existing, clean);
      } else {
        this.remotePlayers.set(clean.id, createRemotePlayerFromWire(clean));
      }
      if (msg.mapCounts) {
        this.applyCounts(msg.mapCounts, msg.totalOnline);
      }
      return;
    }

    if (type === 'player:left') {
      if (typeof msg.id === 'string') {
        this.remotePlayers.delete(msg.id);
      }
      this.applyCounts(msg.mapCounts, msg.totalOnline);
      return;
    }

    if (type === 'world:counts') {
      this.applyCounts(msg.mapCounts, msg.totalOnline);
      return;
    }

    if (type === 'party:state') {
      const rawParty = msg.party as Record<string, unknown> | null;
      if (!rawParty || typeof rawParty !== 'object' || typeof rawParty.code !== 'string') {
        this.party = null;
        this.callbacks.onPartyState?.(null);
        return;
      }
      const rawMembers = Array.isArray(rawParty.members) ? rawParty.members : [];
      const members: PartyMemberSummary[] = rawMembers
        .filter((m): m is Record<string, unknown> => Boolean(m && typeof m === 'object'))
        .map((m) => ({
          id: typeof m.id === 'string' ? m.id : '',
          name: sanitizeDisplayName(m.name),
          lv: typeof m.lv === 'number' ? Math.max(1, Math.round(m.lv)) : 1,
          cls: sanitizeDisplayName(m.cls, 'นักผจญภัย'),
          mapId: isValidMapId(m.mapId) ? m.mapId : 'town',
          isGm: Boolean(m.isGm),
        }));
      this.party = {
        code: rawParty.code,
        leaderId: typeof rawParty.leaderId === 'string' ? rawParty.leaderId : '',
        members,
      };
      this.callbacks.onPartyState?.(this.party);
      return;
    }

    if (type === 'party:invite') {
      const code = typeof msg.code === 'string' ? msg.code : '';
      const fromName = sanitizeDisplayName(msg.fromName);
      if (/^[A-Z0-9]{4,8}$/.test(code)) {
        this.callbacks.onPartyInvite?.({ code, fromName });
      }
      return;
    }

    if (type === 'gm:status') {
      this.serverVerifiedGm = Boolean(msg.isGm);
      this.callbacks.onGmStatus?.(this.serverVerifiedGm);
      return;
    }

    if (type === 'gm:announce') {
      const text = sanitizeChatText(msg.text);
      if (!text) return;
      this.callbacks.onGmAnnounce?.({
        id: typeof msg.id === 'string' ? msg.id : `gm_${Date.now()}`,
        senderId: typeof msg.senderId === 'string' ? msg.senderId : 'gm',
        name: typeof msg.name === 'string' ? msg.name : 'GM',
        text,
        timestamp: typeof msg.timestamp === 'number' ? msg.timestamp : Date.now(),
      });
      return;
    }

    if (type === 'gm:roster' && Array.isArray(msg.players)) {
      const roster: GmRosterEntry[] = msg.players
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .map((p) => ({
          id: typeof p.id === 'string' ? p.id : '',
          name: typeof p.name === 'string' ? p.name : 'นักผจญภัย',
          isGmail: Boolean(p.isGmail),
          isGm: Boolean(p.isGm),
          mapId: (isValidMapId(p.mapId) ? p.mapId : 'town') as MapId,
          lv: typeof p.lv === 'number' ? p.lv : 1,
          cls: typeof p.cls === 'string' ? p.cls : 'นักผจญภัยฝึกหัด',
        }));
      this.callbacks.onGmRoster?.(roster);
      return;
    }

    if (type === 'player:chat') {
      const senderId = typeof msg.senderId === 'string' ? msg.senderId : '';
      const text = sanitizeChatText(msg.text);
      if (!senderId || !text) return;
      const channel = msg.channel === 'party' ? 'party' : 'map';
      const chat: ChatMessage = {
        id: typeof msg.id === 'string' ? msg.id : `${senderId}_${Date.now()}`,
        senderId,
        name: typeof msg.name === 'string' ? msg.name : 'นักผจญภัย',
        isGmail: Boolean(msg.isGmail),
        isGm: Boolean(msg.isGm),
        mapId: (isValidMapId(msg.mapId) ? msg.mapId : 'town') as MapId,
        text,
        timestamp: typeof msg.timestamp === 'number' ? msg.timestamp : Date.now(),
        channel,
      };
      const rp = this.remotePlayers.get(senderId);
      if (rp && channel === 'map') {
        rp.chatText = text;
        rp.chatTimer = 4.8;
      }
      this.callbacks.onChat(chat);
    }
  }

  private applyCounts(rawCounts: unknown, rawTotal: unknown): void {
    if (rawCounts && typeof rawCounts === 'object') {
      const c = rawCounts as Record<string, unknown>;
      this.mapCounts = {
        town: typeof c.town === 'number' ? c.town : 0,
        greenfield: typeof c.greenfield === 'number' ? c.greenfield : 0,
        ember: typeof c.ember === 'number' ? c.ember : 0,
        frostpeak: typeof c.frostpeak === 'number' ? c.frostpeak : 0,
        citadel: typeof c.citadel === 'number' ? c.citadel : 0,
        arena: typeof c.arena === 'number' ? c.arena : 0,
      };
    }
    this.totalOnline =
      typeof rawTotal === 'number'
        ? rawTotal
        : Object.values(this.mapCounts).reduce((sum, n) => sum + n, 0);
    this.callbacks.onMapCounts(this.mapCounts, this.totalOnline);
  }
}

void isValidJobId;

