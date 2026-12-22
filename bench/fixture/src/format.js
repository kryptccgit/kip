// Plain-text tables for the command line.
// options.align: 'left' | 'right' for every column; firstLeft keeps the
// first column left-aligned whatever `align` says.
export function renderTable(head, rows, { align = 'left', firstLeft = false } = {}) {
  const widths = head.map((title, col) => Math.max(title.length, ...rows.map((row) => String(row[col] ?? '').length)));
  const cell = (value, col) => {
    const text = String(value ?? '');
    const left = align === 'left' || (firstLeft && col === 0);
    return left ? text.padEnd(widths[col]) : text.padStart(widths[col]);
  };
  const lines = [head.map(cell).join('  '), widths.map((w) => '-'.repeat(w)).join('  ')];
  for (const row of rows) lines.push(row.map(cell).join('  '));
  return lines.map((line) => line.trimEnd()).join('\n');
}

export function plural(count, word, many = `${word}s`) {
  return `${count} ${count === 1 ? word : many}`;
}
