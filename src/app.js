import { ALL_CATEGORIES, DEFAULT_BLOCKED } from './filters.js';
import { summarizeSeeds } from './rank.js';
import { discover, reroll } from './engine.js';
import * as sp from './spotify.js';
import * as session from './session.js';
import * as acct from './account.js';

const $ = (s, el = document) => el.querySelector(s);
const main = $('#main');
const player = $('#player');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const icon = (id, cls = 'ic') => `<svg class="${cls}" aria-hidden="true"><use href="#i-${id}"/></svg>`;
const copyLine = (text, id = '') => `<div class="copyline"><code ${id ? `id="${id}" ` : ''}translate="no">${esc(text)}</code><button class="btn ghost sm" data-act="copy" data-text="${esc(text)}">${icon('copy', 'ic xs')} Copiar</button></div>`;
const plural = (n, one, many) => `${n.toLocaleString('es')} ${n === 1 ? one : many}`;
const listJoin = (arr) => new Intl.ListFormat('es', { type: 'conjunction' }).format(arr);
const mmss = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const online = () => navigator.onLine;
// Botones que necesitan internet: desactivados sin conexión.
const net = () => (online() ? '' : 'disabled aria-describedby="offline-note"');

const LS_OPTS = 'sintonia.opts';
const defaults = { total: 40, perArtist: 2, popularity: 45, newArtistsOnly: true, blocked: DEFAULT_BLOCKED };

const S = {
  view: 'connect',
  error: null,
  me: null,
  playlists: null,
  selected: new Set(),
  sourceNames: [],
  seedTracks: [],
  opts: { ...defaults, ...JSON.parse(localStorage.getItem(LS_OPTS) || '{}') },
  progress: null,
  result: null,
  tracks: [],
  removed: new Set(),
  shown: new Set(),
  abort: null,
  exportState: null,
  playing: null,
  freshList: false,
  account: acct.cachedUser(),
  accountError: null,
};

// Cada acceso nuevo de Spotify se guarda en la cuenta; si renovar falla, se recupera de ella.
sp.hooks.onRefresh = (clientId, refresh) => { if (S.account) acct.saveSpotify(clientId, refresh).catch(() => {}); };
sp.hooks.recover = async () => {
  const data = await acct.me();
  return data?.spotify ? sp.restore(data.spotify) : false;
};

const engineOpts = () => ({ ...S.opts, popularity: S.opts.popularity / 100 });
const saveOpts = () => localStorage.setItem(LS_OPTS, JSON.stringify(S.opts));
const keptTracks = () => S.tracks.filter((t) => !S.removed.has(t.key));

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove('on'), 2800);
}

/* ---------- Cabecera ---------- */

const STEPS = [
  { id: 'source', label: 'Listas' },
  { id: 'tune', label: 'Ajustes' },
  { id: 'results', label: 'Canciones' },
  { id: 'export', label: 'Spotify' },
];
const stepOf = (v) => ({ source: 0, tune: 1, search: 2, results: 2, export: 3 })[v] ?? -1;

function renderChrome() {
  const cur = stepOf(S.view);
  $('#steps').innerHTML =
    cur < 0
      ? ''
      : `<ol>${STEPS.map((s, i) => `<li class="${i < cur ? 'done' : ''}" ${i === cur ? 'aria-current="step"' : ''}><span class="n">${i < cur ? icon('check', 'ic xs') : i + 1}</span><span class="lbl">${s.label}</span></li>`).join('')}</ol>`;
  const off = online() ? '' : `<span class="offline" id="offline-note" role="status">${icon('cloud-off', 'ic xs')} Sin conexión</span>`;
  $('#account').innerHTML = `${off}${
    S.me ? `<span class="who">${S.me.image ? `<img src="${esc(S.me.image)}" alt="" width="28" height="28">` : ''}${esc(S.me.name)}</span>` : ''
  }${S.me || S.account ? `<button class="btn ghost sm" data-act="logout">Salir</button>` : ''}`;
}

/* ---------- Vistas ---------- */

const alertBox = (msg) => (msg ? `<p class="alert" role="alert">${esc(msg)}</p>` : '');

function accountForm() {
  return `<form class="acctform" data-form="account">${alertBox(S.accountError)}
    <div class="acctfields">
      <label>Usuario<input name="user" required minlength="3" maxlength="30" pattern="[A-Za-z0-9._\\-]+" autocomplete="username" autocapitalize="none" spellcheck="false"></label>
      <label>Contraseña<input name="pass" type="password" required minlength="8" autocomplete="current-password"></label>
    </div>
    <div class="row"><button class="btn primary" name="mode" value="login" ${net()}>Entrar</button>
      <button class="btn ghost" name="mode" value="register" ${net()}>Crear cuenta</button></div>
  </form>`;
}

// Arriba de la configuración: entrar recupera el Spotify guardado.
function accountBox() {
  if (S.account) return `<p class="acctline">${icon('check', 'ic xs')}<span>Cuenta <b>${esc(S.account)}</b>: tu Spotify se guarda en ella.</span></p>`;
  return `<div class="acct"><h2>¿Ya tienes cuenta?</h2>
    <p class="muted">Entra y recupera tu Spotify sin repetir los pasos.</p>${accountForm()}</div>`;
}

function viewConnect() {
  const id = sp.getClientId();
  const title = `<h1 class="display">Canciones nuevas que suenan a&nbsp;las&nbsp;tuyas.</h1>`;
  if (id && !S.editClientId) {
    return `<section class="wrap hero">${title}${alertBox(S.error)}${accountBox()}
      <div class="actions"><button class="btn primary lg" data-act="login" ${net()}>Conectar con Spotify ${icon('arrow')}</button>
      <button class="btn ghost" data-act="edit-client">Cambiar Client ID</button></div></section>`;
  }
  return `<section class="wrap hero">${title}${alertBox(S.error)}${accountBox()}
    <div class="setup">
      <h2>Conecta tu Spotify</h2>
      <ol class="howto">
        <li>Abre el <a href="https://developer.spotify.com/dashboard" target="_blank" rel="noopener">panel de desarrolladores ${icon('out', 'ic xs')}</a>. Necesitas Premium.</li>
        <li>Pulsa <b>Create app</b> y rellena así:
          <dl class="fields">
            <dt>App name</dt><dd>${copyLine('Sintonía')}</dd>
            <dt>App description</dt><dd>${copyLine('Canciones parecidas')}</dd>
            <dt>Website</dt><dd>Déjalo vacío.</dd>
            <dt>Redirect URIs</dt><dd>${copyLine(sp.redirectUri(), 'ruri')}Pégala y pulsa <b>Add</b>.</dd>
            <dt>Which API/SDKs…?</dt><dd>Marca solo <b>Web API</b>.</dd>
            <dt>Términos</dt><dd>Marca la casilla de los términos y pulsa <b>Save</b>.</dd>
          </dl></li>
        <li><form class="clientform" data-form="client">
            <label for="cid">Pega el <b>Client ID</b> que sale en Settings</label>
            <div class="row"><input id="cid" name="cid" required pattern="[A-Za-z0-9]{20,64}" autocomplete="off" spellcheck="false" translate="no" placeholder="p. ej. 8f2c…" value="${esc(id || '')}">
            <button class="btn primary" type="submit" ${net()}>Conectar</button></div>
          </form></li>
      </ol>
      <details class="note"><summary>¿Por qué cada uno usa su propia llave?</summary>
        <p>Desde febrero de 2026 Spotify solo deja usar cada app de desarrollador a 5 personas y exige Premium a quien la crea. La llave se queda en este navegador.</p></details>
    </div></section>`;
}

function viewSource() {
  if (S.progress?.phase === 'reading') {
    const p = S.progress;
    return `<section class="wrap narrow center">${progressBlock(`Leyendo «${esc(p.name)}»`, p.done, p.total, `${p.done.toLocaleString('es')}${p.total ? ` / ${p.total.toLocaleString('es')}` : ''}`)}</section>`;
  }
  if (!S.playlists) return `<section class="wrap narrow center"><p class="muted pulse">Cargando tus listas…</p></section>`;
  const row = (id, name, sub, img, iconId) => `
    <li><label class="pick">
      <input type="checkbox" data-pick="${esc(id)}" ${S.selected.has(id) ? 'checked' : ''}>
      <span class="art">${img ? `<img src="${esc(img)}" alt="" loading="lazy" width="64" height="64">` : icon(iconId, 'ic lg')}</span>
      <span class="meta"><span class="name">${esc(name)}</span><span class="sub">${sub}</span></span>
      <span class="tick">${icon('check')}</span>
    </label></li>`;
  const empty = !S.playlists.length && !online() ? `<p class="empty muted">Conéctate a internet para ver tus listas.</p>` : '';
  return `<section class="wrap narrow">
    <h1 class="h1">Elige tus listas</h1>${alertBox(S.error)}
    ${S.account ? '' : `<details class="note acct-save" ${S.accountError ? 'open' : ''}><summary>Guarda tu Spotify en una cuenta para entrar desde otro dispositivo</summary>${accountForm()}</details>`}
    <ul class="picklist">
      ${row('__liked', 'Canciones que te gustan', 'Tus me gusta', null, 'heart')}
      ${S.playlists.map((p) => row(p.id, p.name, p.count != null ? plural(p.count, 'canción', 'canciones') : 'Playlist', p.image, 'disc')).join('')}
    </ul>${empty}
    ${dock(`<span class="count">${pickCount()}</span><button class="btn primary" data-act="read" ${S.selected.size ? net() : 'disabled'}>Leer canciones ${icon('arrow')}</button>`)}
  </section>`;
}
const pickCount = () => (S.selected.size ? plural(S.selected.size, 'lista', 'listas') : 'Ninguna lista');

function viewTune() {
  const seeds = summarizeSeeds(S.seedTracks);
  const o = S.opts;
  const seg = [1, 2, 3].map((n) => `<label class="seg"><input type="radio" name="perArtist" value="${n}" ${o.perArtist === n ? 'checked' : ''}><span>${n}</span></label>`).join('');
  const chips = ALL_CATEGORIES.map((c) => `<label class="chip"><input type="checkbox" name="blocked" value="${c.id}" ${o.blocked.includes(c.id) ? 'checked' : ''}><span>${icon('x', 'ic xs')}${esc(c.label)}</span></label>`).join('');
  const top = seeds.slice(0, 6).map((s) => `<li>${esc(s.name)} <span class="tnum">${s.weight}</span></li>`).join('');
  return `<section class="wrap narrow">
    <h1 class="h1">${plural(S.seedTracks.length, 'canción', 'canciones')} de ${plural(seeds.length, 'artista', 'artistas')}</h1>
    <ul class="toplist" aria-label="Tus artistas más escuchados">${top}</ul>
    <form class="tune" data-form="tune">
      <div class="field">
        <label for="total">Canciones nuevas <output id="totalOut" class="tnum">${o.total}</output></label>
        <input type="range" id="total" name="total" min="10" max="100" step="5" value="${o.total}">
      </div>
      <fieldset class="field"><legend>Máximo por artista</legend><div class="segs">${seg}</div></fieldset>
      <div class="field">
        <label for="popularity">Popularidad</label>
        <input type="range" id="popularity" name="popularity" min="0" max="100" step="5" value="${o.popularity}" aria-valuetext="${popText(o.popularity)}">
        <div class="ends" aria-hidden="true"><span>Por descubrir</span><span>Muy conocidas</span></div>
      </div>
      <label class="switch"><input type="checkbox" name="newArtistsOnly" ${o.newArtistsOnly ? 'checked' : ''}><span class="track"></span><span>Solo artistas nuevos</span></label>
      <fieldset class="field"><legend>Dejar fuera</legend><div class="chips">${chips}</div></fieldset>
      ${dock(`<button type="button" class="btn ghost" data-act="go-source">${icon('back')} Listas</button><button class="btn primary" type="submit" ${net()}>${online() ? `Buscar canciones ${icon('arrow')}` : 'Necesitas conexión'}</button>`)}
    </form>
  </section>`;
}
const popText = (v) => (v < 35 ? 'Más por descubrir' : v > 65 ? 'Más conocidas' : 'Equilibrado');

const PHASES = {
  artists: 'Buscando a tus artistas',
  related: 'Buscando artistas parecidos',
  tracks: 'Eligiendo canciones',
};

function progressBlock(title, done, total, detail) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  return `<div class="progress">
    <p class="ptitle">${title}</p>
    <div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="${esc(title)}"><span style="transform:scaleX(${pct / 100})"></span></div>
    <p class="muted tnum">${detail}</p></div>`;
}

function viewSearch() {
  const p = S.progress || { phase: 'artists', done: 0, total: 0 };
  const order = Object.keys(PHASES);
  const idx = order.indexOf(p.phase);
  return `<section class="wrap narrow center">
    <ol class="phases">${order.map((k, i) => `<li class="${i < idx ? 'done' : i === idx ? 'now' : ''}">${i < idx ? icon('check', 'ic xs') : ''}${PHASES[k]}</li>`).join('')}</ol>
    ${progressBlock(PHASES[p.phase], p.done, p.total, `${p.done} / ${p.total}`)}
    <button class="btn ghost" data-act="cancel">Cancelar</button>
  </section>`;
}

const SHORT = { remix: 'remixes', live: 'directos', acoustic: 'acústicas', speed: 'sped up', cover: 'covers', instrumental: 'instrumentales', demo: 'demos', edit: 'otras versiones', remaster: 'remasters' };

function droppedTags(dropped) {
  const entries = Object.entries(dropped || {}).sort((a, b) => b[1] - a[1]);
  if (!entries.length) return '';
  return `<ul class="dropped" aria-label="Versiones descartadas">${entries.map(([k, v]) => `<li><span class="tnum">−${v}</span> ${SHORT[k] || k}</li>`).join('')}</ul>`;
}

function trackRow(t, i) {
  const d = t.track;
  const off = S.removed.has(t.key);
  const playing = S.playing === t.key;
  const canPlay = d.preview && online();
  const b = t.because;
  const because = !b.length ? '' : b.length > 2 ? `Por ${b[0]}, ${b[1]} y ${b.length - 2} más` : `Por ${listJoin(b)}`;
  return `<li class="trk ${off ? 'off' : ''} ${playing ? 'playing' : ''}" data-key="${esc(t.key)}" style="--i:${i}">
    <span class="num tnum">${i + 1}</span>
    <button class="cover" data-act="play" data-key="${esc(t.key)}" ${canPlay ? '' : 'disabled'} aria-label="${playing ? 'Pausar' : 'Escuchar'} ${esc(d.title)}">
      ${d.album?.cover_medium ? `<img src="${esc(d.album.cover_medium)}" alt="" loading="lazy" width="64" height="64" onerror="this.remove()">` : ''}
      <span class="pp">${icon(playing ? 'pause' : 'play')}</span>
    </button>
    <span class="meta"><span class="name">${esc(d.title)}</span><span class="sub">${esc(d.artist?.name || t.artist.name)}</span>${because ? `<span class="why">${esc(because)}</span>` : ''}</span>
    <span class="dur tnum">${d.duration ? mmss(d.duration) : ''}</span>
    <button class="btn icon" data-act="toggle" data-key="${esc(t.key)}" aria-pressed="${off}" aria-label="${off ? 'Recuperar' : 'Quitar'} ${esc(d.title)}">${icon(off ? 'undo' : 'x')}</button>
  </li>`;
}

function viewResults() {
  const r = S.result;
  const kept = keptTracks().length;
  const missing = r.missing.length
    ? `<details class="note"><summary>${plural(r.missing.length, 'artista no encontrado', 'artistas no encontrados')}</summary><p>${esc(listJoin(r.missing))}</p></details>`
    : '';
  const empty = !S.tracks.length ? `<div class="empty"><p>Ninguna canción con estos ajustes.</p><p class="muted">Sube el máximo por artista o quita algún filtro.</p></div>` : '';
  const fresh = S.freshList;
  S.freshList = false;
  return `<section class="wrap">
    <div class="reshead">
      <div><h1 class="h1">${plural(S.tracks.length, 'canción', 'canciones')} para ti</h1>${droppedTags(r.dropped)}${missing}</div>
      <div class="tools">${r.pool ? `<button class="btn ghost" data-act="reroll">${icon('shuffle')} Otra tanda</button>` : ''}
      <button class="btn ghost" data-act="go-tune">Ajustes</button></div>
    </div>
    ${empty}<ol class="tracklist ${fresh ? 'fresh' : ''}">${S.tracks.map(trackRow).join('')}</ol>
    ${dock(`<span class="count tnum">${keptCount(kept)}</span><button class="btn primary" data-act="go-export" ${kept ? '' : 'disabled'}>Llevar a Spotify ${icon('arrow')}</button>`)}
  </section>`;
}
const keptCount = (kept) => `${kept} / ${S.tracks.length}`;

function viewExport() {
  const e = S.exportState || {};
  const kept = keptTracks();
  if (e.phase === 'working') {
    return `<section class="wrap narrow center">${progressBlock('Buscando en Spotify', e.done, e.total, `${e.done} / ${e.total}`)}</section>`;
  }
  if (e.phase === 'done') {
    const miss = e.missing.length
      ? `<details class="note open"><summary>${plural(e.missing.length, 'canción no está', 'canciones no están')} en Spotify</summary>
          <ul class="misslist">${e.missing.map((t) => `<li>${esc(t.track.title)} <span class="muted">· ${esc(t.track.artist?.name || t.artist.name)}</span> <a href="${esc(t.track.link)}" target="_blank" rel="noopener">Deezer ${icon('out', 'ic xs')}</a></li>`).join('')}</ul></details>`
      : '';
    return `<section class="wrap narrow center done">
      <div class="seal">${icon('check', 'ic xl')}</div>
      <h1 class="h1">«${esc(e.name)}» creada</h1>
      <p class="muted">${plural(e.added, 'canción', 'canciones')} · privada</p>
      <div class="actions center"><a class="btn primary lg" href="${esc(e.url)}" target="_blank" rel="noopener">Abrir en Spotify ${icon('out')}</a>
      <button class="btn ghost" data-act="restart">Empezar otra</button></div>${miss}
    </section>`;
  }
  const date = new Intl.DateTimeFormat('es', { day: 'numeric', month: 'short' }).format(new Date());
  return `<section class="wrap narrow">
    <h1 class="h1">Guardar en Spotify</h1>${alertBox(e.error)}
    <form class="tune" data-form="export">
      <div class="field"><label for="pname">Nombre</label>
        <input id="pname" name="playlist-name" required maxlength="100" autocomplete="off" value="${esc(e.name || `Sintonía · ${date}`)}"></div>
      <div class="field"><label for="pdesc">Descripción <span class="muted">(opcional)</span></label>
        <input id="pdesc" name="playlist-desc" maxlength="300" autocomplete="off" value="${esc(e.desc ?? `Parecidas a ${listJoin(S.sourceNames).slice(0, 200)}.`)}"></div>
      ${dock(`<button type="button" class="btn ghost" data-act="go-results">${icon('back')} Canciones</button><button class="btn primary" type="submit" ${net()}>${online() ? `Crear playlist · ${kept.length}` : 'Necesitas conexión'}</button>`)}
    </form>
  </section>`;
}

// La barra inferior solo entra animada al cambiar de pantalla, no en cada repintado.
const dock = (inner) => `<div class="dock ${S.dockEnter ? 'enter' : ''}">${inner}</div>`;

const VIEWS = { connect: viewConnect, source: viewSource, tune: viewTune, search: viewSearch, results: viewResults, export: viewExport };

function render({ focus = false } = {}) {
  renderChrome();
  main.innerHTML = VIEWS[S.view]();
  S.dockEnter = false;
  main.dataset.view = S.view;
  if (focus) {
    const h = main.querySelector('h1, .ptitle');
    if (h) { h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); }
    window.scrollTo({ top: 0 });
  }
}

function go(view) {
  S.view = view;
  S.error = null;
  S.dockEnter = true;
  render({ focus: true });
}

/* ---------- Acciones ---------- */

async function loadPlaylists() {
  S.me = sp.getCachedMe();
  if (!online()) {
    S.playlists = sp.getCachedPlaylists() || [];
    return S.view === 'source' && render();
  }
  try {
    S.me = await sp.getMe();
    renderChrome();
    S.playlists = await sp.getPlaylists();
  } catch (e) {
    S.playlists = sp.getCachedPlaylists() || [];
    S.error = e.message;
    // Sin acceso válido a Spotify no se puede seguir: de vuelta a conectar.
    if (!sp.isConnected()) {
      Object.assign(S, { me: null, playlists: null, view: 'connect' });
      return render({ focus: true });
    }
  }
  if (S.view === 'source') render();
}

async function readSelected() {
  const all = [];
  const names = [];
  try {
    for (const id of S.selected) {
      const name = id === '__liked' ? 'tus me gusta' : S.playlists.find((p) => p.id === id)?.name || 'playlist';
      names.push(name);
      S.progress = { phase: 'reading', name, done: 0, total: 0 };
      render();
      const onPage = (done, total) => { S.progress = { phase: 'reading', name, done, total }; render(); };
      all.push(...(id === '__liked' ? await sp.getLikedTracks(onPage) : await sp.getPlaylistTracks(id, onPage)));
    }
  } catch (e) {
    S.progress = null;
    S.error = online() ? e.message : 'Se cortó la conexión. Vuelve a intentarlo cuando tengas internet.';
    return render();
  }
  S.progress = null;
  if (!all.length) {
    S.error = 'Esas listas no tienen canciones (solo pódcasts o archivos locales).';
    return render();
  }
  S.seedTracks = all;
  S.sourceNames = names;
  go('tune');
}

async function runSearch() {
  S.abort?.abort();
  S.abort = new AbortController();
  S.progress = null;
  go('search');
  try {
    const result = await discover(S.seedTracks, engineOpts(), (p) => { S.progress = p; if (S.view === 'search') render(); }, S.abort.signal);
    S.result = result;
    S.tracks = result.tracks;
    S.removed = new Set();
    S.shown = new Set(result.tracks.map((t) => t.key));
    S.exportState = null;
    S.freshList = true;
    session.save(S);
    go('results');
  } catch (e) {
    if (e.name === 'AbortError') return go('tune');
    S.view = 'tune';
    render({ focus: true });
    toast(online() ? e.message : 'Se cortó la conexión. Inténtalo cuando vuelvas a tener internet.');
  }
}

function togglePlay(key) {
  const t = S.tracks.find((x) => x.key === key);
  if (!t?.track.preview) return;
  if (S.playing === key) return player.pause();
  player.src = t.track.preview;
  player.play().then(() => { S.playing = key; syncPlaying(); }).catch(() => toast('No se pudo reproducir. Prueba con otra.'));
}

function syncPlaying() {
  main.querySelectorAll('.trk').forEach((li) => {
    const on = li.dataset.key === S.playing;
    li.classList.toggle('playing', on);
    const btn = li.querySelector('.cover');
    btn.querySelector('use').setAttribute('href', on ? '#i-pause' : '#i-play');
    btn.setAttribute('aria-label', `${on ? 'Pausar' : 'Escuchar'} ${li.querySelector('.name').textContent}`);
  });
}
player.addEventListener('pause', () => { S.playing = null; syncPlaying(); });
player.addEventListener('ended', () => { S.playing = null; syncPlaying(); });

// Quitar o recuperar una canción cambia solo su fila: nada se vuelve a animar.
function toggleTrack(key) {
  S.removed.has(key) ? S.removed.delete(key) : S.removed.add(key);
  const off = S.removed.has(key);
  const li = main.querySelector(`.trk[data-key="${CSS.escape(key)}"]`);
  const t = S.tracks.find((x) => x.key === key);
  li.classList.toggle('off', off);
  const btn = li.querySelector('[data-act="toggle"]');
  btn.setAttribute('aria-pressed', off);
  btn.setAttribute('aria-label', `${off ? 'Recuperar' : 'Quitar'} ${t.track.title}`);
  btn.querySelector('use').setAttribute('href', off ? '#i-undo' : '#i-x');
  const kept = keptTracks().length;
  main.querySelector('.dock .count').textContent = keptCount(kept);
  main.querySelector('[data-act="go-export"]').disabled = !kept;
  session.save(S);
}

async function runExport(name, desc) {
  const kept = keptTracks();
  S.exportState = { phase: 'working', done: 0, total: kept.length, name, desc };
  player.pause();
  render({ focus: true });
  const uris = [];
  const missing = [];
  try {
    for (const t of kept) {
      const uri = await sp.findTrack(t.track.title, t.track.artist?.name || t.artist.name, S.opts.blocked);
      uri ? uris.push(uri) : missing.push(t);
      S.exportState.done++;
      render();
    }
    if (!uris.length) throw new Error('Ninguna de estas canciones está en Spotify.');
    const pl = await sp.createPlaylist(name, desc);
    await sp.addToPlaylist(pl.id, [...new Set(uris)]);
    S.exportState = { phase: 'done', name, added: new Set(uris).size, missing, url: pl.external_urls?.spotify || `https://open.spotify.com/playlist/${pl.id}` };
  } catch (e) {
    S.exportState = { name, desc, error: online() ? e.message : 'Se cortó la conexión. Tus canciones siguen aquí; vuelve a intentarlo con internet.' };
  }
  render({ focus: true });
}

document.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-act]');
  if (!el || el.disabled) return;
  const key = el.dataset.key;
  switch (el.dataset.act) {
    case 'login':
      sp.login().catch((e) => { S.error = e.message; render(); });
      break;
    case 'edit-client':
      S.editClientId = true;
      render();
      break;
    case 'copy':
      navigator.clipboard.writeText(el.dataset.text).then(() => toast('Copiado'), () => toast('No se pudo copiar. Selecciónalo a mano.'));
      break;
    case 'logout':
      sp.logout();
      acct.logout();
      S.account = null;
      session.clear();
      player.pause();
      Object.assign(S, { me: null, playlists: null, selected: new Set(), seedTracks: [], result: null, tracks: [] });
      go('connect');
      break;
    case 'read':
      readSelected();
      break;
    case 'go-source':
      if (!S.playlists) loadPlaylists();
      go('source');
      break;
    case 'go-tune':
      go('tune');
      break;
    case 'go-results':
      go('results');
      break;
    case 'go-export':
      S.exportState = null;
      go('export');
      break;
    case 'cancel':
      S.abort?.abort();
      break;
    case 'play':
      togglePlay(key);
      break;
    case 'toggle':
      toggleTrack(key);
      break;
    case 'reroll': {
      const next = reroll(S.result, engineOpts(), S.shown);
      if (!next.tracks.length) return toast('No quedan más. Cambia los ajustes para buscar otras.');
      player.pause();
      S.tracks = next.tracks;
      S.result = { ...S.result, dropped: next.dropped };
      S.removed = new Set();
      next.tracks.forEach((t) => S.shown.add(t.key));
      S.freshList = true;
      session.save(S);
      render({ focus: true });
      break;
    }
    case 'restart':
      session.clear();
      Object.assign(S, { selected: new Set(), seedTracks: [], result: null, tracks: [], exportState: null });
      if (!S.playlists) loadPlaylists();
      go('source');
      break;
  }
});

document.addEventListener('change', (ev) => {
  const pick = ev.target.closest('[data-pick]');
  if (pick) {
    pick.checked ? S.selected.add(pick.dataset.pick) : S.selected.delete(pick.dataset.pick);
    main.querySelector('.dock .count').textContent = pickCount();
    main.querySelector('[data-act="read"]').disabled = !S.selected.size || !online();
  }
  const tune = ev.target.closest('[data-form="tune"]');
  if (tune) readTune(tune);
});

document.addEventListener('input', (ev) => {
  if (ev.target.id === 'total') $('#totalOut').textContent = ev.target.value;
  if (ev.target.id === 'popularity') ev.target.setAttribute('aria-valuetext', popText(+ev.target.value));
});

function readTune(form) {
  const f = new FormData(form);
  S.opts = {
    total: +f.get('total'),
    perArtist: +f.get('perArtist'),
    popularity: +f.get('popularity'),
    newArtistsOnly: f.has('newArtistsOnly'),
    blocked: f.getAll('blocked'),
  };
  saveOpts();
}

document.addEventListener('submit', (ev) => {
  const form = ev.target;
  ev.preventDefault();
  if (form.dataset.form === 'client') {
    sp.setClientId(form.cid.value);
    S.editClientId = false;
    sp.login().catch((e) => { S.error = e.message; render(); });
  } else if (form.dataset.form === 'account') {
    submitAccount(form, ev.submitter?.value === 'register' ? 'register' : 'login');
  } else if (form.dataset.form === 'tune') {
    readTune(form);
    runSearch();
  } else if (form.dataset.form === 'export') {
    runExport($('#pname').value.trim(), $('#pdesc').value.trim());
  }
});

async function submitAccount(form, mode) {
  const buttons = form.querySelectorAll('button');
  buttons.forEach((b) => (b.disabled = true));
  try {
    const data = await acct[mode](form.user.value, form.pass.value);
    S.account = data.user;
    S.accountError = null;
    if (data.spotify && !sp.isConnected()) {
      sp.restore(data.spotify);
      toast(`Hola, ${data.user}. Spotify recuperado.`);
      S.playlists = null;
      loadPlaylists();
      return go('source');
    }
    if (sp.isConnected() && sp.getClientId() && sp.currentRefresh()) await acct.saveSpotify(sp.getClientId(), sp.currentRefresh());
    toast(mode === 'register' ? 'Cuenta creada' : `Hola, ${data.user}`);
  } catch (e) {
    S.accountError = e.message;
  }
  render();
}

// Al perder o recuperar la conexión se repinta para activar o desactivar lo que necesita internet.
function onNetChange() {
  if (S.view === 'search' || S.exportState?.phase === 'working' || S.progress?.phase === 'reading') return renderChrome();
  render();
  toast(online() ? 'Conexión recuperada' : 'Sin conexión: puedes revisar tu última lista');
  if (online() && S.view === 'source' && sp.isConnected()) loadPlaylists();
}
window.addEventListener('online', onNetChange);
window.addEventListener('offline', onNetChange);

/* ---------- Arranque ---------- */

(async function start() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  const err = online() ? await sp.handleRedirect() : null;
  if (err) S.error = err;
  if (online()) {
    // Con sesión abierta y sin Spotify en este navegador, se usa el guardado en la cuenta.
    const data = await acct.me().catch(() => undefined);
    if (data !== undefined) S.account = data?.user ?? null;
    if (data?.spotify && !sp.isConnected()) sp.restore(data.spotify);
  }
  const saved = session.load();
  if (saved) {
    Object.assign(S, {
      seedTracks: saved.seedTracks,
      sourceNames: saved.sourceNames,
      tracks: saved.tracks,
      removed: saved.removed,
      shown: saved.shown,
      result: saved.result,
    });
  }
  S.me = sp.getCachedMe();
  if (saved && (sp.isConnected() || !online())) {
    S.view = 'results';
    render();
    if (sp.isConnected()) loadPlaylists();
  } else if (sp.isConnected()) {
    S.view = 'source';
    render();
    loadPlaylists();
  } else {
    render();
  }
})();
