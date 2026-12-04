import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summarizeSeeds, scoreArtists, pickTracks } from '../src/rank.js';
import { trackKey } from '../src/filters.js';

const art = (id, name, nb_fan = 100000) => ({ id, name, nb_fan });
const tr = (title, artist, version = '') => ({ title, title_version: version, artist: { name: artist } });

test('summarizeSeeds agrupa por artista y ordena por peso', () => {
  const s = summarizeSeeds([
    { title: 'A', artist: 'Radiohead' }, { title: 'B', artist: 'radiohead' }, { title: 'C', artist: 'Muse' },
  ]);
  assert.equal(s[0].name, 'Radiohead');
  assert.equal(s[0].weight, 2);
  assert.equal(s[1].weight, 1);
});

test('un artista relacionado con varias semillas sube y guarda el porqué', () => {
  const seeds = [{ id: 1, name: 'Radiohead', weight: 4 }, { id: 2, name: 'Muse', weight: 1 }];
  const related = new Map([
    [1, [art(10, 'Jeff Buckley'), art(11, 'Portishead')]],
    [2, [art(11, 'Portishead'), art(12, 'Placebo')]],
  ]);
  const out = scoreArtists(seeds, related);
  assert.equal(out[0].artist.name, 'Portishead');
  assert.deepEqual(out[0].because, ['Radiohead', 'Muse']);
});

test('newArtistsOnly quita a los artistas semilla', () => {
  const seeds = [{ id: 1, name: 'A', weight: 1 }, { id: 2, name: 'B', weight: 1 }];
  const related = new Map([[1, [art(2, 'B'), art(3, 'C')]]]);
  assert.deepEqual(scoreArtists(seeds, related).map((e) => e.artist.id), [3]);
  assert.ok(scoreArtists(seeds, related, { newArtistsOnly: false }).some((e) => e.artist.id === 1));
});

test('popularidad baja favorece artistas con pocos fans', () => {
  const seeds = [{ id: 1, name: 'A', weight: 1 }];
  const related = new Map([[1, [art(2, 'Famoso', 10_000_000), art(3, 'Pequeño', 2_000)]]]);
  assert.equal(scoreArtists(seeds, related, { popularity: 0 })[0].artist.id, 3);
  assert.equal(scoreArtists(seeds, related, { popularity: 1 })[0].artist.id, 2);
});

test('pickTracks reparte por rondas, filtra versiones y excluye lo que ya tienes', () => {
  const cands = [
    { artist: art(1, 'X'), because: ['S'], score: 2 },
    { artist: art(2, 'Y'), because: ['S'], score: 1 },
  ];
  const tops = new Map([
    [1, [tr('Uno (Remix)', 'X'), tr('Uno', 'X'), tr('Dos', 'X'), tr('Tres', 'X')]],
    [2, [tr('Ya la tengo', 'Y'), tr('Cuatro (Live)', 'Y'), tr('Cinco', 'Y')]],
  ]);
  const { tracks, dropped } = pickTracks(cands, tops, {
    total: 10, perArtist: 2, blocked: ['remix', 'live'], exclude: new Set([trackKey('Ya la tengo', 'Y')]),
  });
  assert.deepEqual(tracks.map((t) => t.track.title), ['Uno', 'Cinco', 'Dos']);
  assert.deepEqual(dropped, { remix: 1, live: 1 });
});

test('pickTracks no repite la misma canción con otro sufijo y respeta el total', () => {
  const cands = [{ artist: art(1, 'X'), because: [], score: 1 }];
  const tops = new Map([[1, [tr('Song', 'X'), tr('Song - 2011 Remaster', 'X'), tr('Other', 'X')]]]);
  const { tracks } = pickTracks(cands, tops, { total: 5, perArtist: 3, blocked: [] });
  assert.deepEqual(tracks.map((t) => t.track.title), ['Song', 'Other']);
  assert.equal(pickTracks(cands, tops, { total: 1, perArtist: 3 }).tracks.length, 1);
});
