const fs = require('fs');
const path = require('path');

// 1. Read keys defined in translations.ts
const transContent = fs.readFileSync(path.join(__dirname, '../src/i18n/translations.ts'), 'utf8');
const definedKeys = new Set();
const keyRegex = /'([a-zA-Z0-9._-]+)':/g;
let match;
while ((match = keyRegex.exec(transContent)) !== null) {
  definedKeys.add(match[1]);
}
console.log('Total keys in translations.ts:', definedKeys.size);

// 2. Scan all tsx/ts files for t('...')
function walk(dir) {
  let files = [];
  for (const f of fs.readdirSync(dir)) {
    const full = path.join(dir, f);
    if (fs.statSync(full).isDirectory()) {
      files = files.concat(walk(full));
    } else if (f.endsWith('.tsx') || f.endsWith('.ts')) {
      files.push(full);
    }
  }
  return files;
}

const allFiles = walk(path.join(__dirname, '../src'));
const usedKeys = new Map();

for (const file of allFiles) {
  if (file.includes('translations.ts')) continue;
  const content = fs.readFileSync(file, 'utf8');
  // Simple regex to match t('some.key'
  const simpleTRegex = /t\(\s*['"]([a-zA-Z0-9._-]+)['"]/g;
  let m;
  while ((m = simpleTRegex.exec(content)) !== null) {
    const key = m[1];
    if (!usedKeys.has(key)) {
      usedKeys.set(key, []);
    }
    usedKeys.get(key).push(path.relative(path.join(__dirname, '..'), file));
  }
}

console.log('Total unique keys used in t():', usedKeys.size);

const missingKeys = [];
for (const [key, files] of usedKeys.entries()) {
  if (!definedKeys.has(key)) {
    missingKeys.push({ key, files });
  }
}

console.log(`Missing keys count (${missingKeys.length}):`);
for (const m of missingKeys) {
  console.log(`- ${m.key} (used in ${m.files.join(', ')})`);
}
