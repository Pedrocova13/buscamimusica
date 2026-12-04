import { ALL_CATEGORIES, DEFAULT_BLOCKED } from './filters.js';
import { summarizeSeeds } from './rank.js';
import { discover, reroll } from './engine.js';
import * as sp from './spotify.js';

const $ = (s, el = document) => el.querySelector(s);
const main = $('#main');
const player = $('#player');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const icon = (id, cls = 'ic') => `<svg class="${cls}" aria-hidden="true"><use href="#i-${id}"/></svg>`;
const plural = (n, one, many) => `${n.toLocaleString('es')} ${n === 1 ? one : many}`;
const listJoin = (arr) => new Intl.ListFormat('es', { type: 'conjunction' }).format(arr);
const mmss = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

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
};

const engineOpts = () => ({ ...S.opts, popularity: S.opts.popularity / 100 });
const saveOpts = () => localStorage.setItem(LS_OPTS, JSON.stringify(S.opts));

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove('on'), 2600);
}

/* ---------- Cabecera ---------- */

const STEPS = [
  { id: 'source', label: 'Tus listas' },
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
      : `<ol>${STEPS.map((s, i) => `<li class="${i < cur ? 'done' : ''}" ${i === cur ? 'aria-current="step"' : ''}><span class="n">${i + 1}</span>${s.label}</li>`).join('')}</ol>`;
  $('#account').innerHTML = S.me
    ? `<span class="who">${S.me.image ? `<img src="${esc(S.me.image)}" alt="" width="28" height="28">` : ''}${esc(S.me.name)}</span>
       <button class="btn ghost sm" data-act="logout">Salir</button>`
    : '';
}

/* ---------- Vistas ---------- */

function viewConnect() {
  const id = sp.getClientId();
  const err = S.error ? `<p class="alert" role="alert">${esc(S.error)}</p>` : '';
  const intro = `
    <h1 class="display">Canciones nuevas que suenan a&nbsp;las&nbsp;tuyas.</h1>
    <p class="lede">Elige tus listas de Spotify. Sintonía busca artistas parecidos, se queda solo con las grabaciones originales, sin remixes, directos ni sped&nbsp;up, y te deja una playlist nueva en tu cuenta.</p>`;
  if (id && !S.editClientId) {
    return `<section class="wrap hero">${intro}${err}
      <div class="actions"><button class="btn primary lg" data-act="login">Conectar con Spotify ${icon('arrow')}</button>
      <button class="btn ghost" data-act="edit-client">Cambiar Client ID</button></div></section>`;
  }
  return `<section class="wrap hero">${intro}${err}
    <div class="setup">
      <h2>Antes de empezar: tu llave de Spotify</h2>
      <p class="muted">Spotify solo deja que cada app de desarrollador la usen 5 personas, así que cada uno usa la suya. Se hace una vez y tarda un par de minutos. Necesitas <strong>Spotify Premium</strong>: Spotify lo exige para estas apps desde febrero de 2026.</p>
      <ol class="howto">
        <li>Entra en el <a href="https://developer.spotify.com/dashboard" target="_blank" rel="noopener">panel de desarrolladores de Spotify ${icon('out', 'ic xs')}</a> con tu cuenta y acepta las condiciones si te las pide.</li>
        <li>Pulsa <b>Create app</b>. Pon el nombre y la descripción que quieras. En <b>Redirect URIs</b> pega esta dirección y pulsa <b>Add</b>:
          <div class="copyline"><code id="ruri">${esc(sp.redirectUri())}</code><button class="btn ghost sm" data-act="copy-uri">${icon('copy', 'ic xs')} Copiar</button></div>
          En <b>Which API/SDKs are you planning to use?</b> marca <b>Web API</b> y guarda.</li>
        <li>Dentro de la app, abre <b>Settings</b> y copia el <b>Client ID</b>.</li>
        <li><form class="clientform" data-form="client">
            <label for="cid">Pega aquí tu Client ID</label>
            <div class="row"><input id="cid" name="cid" required pattern="[A-Za-z0-9]{20,64}" autocomplete="off" spellcheck="false" placeholder="32 letras y números" value="${esc(id || '')}">
            <button class="btn primary" type="submit">Guardar y conectar</button></div>
            <p class="hint">Se guarda solo en este navegador. Sintonía no tiene servidor: habla directamente con Spotify y con Deezer.</p>
          </form></li>
      </ol>
    </div></section>`;
}

function viewSource() {
  if (S.progress?.phase === 'reading') {
    const p = S.progress;
    return `<section class="wrap narrow center">${progressBlock(`Leyendo «${esc(p.name)}»`, p.done, p.total, `${plural(p.done, 'canción', 'canciones')}${p.total ? ` de ${p.total.toLocaleString('es')}` : ''}`)}</section>`;
  }
  if (!S.playlists) return `<section class="wrap narrow center"><p class="muted pulse">Cargando tus listas…</p></section>`;
  const row = (id, name, sub, img, iconId) => `
    <li><label class="pick">
      <input type="checkbox" data-pick="${esc(id)}" ${S.selected.has(id) ? 'checked' : ''}>
      <span class="art">${img ? `<img src="${esc(img)}" alt="" loading="lazy" width="56" height="56">` : icon(iconId, 'ic lg')}</span>
      <span class="meta"><span class="name">${esc(name)}</span><span class="sub">${sub}</span></span>
      <span class="tick">${icon('check')}</span>
    </label></li>`;
  const err = S.error ? `<p class="alert" role="alert">${esc(S.error)}</p>` : '';
  return `<section class="wrap narrow">
    <h1 class="h1">¿De dónde sacamos tus gustos?</h1>
    <p class="muted">Elige una o varias. Cuantas más canciones, mejor afinan las recomendaciones.</p>${err}
    <ul class="picklist">
      ${row('__liked', 'Canciones que te gustan', 'Tus me gusta', null, 'heart')}
      ${S.playlists.map((p) => row(p.id, p.name, p.count != null ? plural(p.count, 'canción', 'canciones') : 'Playlist', p.image, 'disc')).join('')}
    </ul>
    <p class="hint">Solo salen tus playlists y las colaborativas. Spotify no deja a estas apps leer listas de otras personas.</p>
    <div class="dock"><span>${S.selected.size ? plural(S.selected.size, 'lista elegida', 'listas elegidas') : 'Ninguna lista elegida'}</span>
      <button class="btn primary" data-act="read" ${S.selected.size ? '' : 'disabled'}>Leer canciones ${icon('arrow')}</button></div>
  </section>`;
}

function viewTune() {
  const seeds = summarizeSeeds(S.seedTracks);
  const top = seeds.slice(0, 6).map((s) => `${esc(s.name)} (${s.weight})`).join(', ');
  const o = S.opts;
  const seg = [1, 2, 3].map((n) => `<label class="seg"><input type="radio" name="perArtist" value="${n}" ${o.perArtist === n ? 'checked' : ''}><span>${n}</span></label>`).join('');
  const chips = ALL_CATEGORIES.map((c) => `<label class="chip"><input type="checkbox" name="blocked" value="${c.id}" ${o.blocked.includes(c.id) ? 'checked' : ''}><span>${icon('x', 'ic xs')}${esc(c.label)}</span></label>`).join('');
  return `<section class="wrap narrow">
    <h1 class="h1">${plural(S.seedTracks.length, 'canción', 'canciones')} de ${plural(seeds.length, 'artista', 'artistas')}</h1>
    <p class="muted">Lo que más suena: ${top}.</p>
    <form class="tune" data-form="tune">
      <div class="field">
        <label for="total">Cuántas canciones nuevas <output id="totalOut">${o.total}</output></label>
        <input type="range" id="total" name="total" min="10" max="100" step="5" value="${o.total}">
      </div>
      <fieldset class="field"><legend>Máximo por artista</legend><div class="segs">${seg}</div></fieldset>
      <div class="field">
        <label for="popularity">Qué tan conocidas</label>
        <input type="range" id="popularity" name="popularity" min="0" max="100" step="5" value="${o.popularity}" aria-valuetext="${o.popularity < 35 ? 'Más por descubrir' : o.popularity > 65 ? 'Más conocidas' : 'Equilibrado'}">
        <div class="ends"><span>Por descubrir</span><span>Muy conocidas</span></div>
      </div>
      <label class="switch"><input type="checkbox" name="newArtistsOnly" ${o.newArtistsOnly ? 'checked' : ''}><span class="track"></span>
        <span>Solo artistas que no están en tus listas<small>Desactívalo para recibir también canciones que no tienes de tus artistas de siempre.</small></span></label>
      <fieldset class="field"><legend>Dejar fuera</legend><div class="chips">${chips}</div>
        <p class="hint">Marcado significa que no entra. Las remasterizadas suelen ser la misma grabación, por eso vienen permitidas.</p></fieldset>
      <div class="dock"><button type="button" class="btn ghost" data-act="go-source">${icon('back')} Cambiar listas</button>
        <button class="btn primary" type="submit">Buscar canciones ${icon('arrow')}</button></div>
    </form>
  </section>`;
}

const PHASES = {
  artists: 'Localizando a tus artistas',
  related: 'Buscando artistas parecidos',
  tracks: 'Repasando sus canciones',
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
    ${progressBlock(PHASES[p.phase], p.done, p.total, `${p.done} de ${p.total}`)}
    <button class="btn ghost" data-act="cancel">Cancelar</button>
  </section>`;
}

function droppedLine(dropped) {
  const entries = Object.entries(dropped).sort((a, b) => b[1] - a[1]);
  if (!entries.length) return '';
  const n = entries.reduce((s, [, v]) => s + v, 0);
  const label = Object.fromEntries(ALL_CATEGORIES.map((c) => [c.id, c.label.toLowerCase()]));
  return `Descartamos ${plural(n, 'versión', 'versiones')} que no eran la original: ${listJoin(entries.slice(0, 4).map(([k, v]) => `${v} de ${label[k]}`))}.`;
}

function viewResults() {
  const r = S.result;
  const kept = S.tracks.filter((t) => !S.removed.has(t.key)).length;
  const rows = S.tracks.map((t, i) => {
    const d = t.track;
    const off = S.removed.has(t.key);
    const playing = S.playing === t.key;
    const because = t.because.length ? `Porque escuchas ${listJoin(t.because.slice(0, 2))}${t.because.length > 2 ? ` y ${t.because.length - 2} más` : ''}` : '';
    return `<li class="trk ${off ? 'off' : ''} ${playing ? 'playing' : ''}" data-key="${esc(t.key)}" style="--i:${i}">
      <span class="num tnum">${i + 1}</span>
      <button class="cover" data-act="play" data-key="${esc(t.key)}" ${d.preview ? '' : 'disabled'} aria-label="${playing ? 'Pausar' : 'Escuchar 30 segundos de'} ${esc(d.title)}">
        <img src="${esc(d.album?.cover_medium || d.album?.cover || '')}" alt="" loading="lazy" width="56" height="56">
        <span class="pp">${icon(playing ? 'pause' : 'play')}</span>
      </button>
      <span class="meta"><span class="name">${esc(d.title)}</span><span class="sub">${esc(d.artist?.name || t.artist.name)}<span class="dot" aria-hidden="true"> · </span><span class="why">${esc(because)}</span></span></span>
      <span class="dur tnum">${d.duration ? mmss(d.duration) : ''}</span>
      <button class="btn icon" data-act="toggle" data-key="${esc(t.key)}" aria-pressed="${!off}" aria-label="${off ? 'Volver a añadir' : 'Quitar'} ${esc(d.title)}">${icon(off ? 'undo' : 'x')}</button>
    </li>`;
  }).join('');
  const missing = r.missing.length
    ? `<details class="note"><summary>No encontramos a ${plural(r.missing.length, 'artista', 'artistas')} de tus listas</summary><p>${esc(listJoin(r.missing))}. Puede que no estén en el catálogo de Deezer, que es de donde salen las recomendaciones.</p></details>`
    : '';
  const capped = r.seedArtists > r.usedSeeds + r.missing.length ? `<p class="hint">Usamos tus ${r.usedSeeds + r.missing.length} artistas más escuchados de ${r.seedArtists}.</p>` : '';
  const empty = !S.tracks.length
    ? `<div class="empty"><p>No quedó ninguna canción con estos ajustes.</p><p class="muted">Prueba a permitir más canciones por artista o a quitar algún filtro.</p></div>`
    : '';
  return `<section class="wrap">
    <div class="reshead">
      <div><h1 class="h1">${plural(S.tracks.length, 'canción nueva', 'canciones nuevas')} para ti</h1>
      <p class="muted">${droppedLine(r.dropped)}</p>${capped}${missing}</div>
      <div class="tools"><button class="btn ghost" data-act="reroll">${icon('shuffle')} Otra tanda</button>
      <button class="btn ghost" data-act="go-tune">Ajustes</button></div>
    </div>
    ${empty}<ol class="tracklist">${rows}</ol>
    <div class="dock"><span class="tnum">${kept} de ${S.tracks.length} elegidas</span>
      <button class="btn primary" data-act="go-export" ${kept ? '' : 'disabled'}>Llevar a Spotify ${icon('arrow')}</button></div>
  </section>`;
}

function viewExport() {
  const e = S.exportState || {};
  const kept = S.tracks.filter((t) => !S.removed.has(t.key));
  if (e.phase === 'working') {
    return `<section class="wrap narrow center">${progressBlock('Buscando cada canción en Spotify', e.done, e.total, `${e.done} de ${e.total}`)}</section>`;
  }
  if (e.phase === 'done') {
    const miss = e.missing.length
      ? `<div class="note open"><p><b>${plural(e.missing.length, 'canción no está', 'canciones no están')} en Spotify</b> (o solo en otra versión, y no la añadimos):</p>
          <ul class="misslist">${e.missing.map((t) => `<li>${esc(t.track.title)} <span class="muted">· ${esc(t.track.artist?.name || t.artist.name)}</span> <a href="${esc(t.track.link)}" target="_blank" rel="noopener">Deezer ${icon('out', 'ic xs')}</a></li>`).join('')}</ul></div>`
      : '';
    return `<section class="wrap narrow center done">
      <div class="seal">${icon('check', 'ic xl')}</div>
      <h1 class="h1">«${esc(e.name)}» ya está en tu Spotify</h1>
      <p class="muted">${plural(e.added, 'canción añadida', 'canciones añadidas')}. La lista es privada; puedes hacerla pública desde Spotify.</p>
      <div class="actions center"><a class="btn primary lg" href="${esc(e.url)}" target="_blank" rel="noopener">Abrir en Spotify ${icon('out')}</a>
      <button class="btn ghost" data-act="restart">Empezar otra</button></div>${miss}
    </section>`;
  }
  const date = new Date().toLocaleDateString('es', { day: 'numeric', month: 'short' });
  const err = e.error ? `<p class="alert" role="alert">${esc(e.error)}</p>` : '';
  return `<section class="wrap narrow">
    <h1 class="h1">Llevar ${plural(kept.length, 'canción', 'canciones')} a Spotify</h1>
    <p class="muted">Crearemos una playlist privada nueva. Antes de añadir cada canción comprobamos que en Spotify sea la versión original.</p>${err}
    <form class="tune" data-form="export">
      <div class="field"><label for="pname">Nombre de la playlist</label>
        <input id="pname" name="name" required maxlength="100" value="${esc(e.name || `Sintonía · ${date}`)}"></div>
      <div class="field"><label for="pdesc">Descripción <span class="muted">(opcional)</span></label>
        <input id="pdesc" name="desc" maxlength="300" value="${esc(e.desc ?? `Parecidas a ${listJoin(S.sourceNames).slice(0, 200)}.`)}"></div>
      <div class="dock"><button type="button" class="btn ghost" data-act="go-results">${icon('back')} Volver</button>
        <button class="btn primary" type="submit">Crear playlist</button></div>
    </form>
  </section>`;
}

const VIEWS = { connect: viewConnect, source: viewSource, tune: viewTune, search: viewSearch, results: viewResults, export: viewExport };

function render({ focus = false } = {}) {
  renderChrome();
  main.innerHTML = VIEWS[S.view]();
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
  render({ focus: true });
}

/* ---------- Acciones ---------- */

async function loadPlaylists() {
  try {
    S.me = await sp.getMe();
    renderChrome();
    S.playlists = await sp.getPlaylists();
  } catch (e) {
    S.playlists = [];
    S.error = e.message;
  }
  if (S.view === 'source') render();
}

async function readSelected() {
  const ids = [...S.selected];
  const names = [];
  const all = [];
  try {
    for (const id of ids) {
      const name = id === '__liked' ? 'tus me gusta' : S.playlists.find((p) => p.id === id)?.name || 'playlist';
      names.push(name);
      S.progress = { phase: 'reading', name, done: 0, total: 0 };
      render();
      const onPage = (done, total) => { S.progress = { phase: 'reading', name, done, total }; render(); };
      const tracks = id === '__liked' ? await sp.getLikedTracks(onPage) : await sp.getPlaylistTracks(id, onPage);
      all.push(...tracks);
    }
  } catch (e) {
    S.progress = null;
    S.error = e.message;
    return render();
  }
  S.progress = null;
  if (!all.length) {
    S.error = 'Esas listas están vacías o solo tienen pódcasts o archivos locales.';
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
    go('results');
  } catch (e) {
    if (e.name === 'AbortError') return go('tune');
    S.view = 'tune';
    render({ focus: true });
    toast(e.message);
  }
}

function togglePlay(key) {
  const t = S.tracks.find((x) => x.key === key);
  if (!t?.track.preview) return;
  if (S.playing === key) {
    player.pause();
    return;
  }
  player.src = t.track.preview;
  player.play().then(() => { S.playing = key; syncPlaying(); }).catch(() => toast('No se pudo reproducir el avance. Prueba con otra.'));
}

function syncPlaying() {
  main.querySelectorAll('.trk').forEach((li) => {
    const on = li.dataset.key === S.playing;
    li.classList.toggle('playing', on);
    const btn = li.querySelector('.cover');
    if (!btn) return;
    btn.querySelector('use')?.setAttribute('href', on ? '#i-pause' : '#i-play');
    btn.setAttribute('aria-label', `${on ? 'Pausar' : 'Escuchar 30 segundos de'} ${li.querySelector('.name').textContent}`);
  });
}
player.addEventListener('pause', () => { S.playing = null; syncPlaying(); });
player.addEventListener('ended', () => { S.playing = null; syncPlaying(); });

async function runExport(name, desc) {
  const kept = S.tracks.filter((t) => !S.removed.has(t.key));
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
    if (!uris.length) throw new Error('No encontramos ninguna de estas canciones en Spotify.');
    const pl = await sp.createPlaylist(name, desc);
    await sp.addToPlaylist(pl.id, [...new Set(uris)]);
    S.exportState = { phase: 'done', name, added: new Set(uris).size, missing, url: pl.external_urls?.spotify || `https://open.spotify.com/playlist/${pl.id}` };
  } catch (e) {
    S.exportState = { name, desc, error: e.message };
  }
  render({ focus: true });
}

document.addEventListener('click', async (ev) => {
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
    case 'copy-uri':
      navigator.clipboard.writeText(sp.redirectUri()).then(() => toast('Dirección copiada'), () => toast('No se pudo copiar; selecciónala a mano'));
      break;
    case 'logout':
      sp.logout();
      player.pause();
      Object.assign(S, { me: null, playlists: null, selected: new Set(), seedTracks: [], result: null, tracks: [] });
      go('connect');
      break;
    case 'read':
      readSelected();
      break;
    case 'go-source':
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
    case 'toggle': {
      S.removed.has(key) ? S.removed.delete(key) : S.removed.add(key);
      const li = el.closest('.trk');
      render();
      main.querySelector(`.trk[data-key="${CSS.escape(li.dataset.key)}"] [data-act="toggle"]`)?.focus();
      break;
    }
    case 'reroll': {
      const next = reroll(S.result, engineOpts(), S.shown);
      if (!next.tracks.length) return toast('Ya te enseñamos todo lo que encontramos. Cambia los ajustes para buscar más.');
      player.pause();
      S.tracks = next.tracks;
      S.result = { ...S.result, dropped: next.dropped };
      S.removed = new Set();
      next.tracks.forEach((t) => S.shown.add(t.key));
      render({ focus: true });
      break;
    }
    case 'restart':
      Object.assign(S, { selected: new Set(), seedTracks: [], result: null, tracks: [], exportState: null });
      go('source');
      break;
  }
});

document.addEventListener('change', (ev) => {
  const pick = ev.target.closest('[data-pick]');
  if (pick) {
    pick.checked ? S.selected.add(pick.dataset.pick) : S.selected.delete(pick.dataset.pick);
    const dock = main.querySelector('.dock');
    dock.querySelector('span').textContent = S.selected.size ? plural(S.selected.size, 'lista elegida', 'listas elegidas') : 'Ninguna lista elegida';
    dock.querySelector('button').disabled = !S.selected.size;
  }
  const tune = ev.target.closest('[data-form="tune"]');
  if (tune) readTune(tune);
});

document.addEventListener('input', (ev) => {
  if (ev.target.id === 'total') $('#totalOut').textContent = ev.target.value;
  if (ev.target.id === 'popularity') {
    const v = +ev.target.value;
    ev.target.setAttribute('aria-valuetext', v < 35 ? 'Más por descubrir' : v > 65 ? 'Más conocidas' : 'Equilibrado');
  }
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
  } else if (form.dataset.form === 'tune') {
    readTune(form);
    runSearch();
  } else if (form.dataset.form === 'export') {
    runExport($('#pname').value.trim(), $('#pdesc').value.trim());
  }
});

/* ---------- Arranque ---------- */

(async function start() {
  const err = await sp.handleRedirect();
  if (err) S.error = err;
  if (sp.isConnected()) {
    S.view = 'source';
    render();
    loadPlaylists();
  } else {
    render();
  }
})();
