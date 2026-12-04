import { isBlocked, classify, normalize, trackKey } from './filters.js';

/** Agrupa las canciones semilla por artista principal. Más canciones = más peso. */
export function summarizeSeeds(tracks) {
  const map = new Map();
  for (const t of tracks) {
    const k = normalize(t.artist);
    if (!k) continue;
    const e = map.get(k) || { name: t.artist, weight: 0, sampleTitle: t.title };
    e.weight += 1;
    map.set(k, e);
  }
  return [...map.values()].sort((a, b) => b.weight - a.weight || a.name.localeCompare(b.name));
}

// 0 = poco conocido, 1 = superventas. Escala log de fans de Deezer (10 fans … 10 M).
const fame = (fans) => Math.min(1, Math.max(0, (Math.log10((fans || 0) + 10) - 1) / 6));

/**
 * Puntúa artistas candidatos a partir de los relacionados de cada semilla.
 * seeds: [{ id, name, weight }]; related: Map(seedId -> [{ id, name, nb_fan, picture_medium }])
 * opts: { popularity: 0..1, newArtistsOnly: boolean }
 */
export function scoreArtists(seeds, related, { popularity = 0.5, newArtistsOnly = true } = {}) {
  const seedIds = new Set(seeds.map((s) => s.id));
  const out = new Map();
  for (const s of seeds) {
    const list = related.get(s.id) || [];
    const w = Math.sqrt(s.weight);
    list.forEach((a, i) => {
      if (newArtistsOnly && seedIds.has(a.id)) return;
      const e = out.get(a.id) || { artist: a, score: 0, because: [] };
      e.score += w * (1 - i / (list.length + 1));
      if (!e.because.includes(s.name)) e.because.push(s.name);
      out.set(a.id, e);
    });
  }
  if (!newArtistsOnly) {
    // Tus propios artistas también entran, para sacar canciones suyas que aún no tienes.
    for (const s of seeds) {
      const e = out.get(s.id) || { artist: { id: s.id, name: s.name, nb_fan: s.nb_fan }, score: 0, because: [] };
      e.score += Math.sqrt(s.weight) * 0.6;
      if (!e.because.includes(s.name)) e.because.unshift(s.name);
      out.set(s.id, e);
    }
  }
  for (const e of out.values()) {
    const f = fame(e.artist.nb_fan);
    e.score *= 0.6 + 0.8 * (popularity * f + (1 - popularity) * (1 - f));
  }
  return [...out.values()].sort((a, b) => b.score - a.score);
}

/**
 * Elige canciones por rondas (la mejor de cada artista, luego la segunda…) para no amontonar.
 * candidates: salida de scoreArtists; tops: Map(artistId -> [deezerTrack])
 * opts: { total, perArtist, blocked: string[], exclude: Set<trackKey> }
 * Devuelve { tracks, dropped: { [categoria]: n } }
 */
export function pickTracks(candidates, tops, { total = 40, perArtist = 2, blocked = [], exclude = new Set() } = {}) {
  const seen = new Set(exclude);
  const dropped = {};
  const queues = candidates.map((c) => {
    const ok = [];
    for (const t of tops.get(c.artist.id) || []) {
      const info = { title: t.title, version: t.title_version, artist: t.artist?.name || c.artist.name, album: t.album?.title };
      if (isBlocked(info, blocked)) {
        for (const cat of classify(info).filter((x) => blocked.includes(x))) dropped[cat] = (dropped[cat] || 0) + 1;
        continue;
      }
      ok.push(t);
    }
    return { c, ok, taken: 0 };
  });
  const tracks = [];
  for (let round = 0; round < perArtist && tracks.length < total; round++) {
    for (const q of queues) {
      if (tracks.length >= total) break;
      while (q.ok.length) {
        const t = q.ok.shift();
        const key = trackKey(t.title, t.artist?.name || q.c.artist.name);
        if (seen.has(key)) continue;
        seen.add(key);
        tracks.push({ track: t, artist: q.c.artist, because: q.c.because, score: q.c.score * (1 - 0.15 * round), key });
        break;
      }
    }
  }
  return { tracks, dropped };
}
