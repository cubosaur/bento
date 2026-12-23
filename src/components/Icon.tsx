// Stroke icons (24 x 24, 1.7 px line), one set and one style,
// with a few more for Bento. Each icon is tagged with data-icon: motion.css moves it under the pointer.
import type { ReactNode } from 'react';

const P: Record<string, string> = {
  select: 'M5 3l14 7-6 2-2 6z',
  hand: 'M8 13V6a1.5 1.5 0 013 0v5M11 11V4.5a1.5 1.5 0 013 0V11M14 11V6.5a1.5 1.5 0 013 0V14a6 6 0 01-6 6h-.5a6 6 0 01-5-2.7L3.6 14a1.5 1.5 0 012.6-1.5L8 15',
  text: 'M5 6V4h14v2M12 4v16M9 20h6',
  pen: 'M4 20l4-1 11-11-3-3L5 16zM14 6l3 3',
  eraser: 'M7 21l-4.3-4.3a2.4 2.4 0 010-3.4l9.6-9.6a2.4 2.4 0 013.4 0l5.6 5.6a2.4 2.4 0 010 3.4L13 21M21 21H7M5.5 11.5l8 8',
  image: 'M4 5h16v14H4zM4 15l5-5 4 4 3-3 4 4',
  undo: 'M9 7L4 12l5 5M4 12h11a5 5 0 010 10h-2',
  redo: 'M15 7l5 5-5 5M20 12H9a5 5 0 000 10h2',
  front: 'M4 4h10v10H4z',
  back: 'M10 10h10v10H10z',
  fit: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  close: 'M6 6l12 12M18 6L6 18',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  check: 'M5 12l5 5L20 7',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  // Three lines: the button that opens the sidebar. (Drawn in Icon: the middle one gives way.)
  menu: 'M4 7h16M4 12h16M4 17h16',
  bold: 'M7 4h6a4 4 0 010 8H7zM7 12h7a4 4 0 010 8H7z',
  // A palette: the colour of a card of the weekly notes (1.70).
  palette: 'M12 3a9 9 0 000 18c1.2 0 1.8-.8 1.8-1.7 0-.5-.2-.9-.5-1.2-.3-.3-.5-.7-.5-1.2 0-.9.8-1.7 1.7-1.7H16.5a4.5 4.5 0 004.5-4.5C21 6.6 17 3 12 3zM7.5 12h.01M9 7.8h.01M13.5 6.8h.01M17 9.5h.01',
  link: 'M10 14a4 4 0 006 0l3-3a4 4 0 00-6-6l-1 1M14 10a4 4 0 00-6 0l-3 3a4 4 0 006 6l1-1',
  help: 'M12 21a9 9 0 100-18 9 9 0 000 18zM9.5 9.5a2.5 2.5 0 014.9.7c0 1.7-2.4 2.2-2.4 3.8M12 17.2v.1',
  update: 'M12 21a9 9 0 100-18 9 9 0 000 18zM12 16.5v-9M8.5 11L12 7.5l3.5 3.5',
  textSmaller: 'M4 19l4-9.5 4 9.5M5.6 15.5h4.8M15 8h6',
  textBigger: 'M3 20l6-15 6 15M5.3 14.5h7.4M19 4v6M16 7h6',
  // A new tab: the pages to pick from.
  apps: 'M4.5 4.5h6v6h-6zM13.5 4.5h6v6h-6zM4.5 13.5h6v6h-6zM13.5 13.5h6v6h-6z',
  // The pin of the sidebar. (Drawn in Icon: its head and its needle move.)
  pin: 'M9 4h6l-1 6 3 3H7l3-3zM12 13v7',
  // Bento
  italic: 'M10 4h8M6 20h8M14 4l-4 16',
  strike: 'M4 12h16M16.5 7.5C16 5.5 14.2 4.5 12 4.5c-2.6 0-4.5 1.4-4.5 3.4 0 1.5 1 2.5 2.7 3.1M7.5 16c.4 2 2.2 3.5 4.7 3.5 2.6 0 4.6-1.4 4.6-3.6 0-.7-.2-1.3-.5-1.9',
  bullets: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01',
  week: 'M4 5h16v15H4zM4 9.5h16M8 3v4M16 3v4M8 13.5h4M8 16.5h7',
  // The page of the week (sidebar: Notes): a sticky note with a folded corner.
  notes: 'M4.5 4.5h15v9.5L14 19.5H4.5zM14 19.5V14h5.5M8 9h8M8 12.5h3.5',
  calendar: 'M4 5h16v15H4zM4 9.5h16M8 3v4M16 3v4M8 13.5h.01M12 13.5h.01M16 13.5h.01M8 16.8h.01M12 16.8h.01',
  // This week (1.80): the calendar with
  // today filled in (the dot is drawn in Icon).
  today: 'M4 5h16v15H4zM4 9.5h16M8 3v4M16 3v4',
  meeting: 'M4 5h16v11H10l-4 4v-4H4zM8 9h8M8 12.5h5',
  award: 'M12 14.5a5.5 5.5 0 100-11 5.5 5.5 0 000 11zM8.6 13.4L7 21l5-2.8 5 2.8-1.6-7.6',
  tag: 'M3.5 12.2V4.5a1 1 0 011-1h7.7a1 1 0 01.7.3l7.8 7.8a1 1 0 010 1.4l-7.7 7.7a1 1 0 01-1.4 0l-7.8-7.8a1 1 0 01-.3-.7zM8 8h.01',
  // Settings: a nut (a hexagon with a hole). Simpler than a cog with teeth, and not a sun.
  gear: 'M12 3.3l7.5 4.35v8.7L12 20.7l-7.5-4.35v-8.7zM12 15a3 3 0 100-6 3 3 0 000 6z',
  left: 'M14.5 5.5L8 12l6.5 6.5',
  right: 'M9.5 5.5L16 12l-6.5 6.5',
  down: 'M5.5 9.5L12 16l6.5-6.5',
  up: 'M5.5 14.5L12 8l6.5 6.5',
  // Merge to parent (1.82): two lines that join and go on up to the tag above.
  merge: 'M12 3.5v8.5M8.5 7L12 3.5 15.5 7M6.5 20.5c0-5 5.5-4.5 5.5-8.5M17.5 20.5c0-5-5.5-4.5-5.5-8.5',
  // Collapse all and Expand all (1.72): two arrows that meet, two arrows that part.
  foldAll: 'M7 4.5l5 5 5-5M7 19.5l5-5 5 5',
  unfoldAll: 'M7 9l5-5 5 5M7 15l5 5 5-5',
  // Canvas, and the page of the canvases: its tools, what a picked thing can do,
  // and the tab: a square and a circle.
  note: 'M4 4h16v10l-6 6H4zM14 20v-6h6',
  arrow: 'M5 19L19 5M10 5h9v9',
  rect: 'M4 6h16v12H4z',
  ellipse: 'M12 19c5 0 9-3.1 9-7s-4-7-9-7-9 3.1-9 7 4 7 9 7z',
  frame: 'M7 3v18M17 3v18M3 7h18M3 17h18',
  crop: 'M7 3v14h14M3 7h14v14',
  flipH: 'M12 3v18M9 7L4 17h5zM15 7l5 10h-5z',
  flipV: 'M3 12h18M7 9l10-5v5zM7 15l10 5v-5z',
  group: 'M3 3h5M3 3v5M21 3h-5M21 3v5M3 21h5M3 21v-5M21 21h-5M21 21v-5M8 8h8v8H8z',
  // The same frame, open at a corner, and the square out of it.
  ungroup: 'M3 8.5h4M3 8.5v4M3 21h4M3 21v-4M15.5 21h-4M15.5 21v-4M13.5 3H21v7.5h-7.5z',
  alignL: 'M4 3v18M8 7h10v4H8zM8 14h6v4H8z',
  alignC: 'M12 3v18M6 7h12v4H6zM8 14h8v4H8z',
  alignR: 'M20 3v18M6 7h10v4H6zM10 14h6v4h-6z',
  alignT: 'M3 4h18M7 8h4v10H7zM14 8h4v6h-4z',
  alignM: 'M3 12h18M7 6h4v12H7zM14 8h4v8h-4z',
  alignB: 'M3 20h18M7 6h4v10H7zM14 10h4v6h-4z',
  spreadH: 'M4 4v16M20 4v16M9.5 7h5v10h-5z',
  spreadV: 'M4 4h16M4 20h16M7 9.5h10v5H7z',
  rows: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  areas: 'M3.5 5h5v4.5h-5zM12 7.25h8.5M3.5 14.5h5V19h-5zM12 16.75h8.5',
  selectAll: 'M4 4h16v16H4zM8 12l3 3 5-6',
  bgPlain: 'M5 4h14a1 1 0 011 1v14a1 1 0 01-1 1H5a1 1 0 01-1-1V5a1 1 0 011-1z',
  bgGrid: 'M5 4h14a1 1 0 011 1v14a1 1 0 01-1 1H5a1 1 0 01-1-1V5a1 1 0 011-1zM4 9.3h16M4 14.7h16M9.3 4v16M14.7 4v16',
  bgDots: 'M5 4h14a1 1 0 011 1v14a1 1 0 01-1 1H5a1 1 0 01-1-1V5a1 1 0 011-1z',
  strength: 'M12 3.5s6 6.4 6 10.8a6 6 0 01-12 0C6 9.9 12 3.5 12 3.5z',
  search: 'M10.5 17a6.5 6.5 0 100-13 6.5 6.5 0 000 13zM15.5 15.5L20 20',
  folder: 'M3.5 6.5h6l2 2.5h9v9.5h-17z',
  tray: 'M4 13.5L6.5 5h11L20 13.5V19H4zM4 13.5h4.5l1.2 2.5h4.6l1.2-2.5H20',
  shapes: 'M3.5 3.5h9.5v9.5H3.5z',
  gray: '',
  // The weekly notes (1.69): a point in and out, a highlight over words.
  indent: 'M4 5.5h16M11 10h9M11 14h9M4 18.5h16M4.5 9.5L7.5 12l-3 2.5',
  outdent: 'M4 5.5h16M11 10h9M11 14h9M4 18.5h16M7.5 9.5L4.5 12l3 2.5',
  highlight: 'M5 20h14M8 16l1.5-4.5 7-7 3 3-7 7zM9.5 11.5l3 3',
  drop: 'M5 12h14',
  restore: 'M9 7L4 12l5 5M4 12h11a5 5 0 010 10h-2',
  next: 'M5 12h13M13 6l6 6-6 6',
  // Move a task to next week (1.55): an arrow up to the line of a new week.
  nextWeek: 'M4 12h11M10 6.5l5.5 5.5-5.5 5.5M19.5 5v14',
  download: 'M12 4v11M7.5 10.5L12 15l4.5-4.5M5 20h14',
  expand: 'M9 4H4v5M4 4l6.5 6.5M15 20h5v-5M20 20l-6.5-6.5',
  collapse: 'M10.5 5.5v5h-5M10.5 10.5L4 4M13.5 18.5v-5h5M13.5 13.5L20 20',
  // The canvas at the right of the days: put it away, bring it back.
  clock: 'M12 21a9 9 0 100-18 9 9 0 000 18zM12 7v5.2l3.3 2',
  place: 'M12 21s7-6.2 7-11.3a7 7 0 10-14 0C5 14.8 12 21 12 21zM12 12a2.4 2.4 0 100-4.8 2.4 2.4 0 000 4.8z',
  repeat: 'M17 3.5l3 3-3 3M4 11.5v-2a3 3 0 013-3h13M7 20.5l-3-3 3-3M20 12.5v2a3 3 0 01-3 3H4',
  // Until a repeat ends: a calendar with an X (1.40).
  until: 'M4 5h16v15H4zM4 9.5h16M8 3v4M16 3v4M9.5 12.5l5 5M14.5 12.5l-5 5',
  // All day: the sun.
  allDay: 'M12 16a4 4 0 100-8 4 4 0 000 8zM12 3v1.5M12 19.5V21M3 12h1.5M19.5 12H21M5.6 5.6l1.1 1.1M17.3 17.3l1.1 1.1M5.6 18.4l1.1-1.1M17.3 6.7l1.1-1.1',
  page: 'M6 3.5h8.5L19 8v12.5H6zM14 3.5V8.5h5M9 13h7M9 16.5h7',
  grip: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01',
  sparkle: 'M12 3.5l1.9 5.1 5.1 1.9-5.1 1.9L12 17.5l-1.9-5.1L5 10.5l5.1-1.9zM18.5 16v4M16.5 18h4',
  umbrella: 'M12 3.5v1.2M3.5 13a8.5 8.5 0 0117 0zM12 13v6a2 2 0 01-4 0',
  again: 'M19.5 12a7.5 7.5 0 11-2.2-5.3M19.5 4v4h-4',
  // The categories of Settings. Plugins: a piece of a puzzle.
  plugin: 'M9.5 4.5a2 2 0 014 0V6H18v4.5h1.5a2 2 0 010 4H18V19h-4.5v-1.5a2 2 0 00-4 0V19H5v-4.5h1.5a2 2 0 000-4H5V6h4.5z',
  power: 'M12 3.5v8M6.7 6.9a7.5 7.5 0 1010.6 0',
  database: 'M5 6.5c0-1.7 3.1-3 7-3s7 1.3 7 3-3.1 3-7 3-7-1.3-7-3zM5 6.5v11c0 1.7 3.1 3 7 3s7-1.3 7-3v-11M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3',
  info: 'M12 21a9 9 0 100-18 9 9 0 000 18zM12 11v5.5M12 7.6v.1',
  // How you take part in an event (src/plugins/calendar/roles.ts): more bars, more of you.
  paste: 'M9 3.5h6v3H9zM8.5 5H7a1.5 1.5 0 00-1.5 1.5v13A1.5 1.5 0 007 21h10a1.5 1.5 0 001.5-1.5v-13A1.5 1.5 0 0017 5h-1.5M12 10v7M9.5 14.5L12 17l2.5-2.5',
  cloud: 'M7 18.5h10.2a3.8 3.8 0 00.7-7.5A6 6 0 006.3 9.9 4.4 4.4 0 007 18.5z',
  copy: 'M10.5 9h8A1.5 1.5 0 0120 10.5v8a1.5 1.5 0 01-1.5 1.5h-8A1.5 1.5 0 019 18.5v-8A1.5 1.5 0 0110.5 9zM15 9V5.5A1.5 1.5 0 0013.5 4h-8A1.5 1.5 0 004 5.5v8A1.5 1.5 0 005.5 15H9',
  // Where an event came from (1.28): the tick of the Bento logo, a G (a Google calendar), a T in
  // a square (imported from Teams). Drawn in the line of the other icons, no logos of others.
  'src-bento': 'M3.2 12.9c2.8.5 4.6 2.8 6 6 2.3-6 6-10.6 11.5-13.8',
  'src-google': 'M18.1 6.9A8 8 0 1 0 20 12h-7',
  'src-teams': 'M6.5 4h11A2.5 2.5 0 0120 6.5v11a2.5 2.5 0 01-2.5 2.5h-11A2.5 2.5 0 014 17.5v-11A2.5 2.5 0 016.5 4zM8 8.5h8M12 8.5V16',
  // What's new: a line only for the desktop, or only for Android (1.48).
  desktop: 'M3.5 5h17v11h-17zM9 20h6M12 16v4',
  // The theme (Settings, Appearance): Dark is the moon (Light is the sun of All day), and the
  // category a palette.
  moon: 'M19.5 14.6A7.5 7.5 0 019.4 4.5a7.5 7.5 0 1010.1 10.1z',
  // Alert time (1.62): At the start, when the event begins.
  bell: 'M6 16.5V11a6 6 0 0112 0v5.5l1.5 2h-15zM10 20.5a2 2 0 004 0',
  // Windows has notifications off (Settings, Notifications).
  bellOff: 'M8.2 6.4A6 6 0 0118 11v4.6M6.2 9.4A6 6 0 006 11v5.5l-1.5 2h13.2M10 20.5a2 2 0 004 0M4 4l16 16',
  // Motion (Settings, Accessibility; 1.59): a calm wave for
  // Reduced, a lively one for Full. Contrast is drawn below (a half circle).
  motionReduced: 'M3 12c1.5-1.2 3-1.2 4.5 0s3 1.2 4.5 0 3-1.2 4.5 0 3 1.2 4.5 0',
  motionFull: 'M3 12c1.5-5 3-5 4.5 0s3 5 4.5 0 3-5 4.5 0 3 5 4.5 0',
  look: 'M12 3.5a8.5 8.5 0 000 17c1.1 0 1.7-.7 1.7-1.6 0-1.2-1-1.5-1-2.6 0-.9.7-1.6 1.7-1.6h2.4a3.7 3.7 0 003.7-3.7c0-4.2-3.8-7.5-8.5-7.5zM7.6 12.2h.01M9.4 8.1h.01M14.4 7.9h.01M17 11h.01',
  phone: 'M7.5 3h9a1 1 0 011 1v16a1 1 0 01-1 1h-9a1 1 0 01-1-1V4a1 1 0 011-1zM11 18h2',
  // The journal: a notebook with its spine; its lock, and the lock open (its bow lifted out at
  // the right); a key of the PIN pad that takes a number back; the fingerprint of the phone.
  journal: 'M6.5 3.5H18v17H6.5a2 2 0 01-2-2v-13a2 2 0 012-2zM8.5 3.5v17M12 8h3M12 11.5h3',
  lock: 'M6.5 11h11v9.5h-11zM8.5 11V7.5a3.5 3.5 0 017 0V11M12 14.8v2',
  unlock: 'M6.5 11h11v9.5h-11zM8.5 11V6a3.5 3.5 0 017 0v1.5M12 14.8v2',
  backspace: 'M9 5.5h11v13H9L3.5 12zM12.5 9.5l5 5M17.5 9.5l-5 5',
  fingerprint: 'M6.2 17.5c-.5-1.7-.7-3.5-.7-5.5a6.5 6.5 0 0113 0c0 2.3-.2 4.3-.7 6M9.3 20.3c-.6-2.6-.9-5.3-.9-8.3a3.6 3.6 0 017.2 0c0 3.1-.3 5.8-.9 8.3M12 12c0 3-.1 5.6-.5 8.5',
  access:'M12 6.4a1.7 1.7 0 100-3.4 1.7 1.7 0 000 3.4zM4.5 9l5.2 1.4h4.6L19.5 9M9.7 10.4v4.4L7.4 21M14.3 10.4v4.4l2.3 6.2M9.7 14.8h4.6',
  // Health: its tab (a pulse), a period day (a drop of water), a migraine day (a bolt).
  pulse: 'M3 12.5h4l2.5-6.5 4 12 2.5-5.5H21',
  water: 'M12 3.5c-3.2 4-6 7.4-6 10.6a6 6 0 0012 0c0-3.2-2.8-6.6-6-10.6z',
  bolt: 'M13 3.5L5.5 13.5H11l-1 7 7.5-10H12z',
  // Consistency: a ring that closes, with a tick.
  ring: 'M20 10.6A8.2 8.2 0 1115.6 4.7M8.4 11.6l3.2 3.2L20 6.4',
  // Fitness: its tab (a watch), and what the watch measures.
  watch: 'M8.5 6.5h7a2 2 0 012 2v7a2 2 0 01-2 2h-7a2 2 0 01-2-2v-7a2 2 0 012-2zM9 6.5l.6-3h4.8l.6 3M9 17.5l.6 3h4.8l.6-3M12 9.8V12l1.6 1.2',
  heart: 'M12 19.5S4 14.8 4 9.3A4.3 4.3 0 0112 7a4.3 4.3 0 018 2.3c0 5.5-8 10.2-8 10.2z',
  battery: 'M3.5 8h14v8h-14zM20.5 10.5v3M7 10.8v2.4M10.2 10.8v2.4',
  wave: 'M3 12c1.5-4.6 3-4.6 4.5 0s3 4.6 4.5 0 3-4.6 4.5 0 3 4.6 4.5 0',
  stairs: 'M4 19h4v-4h4v-4h4V7h4',
  shoe: 'M3.5 16.5v-8l3 1.5 2.5-1.8 4 4.6 5 1.2c1.5.4 2.5 1.3 2.5 2.5z',
  wind: 'M3.5 9.5h10A2.5 2.5 0 1011 7M3.5 13h14a2.5 2.5 0 11-2.5 2.5M3.5 16.5h7',
  flame: 'M12 3.5c.6 3.4 5.5 5.6 5.5 10.6a5.5 5.5 0 01-11 0c0-2 .9-3.4 2-4.6.3 1.5 1 2.3 1.9 2.6-.3-3.2.2-6.200 1.600-8.600z',
  scale: 'M5 4.500h14a1 1 0 011 1v13a1 1 0 01-1 1H5a1 1 0 01-1-1v-13a1 1 0 011-1zM8 10.500a5.600 5.600 0 018 0l-2 2a2.800 2.800 0 00-4 0zM12 11.200l.9-2',
  dumbbell: 'M3.500 10v4M6.500 7.500v9M17.500 7.500v9M20.500 10v4M6.500 12h11',
  bike: 'M6 18a3.200 3.200 0 100-6.400 3.200 3.200 0 000 6.400zM18 18a3.200 3.200 0 100-6.400 3.200 3.200 0 000 6.400zM6 14.800l3.500-6.300h5.500l3 6.300M9.500 8.500l3.500 6.300H6M8 8.500h3M15 8.500L14.300 6H16.500',
};

export type IconName = keyof typeof P | 'more' | Participation | 'contrastMore' | 'contrastStandard';

/** The icons of participation (1.26: the more it needs you, the more
 *  ink): Hosting a dot in a ring, Active a full dot, Passive half, Ignore an empty ring, N/A a
 *  dashed ring. Drawn a little off by hand as the shapes of the tags are, but less (1.27). Next
 *  to a tag they are as small as its mark, with a thicker line (.ti-role in app.css). */
type Participation = 'part-host' | 'part-active' | 'part-passive' | 'part-ignore' | 'part-na';
const RING = 'M12 3.55C14.27 3.54 16.38 5.09 17.97 6.62C19.56 8.15 20.61 9.55 20.48 11.7C20.36 13.86 18.89 16.47 17.3 18.1C15.71 19.72 13.99 20.4 12 20.36C10.01 20.33 8.25 19.53 6.68 17.91C5.1 16.29 3.75 13.81 3.6 11.71C3.45 9.6 4.3 8.2 5.87 6.67C7.45 5.15 9.73 3.56 12 3.55Z';
const HALF = 'M12 3.55C14.27 3.54 16.38 5.09 17.97 6.62C19.56 8.15 20.61 9.55 20.48 11.7C20.36 13.86 18.89 16.47 17.3 18.1C15.71 19.72 13.99 20.4 12 20.36Q12.35 12 12 3.55Z';
const DOT = 'M12.1 7.68C13.24 7.66 14.27 7.65 15.07 8.48C15.88 9.31 16.33 10.89 16.41 12.13C16.48 13.36 16.29 14.29 15.48 15.05C14.67 15.81 13.37 16.21 12.1 16.17C10.83 16.13 9.5 15.6 8.71 14.84C7.93 14.09 7.87 13.29 7.93 12.12C7.98 10.94 8.23 9.42 9.01 8.59C9.79 7.75 10.96 7.7 12.1 7.68Z';
const PART: Record<Participation, ReactNode> = {
  'part-host': (
    <>
      <path d={RING} />
      <path d={DOT} fill="currentColor" stroke="none" />
    </>
  ),
  'part-active': <path d={RING} fill="currentColor" />,
  'part-passive': (
    <>
      <path d={RING} />
      <path d={HALF} fill="currentColor" />
    </>
  ),
  'part-ignore': <path d={RING} />,
  'part-na': <path d={RING} strokeDasharray="2.7 3.1" />,
};

export function Icon({ name, size = 18 }: { name: IconName | string; size?: number }) {
  if (name === 'more') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" data-icon={name}>
        <circle cx="5" cy="12" r="1.7" />
        <circle cx="12" cy="12" r="1.7" />
        <circle cx="19" cy="12" r="1.7" />
      </svg>
    );
  }
  if (name === 'grip') {
    // Six full dots: as a line they are too thin to see at the size of a handle.
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" data-icon={name}>
        {[6, 12, 18].map((y) => (
          <g key={y}>
            <circle cx="8.5" cy={y} r="1.8" />
            <circle cx="15.5" cy={y} r="1.8" />
          </g>
        ))}
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" data-icon={name}>
      {name in PART ? (
        <g strokeWidth={1.9}>{PART[name as Participation]}</g>
      ) : name === 'image' ? (
        <>
          <path d={P.image} />
          <circle cx="15.5" cy="9" r="1.3" />
        </>
      ) : name === 'menu' ? (
        <>
          <path d="M4 7h16" />
          <path className="m2" d="M4 12h16" />
          <path d="M4 17h16" />
        </>
      ) : name === 'pin' ? (
        <>
          <path className="p-head" d="M9 4h6l-1 6 3 3H7l3-3z" />
          <path className="p-needle" d="M12 13v7" />
        </>
      ) : name === 'today' ? (
        <>
          <path d={P.today} />
          <circle cx="12" cy="14.75" r="2.3" fill="currentColor" stroke="none" />
        </>
      ) : name === 'contrastMore' || name === 'contrastStandard' ? (
        // Contrast (1.59): the half circle, full and with a stronger ring for More, soft for Standard.
        <>
          <circle cx="12" cy="12" r="8" strokeWidth={name === 'contrastMore' ? 2.4 : undefined} />
          <path d="M12 4a8 8 0 010 16z" fill="currentColor" fillOpacity={name === 'contrastMore' ? 1 : 0.35} stroke="none" />
        </>
      ) : name === 'shapes' ? (
        <>
          <path d={P.shapes} />
          <circle cx="15.5" cy="15.5" r="5" />
        </>
      ) : name === 'gray' ? (
        <>
          <circle cx="12" cy="12" r="8" />
          <path d="M12 4a8 8 0 010 16z" fill="currentColor" stroke="none" />
        </>
      ) : name === 'bgDots' ? (
        <>
          <path d={P.bgDots} />
          {[8, 12, 16].map((y) => [8, 12, 16].map((x) => <circle key={`${x}${y}`} cx={x} cy={y} r="1.1" fill="currentColor" stroke="none" />))}
        </>
      ) : name === 'front' ? (
        <>
          <path d="M4 4h10v10H4z" />
          <path d="M10 10h10v10H10z" fill="currentColor" />
        </>
      ) : name === 'back' ? (
        <>
          <path d="M4 4h10v10H4z" fill="currentColor" />
          <path d="M10 10h10v10H10z" fill="var(--panel)" />
        </>
      ) : (
        <path d={P[name] ?? ''} />
      )}
    </svg>
  );
}
