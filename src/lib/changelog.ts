/** Reads CHANGELOG.md: "## <date> - Version x.y", groups `NEW` / `IMPROVED` / `FIXED`,
 *  lines "- `x.y` **Title.** Sentences." A line only for one platform says so after its version
 *  (1.48): "- `x.y` `Android` **Title.**" or `Desktop`. */

export interface ChangeLine {
  version: string;
  /** Only for the desktop or only for Android; a line for both has none. */
  platform?: 'desktop' | 'android';
  title: string;
  text: string;
}
export interface ChangeSection {
  heading: string;
  groups: { label: string; lines: ChangeLine[] }[];
}

export function parseChangelog(source: string): ChangeSection[] {
  const sections: ChangeSection[] = [];
  let section: ChangeSection | null = null;
  let group: ChangeSection['groups'][number] | null = null;
  for (const raw of source.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith('## ')) {
      section = { heading: line.slice(3), groups: [] };
      sections.push(section);
      group = null;
      continue;
    }
    if (!section) continue;
    const label = line.match(/^`(NEW|IMPROVED|FIXED)`$/);
    if (label) {
      group = { label: label[1], lines: [] };
      section.groups.push(group);
      continue;
    }
    const item = line.match(/^- `([\d.]+)` (?:`(Desktop|Android)` )?\*\*(.+?)\*\*\s*(.*)$/);
    if (item && group) group.lines.push({ version: item[1], platform: item[2] ? (item[2].toLowerCase() as 'desktop' | 'android') : undefined, title: item[3], text: item[4] });
  }
  return sections;
}
