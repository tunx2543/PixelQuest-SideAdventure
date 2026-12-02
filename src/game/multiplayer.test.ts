import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_CHAT_LEN,
  MAX_DAILY_CLAIMED,
  MAX_DISPLAY_NAME_LEN,
  MAX_EVENT_CLAIMED,
  MAX_INVENTORY_ENTRIES,
  applyWireUpdateToRemote,
  buildSanitizedCloudSave,
  computeMapCounts,
  createRemotePlayerFromWire,
  filterPlayersInMap,
  isGmDevEmail,
  sanitizeChatText,
  sanitizeDisplayName,
  sanitizeWirePlayer,
  stepRemotePlayers,
} from './multiplayer';
import type { PlayerState } from './types';

function makeDummyPlayer(): PlayerState {
  return {
    mapId: 'town',
    x: 520,
    y: 404,
    w: 34,
    h: 54,
    vx: 0,
    vy: 0,
    hp: 100,
    maxHp: 100,
    lv: 1,
    xp: 0,
    coin: 50,
    atk: 10,
    def: 1,
    face: 1,
    onGround: true,
    onLadder: false,
    tier: 0,
    invuln: 0,
    potions: 2,
    kills: 0,
    bossKills: 0,
    etcCollected: 0,
    questIndex: 0,
    questProgress: 0,
    dropThroughTimer: 0,
    coyoteTimer: 0,
    jumpBufferTimer: 0,
    scaleX: 1,
    scaleY: 1,
    walkDist: 0,
    inventory: [{ itemId: 'red_potion', qty: 2 }],
    equipped: { weapon: 'wooden_sword', armor: 'traveler_tunic', badge: null, ring: null },
    starLevels: { wooden_sword: 1 },
    dailyUnlockedDay: 1,
    dailyClaimedDays: [1],
    eventClaimedIds: [],
    feverTimer: 0,
    feverCooldown: 0,
    syrupTimer: 0,
    blessingTimer: 0,
    skill1Cooldown: 0,
    skill2Cooldown: 0,
    unseenBagCount: 0,
  };
}

test('sanitizeDisplayName strips control chars and enforces max length', () => {
  assert.equal(sanitizeDisplayName('  Alice\n\tBob  '), 'Alice  Bob');
  assert.equal(sanitizeDisplayName('   '), 'นักผจญภัย');
  assert.equal(sanitizeDisplayName('A'.repeat(100)).length, MAX_DISPLAY_NAME_LEN);
});

test('sanitizeChatText trims and bounds chat messages', () => {
  assert.equal(sanitizeChatText('  สวัสดี\nเพื่อน  '), 'สวัสดี เพื่อน');
  assert.equal(sanitizeChatText('x'.repeat(200)).length, MAX_CHAT_LEN);
});

test('sanitizeWirePlayer clamps coordinates, validates mapId, and preserves valid fields', () => {
  const clean = sanitizeWirePlayer(
    {
      id: 'sess_1',
      uid: 'uid_abc',
      name: 'MapleHero',
      isGmail: true,
      mapId: 'invalid_zone',
      x: 99999,
      y: -999,
      face: -1,
      lv: 12.6,
      attacking: true,
    },
    'fallback_id'
  );
  assert.ok(clean);
  assert.equal(clean.id, 'sess_1');
  assert.equal(clean.mapId, 'town');
  assert.equal(clean.x, 5000);
  assert.equal(clean.y, -200);
  assert.equal(clean.face, -1);
  assert.equal(clean.lv, 13);
  assert.equal(clean.attacking, true);
});

test('filterPlayersInMap and computeMapCounts isolate players by map', () => {
  const players = [
    createRemotePlayerFromWire(sanitizeWirePlayer({ id: 'a', mapId: 'town', name: 'A' }, 'a')!),
    createRemotePlayerFromWire(sanitizeWirePlayer({ id: 'b', mapId: 'town', name: 'B' }, 'b')!),
    createRemotePlayerFromWire(sanitizeWirePlayer({ id: 'c', mapId: 'greenfield', name: 'C' }, 'c')!),
  ];
  const counts = computeMapCounts(players);
  assert.equal(counts.town, 2);
  assert.equal(counts.greenfield, 1);
  assert.equal(counts.ember, 0);

  const inTownExcludingA = filterPlayersInMap(players, 'town', 'a');
  assert.equal(inTownExcludingA.length, 1);
  assert.equal(inTownExcludingA[0].id, 'b');
});

test('stepRemotePlayers interpolates position and decays timers', () => {
  const wire = sanitizeWirePlayer({ id: 'p2', mapId: 'town', x: 100, y: 400 }, 'p2')!;
  const remote = createRemotePlayerFromWire(wire);
  remote.chatText = 'Hi!';
  remote.chatTimer = 0.05;

  const updatedWire = sanitizeWirePlayer({ id: 'p2', mapId: 'town', x: 200, y: 400, attacking: true }, 'p2')!;
  applyWireUpdateToRemote(remote, updatedWire);

  const map = new Map([['p2', remote]]);
  stepRemotePlayers(map, 0.05);
  assert.ok(remote.x > 100 && remote.x <= 200);
  assert.ok(remote.attackTimer < 0.24);
  assert.equal(remote.chatTimer, 0);
  assert.equal(remote.chatText, '');
});

test('buildSanitizedCloudSave enforces Firebase blueprint array and numeric bounds', () => {
  const p = makeDummyPlayer();
  p.inventory = Array.from({ length: 60 }, (_, idx) => ({ itemId: `item_${idx}`, qty: 1 }));
  p.dailyClaimedDays = [1, 2, 3, 4, 5, 6, 7, 8, 9];
  p.eventClaimedIds = Array.from({ length: 20 }, (_, i) => `ev_${i}`);
  p.coin = -50;

  const save = buildSanitizedCloudSave('uid_123', 'A'.repeat(80), p);
  assert.equal(save.displayName.length, MAX_DISPLAY_NAME_LEN);
  assert.equal(save.inventory.length, MAX_INVENTORY_ENTRIES);
  assert.equal(save.dailyClaimedDays.length, MAX_DAILY_CLAIMED);
  assert.equal(save.eventClaimedIds.length, MAX_EVENT_CLAIMED);
  assert.equal(save.coin, 0);
});
