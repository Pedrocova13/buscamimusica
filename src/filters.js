// Detecta versiones que no son la grabación original (remixes, directos, sped up…).
// Las palabras ambiguas ("live", "mix", "cover") solo cuentan dentro de paréntesis,
// corchetes o tras " - ", para no descartar canciones como "Live Forever".

export const ALL_CATEGORIES = [
  { id: 'remix', label: 'Remixes y mashups' },
  { id: 'live', label: 'Directos y sesiones' },
  { id: 'acoustic', label: 'Acústicas y al piano' },
  { id: 'speed', label: 'Sped up, slowed y nightcore' },
  { id: 'cover', label: 'Covers, karaoke y tributos' },
  { id: 'instrumental', label: 'Instrumentales y a cappella' },
  { id: 'demo', label: 'Demos y tomas alternativas' },
  { id: 'edit', label: 'Radio edits y otras versiones' },
  { id: 'remaster', label: 'Remasterizadas' },
];

export const DEFAULT_BLOCKED = ALL_CATEGORIES.map((c) => c.id).filter((id) => id !== 'remaster');

// Se buscan en todo el título y el artista.
const ANYWHERE = {
  remix: /\b(remix(es|ed)?|rmx|mash-?up|bootleg)\b/,
  speed: /\b(sped up|speed up|super slowed|slowed|reverb|nightcore|daycore|8d( audio)?)\b/,
  cover: /\b(karaoke|tribute|originally performed|made famous|in the style of)\b/,
};

// Solo dentro de la parte "etiqueta" del título.
const IN_TAGS = {
  remix: /\b(mix|rework|re-?edit|flip|vip|dub)\b/,
  live: /\b(live|en vivo|en directo|ao vivo|dal vivo|unplugged|sessions?|concert|concierto|bbc)\b/,
  acoustic: /\b(acoustic|acustica|acustico|stripped|piano version|version piano|orchestral|symphonic|sinfonico|unplugged version)\b/,
  cover: /\b(cover|covered)\b/,
  instrumental: /\b(instrumental|a ?cappella|acapella|karaoke version)\b/,
  demo: /\b(demo|rough|early version|alternate|alt\.? (take|version)|outtake|rehearsal|work ?tape|take \d+)\b/,
  edit: /\b(edit|extended|radio|version|versions|versio|clean)\b/,
  remaster: /\b(remaster(ed)?|remasterizad[oa]|deluxe|anniversary|aniversario|mono|stereo)\b/,
};

const COVER_ARTISTS =
  /\b(karaoke|tribute|made famous|originally performed|cover band|covers band|in the style of|lullaby|lullabies|rockabye baby|vitamin string quartet|8-?bit|the hit crew|piano tribute|music box|nightcore|sped up|slowed)\b/;

const strip = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');

function tagText(title, version, album) {
  const t = strip(title);
  const tags = [...t.matchAll(/[([]([^)\]]*)[)\]]/g)].map((m) => m[1]);
  const dash = t.split(/\s+[-–—]\s+/).slice(1);
  // Estas etiquetas significan "la de siempre": no deben contar como otra versión.
  return [...tags, ...dash, strip(version)]
    .join(' | ')
    .replace(/\b(album|original|single|lp) version( explicit)?\b|\boriginal mix\b|\bexplicit\b/g, ' ');
}

/** Devuelve las categorías de "no original" que encajan con la canción. */
export function classify({ title, version = '', artist = '', album = '' }) {
  const whole = `${strip(title)} | ${strip(version)}`;
  const tags = tagText(title, version, album);
  const art = strip(artist);
  const found = new Set();
  for (const [cat, re] of Object.entries(ANYWHERE)) if (re.test(whole)) found.add(cat);
  for (const [cat, re] of Object.entries(IN_TAGS)) if (re.test(tags)) found.add(cat);
  if (COVER_ARTISTS.test(art)) found.add('cover');
  // "Acoustic version" o "Live version" no son además una "edit".
  const others = [...found].filter((c) => c !== 'edit');
  if (found.has('edit') && others.length && !/\b(edit|extended|radio|single|album|clean)\b/.test(tags)) found.delete('edit');
  if (found.has('cover') && /karaoke version/.test(tags)) found.delete('instrumental');
  return [...found];
}

export function isBlocked(track, blocked) {
  return classify(track).some((c) => blocked.includes(c));
}

/** Título comparable: sin acentos, paréntesis, "feat." ni sufijos tras " - ". */
export function normalize(s) {
  return strip(s)
    .replace(/[([][^)\]]*[)\]]/g, ' ')
    .split(/\s+[-–—]\s+/)[0]
    .replace(/\s(feat|ft|featuring|con|with)\.?\s.*$/, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export const primaryArtist = (artist) => String(artist || '').split(/,|;| & | x | feat\.? /i)[0].trim();

export const trackKey = (title, artist) => `${normalize(primaryArtist(artist))}|${normalize(title)}`;
