// Auditoria somente-leitura dos links de grupo de Vendas.
// Cruza data/group-links.json com group-configs.json e grava um relatório
// estruturado em logs/group-links-audit-<timestamp>.{json,md}.
// Uso: node scripts/audit-group-links.js   (respeita WHATSAPP_MULTI_DATA_DIR)
const fs = require('fs');
const path = require('path');

const DATA_DIR = process.env.WHATSAPP_MULTI_DATA_DIR || path.join(__dirname, '..', 'data');
const ROOT = path.join(__dirname, '..');
const LOGS_DIR = path.join(ROOT, 'logs');

const COMMUNITY_RE = /comunidade|community/i;
const TRANSIENT_RE = /invite-not-resolved|verifica[çc][ãa]o pendente|sem sess|timeout|timed out|invite-api-not-found|no-require|store-timeout/i;
const INVALID_RE = /inválid|invalid|expirad|expired|revogad|revoked|redefinid|resetad|não pode entrar|can't join|cannot join|link de convite/i;
const GOOD_STATUSES = new Set(['available', 'approval', 'no-send', 'connected']);

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return fallback; }
}

function auditGroupLinks() {
  const linksAll = readJson(path.join(DATA_DIR, 'group-links.json'), {});
  const links = Object.values(linksAll.vendas || {});
  const groupConfigs = readJson(path.join(DATA_DIR, 'group-configs.json'), {});
  const configJids = new Set(Object.keys((groupConfigs.vendas || {})));

  const byStatus = {};
  const communitySuspects = [];
  const unnamed = [];
  const contradictions = [];
  const transientStuck = [];

  links.forEach(l => {
    byStatus[l.status] = (byStatus[l.status] || 0) + 1;
    const text = `${l.subject || ''} ${l.reason || ''} ${(l.sources || []).join(' ')}`;
    const community = !!l.community || COMMUNITY_RE.test(text);
    if (community) communitySuspects.push({ code: l.code, subject: l.subject || '', status: l.status, flag: !!l.community });
    if (!l.subject || l.subject === 'Grupo sem nome') unnamed.push({ code: l.code, status: l.status, reason: (l.reason || '').slice(0, 120) });
    // Contradição: status bom mas motivo sugere falha transitória, ou
    // "Grupo sem nome"/invite-not-resolved convive com status válido.
    if (GOOD_STATUSES.has(l.status) && TRANSIENT_RE.test(l.reason || '')) {
      contradictions.push({ code: l.code, status: l.status, subject: l.subject || '', reason: (l.reason || '').slice(0, 120) });
    }
    if (l.status === 'inactive' && TRANSIENT_RE.test(l.reason || '') && !INVALID_RE.test(l.reason || '')) {
      transientStuck.push({ code: l.code, subject: l.subject || '', reason: (l.reason || '').slice(0, 120) });
    }
    // Vínculo com grupo já no catálogo local.
    if (l.jid && configJids.has(l.jid)) {
      l.__inCatalog = true;
    }
  });

  const catalogLinked = links.filter(l => l.jid && configJids.has(l.jid))
    .map(l => ({ code: l.code, jid: l.jid, subject: l.subject || '', status: l.status }));

  return {
    generatedAt: new Date().toISOString(),
    total: links.length,
    byStatus,
    communitySuspects,
    unnamed,
    contradictions,
    transientStuck,
    catalogLinked,
    noSend: links.filter(l => l.status === 'no-send').map(l => ({ code: l.code, subject: l.subject || '', size: l.size || 0 })),
    links: links.map(l => ({
      code: l.code, link: l.link, subject: l.subject || '', size: l.size || 0,
      jid: l.jid || '', status: l.status, community: !!l.community,
      reason: (l.reason || '').slice(0, 200), sources: l.sources || [],
      firstSeen: l.firstSeen || '', lastSeen: l.lastSeen || ''
    }))
  };
}

function reportMarkdown(r) {
  const lines = [];
  lines.push(`# Auditoria de links de grupos — ${r.generatedAt}`);
  lines.push('');
  lines.push(`Total: **${r.total}** links`);
  lines.push('');
  lines.push('## Status');
  Object.entries(r.byStatus).sort().forEach(([k, v]) => lines.push(`- ${k}: ${v}`));
  lines.push('');
  lines.push(`## Indícios de comunidade (${r.communitySuspects.length})`);
  r.communitySuspects.forEach(c => lines.push(`- \`${c.code}\` ${c.subject || '(sem nome)'} — ${c.status}${c.flag ? ' [flag community]' : ''}`));
  lines.push('');
  lines.push(`## "Grupo sem nome" / sem título (${r.unnamed.length})`);
  r.unnamed.forEach(u => lines.push(`- \`${u.code}\` ${u.status} — ${(u.reason || '').slice(0, 100)}`));
  lines.push('');
  lines.push(`## Contradições (status válido + motivo de falha) (${r.contradictions.length})`);
  r.contradictions.forEach(c => lines.push(`- \`${c.code}\` ${c.status} ${c.subject || ''} — ${c.reason}`));
  lines.push('');
  lines.push(`## Inativos com motivo transitório (candidatos a revalidação) (${r.transientStuck.length})`);
  r.transientStuck.forEach(t => lines.push(`- \`${t.code}\` ${t.subject || ''} — ${t.reason}`));
  lines.push('');
  lines.push(`## Vínculo com catálogo de grupos (${r.catalogLinked.length})`);
  r.catalogLinked.forEach(c => lines.push(`- \`${c.code}\` ${c.jid} ${c.subject || ''} — ${c.status}`));
  lines.push('');
  lines.push(`## no-send (${r.noSend.length})`);
  r.noSend.forEach(n => lines.push(`- ${n.subject || n.code} (${n.size} membros)`));
  lines.push('');
  return lines.join('\n');
}

function writeReport(report, logsDir = LOGS_DIR) {
  fs.mkdirSync(logsDir, { recursive: true });
  const stamp = report.generatedAt.replace(/[:.]/g, '-');
  const jsonPath = path.join(logsDir, `group-links-audit-${stamp}.json`);
  const mdPath = path.join(logsDir, `group-links-audit-${stamp}.md`);
  fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2), 'utf8');
  fs.writeFileSync(mdPath, reportMarkdown(report), 'utf8');
  return { jsonPath, mdPath };
}

if (require.main === module) {
  const report = auditGroupLinks();
  const { jsonPath, mdPath } = writeReport(report);
  console.log(`Auditoria: ${report.total} links — ${JSON.stringify(report.byStatus)}`);
  console.log(`Comunidade: ${report.communitySuspects.length} | sem nome: ${report.unnamed.length} | contradições: ${report.contradictions.length} | transitórios presos: ${report.transientStuck.length}`);
  console.log(`Relatório: ${mdPath}`);
}

module.exports = { auditGroupLinks, writeReport, reportMarkdown };
