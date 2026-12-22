// RFC 4180 style CSV: fields may be quoted, quotes inside a quoted field are
// doubled, and a quoted field may hold commas and line breaks. Both \n and
// \r\n end a row. A leading byte order mark is dropped.

export function parseCsv(text) {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  let wasQuoted = false;

  const endField = () => {
    row.push(field);
    field = '';
    wasQuoted = false;
  };
  const endRow = () => {
    endField();
    if (!(row.length === 1 && row[0] === '')) rows.push(row);
    row = [];
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"' && field === '' && !wasQuoted) {
      quoted = true;
      wasQuoted = true;
    } else if (ch === ',') {
      endField();
    } else if (ch === '\n') {
      endRow();
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i += 1;
      endRow();
    } else {
      field += ch;
    }
  }
  if (quoted) throw new SyntaxError('unterminated quoted field');
  if (field !== '' || row.length > 0) endRow();
  return rows;
}

// Rows of objects keyed by the header row. Header names are trimmed and
// lower-cased; values are left exactly as written.
export function parseRecords(text) {
  const [header, ...rows] = parseCsv(text);
  if (!header) return [];
  const names = header.map((name) => name.trim().toLowerCase());
  return rows.map((cells, index) => {
    const record = { _line: index + 2 };
    names.forEach((name, i) => {
      record[name] = cells[i] ?? '';
    });
    return record;
  });
}

export function quoteField(value) {
  const text = value == null ? '' : String(value);
  if (/[",\r\n]/.test(text) || text !== text.trim()) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function toCsv(rows) {
  return rows.map((row) => row.map(quoteField).join(',')).join('\n') + '\n';
}
