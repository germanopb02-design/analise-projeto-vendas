const fs = require('fs');
const path = require('path');

const LOG_DIR = path.join(__dirname, '..', '..', 'logs');
const MAX_BYTES = 5 * 1024 * 1024; // 5 MB por arquivo diario
const LEVELS = ['info', 'success', 'warn', 'error', 'fatal'];

function pad(n) {
  return String(n).padStart(2, '0');
}

function ms(d) {
  return String(d.getMilliseconds()).padStart(3, '0');
}

function levelOf(data) {
  const raw = String((data && (data.type || data.level)) || 'info').toLowerCase();
  if (raw === 'warning') return 'warn';
  if (raw === 'fatal' || raw === 'critical') return 'fatal';
  return LEVELS.includes(raw) ? raw : 'info';
}

function rotateIfNeeded(file) {
  try {
    if (fs.statSync(file).size > MAX_BYTES) {
      fs.renameSync(file, file + '.1');
    }
  } catch (e) {
    // arquivo ainda nao existe
  }
}

const _pending = [];
let _flushTimer = null;

function flushPending() {
  if (_flushTimer) { clearTimeout(_flushTimer); _flushTimer = null; }
  if (!_pending.length) return;
  const byFile = new Map();
  for (const { file, line } of _pending.splice(0)) {
    byFile.set(file, (byFile.get(file) || '') + line);
  }
  try {
    fs.mkdirSync(LOG_DIR, { recursive: true });
    for (const [file, content] of byFile) {
      rotateIfNeeded(file);
      fs.appendFile(file, content, 'utf8', () => {});
    }
  } catch (e) {
    // Nunca interromper o app por falha de escrita de log.
  }
}

process.on('exit', () => {
  // Derruba o que restou pendente de forma síncrona ao fechar o processo.
  for (const { file, line } of _pending.splice(0)) {
    try {
      fs.mkdirSync(LOG_DIR, { recursive: true });
      rotateIfNeeded(file);
      fs.appendFileSync(file, line, 'utf8');
    } catch (e) {}
  }
});

// Registra um evento: grava em logs/dispatcher-AAAA-MM-DD.log e retorna
// o payload normalizado para a UI (timestamp HH:MM:SS.mmm).
function record(data = {}) {
  const d = new Date();
  const level = levelOf(data);
  const moduleName = String(data.module || data.origin || '').trim().slice(0, 40);
  const message = String(data.message || data.text || '').trim();
  let details = '';
  if (data.details !== undefined && data.details !== null) {
    try {
      details = ' ' + JSON.stringify(data.details);
    } catch (e) {
      details = ' ' + String(data.details);
    }
  }

  const fileTime = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ` +
    `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${ms(d)}`;
  const day = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const uiTime = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${ms(d)}`;

  const line = `${fileTime} [${level.toUpperCase()}]${moduleName ? ` [${moduleName}]` : ''} ${message}${details}`;

  // Escrita em lote: mkdirSync+statSync+appendFileSync por linha bloqueava o
  // main em rajadas de log. Acumula e grava assíncrono a cada 1s (ou no exit).
  _pending.push({ file: path.join(LOG_DIR, `dispatcher-${day}.log`), line: line + '\n' });
  if (!_flushTimer) _flushTimer = setTimeout(flushPending, 1000);

  const entry = {
    timestamp: uiTime,
    message: moduleName ? `[${moduleName}] ${message}` : message,
    type: level,
    module: moduleName || undefined
  };
  // Dossiê forense (WARN/ERROR/FATAL): viaja com a entrada até a UI para
  // expandir/copiar/exportar — já sanitizado na origem (forensicLogger).
  if (data.forensic && typeof data.forensic === 'object') entry.forensic = data.forensic;
  if (typeof data.dossierText === 'string' && data.dossierText) entry.dossierText = data.dossierText.slice(0, 60000);
  return entry;
}

module.exports = { record, LOG_DIR };
