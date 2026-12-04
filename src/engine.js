import { dz, mapLimit } from './deezer.js';
import { normalize, trackKey } from './filters.js';
import { summarizeSeeds, scoreArtists, pickTracks } from './rank.js';

const clean = (s) => String(s).replace(/"/g, '');

async function resolveArtist(seed) {
  const want = normalize(seed.name);
  const byTrack = await dz('/search', { q: `artist:"${clean(seed.name)}" track:"${clean(seed.sampleTitle)}"`, limit: 5 });
  const hit = byTrack?.data?.find((t) => normalize(t.artist?.name) === want);
  if (hit) return hit.artist;
  const byName = await dz('/search/artist', { q: clean(seed.name), limit: 5 });
  return byName?.data?.find((a) => normalize(a.name) === want) || null;
}

/**
 * Busca canciones parecidas a las semilla.
 * seedTracks: [{ title, artist }]
 * opts: { total, perArtist, popularity, newArtistsOnly, blocked, maxSeedArtists }
 * onProgress({ phase, done, total })
 */
export async function discover(seedTracks, opts, onProgress = () => {}, signal) {
  const exclude = new Set(seedTracks.map((t) => trackKey(t.title, t.artist)));
  const seedsAll = summarizeSeeds(seedTracks);
  const seeds = seedsAll.slice(0, opts.maxSeedArtists || 30);

  let done = 0;
  const step = (phase, total) => () => onProgress({ phase, done: ++done, total });

  done = 0;
  const tickA = step('artists', seeds.length);
  const resolved = await mapLimit(seeds, 6, async (s) => {
    const a = await resolveArtist(s).finally(tickA);
    return a && { id: a.id, name: s.name, weight: s.weight, nb_fan: a.nb_fan };
  }, signal);
  const found = resolved.filter(Boolean);
  const missing = seeds.filter((_, i) => !resolved[i]).map((s) => s.name);
  if (!found.length) throw new Error('No encontramos a ninguno de tus artistas en el catálogo. Prueba con otra lista.');

  done = 0;
  const tickR = step('related', found.length);
  const relLists = await mapLimit(found, 6, (s) => dz(`/artist/${s.id}/related`, { limit: 25 }).finally(tickR), signal);
  const related = new Map(found.map((s, i) => [s.id, relLists[i]?.data || []]));

  const candidates = scoreArtists(found, related, opts);
  const need = Math.min(90, Math.ceil((opts.total / opts.perArtist) * 1.8) + 10);
  const pool = candidates.slice(0, need);

  done = 0;
  const tickT = step('tracks', pool.length);
  const topLists = await mapLimit(pool, 6, (c) => dz(`/artist/${c.artist.id}/top`, { limit: 20 }).finally(tickT), signal);
  const tops = new Map(pool.map((c, i) => [c.artist.id, topLists[i]?.data || []]));

  const picked = pickTracks(pool, tops, { ...opts, exclude });
  return { ...picked, pool, tops, exclude, seedArtists: seedsAll.length, usedSeeds: found.length, missing };
}

/** Otra tanda con lo ya descargado, sin repetir lo mostrado. */
export function reroll(result, opts, shownKeys) {
  const exclude = new Set([...result.exclude, ...shownKeys]);
  return pickTracks(result.pool, result.tops, { ...opts, exclude });
}
