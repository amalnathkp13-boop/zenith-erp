// Rasterize the approved diamond for browsers and home screens. Requires sharp.
const fs = require('node:fs/promises');
const path = require('node:path');
const sharp = require('sharp');
const directory = path.resolve(__dirname, '../../../component/zenith-erp-app/screen/zenithstatic/img');
(async () => {
  const svg = await fs.readFile(path.join(directory, 'ideaerp-icon.svg'));
  for (const size of [32, 180, 192, 512]) {
    // Opaque white canvas, with the home-screen mark inside Android's maskable safe area.
    const markSize = size === 32 ? size : Math.round(size * 0.8);
    const mark = await sharp(svg, { density: 600 }).resize(markSize, markSize).png().toBuffer();
    await sharp({ create: { width: size, height: size, channels: 3, background: '#ffffff' } })
      .composite([{ input: mark, gravity: 'centre' }]).png()
      .toFile(path.join(directory, `ideaerp-icon-${size}-v2.png`));
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
