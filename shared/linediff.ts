export type DiffLine = [' ' | '+' | '-' | '…', string];

/** Two texts as changed lines with two lines around them, `max` rows at most. Counts are of all of it. */
export function lineDiff(a: string, b: string, max: number): { rows: DiffLine[]; add: number; del: number } {
  const split = (s: string): string[] => (s ? s.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n') : []);
  const A = split(a);
  const B = split(b);
  let head = 0;
  while (head < A.length && head < B.length && A[head] === B[head]) head++;
  let tail = 0;
  while (tail < A.length - head && tail < B.length - head && A[A.length - 1 - tail] === B[B.length - 1 - tail]) tail++;
  const x = A.slice(head, A.length - tail);
  const y = B.slice(head, B.length - tail);
  const mid: DiffLine[] = [];
  if (x.length * y.length > 400_000) mid.push(...x.map((l): DiffLine => ['-', l]), ...y.map((l): DiffLine => ['+', l]));
  else {
    // Longest common lines, from the end.
    const w = y.length + 1;
    const t = new Uint32Array((x.length + 1) * w);
    for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) t[i * w + j] = x[i] === y[j] ? t[(i + 1) * w + j + 1] + 1 : Math.max(t[(i + 1) * w + j], t[i * w + j + 1]);
    let i = 0;
    let j = 0;
    while (i < x.length || j < y.length) {
      if (i < x.length && j < y.length && x[i] === y[j]) mid.push([' ', x[i++]]), j++;
      else if (i < x.length && (j >= y.length || t[(i + 1) * w + j] >= t[i * w + j + 1])) mid.push(['-', x[i++]]);
      else mid.push(['+', y[j++]]);
    }
  }
  const all: DiffLine[] = [...A.slice(Math.max(0, head - 2), head).map((l): DiffLine => [' ', l]), ...mid, ...A.slice(A.length - tail, A.length - tail + 2).map((l): DiffLine => [' ', l])];
  // Far from any change: folded.
  const near = all.map((_, i) => all.slice(Math.max(0, i - 2), i + 3).some((r) => r[0] !== ' '));
  const rows: DiffLine[] = [];
  all.forEach((r, i) => (near[i] ? rows.push(r) : rows[rows.length - 1]?.[0] !== '…' && rows.length ? rows.push(['…', '']) : undefined));
  while (rows[rows.length - 1]?.[0] === '…') rows.pop();
  const add = mid.filter((r) => r[0] === '+').length;
  const del = mid.filter((r) => r[0] === '-').length;
  return { rows: rows.length > max ? [...rows.slice(0, max), ['…', `${rows.length - max} more lines`]] : rows, add, del };
}
