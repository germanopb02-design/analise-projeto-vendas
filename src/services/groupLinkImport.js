// Parser de importação em lote de links de convite de grupo.
// Aceita 1 link por linha, linhas vazias, texto solto e até vários links
// na mesma linha — extrai e normaliza cada https://chat.whatsapp.com/<id>.
const INVITE_RE = /https?:\/\/chat\.whatsapp\.com\/([A-Za-z0-9_-]+)[^\s<>"']*/gi;

function parseGroupLinks(text) {
  const valid = [];
  const seen = new Set();
  let duplicates = 0;
  let invalidLines = 0;
  const lines = String(text == null ? '' : text).split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue; // linhas vazias/espaços são ignoradas
    const matches = [...line.matchAll(INVITE_RE)];
    if (!matches.length) { invalidLines++; continue; }
    for (const m of matches) {
      const code = String(m[1] || '').trim();
      if (!code) continue;
      if (seen.has(code)) { duplicates++; continue; }
      seen.add(code);
      valid.push({ code, link: `https://chat.whatsapp.com/${code}` });
    }
  }
  return { valid, invalidLines, duplicates };
}

module.exports = { parseGroupLinks };
