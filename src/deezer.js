// API pública de Deezer. No manda cabeceras CORS, así que se usa JSONP.
// Límite publicado: 50 peticiones cada 5 s; nos quedamos en 40 por margen.

const WINDOW_MS = 5000;
const MAX_IN_WINDOW = 40;
const stamps = [];
let seq = 0;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function slot() {
  for (;;) {
    const now = Date.now();
    while (stamps.length && now - stamps[0] > WINDOW_MS) stamps.shift();
    if (stamps.length < MAX_IN_WINDOW) return void stamps.push(now);
    await sleep(WINDOW_MS - (now - stamps[0]) + 25);
  }
}

function jsonp(path, params) {
  return new Promise((resolve, reject) => {
    const cb = `__dz${++seq}`;
    const s = document.createElement('script');
    const timer = setTimeout(() => finish(new Error('Deezer tardó demasiado en responder')), 12000);
    function finish(err, data) {
      clearTimeout(timer);
      window[cb] = () => {}; // por si la respuesta llega tarde
      s.remove();
      err ? reject(err) : resolve(data);
    }
    window[cb] = (data) => finish(null, data);
    s.onerror = () => finish(new Error('No se pudo conectar con Deezer'));
    const q = new URLSearchParams({ ...params, output: 'jsonp', callback: cb });
    s.src = `https://api.deezer.com${path}?${q}`;
    document.head.appendChild(s);
  });
}

export async function dz(path, params = {}, tries = 3) {
  await slot();
  try {
    const data = await jsonp(path, params);
    if (data?.error) {
      const quota = data.error.code === 4;
      if (quota && tries > 1) {
        await sleep(WINDOW_MS);
        return dz(path, params, tries - 1);
      }
      const e = new Error(data.error.message || 'Error de Deezer');
      e.fatal = !quota;
      throw e;
    }
    return data;
  } catch (e) {
    if (!e.fatal && tries > 1) {
      await sleep(900);
      return dz(path, params, tries - 1);
    }
    throw e;
  }
}

/** Ejecuta fn sobre items con como mucho `limit` a la vez. Errores individuales -> null. */
export async function mapLimit(items, limit, fn, signal) {
  const out = new Array(items.length);
  let i = 0;
  async function worker() {
    while (i < items.length) {
      if (signal?.aborted) throw new DOMException('Cancelado', 'AbortError');
      const idx = i++;
      try {
        out[idx] = await fn(items[idx], idx);
      } catch {
        out[idx] = null;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  if (signal?.aborted) throw new DOMException('Cancelado', 'AbortError');
  return out;
}
