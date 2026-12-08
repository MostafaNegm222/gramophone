// Marks the hosted (static) build so the client never probes the missing API.
import { readFileSync, writeFileSync } from 'node:fs';
const f = 'dist/gramophone/browser/index.html';
const html = readFileSync(f, 'utf8');
if (html.includes('__GRAMO_STATIC__')) process.exit(0);
writeFileSync(f, html.replace('</head>', '<script>window.__GRAMO_STATIC__=true</script></head>'));
console.log('[mark-static] marked', f);
