// Spotify Web API con OAuth PKCE (sin servidor ni secreto).
// Cada usuario usa su propio Client ID: en modo desarrollador Spotify exige Premium
// al dueño de la app y limita a 5 usuarios por app (cambios de feb. 2026).

import { normalize, isBlocked } from './filters.js';

const API = 'https://api.spotify.com/v1';
const SCOPES = [
  'playlist-read-private',
  'playlist-read-collaborative',
  'user-library-read',
  'playlist-modify-private',
  'playlist-modify-public',
].join(' ');

const store = {
  get: (k) => JSON.parse(localStorage.getItem(`sintonia.${k}`) || 'null'),
  set: (k, v) => localStorage.setItem(`sintonia.${k}`, JSON.stringify(v)),
  del: (k) => localStorage.removeItem(`sintonia.${k}`),
};

export const redirectUri = () => location.origin + location.pathname;
export const getClientId = () => store.get('clientId');
export const setClientId = (id) => store.set('clientId', id.trim());
export const isConnected = () => !!store.get('token');

const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export async function login() {
  const clientId = getClientId();
  if (!clientId) throw new Error('Falta el Client ID');
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(64)));
  const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  const state = b64url(crypto.getRandomValues(new Uint8Array(16)));
  sessionStorage.setItem('sintonia.pkce', JSON.stringify({ verifier, state }));
  const q = new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    redirect_uri: redirectUri(),
    code_challenge_method: 'S256',
    code_challenge: challenge,
    scope: SCOPES,
    state,
  });
  location.assign(`https://accounts.spotify.com/authorize?${q}`);
}

async function tokenRequest(body) {
  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: getClientId(), ...body }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error_description || data.error || `Spotify respondió ${res.status}`);
  const prev = store.get('token') || {};
  const refresh = data.refresh_token || prev.refresh;
  store.set('token', {
    access: data.access_token,
    refresh,
    expires: Date.now() + (data.expires_in - 60) * 1000,
  });
  if (refresh !== prev.refresh) hooks.onRefresh?.(getClientId(), refresh);
}

/**
 * onRefresh(clientId, refresh): Spotify dio un acceso nuevo (para guardarlo en la cuenta).
 * recover(): si renovar falla, pide a la cuenta el último acceso guardado; true si lo restauró.
 */
export const hooks = { onRefresh: null, recover: null };

/** Usa el Client ID y el acceso guardados en la cuenta. */
export function restore({ clientId, refresh }) {
  const tok = store.get('token');
  if (getClientId() === clientId && tok?.refresh === refresh) return false;
  if (getClientId() !== clientId) { store.del('me'); store.del('playlists'); }
  setClientId(clientId);
  store.set('token', { access: null, refresh, expires: 0 });
  return true;
}

export const currentRefresh = () => store.get('token')?.refresh || null;

/** Si volvemos de Spotify con ?code=, canjea el código. Devuelve un mensaje de error o null. */
export async function handleRedirect() {
  const p = new URLSearchParams(location.search);
  if (!p.has('code') && !p.has('error')) return null;
  history.replaceState(null, '', redirectUri());
  if (p.get('error')) return p.get('error') === 'access_denied' ? 'Cancelaste el permiso en Spotify.' : `Spotify devolvió: ${p.get('error')}`;
  const saved = JSON.parse(sessionStorage.getItem('sintonia.pkce') || 'null');
  sessionStorage.removeItem('sintonia.pkce');
  if (!saved || saved.state !== p.get('state')) return 'La respuesta de Spotify no coincide con esta sesión. Vuelve a conectar.';
  try {
    await tokenRequest({ grant_type: 'authorization_code', code: p.get('code'), redirect_uri: redirectUri(), code_verifier: saved.verifier });
    return null;
  } catch (e) {
    return `No se pudo completar la conexión: ${e.message}`;
  }
}

export function logout() {
  store.del('token');
  store.del('me');
  store.del('playlists');
}

async function api(path, { method = 'GET', body, retried = false } = {}) {
  let tok = store.get('token');
  if (!tok) throw new Error('No estás conectado a Spotify');
  if (Date.now() > tok.expires) {
    try {
      await tokenRequest({ grant_type: 'refresh_token', refresh_token: tok.refresh });
    } catch (e) {
      // Otro dispositivo pudo renovar antes: probamos con el acceso que guardó en la cuenta.
      if (!retried && (await hooks.recover?.().catch(() => false))) return api(path, { method, body, retried: true });
      logout();
      throw new Error(`Tu sesión de Spotify caducó. Vuelve a conectar. (${e.message})`);
    }
    tok = store.get('token');
  }
  const res = await fetch(path.startsWith('http') ? path : API + path, {
    method,
    headers: { Authorization: `Bearer ${tok.access}`, ...(body && { 'Content-Type': 'application/json' }) },
    body: body && JSON.stringify(body),
  });
  if (res.status === 429 && !retried) {
    await new Promise((r) => setTimeout(r, (Number(res.headers.get('Retry-After')) || 2) * 1000));
    return api(path, { method, body, retried: true });
  }
  if (res.status === 401 && !retried) {
    store.set('token', { ...tok, expires: 0 });
    return api(path, { method, body, retried: true });
  }
  if (res.status === 403) {
    throw new Error('Spotify denegó el acceso (403). Revisa que tu cuenta esté añadida en "User Management" de tu app y que el dueño tenga Premium.');
  }
  if (res.status === 204) return null;
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error?.message || `Spotify respondió ${res.status}`);
  return data;
}

async function paged(firstUrl, pick, onPage) {
  const out = [];
  let url = firstUrl;
  while (url) {
    const page = await api(url);
    out.push(...page.items.map(pick).filter(Boolean));
    onPage?.(out.length, page.total);
    url = page.next;
  }
  return out;
}

export async function getMe() {
  const cached = store.get('me');
  if (cached) return cached;
  const me = await api('/me');
  const slim = { id: me.id, name: me.display_name || me.id, image: me.images?.[0]?.url || null };
  store.set('me', slim);
  return slim;
}

/** Solo las listas que puedes leer en modo desarrollador: tuyas o colaborativas. */
export async function getPlaylists() {
  const me = await getMe();
  const all = await paged('/me/playlists?limit=50', (p) => p);
  const list = all
    .filter((p) => p && (p.owner?.id === me.id || p.collaborative))
    .map((p) => ({
      id: p.id,
      name: p.name,
      image: p.images?.at(-1)?.url || p.images?.[0]?.url || null,
      count: p.items?.total ?? p.tracks?.total ?? null,
    }));
  store.set('playlists', list);
  return list;
}

/** Última lista de playlists vista, para mostrarla sin conexión. */
export const getCachedPlaylists = () => store.get('playlists');
export const getCachedMe = () => store.get('me');

const slimTrack = (t) =>
  t && t.type === 'track' && !t.is_local && t.name
    ? { title: t.name, artist: t.artists?.[0]?.name || '', artists: (t.artists || []).map((a) => a.name), uri: t.uri }
    : null;

export const getPlaylistTracks = (id, onPage) =>
  paged(`/playlists/${id}/items?limit=50`, (e) => slimTrack(e.item ?? e.track), onPage);

export const getLikedTracks = (onPage) => paged('/me/tracks?limit=50', (e) => slimTrack(e.track), onPage);

const q = (s) => String(s).replace(/["']/g, ' ').replace(/\s+/g, ' ').trim();

/** Busca la versión original en Spotify. Devuelve la URI o null. */
export async function findTrack(title, artist, blocked) {
  const wantT = normalize(title);
  const wantA = normalize(artist);
  const good = (t) =>
    normalize(t.name) === wantT &&
    t.artists.some((a) => normalize(a.name) === wantA) &&
    !isBlocked({ title: t.name, artist: t.artists[0].name, album: t.album?.name }, blocked);
  for (const query of [`track:${q(title)} artist:${q(artist)}`, `${q(artist)} ${q(normalize(title))}`]) {
    const res = await api(`/search?${new URLSearchParams({ q: query, type: 'track', limit: '10' })}`);
    const hit = res?.tracks?.items?.find(good);
    if (hit) return hit.uri;
  }
  return null;
}

export async function createPlaylist(name, description) {
  return api('/me/playlists', { method: 'POST', body: { name, description, public: false } });
}

export async function addToPlaylist(id, uris) {
  for (let i = 0; i < uris.length; i += 100) {
    await api(`/playlists/${id}/items`, { method: 'POST', body: { uris: uris.slice(i, i + 100) } });
  }
}
