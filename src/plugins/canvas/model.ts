/* What can stand on a canvas: its elements, and a card for a web address
 * (`link`). Each is one row at the server
 * (canvas_items), sent whole when it changes. Lengths are in px of the canvas at 100 %. */

export type ElementType = 'image' | 'text' | 'sticky' | 'shape' | 'pen' | 'arrow' | 'frame' | 'link';

export interface ElementBase {
  id: string;
  type: ElementType;
  /** Position and size. Arrows: the box of their two ends. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** The order from the back to the front (a fractional index). Ties: compare the id. */
  z: string;
  /** Rotation in degrees, clockwise, around the centre of the box. Not set: 0. x, y, w, h are the
   *  box before the rotation. Arrows and frames do not rotate. */
  r?: number;
  /** All elements with the same group id are selected and move together. */
  group?: string;
  locked?: boolean;
  /** The frame that holds this element: it moves with the frame, and the frame grows around it.
   *  Not on frames. An id of a frame that is gone: in no frame. */
  frame?: string;
}

export interface Crop {
  /** In pixels of the stored picture. */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ImageElement extends ElementBase {
  type: 'image';
  /** The id of the picture in /api/media. Its smaller copies: `<id>-m` and `<id>-s` (media.ts). */
  asset: string;
  /** Size of the stored picture in pixels. */
  nw: number;
  nh: number;
  crop?: Crop;
  flipX?: boolean;
  flipY?: boolean;
  gray?: boolean;
}

export interface TextElement extends ElementBase {
  type: 'text';
  text: string;
  size: number;
  color: string;
  bold?: boolean;
  /** A key of FONTS (fonts.ts). None or unknown: the first one. */
  font?: string;
  align?: 'left' | 'center' | 'right';
  /** true: the width follows the text. false: a fixed width, the text wraps. */
  autoW?: boolean;
}

export interface StickyElement extends ElementBase {
  type: 'sticky';
  text: string;
  color: string;
  size?: number;
  font?: string;
}

export interface ShapeElement extends ElementBase {
  type: 'shape';
  kind: 'rect' | 'ellipse';
  color: string;
  fill: 'none' | 'tint' | 'solid';
  stroke: number;
  text?: string;
}

export interface PenElement extends ElementBase {
  type: 'pen';
  /** Flat list x0, y0, x1, y1 ... from (x, y). */
  points: number[];
  color: string;
  stroke: number;
}

export interface ArrowEnd {
  x: number;
  y: number;
  /** The end follows this element. */
  bind?: string;
  /** With bind: the place on the element as a part of its width and height (0 to 1). The end
   *  stays on this spot of the element (it moves, scales and turns with it). */
  u?: number;
  v?: number;
}

export interface ArrowElement extends ElementBase {
  type: 'arrow';
  a: ArrowEnd;
  b: ArrowEnd;
  color: string;
  stroke: number;
  head?: 'end' | 'both' | 'none';
}

export interface FrameElement extends ElementBase {
  type: 'frame';
  name: string;
  /** Not set: grey. */
  color?: string;
  /** The box that the person gave the frame (drawn or resized). x, y, w, h are the box that
   *  shows: this one and what the elements in it need. Not set: the same as x, y, w, h. */
  base?: { x: number; y: number; w: number; h: number };
}

/** A web address as a card: its name and where it goes (no picture of the page). */
export interface LinkElement extends ElementBase {
  type: 'link';
  url: string;
  title: string;
}

export type CanvasElement = ImageElement | TextElement | StickyElement | ShapeElement | PenElement | ArrowElement | FrameElement | LinkElement;

/** The longest side of the stored picture and of its two smaller copies, in pixels. */
export const IMAGE_MAX_SIDE = 4096;
export const PREVIEW_MAX_SIDE = 1024;
export const THUMB_MAX_SIDE = 240;

/** Size of a link card at 100 %. */
export const LINK_W = 240;
export const LINK_H = 52;

/** "https://www.example.com/a/b/" as it stands on a card: "example.com/a/b". */
export const shortUrl = (url: string): string => url.replace(/^https?:\/\/(www\.)?/i, '').replace(/[/?#]+$/, '');

/** A name for a web address without one: the last part of its path in words, else its site. */
export function nameOfUrl(url: string): string {
  try {
    const u = new URL(url);
    const last = decodeURIComponent(u.pathname.split('/').filter(Boolean).pop() ?? '')
      .replace(/\.\w{2,5}$/, '')
      .replace(/[-_+]+/g, ' ')
      .trim();
    // (An id of numbers and letters is no name.)
    const words = last.length > 2 && last.length < 90 && /[a-z]{3}/i.test(last) && !/\d.*\d/.test(last);
    return words ? last[0].toUpperCase() + last.slice(1) : u.hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}
