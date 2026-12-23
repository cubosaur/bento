// The text of a text element: a small, safe subset of HTML. Bold, italic, strike-through and
// bullet lists; everything else a browser or a paste may add is taken out.

const TAGS: Record<string, string> = {
  B: 'b',
  STRONG: 'b',
  I: 'i',
  EM: 'i',
  S: 's',
  STRIKE: 's',
  DEL: 's',
  UL: 'ul',
  OL: 'ul',
  LI: 'li',
  BR: 'br',
  DIV: 'div',
  P: 'div',
};

function clean(from: Node, to: Node, doc: Document): void {
  for (const node of [...from.childNodes]) {
    if (node.nodeType === Node.TEXT_NODE) {
      to.appendChild(doc.createTextNode(node.textContent ?? ''));
    } else if (node.nodeType === Node.ELEMENT_NODE) {
      const el = node as HTMLElement;
      const tag = TAGS[el.tagName];
      if (!tag) {
        if (!/^(SCRIPT|STYLE|IFRAME|OBJECT|TEMPLATE|SVG|IMG|VIDEO|AUDIO)$/i.test(el.tagName)) clean(el, to, doc);
        continue;
      }
      const out = doc.createElement(tag);
      if (tag !== 'br') clean(el, out, doc);
      // A list holds only list rows.
      if (tag === 'ul') {
        for (const child of [...out.childNodes]) {
          if (child.nodeName === 'LI' || child.nodeName === 'UL') continue;
          if (!child.textContent?.trim()) out.removeChild(child);
          else {
            const li = doc.createElement('li');
            out.replaceChild(li, child);
            li.appendChild(child);
          }
        }
      }
      if ((tag === 'b' || tag === 'i' || tag === 's') && !out.textContent) continue;
      to.appendChild(out);
    }
  }
}

const htmlParser = new DOMParser();

function parse(html: string): HTMLElement {
  const doc = htmlParser.parseFromString(`<body>${html}</body>`, 'text/html');
  const out = document.createElement('div');
  clean(doc.body, out, document);
  return out;
}

/** HTML with only the tags a text element may have, and no attributes. */
export function sanitize(html: string): string {
  return parse(html).innerHTML;
}

const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);

/** Plain text as HTML: one line each; lines that start with "- " or "* " become a bullet list. */
export function plainToHtml(text: string): string {
  let html = '';
  let list = false;
  for (const line of text.replace(/\r/g, '').split('\n')) {
    const bullet = line.match(/^\s*[-*•]\s+(.*)$/);
    if (bullet) {
      if (!list) html += '<ul>';
      list = true;
      html += `<li>${esc(bullet[1])}</li>`;
    } else {
      if (list) html += '</ul>';
      list = false;
      html += `<div>${line ? esc(line) : '<br>'}</div>`;
    }
  }
  return html + (list ? '</ul>' : '');
}
