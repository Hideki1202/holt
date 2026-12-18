// Renders resources/icon.svg to the PNG electron-builder turns into .ico/.icns/Linux icons.
// Run with: npm run icons -w @holt/desktop
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';

const resources = join(dirname(fileURLToPath(import.meta.url)), '..', 'resources');
const svg = readFileSync(join(resources, 'icon.svg'));

for (const size of [1024, 512, 256]) {
  const png = new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render().asPng();
  const name = size === 1024 ? 'icon.png' : `icon-${size}.png`;
  writeFileSync(join(resources, name), png);
  console.log(`wrote resources/${name}`);
}
