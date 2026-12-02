import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
const blueprintPath = path.resolve(process.cwd(), 'firebase-blueprint.json');
const rulesSrc = fs.readFileSync(rulesPath, 'utf-8');
const blueprint = JSON.parse(fs.readFileSync(blueprintPath, 'utf-8'));

test('firestore.rules enforces default-deny catch-all and rules_version 2', () => {
  assert.match(rulesSrc, /rules_version\s*=\s*'2'/);
  assert.match(rulesSrc, /match \/\{document=\*\*\} \{\s*allow read, write: if false;\s*\}/);
});

test('firestore.rules secures every collection in firebase-blueprint.json with no blanket reads or non-GM list scraping', () => {
  assert.ok(blueprint.firestore['/users/{userId}']);
  assert.ok(blueprint.firestore['/saves/{userId}']);
  assert.ok(blueprint.firestore['/leaderboards/{userId}']);

  assert.match(rulesSrc, /match \/users\/\{userId\}/);
  assert.match(rulesSrc, /match \/saves\/\{userId\}/);
  assert.match(rulesSrc, /match \/leaderboards\/\{userId\}/);
  assert.equal((rulesSrc.match(/allow list: if isGmDev\(\);/g) || []).length, 2);
  assert.doesNotMatch(rulesSrc, /allow read:\s*if\s*isSignedIn\(\)/);
  assert.doesNotMatch(rulesSrc, /allow list:\s*if\s*isSignedIn\(\)/);
});

test('firestore.rules restricts isGmDev() strictly to verified ffsmilepay53@gmail.com', () => {
  assert.match(
    rulesSrc,
    /function isGmDev\(\) \{\s*return isEmailVerified\(\)\s*&& request\.auth\.token\.email == 'ffsmilepay53@gmail\.com';\s*\}/
  );
  const gmEmails = rulesSrc.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || [];
  assert.deepEqual(gmEmails, ['ffsmilepay53@gmail.com']);
});

test('firestore.rules enforces Dirty Dozen security invariants (email_verified, isValidId, request.time, hasOnly, anti-spoof)', () => {
  assert.match(rulesSrc, /request\.auth\.token\.email_verified == true/);
  assert.match(rulesSrc, /function isValidId\(id\)/);
  assert.match(rulesSrc, /incoming\(\)\.createdAt == request\.time/);
  assert.match(rulesSrc, /incoming\(\)\.updatedAt == request\.time/);
  assert.match(rulesSrc, /isValidUserProfile\(incoming\(\)\)/);
  assert.match(rulesSrc, /isValidPlayerSave\(incoming\(\)\)/);
  assert.match(rulesSrc, /isValidLeaderboard\(incoming\(\)\)/);
  assert.match(rulesSrc, /\(!incoming\(\)\.isGm \|\| isGmDev\(\)\)/);
  assert.match(rulesSrc, /affectedKeys\(\)\.hasOnly/);
  assert.match(rulesSrc, /incoming\(\)\.uid == existing\(\)\.uid/);
  assert.match(rulesSrc, /data\.inventory\.size\(\) <= 40/);
  assert.match(rulesSrc, /data\.pets\.size\(\) <= 10/);
});

