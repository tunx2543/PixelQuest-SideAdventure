import crypto from 'node:crypto';
import { isGmDevEmail } from './multiplayer';

const FIREBASE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

export interface VerifiedFirebaseToken {
  uid: string;
  email: string;
  emailVerified: boolean;
  isGm: boolean;
}

interface JwtHeader {
  alg?: string;
  kid?: string;
}

interface JwtPayload {
  iss?: string;
  aud?: string;
  sub?: string;
  exp?: number;
  iat?: number;
  email?: string;
  email_verified?: boolean;
}

let cachedCerts: Record<string, string> = {};
let cacheExpiresAt = 0;

function decodeBase64UrlJson<T>(segment: string): T | null {
  try {
    const json = Buffer.from(segment, 'base64url').toString('utf8');
    return JSON.parse(json) as T;
  } catch {
    return null;
  }
}

export function verifyFirebaseIdTokenWithCerts(
  token: string,
  projectId: string,
  certsByKid: Record<string, string>,
  nowSec = Math.floor(Date.now() / 1000)
): VerifiedFirebaseToken | null {
  if (typeof token !== 'string' || !projectId) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const [headerB64, payloadB64, sigB64] = parts;
  const header = decodeBase64UrlJson<JwtHeader>(headerB64);
  const payload = decodeBase64UrlJson<JwtPayload>(payloadB64);
  if (!header || !payload) return null;
  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) return null;

  const certPem = certsByKid[header.kid];
  if (!certPem) return null;

  const expectedIss = `https://securetoken.google.com/${projectId}`;
  if (payload.iss !== expectedIss) return null;
  if (payload.aud !== projectId) return null;
  if (typeof payload.sub !== 'string' || !/^[a-zA-Z0-9_\-]{1,128}$/.test(payload.sub)) return null;
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) return null;
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) return null;

  try {
    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${headerB64}.${payloadB64}`);
    verifier.end();
    const ok = verifier.verify(certPem, Buffer.from(sigB64, 'base64url'));
    if (!ok) return null;
  } catch {
    return null;
  }

  const email = typeof payload.email === 'string' ? payload.email.trim() : '';
  const emailVerified = payload.email_verified === true;
  return {
    uid: payload.sub,
    email,
    emailVerified,
    isGm: isGmDevEmail(email, emailVerified),
  };
}

export async function fetchGoogleFirebaseCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && cacheExpiresAt > now && Object.keys(cachedCerts).length > 0) {
    return cachedCerts;
  }

  const res = await fetch(FIREBASE_CERTS_URL);
  if (!res.ok) {
    throw new Error(`Failed to fetch Firebase public certs: HTTP ${res.status}`);
  }
  const certs = (await res.json()) as Record<string, string>;
  const cc = res.headers.get('cache-control') || '';
  const maxAgeMatch = cc.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Math.max(60, Number(maxAgeMatch[1])) : 3600;
  cachedCerts = certs;
  cacheExpiresAt = now + maxAgeSec * 1000;
  return cachedCerts;
}

export async function verifyFirebaseIdToken(
  token: string,
  projectId: string
): Promise<VerifiedFirebaseToken | null> {
  if (typeof token !== 'string' || token.length < 32 || token.length > 8192) return null;
  try {
    let certs = await fetchGoogleFirebaseCerts(false);
    let verified = verifyFirebaseIdTokenWithCerts(token, projectId, certs);
    if (!verified) {
      certs = await fetchGoogleFirebaseCerts(true);
      verified = verifyFirebaseIdTokenWithCerts(token, projectId, certs);
    }
    return verified;
  } catch {
    return null;
  }
}
