// Fixed ink colours for sketches (Sketch.tsx).

// White and grey are CSS variables (styles/app.css): white is near-black and grey darker on the
// light look (1.58), so what was written stays readable.
export const INK: Record<string, string> = {
  white: 'var(--ink-white)',
  grey: 'var(--ink-grey)',
  red: '#ff5a4e',
  orange: '#f29d49',
  yellow: '#f4d35e',
  green: '#4cc38a',
  blue: '#5b9dff',
  pink: '#f06ba8',
};

export const ink = (key: string | undefined) => INK[key ?? ''] ?? INK.white;
