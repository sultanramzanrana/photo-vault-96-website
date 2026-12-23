import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const svg = fs.readFileSync(path.join(root, 'assets', 'logo.svg'), 'utf8');
const m = svg.match(/data:image\/png;base64,([A-Za-z0-9+/=]+)/);
if (!m) throw new Error('embedded PNG not found in logo.svg');
const png = Buffer.from(m[1], 'base64');
for (const name of ['icon.png', 'adaptive-icon.png', 'splash.png', 'logo.png']) {
  fs.writeFileSync(path.join(root, 'assets', name), png);
}
console.log('Restored PNG assets from logo.svg:', png.length, 'bytes');
