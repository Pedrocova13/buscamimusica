import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify, normalize, trackKey, ALL_CATEGORIES, DEFAULT_BLOCKED } from '../src/filters.js';

const cats = (title, version = '', artist = 'Artista', album = '') => classify({ title, version, artist, album });

test('título original no se marca', () => {
  assert.deepEqual(cats('Creep'), []);
  assert.deepEqual(cats('Live Forever', '', 'Oasis'), []);           // "live" fuera de paréntesis es parte del nombre
  assert.deepEqual(cats('Mix Tape'), []);
  assert.deepEqual(cats('Cover Me Up', '', 'Jason Isbell'), []);
  assert.deepEqual(cats('Instrumental Dreams'), []);
});

test('remixes', () => {
  assert.ok(cats('Blinding Lights (Chromatics Remix)').includes('remix'));
  assert.ok(cats('Song - RMX').includes('remix'));
  assert.ok(cats('Levels', 'Skrillex Remix').includes('remix'));
  assert.ok(cats('One More Time - Mashup').includes('remix'));
  assert.ok(cats('Midnight City (Club Mix)').includes('remix'));
});

test('directos', () => {
  assert.ok(cats('Creep (Live)').includes('live'));
  assert.ok(cats('Yellow - Live at Glastonbury 2016').includes('live'));
  assert.ok(cats('De música ligera (En Vivo)').includes('live'));
  assert.ok(cats('About a Girl', 'MTV Unplugged').includes('live'));
  assert.ok(cats('Fluorescent Adolescent [Spotify Sessions]').includes('live'));
});

test('acústicas', () => {
  assert.ok(cats('Mr. Brightside (Acoustic)').includes('acoustic'));
  assert.ok(cats('Corazón (Versión Acústica)').includes('acoustic'));
  assert.ok(cats('Halo - Piano Version').includes('acoustic'));
});

test('sped up, slowed y nightcore aunque no estén entre paréntesis', () => {
  assert.ok(cats('Die For You sped up').includes('speed'));
  assert.ok(cats('Snowfall (Slowed + Reverb)').includes('speed'));
  assert.ok(cats('Song nightcore').includes('speed'));
  assert.ok(cats('Song (8D Audio)').includes('speed'));
});

test('covers, karaoke y tributos, también por nombre de artista', () => {
  assert.ok(cats('Wonderwall (Karaoke Version)').includes('cover'));
  assert.ok(cats('Wonderwall', '', 'The Hit Crew').includes('cover'));
  assert.ok(cats('Creep', '', 'Vitamin String Quartet').includes('cover'));
  assert.ok(cats('Smells Like Teen Spirit (Originally Performed by Nirvana)').includes('cover'));
  assert.ok(cats('Hello', '', 'Adele Tribute Band').includes('cover'));
  assert.ok(cats('Song', '', 'Rockabye Baby!').includes('cover'));
});

test('instrumentales, demos y ediciones', () => {
  assert.ok(cats('Song (Instrumental)').includes('instrumental'));
  assert.ok(cats('Song - A Cappella').includes('instrumental'));
  assert.ok(cats('Song (Demo)').includes('demo'));
  assert.ok(cats('Song (Alternate Take)').includes('demo'));
  assert.ok(cats('Song (Radio Edit)').includes('edit'));
  assert.ok(cats('Song - Extended').includes('edit'));
  assert.ok(cats("Love Story (Taylor's Version)").includes('edit'));
});

test('remasterizadas tienen categoría propia', () => {
  assert.deepEqual(cats('Heroes - 2017 Remaster'), ['remaster']);
  assert.deepEqual(cats('Heroes (Remasterizado)'), ['remaster']);
  assert.deepEqual(cats('Miracle Of Love', '(Remastered Version)'), ['remaster']);
});

test('etiquetas que significan "la original" no se bloquean', () => {
  assert.deepEqual(cats('Loser Kid', '(Album Version)'), []);
  assert.deepEqual(cats('Forever', '(Album Version Explicit)'), []);
  assert.deepEqual(cats('Strobe (Original Mix)'), []);
  assert.deepEqual(cats('Song - Single Version'), []);
  assert.ok(cats('She Will Be Loved', '(Radio Mix)').includes('remix'));
  assert.ok(cats('Girls Like You', '(Cardi B Version)').includes('edit'));
});

test('remaster no está bloqueado por defecto y el resto sí', () => {
  assert.ok(!DEFAULT_BLOCKED.includes('remaster'));
  for (const c of ALL_CATEGORIES.map((c) => c.id).filter((id) => id !== 'remaster')) {
    assert.ok(DEFAULT_BLOCKED.includes(c), c);
  }
});

test('normalize quita acentos, paréntesis, feat y sufijos', () => {
  assert.equal(normalize('Corazón Partío (feat. Alguien) - Remastered'), 'corazon partio');
  assert.equal(normalize('  HELLO,   World!! '), 'hello world');
  assert.equal(normalize('Song [Live] ft. X'), 'song');
});

test('trackKey usa el artista principal', () => {
  assert.equal(trackKey('Creep - Remastered', 'Radiohead, Someone'), 'radiohead|creep');
  assert.equal(trackKey('Creep', 'radiohead'), trackKey('CREEP (Live)', 'Radiohead'));
});
