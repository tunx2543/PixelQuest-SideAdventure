import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { verifyFirebaseIdTokenWithCerts } from './gmAuth';

const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
});
const pubPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
const KID = 'test-kid-1';
const PROJECT_ID = 'gen-lang-client-0434426816';

function signJwt(payload: Record<string, unknown>, kid = KID): string {
  const headerB64 = Buffer.from(JSON.stringify({ alg: 'RS256', kid })).toString('base64url');
  const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(`${headerB64}.${payloadB64}`);
  signer.end();
  const sigB64 = signer.sign(privateKey).toString('base64url');
  return `${headerB64}.${payloadB64}.${sigB64}`;
}

test('verifyFirebaseIdTokenWithCerts grants isGm ONLY to verified ffsmilepay53@gmail.com', () => {
  const now = 1_800_000_000;
  const gmToken = signJwt({
    iss: `https://securetoken.google.com/${PROJECT_ID}`,
    aud: PROJECT_ID,
    sub: 'uid_gm_1',
    iat: now - 10,
    exp: now + 3600,
    email: 'ffsmilepay53@gmail.com',
    email_verified: true,
  });

  const gmRes = verifyFirebaseIdTokenWithCerts(gmToken, PROJECT_ID, { [KID]: pubPem }, now);
  assert.ok(gmRes);
  assert.equal(gmRes.uid, 'uid_gm_1');
  assert.equal(gmRes.email, 'ffsmilepay53@gmail.com');
  assert.equal(gmRes.isGm, true);

  const otherToken = signJwt({
    iss: `https://securetoken.google.com/${PROJECT_ID}`,
    aud: PROJECT_ID,
    sub: 'uid_user_2',
    iat: now - 10,
    exp: now + 3600,
    email: 'player@gmail.com',
    email_verified: true,
  });
  const otherRes = verifyFirebaseIdTokenWithCerts(otherToken, PROJECT_ID, { [KID]: pubPem }, now);
  assert.ok(otherRes);
  assert.equal(otherRes.isGm, false);

  const unverifiedGmToken = signJwt({
    iss: `https://securetoken.google.com/${PROJECT_ID}`,
    aud: PROJECT_ID,
    sub: 'uid_gm_unverified',
    iat: now - 10,
    exp: now + 3600,
    email: 'ffsmilepay53@gmail.com',
    email_verified: false,
  });
  const unverifiedRes = verifyFirebaseIdTokenWithCerts(
    unverifiedGmToken,
    PROJECT_ID,
    { [KID]: pubPem },
    now
  );
  assert.ok(unverifiedRes);
  assert.equal(unverifiedRes.isGm, false);
});

test('verifyFirebaseIdTokenWithCerts rejects tampered, expired, or wrong-audience tokens', () => {
  const now = 1_800_000_000;
  const valid = signJwt({
    iss: `https://securetoken.google.com/${PROJECT_ID}`,
    aud: PROJECT_ID,
    sub: 'uid_gm_1',
    iat: now - 10,
    exp: now + 3600,
    email: 'ffsmilepay53@gmail.com',
    email_verified: true,
  });
  const parts = valid.split('.');
  const tampered = `${parts[0]}.${parts[1]}.${parts[2].slice(0, -2)}AA`;
  assert.equal(verifyFirebaseIdTokenWithCerts(tampered, PROJECT_ID, { [KID]: pubPem }, now), null);

  const expired = signJwt({
    iss: `https://securetoken.google.com/${PROJECT_ID}`,
    aud: PROJECT_ID,
    sub: 'uid_gm_1',
    iat: now - 5000,
    exp: now - 5,
    email: 'ffsmilepay53@gmail.com',
    email_verified: true,
  });
  assert.equal(verifyFirebaseIdTokenWithCerts(expired, PROJECT_ID, { [KID]: pubPem }, now), null);

  const wrongAud = signJwt({
    iss: `https://securetoken.google.com/${PROJECT_ID}`,
    aud: 'other-project',
    sub: 'uid_gm_1',
    iat: now - 10,
    exp: now + 3600,
    email: 'ffsmilepay53@gmail.com',
    email_verified: true,
  });
  assert.equal(verifyFirebaseIdTokenWithCerts(wrongAud, PROJECT_ID, { [KID]: pubPem }, now), null);
});
