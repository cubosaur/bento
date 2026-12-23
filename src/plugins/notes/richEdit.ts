// Editing the text of a card of the weekly notes (1.69): a field that holds lines and points
// (contenteditable). The browser does most of it (Enter, Backspace, bold, lists: execCommand);
// what is here: the start of a line typed as "- ", points in and out, a highlight, a split at
// the caret for a picture or a sketch, and links.

import { MARKS, cleanHtml } from './weekNotes';

const sel = () => window.getSelection();

const BLOCKS = new Set(['DIV', 'UL', 'OL', 'LI', 'P']);
const isBlock = (n: Node) => n instanceof HTMLElement && BLOCKS.has(n.tagName);

/** The browser leaves the first line of a field as bare text (only the lines after it get a div):
 *  that line gets a div of its own, so it is a line as the others ("- " and "/" work there too;
 *  until 1.70 they did not). The caret stays where it was. */
function wrapLine(root: HTMLElement, top: Node): HTMLElement {
  let first = top;
  let last = top;
  while (first.previousSibling && !isBlock(first.previousSibling)) first = first.previousSibling;
  while (last.nextSibling && !isBlock(last.nextSibling)) last = last.nextSibling;
  const s = sel();
  const keep = s?.rangeCount && s.anchorNode && s.focusNode && s.anchorNode !== root && s.focusNode !== root
    ? ([s.anchorNode, s.anchorOffset, s.focusNode, s.focusOffset] as const)
    : null;
  const div = document.createElement('div');
  root.insertBefore(div, first);
  for (let n: Node | null = first; n; ) {
    const next: Node | null = n === last ? null : n.nextSibling;
    div.appendChild(n);
    n = next;
  }
  if (keep && root.contains(keep[0]) && root.contains(keep[2])) s!.setBaseAndExtent(keep[0], keep[1], keep[2], keep[3]);
  return div;
}

/** The line of the text that holds a node: a row of points (li) or a line at the top (div). */
export function lineOf(root: HTMLElement, node: Node | null): HTMLElement | null {
  let n: Node | null = node;
  const li = (n instanceof Element ? n : n?.parentElement)?.closest('li');
  if (li && root.contains(li)) return li;
  while (n && n.parentNode !== root) n = n.parentNode;
  if (!n) return null;
  return isBlock(n) ? (n as HTMLElement) : wrapLine(root, n);
}

/** The caret is in a point. */
export function inPoint(root: HTMLElement): boolean {
  const node = sel()?.anchorNode ?? null;
  if (!node || !root.contains(node)) return false;
  return !!(node instanceof Element ? node : node.parentElement)?.closest('li');
}

/** The text of the line of the caret, up to the caret. */
function beforeCaret(root: HTMLElement): { line: HTMLElement; text: string; range: Range } | null {
  const s = sel();
  if (!s?.isCollapsed || !s.rangeCount) return null;
  if (!root.contains(s.getRangeAt(0).startContainer)) return null;
  const line = lineOf(root, s.getRangeAt(0).startContainer);
  if (!line || !s.rangeCount) return null;
  const r = s.getRangeAt(0); // read again: the line may just have got a div (wrapLine)
  const range = document.createRange();
  range.setStart(line, 0);
  range.setEnd(r.startContainer, r.startOffset);
  return { line, text: range.toString().replace(/ /g, ' '), range };
}

/** "- " (or "* ", "• ") typed at the start of a line of text: the line becomes a point. */
export function autoPoint(root: HTMLElement): boolean {
  const at = beforeCaret(root);
  if (!at || at.line.tagName === 'LI' || !/^[-*•] $/.test(at.text)) return false;
  const s = sel()!;
  s.removeAllRanges();
  s.addRange(at.range);
  document.execCommand('delete');
  document.execCommand('insertUnorderedList');
  return true;
}

/** The line of the caret holds only "/": its menu (Point, Picture, Sketch) opens there. */
export function slashLine(root: HTMLElement): HTMLElement | null {
  const at = beforeCaret(root);
  return at && at.text === '/' && (at.line.textContent ?? '').replace(/ /g, ' ').trim() === '/' ? at.line : null;
}

/** In: a line of text becomes a point, a point goes inside the one above. Out: the other way. */
export function shift(root: HTMLElement, out: boolean): void {
  if (inPoint(root)) document.execCommand(out ? 'outdent' : 'indent');
  else if (!out) document.execCommand('insertUnorderedList');
}

/** A line of text becomes a point, a point becomes a line of text. */
export function togglePoint(): void {
  document.execCommand('insertUnorderedList');
}

function textsIn(range: Range): Text[] {
  // The text where the range starts and ends is cut there, so each text is wholly in or out.
  if (range.endContainer instanceof Text && range.endOffset > 0 && range.endOffset < range.endContainer.length) range.endContainer.splitText(range.endOffset);
  if (range.startContainer instanceof Text && range.startOffset > 0 && range.startOffset < range.startContainer.length) {
    const rest = range.startContainer.splitText(range.startOffset);
    const end = range.endContainer === range.startContainer ? rest : range.endContainer;
    const endOffset = range.endContainer === range.startContainer ? range.endOffset - range.startOffset : range.endOffset;
    range.setStart(rest, 0);
    range.setEnd(end, endOffset);
  }
  const root = range.commonAncestorContainer;
  if (root instanceof Text) return root.data ? [root] : [];
  const out: Text[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const t = walker.currentNode as Text;
    if (t.data && range.intersectsNode(t)) out.push(t);
  }
  return out;
}

/** Take a text out of the highlight around it (the rest of the highlight stays). */
function unmark(t: Text): void {
  const mark = t.parentElement?.closest('mark');
  if (!mark) return;
  const before = document.createRange();
  before.setStart(mark, 0);
  before.setEndBefore(t);
  const after = document.createRange();
  after.setStartAfter(t);
  after.setEnd(mark, mark.childNodes.length);
  const head = before.extractContents();
  const tail = after.extractContents();
  if (head.textContent) {
    const m = mark.cloneNode(false) as HTMLElement;
    m.appendChild(head);
    mark.before(m);
  }
  if (tail.textContent) {
    const m = mark.cloneNode(false) as HTMLElement;
    m.appendChild(tail);
    mark.after(m);
  }
  mark.replaceWith(...mark.childNodes);
}

/** A highlight of this colour on the selected words; off again when all of them have it. */
export function highlight(root: HTMLElement, kind: (typeof MARKS)[number]): boolean {
  const s = sel();
  if (!s || s.isCollapsed || !s.rangeCount) return false;
  const range = s.getRangeAt(0);
  if (!root.contains(range.commonAncestorContainer)) return false;
  const texts = textsIn(range);
  if (!texts.length) return false;
  const all = texts.every((t) => t.parentElement?.closest('mark')?.classList.contains(kind));
  for (const t of texts) unmark(t);
  if (!all)
    for (const t of texts) {
      const m = document.createElement('mark');
      m.className = kind;
      t.replaceWith(m);
      m.appendChild(t);
    }
  const again = document.createRange();
  again.setStartBefore(texts[0].parentElement?.tagName === 'MARK' ? texts[0].parentElement : texts[0]);
  const last = texts[texts.length - 1];
  again.setEndAfter(last.parentElement?.tagName === 'MARK' ? last.parentElement : last);
  s.removeAllRanges();
  s.addRange(again);
  return true;
}

const htmlOf = (range: Range) => {
  const box = document.createElement('div');
  box.append(range.cloneContents());
  return cleanHtml(box.innerHTML);
};

/** The text before and after a place in it (for a picture or a sketch put there). */
export function splitAt(root: HTMLElement, node: Node, offset: number): { before: string; after: string } {
  // First: the line may get a div of its own (wrapLine), which moves the nodes of the ranges.
  const line = lineOf(root, node);
  const head = document.createRange();
  head.setStart(root, 0);
  head.setEnd(node, offset);
  const tail = document.createRange();
  tail.setStart(node, offset);
  tail.setEnd(root, root.childNodes.length);
  // At the end (or the start) of a line, that line stays whole: no empty half of it on the
  // other side of the picture.
  if (line && line !== root) {
    const rest = document.createRange();
    rest.setStart(node, offset);
    rest.setEnd(line, line.childNodes.length);
    const lead = document.createRange();
    lead.setStart(line, 0);
    lead.setEnd(node, offset);
    if (!rest.toString() && lead.toString()) tail.setStartAfter(line);
    else if (!lead.toString() && rest.toString()) head.setEndBefore(line);
  }
  return { before: htmlOf(head), after: htmlOf(tail) };
}

/** The text before and after the caret, when the caret is in this text. */
export function splitAtCaret(root: HTMLElement): { before: string; after: string } | null {
  const s = sel();
  if (!s?.rangeCount) return null;
  const r = s.getRangeAt(0);
  if (!root.contains(r.startContainer)) return null;
  return splitAt(root, r.startContainer, r.startOffset);
}

/** Where the caret is in a field, in letters from its start, or null when it is not in it. */
export function caretOffset(root: HTMLElement): number | null {
  const s = sel();
  if (!s?.rangeCount) return null;
  const r = s.getRangeAt(0);
  if (!root.contains(r.endContainer)) return null;
  const before = document.createRange();
  before.selectNodeContents(root);
  before.setEnd(r.endContainer, r.endOffset);
  return before.toString().length;
}

/** The caret that many letters from the start of a field (at its end when the text is shorter). */
export function caretAtOffset(root: HTMLElement, at: number): void {
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let left = at;
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const length = n.textContent?.length ?? 0;
    if (left <= length) {
      const r = document.createRange();
      r.setStart(n, left);
      r.collapse(true);
      const s = sel();
      s?.removeAllRanges();
      s?.addRange(r);
      return;
    }
    left -= length;
  }
  caretTo(root, true);
}

/** The caret at the start or the end of a field. */
export function caretTo(el: HTMLElement, end: boolean): void {
  el.focus();
  const r = document.createRange();
  r.selectNodeContents(el);
  r.collapse(!end);
  const s = sel();
  s?.removeAllRanges();
  s?.addRange(r);
}

/** An address as it can be opened: with https when it was typed without. */
export function asAddress(text: string): string | null {
  const t = text.trim();
  if (/^https?:\/\/\S+$/i.test(t)) return t;
  if (/^www\.\S+\.\S+$/i.test(t)) return `https://${t}`;
  return null;
}

/** Open a link in the browser (in the apps too: as the links of an event). */
export function openLink(href: string): void {
  const a = document.createElement('a');
  a.href = href;
  a.target = '_blank';
  a.rel = 'noreferrer';
  a.click();
}
