// Copia a dist/ solo lo que se publica (sin tests, docs ni servidor local).
import { cpSync, rmSync } from 'node:fs';

const files = ['index.html', 'styles.css', 'sw.js', 'manifest.webmanifest', 'assets', 'src'];
rmSync('dist', { recursive: true, force: true });
for (const f of files) cpSync(f, `dist/${f}`, { recursive: true });
console.log(`dist/ listo: ${files.join(', ')}`);
