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
  // Fresh tab-icon URL plus a standard multi-resolution ICO for Safari and fallback requests.
  await fs.copyFile(path.join(directory, 'ideaerp-icon-32-v2.png'), path.join(directory, 'ideaerp-favicon-32-v3.png'));
  const sizes = [16, 32, 48];
  const images = await Promise.all(sizes.map(size => sharp(svg, { density: 600 }).resize(size, size)
    .flatten({ background: '#ffffff' }).ensureAlpha().png().toBuffer()));
  const header = Buffer.alloc(6 + 16 * images.length);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach((image, index) => {
    const entry = 6 + index * 16;
    header[entry] = sizes[index];
    header[entry + 1] = sizes[index];
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(image.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += image.length;
  });
  await fs.writeFile(path.join(directory, 'ideaerp-favicon-v3.ico'), Buffer.concat([header, ...images]));
})().catch(error => { console.error(error); process.exitCode = 1; });
