// Cuenta de Sintonía: guarda el Client ID y el acceso a Spotify para usarlos en otros dispositivos.

const KEY = 'sintonia.account';

export const cachedUser = () => localStorage.getItem(KEY);
const remember = (user) => (user ? localStorage.setItem(KEY, user) : localStorage.removeItem(KEY));

async function call(method, path, body) {
  const res = await fetch(`/api/${path}`, {
    method,
    credentials: 'same-origin',
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body && JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `El servidor respondió ${res.status}`);
  return data;
}

/** Devuelve { user, spotify } o null si no hay sesión. */
export async function me() {
  const data = await call('GET', 'me');
  remember(data.user);
  return data.user ? data : null;
}

export async function register(user, pass) {
  const data = await call('POST', 'register', { user, pass });
  remember(data.user);
  return data;
}

export async function login(user, pass) {
  const data = await call('POST', 'login', { user, pass });
  remember(data.user);
  return data;
}

export async function logout() {
  remember(null);
  await call('POST', 'logout', {}).catch(() => {});
}

export const saveSpotify = (clientId, refresh) => call('PUT', 'spotify', { clientId, refresh });
