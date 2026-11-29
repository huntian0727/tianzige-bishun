import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const wwwDir = path.join(rootDir, 'www');
const vendorDir = path.join(wwwDir, 'vendor');
const dataOutDir = path.join(wwwDir, 'data');
const androidAssetsDir = path.join(rootDir, 'android', 'app', 'src', 'main', 'assets', 'www');

const BUCKET_COUNT = 64;

fs.mkdirSync(vendorDir, { recursive: true });
fs.mkdirSync(dataOutDir, { recursive: true });

// 1. Copy vendor JS bundles (100% offline, zero CDN)
fs.copyFileSync(
  path.join(rootDir, 'node_modules', 'hanzi-writer', 'dist', 'hanzi-writer.min.js'),
  path.join(vendorDir, 'hanzi-writer.min.js')
);
fs.copyFileSync(
  path.join(rootDir, 'node_modules', 'pinyin-pro', 'dist', 'index.js'),
  path.join(vendorDir, 'pinyin-pro.min.js')
);

// 2. Pack hanzi-writer-data into 64 compact JSON buckets
const srcDataDir = path.join(rootDir, 'node_modules', 'hanzi-writer-data');
const allFiles = fs.readdirSync(srcDataDir);
const buckets = Array.from({ length: BUCKET_COUNT }, () => ({}));

let charCount = 0;
for (const file of allFiles) {
  if (!file.endsWith('.json') || file === 'all.json' || file === 'package.json') continue;
  const charName = file.slice(0, -5);
  // Single Chinese character files only
  const chars = Array.from(charName);
  if (chars.length !== 1) continue;

  const ch = chars[0];
  const code = ch.codePointAt(0);
  const bucketIdx = code % BUCKET_COUNT;

  const raw = JSON.parse(fs.readFileSync(path.join(srcDataDir, file), 'utf8'));
  if (!raw || !Array.isArray(raw.strokes)) continue;

  // Keep only fields needed by HanziWriter + breakdown grid
  const compact = {
    strokes: raw.strokes,
    medians: raw.medians,
  };
  if (Array.isArray(raw.radStrokes)) {
    compact.radStrokes = raw.radStrokes;
  }

  buckets[bucketIdx][ch] = compact;
  charCount++;
}

let totalBytes = 0;
for (let i = 0; i < BUCKET_COUNT; i++) {
  const outName = `b${String(i).padStart(2, '0')}.json`;
  const jsonStr = JSON.stringify(buckets[i]);
  totalBytes += Buffer.byteLength(jsonStr, 'utf8');
  fs.writeFileSync(path.join(dataOutDir, outName), jsonStr, 'utf8');
}

console.log(`Packed ${charCount} Chinese characters into ${BUCKET_COUNT} buckets (${(totalBytes / 1024 / 1024).toFixed(2)} MB uncompressed).`);

// 3. Mirror www/ into android/app/src/main/assets/www/
function copyDirSync(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirSync(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

fs.rmSync(androidAssetsDir, { recursive: true, force: true });
copyDirSync(wwwDir, androidAssetsDir);
console.log(`Synced offline web assets to ${androidAssetsDir}`);
