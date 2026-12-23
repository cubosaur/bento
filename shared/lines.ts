/* Two versions of a longer text, both changed since the text they had in common: both are kept.
 * The page and the server share this file. */

/** The lines both lists have, in order (the longest such list), as pairs of places. */
function common(a: string[], b: string[]): [number, number][] {
  // What is the same at the start and at the end needs no table.
  let s = 0;
  while (s < a.length && s < b.length && a[s] === b[s]) s++;
  let e = 0;
  while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++;
  const n = a.length - s - e;
  const m = b.length - s - e;
  const out: [number, number][] = [];
  for (let i = 0; i < s; i++) out.push([i, i]);
  // (Two texts of thousands of other lines: they have nothing in common that is worth the search.)
  if (n > 0 && m > 0 && n * m <= 4_000_000) {
    const w = m + 1;
    const t = new Uint32Array((n + 1) * w);
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) t[i * w + j] = a[s + i] === b[s + j] ? t[(i + 1) * w + j + 1] + 1 : Math.max(t[(i + 1) * w + j], t[i * w + j + 1]);
    for (let i = 0, j = 0; i < n && j < m; ) {
      if (a[s + i] === b[s + j]) out.push([s + i++, s + j++]);
      else if (t[(i + 1) * w + j] >= t[i * w + j + 1]) i++;
      else j++;
    }
  }
  for (let i = e; i > 0; i--) out.push([a.length - i, b.length - i]);
  return out;
}

const same = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** `base`: the text both came from. What only one side changed is as that side has it. Where both
 *  changed the same lines, the lines of `theirs` stand first, then the ones of `mine` that are not
 *  among them. */
export function mergeText(base: string, mine: string, theirs: string): string {
  if (mine === theirs || theirs === base) return mine;
  if (mine === base) return theirs;
  const [o, a, b] = [base, mine, theirs].map((t) => (t ? t.split('\n') : []));
  const inA = new Map(common(o, a));
  const inB = new Map(common(o, b));
  const out: string[] = [];
  let [i, x, y] = [0, 0, 0];
  const part = (oTo: number, aTo: number, bTo: number) => {
    const [po, pa, pb] = [o.slice(i, oTo), a.slice(x, aTo), b.slice(y, bTo)];
    if (same(pa, pb) || same(pb, po)) out.push(...pa);
    else if (same(pa, po)) out.push(...pb);
    else {
      const there = new Set(pb.map((l) => l.trim()));
      out.push(...pb, ...pa.filter((l) => !there.has(l.trim())));
    }
  };
  for (let k = 0; k < o.length; k++) {
    const atA = inA.get(k);
    const atB = inB.get(k);
    if (atA === undefined || atB === undefined) continue;
    // A line all three have: what stands before it is one part.
    part(k, atA, atB);
    out.push(o[k]);
    [i, x, y] = [k + 1, atA + 1, atB + 1];
  }
  part(o.length, a.length, b.length);
  return out.join('\n');
}
