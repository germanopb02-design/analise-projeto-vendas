const XLSX = require('xlsx');

const WEEK_KEYS = ['domingo', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado'];

function normalizeHeader(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .trim();
}

const COLUMN_ALIASES = {
  loja: 'loja',
  categoria: 'categoria',
  cidade: 'cidade',
  numero: 'numero',
  telefone: 'numero',
  celular: 'numero',
  whatsapp: 'numero',
  segunda: 'segunda',
  terca: 'terca',
  quarta: 'quarta',
  quinta: 'quinta',
  sexta: 'sexta',
  sabado: 'sabado',
  domingo: 'domingo'
};

function cleanCell(value) {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function cleanStoreName(value) {
  const text = cleanCell(value);
  if (!text) return '';
  if (/^[\p{P}\p{S}\s]+$/u.test(text)) return '';
  if (/^(n\/?a|sem nome|sem nome fantasia|-)$/i.test(text)) return '';
  return text;
}

function normalizePhone(raw) {
  let digits = String(raw || '').replace(/\D/g, '');
  if (digits.startsWith('0')) digits = digits.slice(1);
  if ((digits.length === 10 || digits.length === 11) && !digits.startsWith('55')) {
    digits = '55' + digits;
  }
  if (digits.length < 10 || digits.length > 15) return '';
  return digits;
}

function cellToString(value) {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  if (typeof value === 'number' && String(value).includes('.')) {
    // horario serial do Excel (ex.: 0.5 = 12:00)
    const totalMinutes = Math.round(value * 24 * 60);
    const h = Math.floor(totalMinutes / 60) % 24;
    const m = totalMinutes % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }
  return String(value).trim();
}

function parseWorkbook(buffer) {
  const workbook = XLSX.read(buffer, { type: 'buffer' });
  const sheetName = workbook.SheetNames[0];
  if (!sheetName) return { rows: [], fileName: '' };

  const worksheet = workbook.Sheets[sheetName];
  const grid = XLSX.utils.sheet_to_json(worksheet, { header: 1, raw: true, defval: '' });
  if (!grid.length) return { rows: [] };

  let headerIndex = -1;
  let columnMap = null;

  for (let r = 0; r < Math.min(grid.length, 20); r++) {
    const headers = (grid[r] || []).map(normalizeHeader);
    const map = {};
    headers.forEach((h, idx) => {
      const key = COLUMN_ALIASES[h];
      if (key && map[key] === undefined) map[key] = idx;
    });
    if (map.numero !== undefined || map.loja !== undefined) {
      headerIndex = r;
      columnMap = map;
      break;
    }
  }

  if (headerIndex === -1 || !columnMap) {
    return { rows: [], error: 'Cabeçalhos não encontrados. Esperado: LOJA, CATEGORIA, CIDADE, NÚMERO e dias da semana.' };
  }

  const todayKey = WEEK_KEYS[new Date().getDay()];
  const rows = [];
  const seen = new Set();

  for (let r = headerIndex + 1; r < grid.length; r++) {
    const line = grid[r] || [];
    const read = (key) => cellToString(line[columnMap[key]]);

    const phone = normalizePhone(read('numero'));
    if (!phone || seen.has(phone)) continue;

    const meta = {
      loja: cleanStoreName(read('loja')),
      categoria: read('categoria'),
      cidade: read('cidade'),
      segunda: read('segunda'),
      terca: read('terca'),
      quarta: read('quarta'),
      quinta: read('quinta'),
      sexta: read('sexta'),
      sabado: read('sabado'),
      domingo: read('domingo')
    };
    meta.horarioHoje = meta[todayKey] || '';
    meta.nome = meta.loja || '';

    rows.push({ phone, meta });
    seen.add(phone);
  }

  return { rows };
}

module.exports = { parseWorkbook, normalizePhone, WEEK_KEYS };
