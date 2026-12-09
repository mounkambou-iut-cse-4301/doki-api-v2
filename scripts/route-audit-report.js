// scripts/route-audit-report.js
// Agrège les journaux logs/route-audit/*.jsonl (lecture seule, aucune base de données).
// Usage : node scripts/route-audit-report.js [dossier]   (défaut : logs/route-audit)
// Pour chaque route appelée hors navigateur (= applis mobiles ou autres clients) :
//   none/invalid = appels sans token ou avec token invalide -> NE PAS fermer la route
//   mismatch     = identifiant envoyé différent du token -> NE PAS activer le contrôle de propriété
const fs = require('fs');
const path = require('path');

const dir = path.resolve(process.argv[2] || path.join('logs', 'route-audit'));
if (!fs.existsSync(dir)) {
  console.error(`Dossier introuvable : ${dir}`);
  process.exit(1);
}

const stats = new Map();
for (const file of fs
  .readdirSync(dir)
  .filter((f) => f.endsWith('.jsonl'))
  .sort()) {
  for (const line of fs
    .readFileSync(path.join(dir, file), 'utf8')
    .split('\n')) {
    if (!line.trim()) continue;
    let e;
    try {
      e = JSON.parse(line);
    } catch {
      continue;
    }
    const key = `${e.method} ${e.route}`;
    const s = stats.get(key) || {
      total: 0,
      browser: 0,
      other: 0,
      none: 0,
      invalid: 0,
      valid: 0,
      mismatch: 0,
      types: new Set(),
    };
    s.total++;
    s[e.client]++;
    if (e.client === 'other') {
      if (e.auth === 'none') s.none++;
      else if (e.auth === 'invalid') s.invalid++;
      else if (e.auth === 'valid') s.valid++;
      if (e.idCheck === 'mismatch') s.mismatch++;
    }
    if (e.userType) s.types.add(e.userType);
    stats.set(key, s);
  }
}

const rows = [...stats.entries()].sort((a, b) => a[0].localeCompare(b[0]));
console.log(
  [
    'route',
    'total',
    'navigateur',
    'autre',
    'autre_sans_token',
    'autre_token_invalide',
    'autre_valide',
    'mismatch',
    'verdict',
    'userTypes',
  ].join('\t'),
);
for (const [key, s] of rows) {
  let verdict = 'aucun appel hors navigateur';
  if (s.other > 0) {
    verdict =
      s.none + s.invalid > 0
        ? 'GARDER OUVERTE (appels sans token)'
        : 'fermable (token toujours valide)';
    if (s.mismatch > 0) verdict += ' / propriété: NON';
  }
  console.log(
    [
      key,
      s.total,
      s.browser,
      s.other,
      s.none,
      s.invalid,
      s.valid,
      s.mismatch,
      verdict,
      [...s.types].join(','),
    ].join('\t'),
  );
}
