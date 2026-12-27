const crypto = require('node:crypto');

let cachedServiceAccount = undefined;
let cachedAccessToken = null;
let cachedCerts = null;

function parseServiceAccount() {
  if (cachedServiceAccount !== undefined) return cachedServiceAccount;
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT || process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '';
  if (!raw.trim()) {
    cachedServiceAccount = null;
    return null;
  }
  try {
    const trimmed = raw.trim();
    const jsonStr = trimmed.startsWith('{') ? trimmed : Buffer.from(trimmed, 'base64').toString('utf8');
    const parsed = JSON.parse(jsonStr);
    if (!parsed.project_id || !parsed.client_email || !parsed.private_key) {
      cachedServiceAccount = null;
      return null;
    }
    parsed.private_key = String(parsed.private_key).replace(/\\n/g, '\n');
    cachedServiceAccount = parsed;
    return cachedServiceAccount;
  } catch (err) {
    console.error('Failed to parse FIREBASE_SERVICE_ACCOUNT:', err.message);
    cachedServiceAccount = null;
    return null;
  }
}

function getWebConfig() {
  const raw = process.env.FIREBASE_WEB_CONFIG || '';
  if (raw.trim()) {
    try {
      const parsed = JSON.parse(raw.trim());
      if (parsed.apiKey && parsed.projectId && parsed.authDomain) {
        return parsed;
      }
    } catch (err) {
      console.error('Failed to parse FIREBASE_WEB_CONFIG:', err.message);
    }
  }
  return null;
}

function isConfigured() {
  return Boolean(parseServiceAccount());
}

function getProjectId() {
  const sa = parseServiceAccount();
  if (sa) return sa.project_id;
  const web = getWebConfig();
  return web ? web.projectId : null;
}

async function getAccessToken() {
  const sa = parseServiceAccount();
  if (!sa) throw new Error('Firebase service account is not configured');

  if (cachedAccessToken && cachedAccessToken.expiresAt > Date.now() + 60_000) {
    return cachedAccessToken.token;
  }

  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/cloud-platform',
    aud: sa.token_uri || 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600
  })).toString('base64url');

  const signer = crypto.createSign('RSA-SHA256');
  signer.update(`${header}.${payload}`);
  const signature = signer.sign(sa.private_key, 'base64url');
  const assertion = `${header}.${payload}.${signature}`;

  const res = await fetch(sa.token_uri || 'https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion
    })
  });
  const data = await res.json();
  if (!res.ok || !data.access_token) {
    throw new Error(`Firebase OAuth error (${res.status}): ${JSON.stringify(data)}`);
  }
  cachedAccessToken = {
    token: data.access_token,
    expiresAt: Date.now() + (Number(data.expires_in || 3600) * 1000)
  };
  return cachedAccessToken.token;
}

async function fetchGoogleCerts() {
  if (cachedCerts && cachedCerts.expiresAt > Date.now()) {
    return cachedCerts.certs;
  }
  const res = await fetch('https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com');
  if (!res.ok) throw new Error(`Failed to fetch Google public certs (${res.status})`);
  const certs = await res.json();
  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/);
  const ttlSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;
  cachedCerts = {
    certs,
    expiresAt: Date.now() + Math.max(300, ttlSec - 60) * 1000
  };
  return certs;
}

async function verifyIdToken(idToken) {
  const projectId = getProjectId();
  if (!projectId) throw new Error('Firebase project ID is not configured');

  const parts = String(idToken || '').split('.');
  if (parts.length !== 3) throw new Error('Invalid Firebase ID token format');

  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8'));
  const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Invalid ID token algorithm or key ID');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (!payload.exp || payload.exp < nowSec) throw new Error('ID token has expired');
  if (payload.iat && payload.iat > nowSec + 300) throw new Error('ID token issued in the future');
  if (payload.aud !== projectId) throw new Error('ID token audience mismatch');
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) throw new Error('ID token issuer mismatch');
  if (!payload.sub || typeof payload.sub !== 'string') throw new Error('ID token missing subject');

  const certs = await fetchGoogleCerts();
  const cert = certs[header.kid];
  if (!cert) throw new Error('Unknown ID token signing key');

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  const sigBuf = Buffer.from(sigB64, 'base64url');
  const valid = verifier.verify(cert, sigBuf);
  if (!valid) throw new Error('Invalid ID token signature');

  return {
    uid: payload.sub,
    email: String(payload.email || '').toLowerCase(),
    emailVerified: Boolean(payload.email_verified),
    name: String(payload.name || payload.email || 'Student'),
    picture: payload.picture ? String(payload.picture) : null,
    provider: payload.firebase && payload.firebase.sign_in_provider ? String(payload.firebase.sign_in_provider) : 'google.com'
  };
}

function toFirestoreValue(val) {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    if (Number.isInteger(val)) return { integerValue: String(val) };
    return { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (Array.isArray(val)) return { arrayValue: { values: val.map(toFirestoreValue) } };
  if (typeof val === 'object') {
    const fields = {};
    for (const [k, v] of Object.entries(val)) {
      if (v !== undefined) fields[k] = toFirestoreValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function fromFirestoreValue(v) {
  if (!v || typeof v !== 'object') return null;
  if ('nullValue' in v) return null;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('stringValue' in v) return v.stringValue;
  if ('timestampValue' in v) return v.timestampValue;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(fromFirestoreValue);
  if ('mapValue' in v) {
    const obj = {};
    for (const [k, inner] of Object.entries(v.mapValue.fields || {})) {
      obj[k] = fromFirestoreValue(inner);
    }
    return obj;
  }
  return null;
}

function fromFirestoreDoc(doc) {
  const data = {};
  for (const [k, v] of Object.entries(doc.fields || {})) {
    data[k] = fromFirestoreValue(v);
  }
  const id = doc.name ? doc.name.split('/').pop() : null;
  return { _docId: id, ...data };
}

function toFirestoreFields(obj) {
  const fields = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) fields[k] = toFirestoreValue(v);
  }
  return fields;
}

function firestoreBaseUrl() {
  const sa = parseServiceAccount();
  return `https://firestore.googleapis.com/v1/projects/${sa.project_id}/databases/(default)/documents`;
}

async function firestoreList(collection, pageSize = 200) {
  const token = await getAccessToken();
  const url = `${firestoreBaseUrl()}/${encodeURIComponent(collection)}?pageSize=${pageSize}`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (res.status === 404) return [];
  const data = await res.json();
  if (!res.ok) throw new Error(`Firestore list ${collection} failed (${res.status}): ${JSON.stringify(data)}`);
  return (data.documents || []).map(fromFirestoreDoc);
}

async function firestoreGet(collection, docId) {
  const token = await getAccessToken();
  const url = `${firestoreBaseUrl()}/${encodeURIComponent(collection)}/${encodeURIComponent(docId)}`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (res.status === 404) return null;
  const data = await res.json();
  if (!res.ok) throw new Error(`Firestore get ${collection}/${docId} failed (${res.status}): ${JSON.stringify(data)}`);
  return fromFirestoreDoc(data);
}

async function firestoreSet(collection, docId, obj) {
  const token = await getAccessToken();
  const safeId = encodeURIComponent(String(docId));
  const url = `${firestoreBaseUrl()}/${encodeURIComponent(collection)}/${safeId}`;
  const res = await fetch(url, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ fields: toFirestoreFields(obj) })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`Firestore set ${collection}/${docId} failed (${res.status}): ${JSON.stringify(data)}`);
  return fromFirestoreDoc(data);
}

async function firestoreDelete(collection, docId) {
  const token = await getAccessToken();
  const url = `${firestoreBaseUrl()}/${encodeURIComponent(collection)}/${encodeURIComponent(String(docId))}`;
  const res = await fetch(url, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` }
  });
  if (res.status === 404) return false;
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Firestore delete ${collection}/${docId} failed (${res.status}): ${text}`);
  }
  return true;
}

module.exports = {
  isConfigured,
  getProjectId,
  getWebConfig,
  verifyIdToken,
  firestoreList,
  firestoreGet,
  firestoreSet,
  firestoreDelete
};
