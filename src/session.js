// Guarda la última sesión en el navegador para poder verla y retocarla sin conexión.
const KEY = 'sintonia.session';

const slimTrack = (t) => ({
  id: t.id,
  title: t.title,
  title_version: t.title_version || '',
  duration: t.duration,
  preview: t.preview,
  link: t.link,
  artist: { name: t.artist?.name },
  album: { title: t.album?.title, cover_medium: t.album?.cover_medium || t.album?.cover },
});
const slimArtist = (a) => ({ id: a.id, name: a.name, nb_fan: a.nb_fan });

export function serialize(S, { withPool = true } = {}) {
  const r = S.result;
  return JSON.stringify({
    savedAt: Date.now(),
    seedTracks: S.seedTracks.map(({ title, artist }) => ({ title, artist })),
    sourceNames: S.sourceNames,
    tracks: S.tracks.map((t) => ({ track: slimTrack(t.track), artist: slimArtist(t.artist), because: t.because, score: t.score, key: t.key })),
    removed: [...S.removed],
    shown: [...S.shown],
    result: r && {
      dropped: r.dropped,
      missing: r.missing,
      seedArtists: r.seedArtists,
      usedSeeds: r.usedSeeds,
      exclude: [...r.exclude],
      pool: withPool ? r.pool.map((c) => ({ artist: slimArtist(c.artist), score: c.score, because: c.because })) : null,
      tops: withPool ? [...r.tops].map(([id, list]) => [id, list.map(slimTrack)]) : null,
    },
  });
}

export function save(S) {
  if (!S.result) return;
  try {
    localStorage.setItem(KEY, serialize(S));
  } catch {
    // Sin espacio: guardamos sin la reserva de "Otra tanda".
    try { localStorage.setItem(KEY, serialize(S, { withPool: false })); } catch { /* nada más que hacer */ }
  }
}

export function load() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (!d?.result || !d.tracks?.length) return null;
    d.removed = new Set(d.removed);
    d.shown = new Set(d.shown);
    d.result.exclude = new Set(d.result.exclude);
    d.result.tops = d.result.tops ? new Map(d.result.tops) : null;
    return d;
  } catch {
    return null;
  }
}

export const clear = () => localStorage.removeItem(KEY);
