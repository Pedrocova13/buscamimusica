# Sintonía — plan

**Objetivo:** subir canciones favoritas (Spotify), recibir canciones parecidas que sean versiones originales (sin remixes, directos, sped up, karaoke…), y llevarlas a Spotify.

## Restricciones comprobadas (dic. 2026)
- Spotify cerró `recommendations`, `related-artists` y `audio-features` para apps nuevas (27-nov-2024). No sirven para recomendar.
- Modo desarrollador de Spotify (feb. 2026): el dueño de la app necesita Premium, máx. 5 usuarios, `GET /search` con `limit` máx. 10, rutas nuevas `GET/POST /playlists/{id}/items` y `POST /me/playlists`. `GET /playlists/{id}/items` solo funciona con playlists propias o colaborativas.
- Deezer API pública: sin clave, sin CORS → JSONP (`output=jsonp`). Límite ~50 peticiones / 5 s. Da artistas relacionados, top canciones, ISRC y preescuchas de 30 s.

## Arquitectura
Web estática sin build (HTML + módulos ES), sin servidor propio. Estado en `localStorage`.

| Archivo | Responsabilidad |
|---|---|
| `index.html`, `styles.css` | Interfaz en 4 pasos |
| `src/filters.js` | Detectar remixes/directos/etc. y normalizar títulos (puro, con tests) |
| `src/parse.js` | Leer CSV de Exportify, CSV genérico y texto "Artista - Canción" (puro, con tests) |
| `src/rank.js` | Puntuar artistas y elegir canciones (puro, con tests) |
| `src/deezer.js` | JSONP con cola y límite de ritmo |
| `src/engine.js` | Orquesta: semillas → artistas Deezer → relacionados → top tracks → filtro → ranking |
| `src/spotify.js` | OAuth PKCE opcional, leer playlists/me gusta, buscar por ISRC, crear playlist |
| `src/app.js` | UI y estado |

## Pasos de la UI
1. **Tu música:** conectar Spotify (opcional) · subir CSV · pegar texto.
2. **Afinar:** cuántas canciones, canciones por artista, incluir o no artistas que ya escuchas, popular ↔ desconocido, filtros por tipo.
3. **Descubrir:** tarjetas con portada, preescucha 30 s, "porque escuchas X", quitar/guardar.
4. **A Spotify:** crear playlist directa (si hay conexión) · CSV para TuneMyMusic/Soundiiz · copiar lista.

## Tests
`node --test test/` sobre filters, parse y rank.
