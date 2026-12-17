// Sincronización opcional con Google Drive (carpeta privada appDataFolder) usando OAuth 2.0 + PKCE
const { app, shell, safeStorage } = require('electron');
const http = require('http');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs/promises');

const TOKEN_FILE = path.join(app.getPath('userData'), 'gdrive-token.bin');
const SYNC_NAME = 'fontvault-sync.json';
const SCOPE = 'https://www.googleapis.com/auth/drive.appdata email';

function loadCreds() {
  try {
    const raw = require('fs').readFileSync(path.join(__dirname, 'gdrive-credentials.json'), 'utf8');
    const c = JSON.parse(raw);
    if (c.client_id && c.client_secret) return c;
  } catch {}
  return null;
}

let auth = null; // { refresh_token, access_token, expires_at, email, lastSync }

async function loadAuth() {
  if (auth) return auth;
  try {
    const buf = await fs.readFile(TOKEN_FILE);
    const json = safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(buf) : buf.toString('utf8');
    auth = JSON.parse(json);
  } catch { auth = null; }
  return auth;
}

async function saveAuth(data) {
  auth = data;
  if (!data) { await fs.rm(TOKEN_FILE, { force: true }); return; }
  const text = JSON.stringify(data);
  const out = safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(text) : Buffer.from(text, 'utf8');
  await fs.writeFile(TOKEN_FILE, out);
}

function base64url(buf) {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function tokenRequest(params) {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error_description || data.error || `OAuth ${res.status}`);
  return data;
}

async function fetchEmail(accessToken) {
  try {
    const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) return '';
    return (await res.json()).email || '';
  } catch { return ''; }
}

// Abre el navegador del sistema con PKCE y espera el callback en un puerto libre de 127.0.0.1
async function connect() {
  const creds = loadCreds();
  if (!creds) throw new Error('Faltan las credenciales de Google Drive (gdrive-credentials.json)');

  const verifier = base64url(crypto.randomBytes(32));
  const challenge = base64url(crypto.createHash('sha256').update(verifier).digest());
  const state = base64url(crypto.randomBytes(16));

  return new Promise((resolve, reject) => {
    const server = http.createServer(async (req, res) => {
      const url = new URL(req.url, 'http://127.0.0.1');
      if (url.pathname !== '/callback') { res.writeHead(404); res.end(); return; }
      const err = url.searchParams.get('error');
      const code = url.searchParams.get('code');
      const gotState = url.searchParams.get('state');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<html><body style="font-family:system-ui;text-align:center;padding:60px;background:#1c1c1e;color:#f5f5f7"><h2>FontVault conectado</h2><p>Ya puedes cerrar esta pestaña y volver a FontVault.</p></body></html>');
      clearTimeout(timeout);
      server.close();
      if (err || !code || gotState !== state) return reject(new Error(err || 'Inicio de sesión cancelado'));
      try {
        const redirect_uri = `http://127.0.0.1:${server.address().port}/callback`;
        const tok = await tokenRequest({
          client_id: creds.client_id,
          client_secret: creds.client_secret,
          code,
          code_verifier: verifier,
          grant_type: 'authorization_code',
          redirect_uri,
        });
        const email = await fetchEmail(tok.access_token);
        await saveAuth({
          refresh_token: tok.refresh_token,
          access_token: tok.access_token,
          expires_at: Date.now() + (tok.expires_in - 60) * 1000,
          email,
          lastSync: null,
        });
        resolve(await status());
      } catch (e) { reject(e); }
    });

    const timeout = setTimeout(() => { server.close(); reject(new Error('Tiempo de espera agotado al iniciar sesión')); }, 180000);
    server.listen(0, '127.0.0.1', () => {
      const redirect_uri = `http://127.0.0.1:${server.address().port}/callback`;
      const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
      authUrl.searchParams.set('client_id', creds.client_id);
      authUrl.searchParams.set('redirect_uri', redirect_uri);
      authUrl.searchParams.set('response_type', 'code');
      authUrl.searchParams.set('scope', SCOPE);
      authUrl.searchParams.set('code_challenge', challenge);
      authUrl.searchParams.set('code_challenge_method', 'S256');
      authUrl.searchParams.set('state', state);
      authUrl.searchParams.set('access_type', 'offline');
      authUrl.searchParams.set('prompt', 'consent');
      shell.openExternal(authUrl.toString());
    });
  });
}

async function getAccessToken() {
  const a = await loadAuth();
  if (!a?.refresh_token) throw new Error('No hay cuenta conectada');
  if (a.access_token && a.expires_at > Date.now()) return a.access_token;
  const creds = loadCreds();
  if (!creds) throw new Error('Faltan credenciales de Google Drive');
  const tok = await tokenRequest({
    client_id: creds.client_id,
    client_secret: creds.client_secret,
    refresh_token: a.refresh_token,
    grant_type: 'refresh_token',
  });
  await saveAuth({ ...a, access_token: tok.access_token, expires_at: Date.now() + (tok.expires_in - 60) * 1000 });
  return tok.access_token;
}

async function findSyncFile(token) {
  const q = encodeURIComponent(`name='${SYNC_NAME}' and trashed=false`);
  const res = await fetch(`https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${q}&fields=files(id,modifiedTime)`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(`Drive respondió ${res.status}`);
  return (await res.json()).files?.[0] ?? null;
}

async function pull() {
  const token = await getAccessToken();
  const file = await findSyncFile(token);
  if (!file) return null;
  const res = await fetch(`https://www.googleapis.com/drive/v3/files/${file.id}?alt=media`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(`Error al leer Drive (${res.status})`);
  return res.json();
}

async function push(payload) {
  const token = await getAccessToken();
  const existing = await findSyncFile(token);
  const body = JSON.stringify(payload);
  let res;
  if (existing) {
    res = await fetch(`https://www.googleapis.com/upload/drive/v3/files/${existing.id}?uploadType=media`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body,
    });
  } else {
    const boundary = 'fv_sync_' + Date.now();
    const multipart = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name: SYNC_NAME, parents: ['appDataFolder'] })}\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n${body}\r\n--${boundary}--`;
    res = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': `multipart/related; boundary=${boundary}` },
      body: multipart,
    });
  }
  if (!res.ok) throw new Error(`Error al subir a Drive (${res.status})`);
  const a = await loadAuth();
  if (a) await saveAuth({ ...a, lastSync: new Date().toISOString() });
  return true;
}

async function status() {
  const a = await loadAuth();
  return {
    available: !!loadCreds(),
    connected: !!a?.refresh_token,
    email: a?.email || '',
    lastSync: a?.lastSync || null,
  };
}

async function disconnect() {
  await saveAuth(null);
  return status();
}

module.exports = { connect, disconnect, status, pull, push };
