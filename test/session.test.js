import { test } from 'node:test';
import assert from 'node:assert/strict';

const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: (k) => mem.delete(k),
};

const { save, load, clear } = await import('../src/session.js');
const { reroll } = await import('../src/engine.js');

const dz = (id, title, artist) => ({ id, title, title_version: '', duration: 200, preview: 'p.mp3', link: 'l', artist: { name: artist }, album: { title: 'A', cover_medium: 'c.jpg' }, rank: 5, extra: 'x' });

function state() {
  const artist = { id: 7, name: 'Blur', nb_fan: 1000, picture_big: 'big.jpg' };
  const tops = new Map([[7, [dz(1, 'Song 2', 'Blur'), dz(2, 'Parklife', 'Blur'), dz(3, 'Tender', 'Blur')]]]);
  return {
    seedTracks: [{ title: 'Creep', artist: 'Radiohead', uri: 'spotify:track:x' }],
    sourceNames: ['Rock'],
    tracks: [{ track: tops.get(7)[0], artist, because: ['Radiohead'], score: 1, key: 'blur|song 2' }],
    removed: new Set(['blur|song 2']),
    shown: new Set(['blur|song 2']),
    result: { dropped: { live: 2 }, missing: [], seedArtists: 1, usedSeeds: 1, exclude: new Set(['radiohead|creep']), pool: [{ artist, score: 1, because: ['Radiohead'] }], tops },
  };
}

test('guarda y recupera la sesión con Set y Map', () => {
  clear();
  save(state());
  const s = load();
  assert.equal(s.tracks[0].track.title, 'Song 2');
  assert.equal(s.tracks[0].track.extra, undefined); // se guardan solo los campos necesarios
  assert.ok(s.removed.has('blur|song 2'));
  assert.ok(s.result.exclude.has('radiohead|creep'));
  assert.equal(s.result.tops.get(7).length, 3);
  assert.equal(s.seedTracks[0].uri, undefined);
});

test('"Otra tanda" funciona con la sesión recuperada, sin conexión', () => {
  clear();
  save(state());
  const s = load();
  const next = reroll(s.result, { total: 5, perArtist: 3, blocked: [] }, s.shown);
  assert.deepEqual(next.tracks.map((t) => t.track.title), ['Parklife', 'Tender']);
});

test('sin resultados no se guarda nada y load devuelve null', () => {
  clear();
  save({ ...state(), result: null });
  assert.equal(load(), null);
  mem.set('sintonia.session', '{roto');
  assert.equal(load(), null);
});
