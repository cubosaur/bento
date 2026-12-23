import type { Choice } from '../../components/ItemMenus';
import type { Role } from '../../lib/api';

/** How the person takes part in an event (version 1.24), the most first. An event shows its tag
 *  colour the stronger, the more it needs the person (data-role, app.css). Import from
 *  Teams takes it from the colour of a category: red, orange, green, grey. */
export const ROLES: { id: Role; label: string; icon: string; tip: string }[] = [
  { id: 'host', label: 'Hosting', icon: 'part-host', tip: 'You run it' },
  { id: 'active', label: 'Active', icon: 'part-active', tip: 'You take part' },
  { id: 'passive', label: 'Passive', icon: 'part-passive', tip: 'You watch or listen' },
  { id: 'ignore', label: 'Ignore', icon: 'part-ignore', tip: 'You need not be there' },
];

/** The name of a participation; N/A when there is none. */
export const roleLabel = (role: Role | null | undefined) => ROLES.find((r) => r.id === role)?.label ?? 'N/A';
export const roleIcon = (role: Role | null | undefined) => ROLES.find((r) => r.id === role)?.icon ?? 'part-na';

/** The participations to pick from, the one that is set ticked (several events with different
 *  ones: `current` is undefined and none is ticked). N/A is last: an event that is no meeting. */
export function roleList(current: Role | null | undefined, pick: (role: Role) => void): Choice[] {
  const on = current === undefined ? null : current && current !== 'none' ? current : 'none';
  return [
    ...ROLES.map((r) => ({ icon: r.icon, label: r.label, key: on === r.id ? '✓' : undefined, onPick: () => pick(r.id) })),
    'sep',
    { icon: 'part-na', label: 'N/A', key: on === 'none' ? '✓' : undefined, onPick: () => pick('none') },
  ];
}

/** "Participation" in the menu of an event: what it is now, and the list to pick from.
 *  `current` undefined: several events with different ones. */
export function participation(current: Role | null | undefined, pick: (role: Role) => void, disabled = false): Choice {
  return { icon: current === undefined ? 'part-passive' : roleIcon(current), label: 'Participation', key: current === undefined ? 'Mixed' : roleLabel(current), disabled, sub: roleList(current, pick) };
}
