// The editor of the canvas that is open: its state and what the pointer, the fingers and the keys do
// (with fingers, the tray and links). Plain
// TypeScript, so that a moving pointer does not make React draw. React watches the signals.

import { HOLD_MS, noClick, TOUCH_DEVICE } from '../../lib/app';
import { calm } from '../../lib/look';
import { toast } from '../../lib/signal';
import { undo, undoKey } from '../../lib/undo';
import { inPage } from '../../lib/zoom';
import type { ArrowElement, CanvasElement, FrameElement, ImageElement, LinkElement, PenElement, ShapeElement, StickyElement, TextElement } from './model';
import { LINK_H, LINK_W, nameOfUrl } from './model';
import type { Session } from './doc';
import { imageUrl } from './media';
import { addToTray, keepClip, lastClip, takeFromTray, type TrayItem } from './store';
import { clamp, rafThrottle, Signal } from './util';
import {
  addElements,
  bringToFront,
  cloneElements,
  deleteElements,
  movedProps,
  newId,
  patchElements,
  patchOne,
  resizedKeepCorner,
  rotatedProps,
  scaledProps,
  selectionBounds,
  sendToBack,
  topKeys,
  withGroups,
} from './actions';
import {
  anchoredEnd,
  arrowEnds,
  bounds,
  cameraStep,
  center,
  contains,
  fitRect,
  intersects,
  localToWorld,
  MAX_ZOOM,
  MIN_ZOOM,
  normDeg,
  normRect,
  inShape,
  insideShape,
  penTouches,
  rectToScreen,
  rotate,
  sameCamera,
  screenToWorld,
  shapeTouches,
  union,
  worldToLocal,
  zoomKeeping,
  type Camera,
  type Point,
  type Rect,
} from './geometry';
import { exitElements, glideFrames, glideFrom, markFresh, type Was } from './motion';
import { DEFAULT_FONT, fontsVersion, loadFont } from './fonts';
import { ImageInserter, linksIn } from './images';
import { widthsOf } from './palette';
import { boxProps, fitFrames, frameAt, holdsFor, membersOf, pull, rebase, settle, type Hold } from './frames';
import { cornerDeg } from './cursors';
import { keepPlace, placeOf } from './prefs';

export type Tool = 'select' | 'hand' | 'text' | 'sticky' | 'pen' | 'eraser' | 'arrow' | 'rect' | 'ellipse' | 'frame';
export type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

type Gesture =
  | {
      kind: 'pan';
      sx: number;
      sy: number;
      cam: Camera;
      /** A finger: what a tap does (it did not move). */
      tap?: () => void;
      moved?: boolean;
    }
  /** Two fingers: how far apart they were, and the point between them. */
  | { kind: 'pinch'; cam: Camera; d0: number; mid0: Point }
  | {
      kind: 'move';
      start: Point;
      orig: Map<string, CanvasElement>;
      moved: boolean;
      dup: boolean;
      sx: number;
      sy: number;
      /** Frames that hold on to dragged elements of them (frames.ts). */
      holds: Hold[];
      /** Frames that move in this drag (with their elements). */
      frames: Set<string>;
      /** Pointer speed (px on the screen per ms, smoothed) and the last pointer sample. */
      speed: number;
      last: { x: number; y: number; t: number };
    }
  | { kind: 'resize'; handle: Handle; box: Rect; orig: Map<string, CanvasElement>; keepAspect: boolean; single?: CanvasElement }
  | { kind: 'rotate'; c: Point; a0: number; orig: Map<string, CanvasElement>; single?: CanvasElement; dir0: number }
  | { kind: 'marquee'; start: Point; base: Set<string>; sx: number; sy: number }
  | { kind: 'create'; tool: 'rect' | 'ellipse' | 'frame'; start: Point }
  | { kind: 'arrow'; start: Point; bind?: string }
  | { kind: 'arrowEnd'; id: string; end: 'a' | 'b' }
  | { kind: 'pen'; points: number[] }
  | { kind: 'erase'; last: Point }
  | { kind: 'crop'; handle: Handle | 'move'; start: Point; orig: Rect };

export interface Draft {
  kind: 'rect' | 'ellipse' | 'frame' | 'arrow' | 'pen';
  rect?: Rect;
  a?: Point;
  b?: Point;
  points?: number[];
}

/** Crop mode: the crop rectangle in world coordinates, over the full image. */
export interface CropState {
  id: string;
  full: Rect;
  crop: Rect;
}

/** The menu of what is picked, or of the empty canvas: where it opens (px of the window). */
export interface MenuState {
  x: number;
  y: number;
  world: Point;
}

const CLIP_PREFIX = 'bento-canvas:';
/** A finger or the pointer that moved less than this (px) did not drag. */
const TAP_PX = 6;
/** Two taps within this time are a double-click (ms). */
const DOUBLE_MS = 320;
/** Reach of the eraser around the pointer (px on the screen). */
export const ERASER_RADIUS = 7;
/** How long the trail of the eraser shows (ms). */
export const ERASER_TRAIL_MS = 220;
/** Space around what "fit" shows (px on the screen): more than the bars at the edges (16 + 48
 *  px), so nothing is under them. */
const FIT_MARGIN = 80;

export class Editor {
  readonly camera = new Signal<Camera>({ x: 0, y: 0, z: 1 });
  readonly selection = new Signal<ReadonlySet<string>>(new Set());
  readonly tool = new Signal<Tool>('select');
  readonly editing = new Signal<string | null>(null);
  readonly marquee = new Signal<Rect | null>(null);
  readonly draft = new Signal<Draft | null>(null);
  readonly cropping = new Signal<CropState | null>(null);
  /** A phone: each tap adds to what is picked, or takes from it (a PC has Shift and a frame). */
  readonly adding = new Signal(false);
  /** Only the canvas: the rest of Bento steps aside (Tab). */
  readonly full = new Signal(false);
  readonly menu = new Signal<MenuState | null>(null);
  readonly panning = new Signal(false);
  readonly dropHint = new Signal(false);
  /** While rotating: the angle and where to show it (screen px); dir: the direction of the
   *  rotate cursor (cursors.ts), the corner that was taken, turned with the items. */
  readonly rotating = new Signal<{ deg: number; x: number; y: number; dir: number } | null>(null);
  /** The hotkeys help (H). */
  readonly help = new Signal(false);
  /** While an arrow end is dragged: the element it binds to when it is released here. */
  readonly bindTarget = new Signal<string | null>(null);
  /** The eraser: the pen strokes and shapes it touched in this drag. They fade, and go when it
   *  is released. */
  readonly erasing = new Signal<ReadonlySet<string>>(new Set());
  /** The way of the eraser in the last moments (world points, time in ms): a short trail. */
  readonly eraserTrail = new Signal<{ x: number; y: number; t: number }[]>([]);
  /** While elements that are in no frame are dragged: the frame they go into when they are
   *  released here (it shows a light edge). */
  readonly frameTarget = new Signal<string | null>(null);
  /** Frames that a person resizes now: their box follows the pointer, not a spring. */
  readonly rigidFrames = new Signal<ReadonlySet<string>>(new Set());
  /** Texts (store snapshots) whose size was checked, for the fonts of fittedFonts (refitTexts). */
  private fitted = new WeakSet<CanvasElement>();
  private fittedFonts = -1;
  /** Last used colours (no colour picker: a fixed palette). */
  stickyColor = 'yellow';
  inkColor = 'white';
  shapeColor = 'white';
  frameColor = 'grey';
  /** Last used fonts of new texts and sticky notes (FONTS keys). */
  textFont = DEFAULT_FONT;
  stickyFont = DEFAULT_FONT;
  /** Line widths of new pen strokes and shapes (px on the screen, palette WIDTHS). */
  penWidth = 4;
  shapeWidth = 4;

  readonly images: ImageInserter;
  root: HTMLElement | null = null;
  private gesture: Gesture | null = null;
  private spaceDown = false;
  /** The tool before Space was pressed: Space is the Hand tool while it is down. */
  private toolBeforeSpace: Tool | null = null;
  /** Smooth zoom: the camera moves to this target, a part of the way on each frame. */
  private camTarget: Camera | null = null;
  private camTau = 50;
  private camRaf = 0;
  private camLast = 0;
  /** A drag that started in this page (a text selection, a link): it is not a drop of files. */
  private dragFromPage = false;
  private lastPointer: Point | null = null;
  /** Where the last press on the canvas was (client px), and on what. */
  private downAt: Point | null = null;
  private downTarget: HTMLElement | null = null;
  private disposers: (() => void)[] = [];
  readonly session: Session;
  /** The fingers on the canvas (px of the canvas on the screen). */
  private touches = new Map<number, Point>();
  /** A finger that is held: its menu opens after a moment. */
  private hold: { timer: number; x: number; y: number } | null = null;
  private lastTap: { at: number; x: number; y: number } | null = null;
  /** The arrow keys move the selection: all steps until the key is up are one step of Undo. */
  private nudging = 0;

  constructor(session: Session) {
    this.session = session;
    let lastBatch = 0;
    this.images = new ImageInserter(
      session,
      (msg) => toast(msg, true),
      // All images of one drop are selected at the end. An image goes into the frame under it.
      (ids, batch) => {
        this.settleFrames(ids);
        // (Not while something else is dragged or typed.)
        if (this.editing.value || this.gesture) return;
        this.setSelection(batch === lastBatch ? [...this.selection.value, ...ids] : ids);
        lastBatch = batch;
      },
    );
    // New images: max 70 % of the view (for several images: smaller), never larger than 100 %.
    this.images.maxSide = (count) => {
      const { w, h } = this.size;
      const z = this.camera.value.z;
      return (Math.min(w, h) * 0.7) / z / Math.ceil(Math.sqrt(Math.min(count, 25)));
    };
    // What Undo and Redo put back shows as a move.
    session.animate = (change) => this.animated(change);
    session.finish = () => this.commitEditing();
    this.disposers.push(() => (session.animate = session.finish = null));
    // Keep the selection valid after Undo, and when another device deleted something.
    this.disposers.push(
      session.store.subscribe(() => {
        const sel = this.selection.value;
        if ([...sel].some((id) => !session.store.get(id))) this.selection.set(new Set([...sel].filter((id) => session.store.get(id))));
        const ed = this.editing.value;
        if (ed && !session.store.get(ed)) {
          this.editing.set(null);
          session.endGesture();
        }
      }),
    );
    // Where this canvas is looked at: kept on the device, a moment after the last move.
    let keep = 0;
    const kept = () => {
      window.clearTimeout(keep);
      keep = 0;
      const c = this.camTarget ?? this.camera.value;
      if (this.placed) keepPlace(session.id, [Math.round(c.x), Math.round(c.y), c.z]);
    };
    this.disposers.push(
      this.camera.subscribe(() => {
        if (!keep) keep = window.setTimeout(kept, 800);
      }),
      () => {
        if (keep) kept();
      },
    );
    // Space was down when the window lost the focus: its keyup does not come.
    const onBlur = () => {
      this.spaceDown = false;
      this.endNudge();
      if (this.gesture?.kind !== 'pan') this.endSpaceHand();
    };
    window.addEventListener('blur', onBlur);
    this.disposers.push(() => window.removeEventListener('blur', onBlur));
    const fromPage = () => (this.dragFromPage = true);
    // dragend does not come when the dragged node is gone: the next pointer event ends it too.
    const dragDone = () => (this.dragFromPage = false);
    window.addEventListener('dragstart', fromPage);
    for (const t of ['dragend', 'drop', 'pointermove', 'pointerdown'] as const) window.addEventListener(t, dragDone);
    this.disposers.push(() => {
      window.removeEventListener('dragstart', fromPage);
      for (const t of ['dragend', 'drop', 'pointermove', 'pointerdown'] as const) window.removeEventListener(t, dragDone);
    });
  }

  destroy(): void {
    this.commitEditing();
    this.endNudge();
    this.endHold();
    if (this.session.inGesture) this.session.endGesture();
    for (const d of this.disposers) d();
    this.images.destroy();
    this.stopCamera();
    this.fitEditingText.cancel();
  }

  // ---------------------------------------------------------------- coordinates

  get size(): { w: number; h: number } {
    return { w: this.root?.clientWidth ?? 800, h: this.root?.clientHeight ?? 600 };
  }

  clientToScreen(cx: number, cy: number): Point {
    const r = this.root?.getBoundingClientRect();
    // (Pixels of the page: the text size of Bento is a zoom, lib/zoom.ts.)
    return { x: inPage(cx - (r?.left ?? 0)), y: inPage(cy - (r?.top ?? 0)) };
  }

  clientToWorld(cx: number, cy: number): Point {
    const s = this.clientToScreen(cx, cy);
    return screenToWorld(this.camera.value, s.x, s.y);
  }

  /** Centre of the view, or the last pointer position on the canvas. */
  insertPoint(): Point {
    if (this.lastPointer) return this.lastPointer;
    const { w, h } = this.size;
    return screenToWorld(this.camera.value, w / 2, h / 2);
  }

  // ---------------------------------------------------------------- camera

  /** The first view was set: from now on it is kept. */
  private placed = false;

  /** The first view of the canvas, once what is on it was read: where it was looked at last, else
   *  all of it. */
  start(): void {
    if (this.placed) return;
    this.placed = true;
    const at = placeOf(this.session.id);
    if (at) return this.camera.set({ x: at[0], y: at[1], z: at[2] });
    const r = union(this.session.store.all().map(bounds));
    const { w, h } = this.size;
    this.camera.set(r ? fitRect(r, w, h, this.fitMargin, 1) : { x: w / 2, y: h / 2, z: 1 });
  }

  /** Room at the edges for the bars; a phone has no room to give away. */
  private get fitMargin(): number {
    return this.size.w < 560 ? 28 : FIT_MARGIN;
  }

  /** Set the camera at once (a pan). It stops a smooth zoom. */
  setCamera(cam: Camera): void {
    this.stopCamera();
    this.camera.set(cam);
  }

  /** Move the camera smoothly to `cam`. tau: ms (the move is almost done after 3 tau). A new
   *  target during the move changes the way from where the camera is now. */
  animateCamera(cam: Camera, tau = 50): void {
    if (calm()) return this.setCamera(cam);
    this.camTarget = cam;
    this.camTau = tau;
    if (!this.camRaf) {
      this.camLast = performance.now();
      this.camRaf = requestAnimationFrame(this.camStep);
    }
  }

  /** True while the camera moves to a new view (smooth zoom). */
  get animating(): boolean {
    return this.camTarget !== null;
  }

  private camStep = (now: number): void => {
    this.camRaf = 0;
    const t = this.camTarget;
    if (!t) return;
    const dt = Math.min(64, Math.max(1, now - this.camLast));
    this.camLast = now;
    const next = cameraStep(this.camera.value, t, 1 - Math.exp(-dt / this.camTau));
    if (sameCamera(next, t)) {
      this.camTarget = null;
      this.camera.set(t);
      return;
    }
    this.camera.set(next);
    this.camRaf = requestAnimationFrame(this.camStep);
  };

  private stopCamera(): void {
    if (this.camRaf) cancelAnimationFrame(this.camRaf);
    this.camRaf = 0;
    this.camTarget = null;
  }

  /** Zoom by a factor at a screen point (default: the centre of the view), smoothly. More
   *  zoom steps during the move add up. */
  zoomBy(factor: number, at?: Point, tau = 50): void {
    const { w, h } = this.size;
    const p = at ?? { x: w / 2, y: h / 2 };
    const z = (this.camTarget ?? this.camera.value).z * factor;
    this.animateCamera(zoomKeeping(this.camera.value, p.x, p.y, z), tau);
  }

  zoomTo(z: number): void {
    this.zoomBy(z / (this.camTarget ?? this.camera.value).z, undefined, 70);
  }

  fitAll(): void {
    const r = union(this.session.store.all().map(bounds));
    const { w, h } = this.size;
    if (!r) this.animateCamera({ x: w / 2, y: h / 2, z: 1 }, 70);
    else this.animateCamera(fitRect(r, w, h, this.fitMargin, 1), 70);
  }

  /** Z: show the selection, or all when nothing is selected. */
  fit(): void {
    if (this.selection.value.size) this.fitSelection();
    else this.fitAll();
  }

  fitSelection(): void {
    const r = selectionBounds(this.session, this.selection.value);
    if (!r) return this.fitAll();
    const { w, h } = this.size;
    this.animateCamera(fitRect(r, w, h, this.fitMargin, 4), 70);
  }

  /** Show a rectangle (for frames). */
  showRect(r: Rect): void {
    const { w, h } = this.size;
    this.animateCamera(fitRect(r, w, h, this.fitMargin, 8), 70);
  }

  // ---------------------------------------------------------------- selection

  setSelection(ids: Iterable<string>): void {
    this.selection.set(withGroups(this.session, ids));
  }

  clearSelection(): void {
    this.adding.set(false);
    if (this.selection.value.size) this.selection.set(new Set());
  }

  selectAll(): void {
    this.selection.set(new Set(this.session.store.all().map((e) => e.id)));
  }

  selected(): CanvasElement[] {
    return [...this.selection.value].map((id) => this.session.store.get(id)).filter((e): e is CanvasElement => !!e);
  }

  setTool(t: Tool): void {
    this.commitEditing();
    this.cancelCrop();
    this.toolBeforeSpace = null;
    this.tool.set(t);
    if (t !== 'select') this.clearSelection();
  }

  /** Space is up again: back to the tool from before (after the drag of the view). */
  private endSpaceHand(): void {
    const t = this.toolBeforeSpace;
    if (t === null) return;
    this.toolBeforeSpace = null;
    if (this.tool.value === 'hand') this.tool.set(t);
  }

  // ---------------------------------------------------------------- pointer input

  onPointerDown = (e: React.PointerEvent): void => {
    if (!this.root) return;
    const target = e.target as HTMLElement;
    if (target.closest('[data-ui]')) return;
    this.endNudge();
    this.byTouch = e.pointerType === 'touch';
    // The icon of a link opens it: a click for the browser.
    if (target.closest('[data-open]') && e.button === 0 && this.tool.value === 'select' && !this.spaceDown) return;
    if (this.byTouch) {
      this.touches.set(e.pointerId, this.clientToScreen(e.clientX, e.clientY));
      if (this.touches.size === 2) return this.startPinch(e);
      if (this.touches.size > 2) return;
    }
    this.downAt = { x: e.clientX, y: e.clientY };
    this.downTarget = target;
    // A text selection in the page would start a drag of that text (and its images) on the
    // next press on it. The canvas never selects text, so remove it.
    if (!target.closest('[data-editor]')) window.getSelection()?.removeAllRanges();
    const world = this.clientToWorld(e.clientX, e.clientY);
    const scr = this.clientToScreen(e.clientX, e.clientY);

    if (e.button === 1 || (e.button === 0 && (this.spaceDown || this.tool.value === 'hand'))) {
      e.preventDefault();
      this.stopCamera();
      this.startGesture(e, { kind: 'pan', sx: e.clientX, sy: e.clientY, cam: this.camera.value });
      this.panning.set(true);
      return;
    }
    if (e.button === 2) return; // context menu: onContextMenu
    if (e.button !== 0) return;

    const crop = this.cropping.value;
    if (crop) {
      const h = target.closest<HTMLElement>('[data-crop]')?.dataset.crop as Handle | 'move' | undefined;
      if (h) {
        this.startGesture(e, { kind: 'crop', handle: h, start: world, orig: { ...crop.crop } });
        return;
      }
      this.commitCrop();
      return;
    }

    if (this.editing.value) {
      if (target.closest('[data-editor]')) return;
      this.commitEditing();
    }

    const corner = target.closest<HTMLElement>('[data-rotate]')?.dataset.rotate;
    if (corner && this.tool.value === 'select') {
      const sel = this.rotatable();
      if (sel.length === 0) return;
      // One element turns around its own centre, more elements around the centre of all.
      const single = sel.length === 1 ? sel[0] : undefined;
      const c = single && single.type !== 'arrow' ? { x: single.x + single.w / 2, y: single.y + single.h / 2 } : center(union(sel.map(bounds))!);
      this.session.beginGesture();
      // The corner turns with one element (its rotated box); more elements: a box that is not turned.
      const dir0 = cornerDeg(corner, single ? (single.r ?? 0) : 0);
      this.startGesture(e, { kind: 'rotate', c, a0: Math.atan2(world.y - c.y, world.x - c.x), orig: new Map(sel.map((el) => [el.id, el])), single, dir0 });
      this.rotating.set({ deg: single?.r ?? 0, x: scr.x, y: scr.y, dir: dir0 });
      return;
    }

    const arrowEnd = target.closest<HTMLElement>('[data-arrow-end]')?.dataset.arrowEnd as 'a' | 'b' | undefined;
    if (arrowEnd && this.tool.value === 'select') {
      const sel = this.selected();
      if (sel.length !== 1 || sel[0]!.type !== 'arrow' || sel[0]!.locked) return;
      this.session.beginGesture();
      this.startGesture(e, { kind: 'arrowEnd', id: sel[0]!.id, end: arrowEnd });
      return;
    }

    const handle = target.closest<HTMLElement>('[data-handle]')?.dataset.handle as Handle | undefined;
    if (handle && this.tool.value === 'select') {
      const sel = this.selected().filter((el) => !el.locked);
      const box = union(sel.map(bounds));
      if (!box || sel.length === 0) return;
      const onlyFree = sel.every((el) => el.type === 'shape' || el.type === 'frame' || (el.type === 'text' && handle.length === 1));
      // Sticky notes stay square: they only scale the same in x and y.
      const square = sel.some((el) => el.type === 'sticky');
      // One rotated element: the handles are on its rotated box. In a selection of more
      // elements, rotated ones can only scale the same in x and y.
      const single = sel.length === 1 && sel[0]!.r ? sel[0] : undefined;
      const rotated = !single && sel.some((el) => !!el.r);
      // A resized frame follows the pointer (no spring); when released, it fits its elements.
      const frames = sel.filter((el) => el.type === 'frame').map((el) => el.id);
      if (frames.length) this.rigidFrames.set(new Set(frames));
      this.session.beginGesture();
      this.startGesture(e, {
        kind: 'resize',
        handle,
        box,
        orig: new Map(sel.map((el) => [el.id, el])),
        keepAspect: rotated || square || (onlyFree ? e.shiftKey : !e.shiftKey),
        single,
      });
      return;
    }

    const tool = this.tool.value;
    if (this.byTouch && this.touchDown(e, target, world)) return;
    // Only the line of a shape can be clicked. Inside a selected shape: it stays selected and
    // moves (and a double-click edits its text).
    const hitId = target.closest<HTMLElement>('[data-id]')?.dataset.id ?? (tool === 'select' && !e.shiftKey ? this.selectedShapeAt(world)?.id : undefined);

    if (tool === 'select') {
      if (hitId) {
        const sel = this.selection.value;
        if (e.shiftKey) {
          const g = withGroups(this.session, [hitId]);
          const next = new Set(sel);
          const all = [...g].every((id) => next.has(id));
          for (const id of g) all ? next.delete(id) : next.add(id);
          this.selection.set(next);
          return;
        }
        if (!sel.has(hitId)) this.setSelection([hitId]);
        this.startMove(e, world, e.altKey);
        return;
      }
      if (!e.shiftKey) this.clearSelection();
      this.startGesture(e, { kind: 'marquee', start: world, base: new Set(this.selection.value), sx: scr.x, sy: scr.y });
      return;
    }

    if (tool === 'text' || tool === 'sticky') {
      e.preventDefault();
      this.createTextLike(tool, world, hitId);
      return;
    }
    if (tool === 'rect' || tool === 'ellipse' || tool === 'frame') {
      this.startGesture(e, { kind: 'create', tool, start: world });
      this.draft.set({ kind: tool, rect: { x: world.x, y: world.y, w: 0, h: 0 } });
      return;
    }
    if (tool === 'arrow') {
      const bind = hitId && this.session.store.get(hitId)?.type !== 'arrow' ? hitId : undefined;
      this.startGesture(e, { kind: 'arrow', start: world, bind });
      this.draft.set({ kind: 'arrow', a: world, b: world });
      return;
    }
    if (tool === 'pen') {
      this.startGesture(e, { kind: 'pen', points: [world.x, world.y] });
      this.draft.set({ kind: 'pen', points: [world.x, world.y] });
      return;
    }
    if (tool === 'eraser') {
      e.preventDefault();
      this.startGesture(e, { kind: 'erase', last: world });
      this.eraserTrail.set([{ x: world.x, y: world.y, t: performance.now() }]);
      this.eraseAlong(world, world);
    }
  };

  // ---------------------------------------------------------------- fingers

  /** The last press was a finger. */
  private byTouch = false;

  /** One finger with the pointer or a tool that is placed by a tap. It moves the view, unless it
   *  is on something that is picked (that moves), and a tap picks or places. Held, it opens the
   *  menu. True: that is what this finger does. */
  private touchDown(e: React.PointerEvent, target: HTMLElement, world: Point): boolean {
    const tool = this.tool.value;
    if (tool !== 'select' && tool !== 'text' && tool !== 'sticky') return false;
    const id = target.closest<HTMLElement>('[data-id]')?.dataset.id;
    const at = { x: e.clientX, y: e.clientY };
    if (tool === 'select') this.startHold(at);
    if (tool === 'select' && id && this.selection.value.has(id)) {
      this.startMove(e, world, false);
      return true;
    }
    this.stopCamera();
    const tap = () => {
      if (tool !== 'select') return this.createTextLike(tool, world, id);
      const inside = id ?? this.selectedShapeAt(world)?.id;
      if (this.adding.value && inside) return this.toggle(inside);
      if (this.isDouble(at)) return this.openAt(target, world);
      if (inside) this.setSelection([inside]);
      else this.clearSelection();
    };
    this.startGesture(e, { kind: 'pan', sx: e.clientX, sy: e.clientY, cam: this.camera.value, tap });
    return true;
  }

  /** Into what is picked, or out of it. */
  private toggle(id: string): void {
    const sel = this.selection.value;
    const ids = withGroups(this.session, [id]);
    const next = new Set(sel);
    for (const x of ids) if (sel.has(id)) next.delete(x);
    else next.add(x);
    this.selection.set(next);
    if (!next.size) this.adding.set(false);
  }

  /** The second tap at one place. */
  private isDouble(at: Point): boolean {
    const last = this.lastTap;
    const now = performance.now();
    this.lastTap = { at: now, ...at };
    if (!last || now - last.at > DOUBLE_MS || Math.hypot(at.x - last.x, at.y - last.y) > 24) return false;
    this.lastTap = null;
    return true;
  }

  private startHold(at: Point): void {
    this.endHold();
    this.hold = {
      ...at,
      timer: window.setTimeout(() => {
        this.hold = null;
        if (this.touches.size !== 1) return;
        // (The Android app buzzes itself; a browser may.)
        if (window.bentoAndroid?.buzz) void window.bentoAndroid.buzz().catch(() => {});
        else navigator.vibrate?.(8);
        this.dropGesture();
        noClick();
        this.openMenu(at.x, at.y, document.elementFromPoint(at.x, at.y));
      }, HOLD_MS),
    };
  }

  private endHold(): void {
    window.clearTimeout(this.hold?.timer);
    this.hold = null;
  }

  /** What the pointer does now was not meant: all is as before it. */
  private dropGesture(): void {
    const g = this.gesture;
    this.gesture = null;
    this.panning.set(false);
    this.applyMove.cancel();
    this.applyResize.cancel();
    this.applyRotate.cancel();
    this.moveArrowEnd.cancel();
    this.draft.set(null);
    this.marquee.set(null);
    this.rotating.set(null);
    this.bindTarget.set(null);
    this.frameTarget.set(null);
    this.rigidFrames.set(new Set());
    if (g?.kind === 'erase') this.cancelErase();
    if (g && ['move', 'resize', 'rotate', 'arrowEnd'].includes(g.kind)) this.session.cancelGesture();
  }

  /** The second finger: what the first one began is dropped, and the view follows the two. */
  private startPinch(e: React.PointerEvent): void {
    this.endHold();
    this.dropGesture();
    this.stopCamera();
    const [a, b] = [...this.touches.values()];
    this.startGesture(e, { kind: 'pinch', cam: this.camera.value, d0: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), mid0: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } });
  }

  private movePinch(g: Extract<Gesture, { kind: 'pinch' }>): void {
    const [a, b] = [...this.touches.values()];
    if (!a || !b) return;
    const z = clamp((g.cam.z * Math.hypot(a.x - b.x, a.y - b.y)) / g.d0, MIN_ZOOM, MAX_ZOOM);
    const w = screenToWorld(g.cam, g.mid0.x, g.mid0.y);
    this.setCamera({ z, x: (a.x + b.x) / 2 - w.x * z, y: (a.y + b.y) / 2 - w.y * z });
  }

  private startGesture(e: { pointerId: number }, g: Gesture): void {
    this.gesture = g;
    try {
      this.root?.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  }

  private startMove(e: { pointerId: number; clientX: number; clientY: number }, world: Point, dup: boolean): void {
    const all = this.session.store.all();
    const ids = new Set(this.selection.value);
    // Frames carry the elements in them.
    const frames = new Set<string>();
    for (const id of [...ids]) {
      if (this.session.store.get(id)?.type !== 'frame') continue;
      frames.add(id);
      for (const c of membersOf(all, id)) ids.add(c.id);
    }
    const orig = new Map<string, CanvasElement>();
    for (const id of ids) {
      const el = this.session.store.get(id);
      if (el && !el.locked) orig.set(id, el);
    }
    if (orig.size === 0) return;
    this.session.beginGesture();
    const s = this.clientToScreen(e.clientX, e.clientY);
    const holds = holdsFor(all, new Set(orig.keys()));
    this.startGesture(e, { kind: 'move', start: world, orig, moved: false, dup, sx: s.x, sy: s.y, holds, frames, speed: 0, last: { x: s.x, y: s.y, t: performance.now() } });
  }

  /** Frames while elements are dragged (frames.ts): a frame holds on to its elements that go a
   *  little out of it and grows; when they go far or fast, it lets them go and gets its old box
   *  again. Patches for the frames, in the same step as the move. */
  private holdPatches(g: Extract<Gesture, { kind: 'move' }>, dx: number, dy: number): Map<string, Partial<CanvasElement>> {
    const out = new Map<string, Partial<CanvasElement>>();
    const z = this.camera.value.z;
    for (const h of g.holds) {
      if (h.free) continue;
      const p = pull(h, dx, dy, z, g.speed);
      if (p.letGo) h.free = true;
      out.set(h.id, boxProps(h.base, p.letGo ? h.rest : p.box));
    }
    return out;
  }

  /** While elements that are in no frame (or that a frame let go) are dragged: the frame under
   *  their centre, that they go into when they are released. */
  private dropFrame(g: Extract<Gesture, { kind: 'move' }>): string | null {
    const held = new Set<string>();
    for (const h of g.holds) if (!h.free) for (const id of h.ids) held.add(id);
    const boxes: Rect[] = [];
    for (const [id, el] of g.orig) {
      if (el.type === 'frame' || held.has(id) || (el.frame && g.frames.has(el.frame))) continue;
      const now = this.session.store.get(id);
      if (now) boxes.push(bounds(now));
    }
    const box = union(boxes);
    return box ? (frameAt(this.session.store.all(), center(box), g.frames)?.id ?? null) : null;
  }

  /** Frames after a change of these elements (frames.ts settle), in the same undo step as the
   *  change. quiet: no undo step (for a change without one). */
  private settleFrames(ids: Iterable<string>, opts?: Parameters<typeof settle>[2], quiet = false): void {
    const p = settle(this.session.store.all(), ids, opts);
    if (p.size) patchElements(this.session, p, quiet);
  }

  private applyMove = rafThrottle((g: Extract<Gesture, { kind: 'move' }>, dx: number, dy: number) => {
    const patches = this.holdPatches(g, dx, dy);
    for (const [id, el] of g.orig) patches.set(id, movedProps(el, dx, dy));
    patchElements(this.session, patches);
  });

  private applyResize = rafThrottle((g: Extract<Gesture, { kind: 'resize' }>, p: Point) => {
    if (g.single) return this.resizeRotated(g, g.single, p);
    const b = g.box;
    const h = g.handle;
    // Anchor: the opposite side or corner.
    const ax = h.includes('w') ? b.x + b.w : h.includes('e') ? b.x : b.x;
    const ay = h.includes('n') ? b.y + b.h : h.includes('s') ? b.y : b.y;
    let sx = h.includes('e') ? (p.x - b.x) / b.w : h.includes('w') ? (b.x + b.w - p.x) / b.w : 1;
    let sy = h.includes('s') ? (p.y - b.y) / b.h : h.includes('n') ? (b.y + b.h - p.y) / b.h : 1;
    if (g.keepAspect) {
      const s = h.length === 2 ? Math.max(sx, sy) : h === 'e' || h === 'w' ? sx : sy;
      sx = s;
      sy = s;
    }
    sx = Math.max(0.01, sx);
    sy = Math.max(0.01, sy);
    const patches = new Map<string, Partial<CanvasElement>>();
    for (const [id, el] of g.orig) {
      const np = scaledProps(el, ax, ay, sx, sy);
      if (el.type === 'text' && h.length === 1 && (h === 'e' || h === 'w') && !g.keepAspect) {
        // Side handle of a text: change the width, the text wraps.
        patches.set(id, { x: np.x, w: np.w, autoW: false, size: (el as TextElement).size } as Partial<TextElement>);
      } else patches.set(id, np);
    }
    patchElements(this.session, patches);
  });

  /** Resize one rotated element: the same as an other element, but in its own axes. */
  private resizeRotated(g: Extract<Gesture, { kind: 'resize' }>, el: CanvasElement, p: Point): void {
    const h = g.handle;
    const q = worldToLocal(el, p);
    let sx = h.includes('e') ? q.x / el.w : h.includes('w') ? (el.w - q.x) / el.w : 1;
    let sy = h.includes('s') ? q.y / el.h : h.includes('n') ? (el.h - q.y) / el.h : 1;
    if (g.keepAspect) {
      const s = h.length === 2 ? Math.max(sx, sy) : h === 'e' || h === 'w' ? sx : sy;
      sx = s;
      sy = s;
    }
    sx = Math.max(0.01, sx);
    sy = Math.max(0.01, sy);
    // Size and type props (text size, pen points) as for an element that is not rotated.
    const np = scaledProps({ ...el, r: undefined } as CanvasElement, el.x, el.y, sx, sy);
    const w = np.w!;
    const hh = np.h!;
    // The opposite side or corner stays at its place on the screen.
    const left = h.includes('w') ? el.w - w : 0;
    const top = h.includes('n') ? el.h - hh : 0;
    const c = localToWorld(el, left + w / 2, top + hh / 2);
    const x = c.x - w / 2;
    const y = c.y - hh / 2;
    const patch =
      el.type === 'text' && (h === 'e' || h === 'w') && !g.keepAspect
        ? ({ x, y, w, autoW: false, size: el.size } as Partial<TextElement>)
        : { ...np, x, y };
    patchElements(this.session, new Map([[el.id, patch]]));
  }

  private applyRotate = rafThrottle((g: Extract<Gesture, { kind: 'rotate' }>, p: Point, steps: boolean, scr: Point) => {
    let deg = ((Math.atan2(p.y - g.c.y, p.x - g.c.x) - g.a0) * 180) / Math.PI;
    let shown: number;
    if (g.single && g.single.type !== 'arrow') {
      // Shift: the angle of the element in steps of 15 degrees.
      const r0 = g.single.r ?? 0;
      let to = r0 + deg;
      if (steps) to = Math.round(to / 15) * 15;
      deg = to - r0;
      shown = normDeg(to);
    } else {
      if (steps) deg = Math.round(deg / 15) * 15;
      shown = normDeg(deg);
    }
    const patches = new Map<string, Partial<CanvasElement>>();
    for (const [id, el] of g.orig) patches.set(id, rotatedProps(el, g.c, deg));
    patchElements(this.session, patches);
    this.rotating.set({ deg: shown, x: scr.x, y: scr.y, dir: g.dir0 + deg });
  });

  /** Selected elements that can rotate (not locked, no frames). */
  rotatable(): CanvasElement[] {
    const sel = this.selected();
    if (sel.some((el) => el.type === 'frame')) return [];
    return sel.filter((el) => !el.locked);
  }

  resetRotation(): void {
    patchElements(this.session, new Map(this.rotatable().filter((el) => el.r).map((el) => [el.id, { r: undefined }])));
  }

  onPointerMove = (e: React.PointerEvent): void => {
    const world = this.clientToWorld(e.clientX, e.clientY);
    // (A finger points only while it is there.)
    this.lastPointer = e.pointerType === 'touch' ? null : world;
    if (this.touches.has(e.pointerId)) this.touches.set(e.pointerId, this.clientToScreen(e.clientX, e.clientY));
    if (this.hold && Math.hypot(e.clientX - this.hold.x, e.clientY - this.hold.y) > 8) this.endHold();
    const g = this.gesture;
    if (!g) return;
    switch (g.kind) {
      case 'pinch':
        this.movePinch(g);
        break;
      case 'pan':
        if (g.tap && !g.moved) {
          if (Math.hypot(e.clientX - g.sx, e.clientY - g.sy) < TAP_PX) break;
          g.moved = true;
        }
        this.setCamera({ ...g.cam, x: g.cam.x + inPage(e.clientX - g.sx), y: g.cam.y + inPage(e.clientY - g.sy) });
        break;
      case 'move': {
        const s = this.clientToScreen(e.clientX, e.clientY);
        // Pointer speed, smoothed: a fast drag out of a frame lets go of it.
        const now = performance.now();
        const dt = Math.max(1, now - g.last.t);
        g.speed = g.speed * 0.4 + (Math.hypot(s.x - g.last.x, s.y - g.last.y) / dt) * 0.6;
        g.last = { x: s.x, y: s.y, t: now };
        if (!g.moved && Math.hypot(s.x - g.sx, s.y - g.sy) < (this.byTouch ? TAP_PX : 3)) return;
        if (!g.moved && g.dup) {
          // Alt + drag: move a copy, the original stays. The copies are in no frame yet.
          const copies = cloneElements(this.session, [...g.orig.values()], 0, 0);
          addElements(this.session, copies);
          g.orig = new Map(copies.map((c) => [c.id, c]));
          g.holds = [];
          g.frames = new Set(copies.filter((c) => c.type === 'frame').map((c) => c.id));
          this.selection.set(new Set(copies.map((c) => c.id)));
        }
        g.moved = true;
        this.applyMove(g, world.x - g.start.x, world.y - g.start.y);
        this.frameTarget.set(this.dropFrame(g));
        break;
      }
      case 'resize':
        this.applyResize(g, world);
        break;
      case 'rotate':
        this.applyRotate(g, world, e.shiftKey, this.clientToScreen(e.clientX, e.clientY));
        break;
      case 'marquee': {
        const r = normRect(g.start, world);
        this.marquee.set(r);
        const hit = new Set(g.base);
        const z = this.camera.value.z;
        for (const el of this.session.store.all()) {
          const b = bounds(el);
          if (el.type === 'frame') {
            // A frame when the area touches it or its name, but not an area that
            // is all inside it: that selects what is in the frame.
            const fs = 12 / Math.min(1, z);
            if (!intersects(r, { x: b.x, y: b.y - fs * 1.6, w: b.w, h: b.h + fs * 1.6 }) || contains(b, r)) continue;
          } else if (!intersects(r, b) || (el.type === 'shape' && insideShape(el, r))) continue;
          hit.add(el.id);
        }
        this.selection.set(withGroups(this.session, hit));
        break;
      }
      case 'create': {
        let r = normRect(g.start, world);
        if (e.shiftKey) {
          const s = Math.max(r.w, r.h);
          r = { x: world.x < g.start.x ? g.start.x - s : g.start.x, y: world.y < g.start.y ? g.start.y - s : g.start.y, w: s, h: s };
        }
        this.draft.set({ kind: g.tool, rect: r });
        break;
      }
      case 'arrow':
        this.draft.set({ kind: 'arrow', a: g.start, b: world });
        this.bindTarget.set(this.arrowTarget(e.clientX, e.clientY) ?? null);
        break;
      case 'arrowEnd':
        // The end follows the pointer; it binds (or not) when it is released.
        this.moveArrowEnd(g, { x: world.x, y: world.y });
        this.bindTarget.set(this.arrowTarget(e.clientX, e.clientY, g.id) ?? null);
        break;
      case 'pen': {
        // All pointer positions since the last event (the browser sends one event per frame,
        // the mouse has more): a fast stroke stays round.
        const all = (e.nativeEvent as PointerEvent).getCoalescedEvents?.() ?? [];
        const pts = all.length ? all.map((c) => this.clientToWorld(c.clientX, c.clientY)) : [world];
        const minStep = 1 / this.camera.value.z;
        let added = false;
        for (const p of pts) {
          const n = g.points.length;
          if (Math.hypot(p.x - g.points[n - 2]!, p.y - g.points[n - 1]!) < minStep) continue;
          g.points.push(p.x, p.y);
          added = true;
        }
        if (added) this.draft.set({ kind: 'pen', points: g.points });
        break;
      }
      case 'erase': {
        // All pointer positions since the last event: a fast stroke of the eraser misses nothing.
        const all = (e.nativeEvent as PointerEvent).getCoalescedEvents?.() ?? [];
        const pts = all.length ? all.map((c) => this.clientToWorld(c.clientX, c.clientY)) : [world];
        for (const p of pts) {
          this.eraseAlong(g.last, p);
          g.last = p;
        }
        const now = performance.now();
        this.eraserTrail.set([...this.eraserTrail.value.filter((p) => now - p.t < ERASER_TRAIL_MS), ...pts.map((p) => ({ x: p.x, y: p.y, t: now }))]);
        break;
      }
      case 'crop':
        this.moveCrop(g, world);
        break;
    }
  };

  /** Pen strokes and shapes that the eraser touches on its way from a to b
   *  (world) fade (erasing). An eraser deletes the whole stroke or shape, not a part of it: a
   *  shape when it touches its line (a filled shape: also inside). Locked ones stay. */
  private eraseAlong(a: Point, b: Point): void {
    const r = ERASER_RADIUS / this.camera.value.z;
    let hit: Set<string> | null = null;
    for (const el of this.session.store.all()) {
      if ((el.type !== 'pen' && el.type !== 'shape') || el.locked || this.erasing.value.has(el.id)) continue;
      const reach = r + (el.stroke || (el.type === 'pen' ? 4 : 3)) / 2;
      // Quick test first: the way of the eraser, wider by the reach, and the box of the element.
      const way = { x: Math.min(a.x, b.x) - reach, y: Math.min(a.y, b.y) - reach, w: Math.abs(a.x - b.x) + 2 * reach, h: Math.abs(a.y - b.y) + 2 * reach };
      if (!intersects(way, bounds(el))) continue;
      if (el.type === 'pen' ? penTouches(el, a, b, reach) : shapeTouches(el, a, b, reach)) (hit ??= new Set(this.erasing.value)).add(el.id);
    }
    if (hit) this.erasing.set(hit);
  }

  /** Esc during a drag of the eraser: nothing is deleted. */
  private cancelErase(): void {
    this.gesture = null;
    this.erasing.set(new Set());
    this.eraserTrail.set([]);
  }

  /** The system took the pointer (a call, a gesture of the phone): nothing of it is kept. */
  onPointerCancel = (e: React.PointerEvent): void => {
    this.touches.delete(e.pointerId);
    this.endHold();
    this.dropGesture();
  };

  onPointerUp = (e: React.PointerEvent): void => {
    this.touches.delete(e.pointerId);
    this.endHold();
    const g = this.gesture;
    this.gesture = null;
    this.panning.set(false);
    if (!g) return;
    if (g.kind === 'pinch') {
      // The finger that stays moves the view on.
      const left = [...this.touches.values()][0];
      const r = this.root?.getBoundingClientRect();
      const k = r && this.root ? r.width / Math.max(1, this.root.clientWidth) : 1;
      if (left) this.gesture = { kind: 'pan', sx: (r?.left ?? 0) + left.x * k, sy: (r?.top ?? 0) + left.y * k, cam: this.camera.value };
      return;
    }
    if (g.kind === 'pan') {
      if (!this.spaceDown) this.endSpaceHand();
      if (g.tap && !g.moved) g.tap();
      return;
    }
    const world = this.clientToWorld(e.clientX, e.clientY);
    switch (g.kind) {
      case 'move':
        this.applyMove.flush();
        this.frameTarget.set(null);
        if (g.moved) {
          // Released: elements go into the frame under them (or stay in the frame that held
          // them), and the frames fit their elements. Not the elements that move with their frame.
          const leave = new Set(g.holds.filter((h) => h.free).flatMap((h) => h.ids));
          const ids = [...g.orig.values()].filter((el) => el.type !== 'frame' && !(el.frame && g.frames.has(el.frame))).map((el) => el.id);
          this.settleFrames(ids, { leave });
        }
        this.session.endGesture();
        if (!g.moved && !e.shiftKey) {
          if (this.byTouch && this.downAt && this.isDouble(this.downAt)) this.openAt(this.downTarget, world);
          else {
            // A click on an element of a multi-selection selects only it (or its group). (The
            // canvas has the pointer: what was pressed is `downTarget`.)
            const id = this.downTarget?.closest<HTMLElement>('[data-id]')?.dataset.id;
            if (id && this.adding.value) this.toggle(id);
            else if (id && this.selection.value.size > 1) this.setSelection([id]);
          }
        }
        break;
      case 'resize': {
        this.applyResize.flush();
        // A frame: its new box is its base, its elements are what is in it now. Then the
        // frames fit their elements (on a spring).
        this.rigidFrames.set(new Set());
        for (const el of g.orig.values()) {
          if (el.type !== 'frame') continue;
          const p = rebase(this.session.store.all(), el.id);
          if (p.size) patchElements(this.session, p);
        }
        this.settleFrames([...g.orig.values()].filter((el) => el.type !== 'frame').map((el) => el.id));
        this.session.endGesture();
        break;
      }
      case 'rotate':
        this.applyRotate.flush();
        this.settleFrames(g.orig.keys());
        this.session.endGesture();
        this.rotating.set(null);
        break;
      case 'marquee':
        this.marquee.set(null);
        break;
      case 'create':
        this.finishCreate(g.tool, g.start, world, e.shiftKey);
        break;
      case 'arrow':
        this.bindTarget.set(null);
        this.finishArrow(g, world, e);
        break;
      case 'arrowEnd': {
        this.bindTarget.set(null);
        // Released on an element: the end stays on that spot of it. Outside: it is free.
        const t = this.arrowTarget(e.clientX, e.clientY, g.id);
        const el = t ? this.session.store.get(t) : undefined;
        this.moveArrowEnd.cancel();
        patchOne(this.session, g.id, { [g.end]: el ? anchoredEnd(el, world) : { x: world.x, y: world.y } } as Partial<ArrowElement>);
        this.session.endGesture();
        break;
      }
      case 'pen':
        this.finishPen(g.points);
        break;
      case 'erase': {
        // All touched strokes go in one step (one undo), with a puff.
        const ids = [...this.erasing.value].filter((id) => this.session.store.get(id));
        exitElements(ids, 'poof');
        this.erasing.set(new Set());
        if (ids.length) deleteElements(this.session, ids);
        break;
      }
      case 'crop':
        break;
    }
  };

  onPointerLeave = (): void => {
    this.lastPointer = null;
  };

  onWheel = (e: WheelEvent): void => {
    if ((e.target as HTMLElement).closest('[data-ui]')) {
      // The bars and the tray scroll. Ctrl + wheel never zooms the whole page.
      if (e.ctrlKey) e.preventDefault();
      return;
    }
    e.preventDefault();
    const s = this.clientToScreen(e.clientX, e.clientY);
    if (e.shiftKey && !e.ctrlKey) {
      // Shift + wheel: pan sideways.
      const cam = this.camera.value;
      this.setCamera({ ...cam, x: cam.x - (e.deltaY || e.deltaX) });
      return;
    }
    const unit = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1;
    const dy = clamp(e.deltaY * unit, -200, 200);
    // PureRef style: the mouse wheel zooms at the cursor (pinch on a touchpad too).
    this.zoomBy(Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0018)), s, e.ctrlKey ? 30 : 50);
  };

  onContextMenu = (e: React.MouseEvent): void => {
    const target = e.target as HTMLElement;
    // (In a field and on a bar: nothing. The menu of the system never shows: App.tsx.)
    if (target.closest('[data-ui], [data-editor], [data-popover]')) return;
    e.preventDefault();
    // A finger that is held opens it by itself (startHold).
    if (this.byTouch) return;
    this.openMenu(e.clientX, e.clientY, target, e.shiftKey);
  };

  private openMenu(x: number, y: number, target: Element | null, more = false): void {
    const world = this.clientToWorld(x, y);
    this.commitEditing();
    const id = target?.closest<HTMLElement>('[data-id]')?.dataset.id ?? this.selectedShapeAt(world)?.id;
    if (id && !this.selection.value.has(id)) this.setSelection([id]);
    if (!id && !more && !this.inSelection(world)) this.clearSelection();
    if (this.tool.value !== 'select') this.tool.set('select');
    this.menu.set({ x, y, world });
  }

  /** Inside the box of several picked things (between them): the menu is for them. */
  private inSelection(p: Point): boolean {
    if (this.selection.value.size < 2) return false;
    const r = selectionBounds(this.session, this.selection.value);
    return !!r && contains(r, { ...p, w: 0, h: 0 });
  }

  onDoubleClick = (e: React.MouseEvent): void => {
    // In a text field a double-click selects a word: no new text there. (Two taps: isDouble.)
    if (this.byTouch || (e.target as HTMLElement).closest('[data-ui], [data-editor]')) return;
    // Click, then press again and drag at once: the browser sees a double-click. It is a move.
    if (this.downAt && Math.hypot(e.clientX - this.downAt.x, e.clientY - this.downAt.y) > 6) return;
    // The element that was pressed. The browser sends the double-click to the canvas (it has
    // the pointer capture of the press), so its target is not the element.
    this.openAt(this.downTarget ?? (e.target as HTMLElement), this.clientToWorld(e.clientX, e.clientY));
  };

  /** A double-click or two taps: write in it, crop it, open it; on the empty canvas a new text. */
  private openAt(down: HTMLElement | null, world: Point): void {
    if (down?.closest('[data-ui], [data-editor], [data-handle], [data-rotate], [data-crop]')) return;
    // Inside a selected shape (only its line can be clicked): edit its text.
    const id = down?.closest<HTMLElement>('[data-id]')?.dataset.id ?? this.selectedShapeAt(world)?.id;
    if (!id) {
      if (this.tool.value === 'select') this.createTextLike('text', world);
      return;
    }
    const el = this.session.store.get(id);
    if (!el) return;
    if (el.type === 'link') return openLink(el);
    if (el.locked) return;
    if (el.type === 'text' || el.type === 'sticky' || el.type === 'shape' || el.type === 'frame') this.startEditing(id);
    else if (el.type === 'image') this.startCrop(id);
  }

  // ---------------------------------------------------------------- create

  createTextLike(tool: 'text' | 'sticky', p: Point, hitId?: string): void {
    const hit = hitId ? this.session.store.get(hitId) : undefined;
    if (hit && !hit.locked && (hit.type === tool || (tool === 'text' && hit.type === 'shape'))) {
      this.tool.set('select');
      this.startEditing(hit.id);
      return;
    }
    const z = this.camera.value.z;
    const id = newId();
    const key = topKeys(this.session, 1)[0];
    // The new thing and what is typed into it are one step of Undo.
    this.session.beginGesture(true);
    if (tool === 'text') {
      const size = clamp(Math.round(22 / z), 6, 600);
      const el: TextElement = { id, type: 'text', x: p.x, y: p.y - size * 0.6, w: size, h: size * 1.25, z: key, text: '', size, color: this.inkColor, font: this.textFont, autoW: true };
      addElements(this.session, [el]);
    } else {
      const s = clamp(Math.round(200 / z), 40, 4000);
      const el: StickyElement = { id, type: 'sticky', x: p.x - s / 2, y: p.y - s / 2, w: s, h: s, z: key, text: '', color: this.stickyColor, size: Math.round(s / 12), font: this.stickyFont };
      markFresh([id]);
      addElements(this.session, [el]);
    }
    this.settleFrames([id]);
    this.startEditing(id);
    this.tool.set('select');
  }

  private finishCreate(tool: 'rect' | 'ellipse' | 'frame', a: Point, b: Point, square: boolean): void {
    this.draft.set(null);
    const z = this.camera.value.z;
    let r = normRect(a, b);
    if (square) {
      const s = Math.max(r.w, r.h);
      r = { ...r, w: s, h: s };
    }
    if (r.w * z < 6 || r.h * z < 6) {
      // A click without drag: default size, centred at the click.
      const w = (tool === 'frame' ? 640 : 160) / z;
      const h = (tool === 'frame' ? 400 : 100) / z;
      r = { x: a.x - w / 2, y: a.y - h / 2, w, h };
    }
    const id = newId();
    if (tool === 'frame') {
      const n = this.session.store.all().filter((e) => e.type === 'frame').length + 1;
      const el: FrameElement = { id, type: 'frame', ...r, z: 'a0', name: `Frame ${n}`, color: this.frameColor };
      this.session.beginGesture(true);
      addElements(this.session, [el]);
      // The elements in no frame under the new frame go into it.
      const p = rebase(this.session.store.all(), id);
      if (p.size) patchElements(this.session, p);
      this.startEditing(id);
    } else {
      const el: ShapeElement = { id, type: 'shape', kind: tool, ...r, z: topKeys(this.session, 1)[0]!, color: this.shapeColor, fill: 'none', stroke: Math.max(0.5, this.shapeWidth / z) };
      addElements(this.session, [el]);
      this.settleFrames([id]);
      this.selection.set(new Set([id]));
    }
    this.tool.set('select');
  }

  private finishArrow(g: Extract<Gesture, { kind: 'arrow' }>, world: Point, e: React.PointerEvent): void {
    this.draft.set(null);
    const z = this.camera.value.z;
    if (Math.hypot(world.x - g.start.x, world.y - g.start.y) * z < 8) return;
    // An end on an element stays on that spot of it (it follows the element).
    const startEl = g.bind ? this.session.store.get(g.bind) : undefined;
    const endId = this.arrowTarget(e.clientX, e.clientY);
    const endEl = endId ? this.session.store.get(endId) : undefined;
    const r = normRect(g.start, world);
    const el: ArrowElement = {
      id: newId(),
      type: 'arrow',
      ...r,
      z: topKeys(this.session, 1)[0]!,
      a: startEl ? anchoredEnd(startEl, g.start) : { x: g.start.x, y: g.start.y },
      b: endEl ? anchoredEnd(endEl, world) : { x: world.x, y: world.y },
      color: this.inkColor,
      stroke: Math.max(1, 3 / z),
      head: 'end',
    };
    addElements(this.session, [el]);
    this.settleFrames([el.id]);
    this.selection.set(new Set([el.id]));
  }

  /** The top element under a point of the window that an arrow end can bind to (not arrows).
   *  Nothing there: a shape that has the point inside its line (only its line can be clicked). */
  arrowTarget(cx: number, cy: number, not?: string): string | undefined {
    for (const n of document.elementsFromPoint(cx, cy)) {
      const id = (n as HTMLElement).closest?.<HTMLElement>('.world [data-id]')?.dataset.id;
      const el = id ? this.session.store.get(id) : undefined;
      if (el && el.id !== not && el.type !== 'arrow') return el.id;
    }
    const p = this.clientToWorld(cx, cy);
    const all = this.session.store.all();
    for (let i = all.length - 1; i >= 0; i--) {
      const el = all[i]!;
      if (el.type === 'shape' && el.id !== not && inShape(el, p)) return el.id;
    }
    return undefined;
  }

  /** A selected shape that has the world point inside its line (a double-click there edits
   *  its text). */
  private selectedShapeAt(p: Point): ShapeElement | undefined {
    return this.selected().find((el): el is ShapeElement => el.type === 'shape' && !el.locked && inShape(el, p));
  }

  private moveArrowEnd = rafThrottle((g: Extract<Gesture, { kind: 'arrowEnd' }>, p: Point) => {
    patchOne(this.session, g.id, { [g.end]: { x: p.x, y: p.y } } as Partial<ArrowElement>);
  });

  private finishPen(points: number[]): void {
    this.draft.set(null);
    if (points.length < 4) {
      points = [points[0]!, points[1]!, points[0]! + 0.5, points[1]! + 0.5];
    }
    // All the points of the preview: the outline of perfect-freehand depends on the distance
    // between the points (the pressure) and on their number (the streamline). With fewer
    // points the stroke was thinner and cut its curves. Rounded to 0.1 px on the screen.
    const z = this.camera.value.z;
    const q = 10 ** clamp(Math.ceil(Math.log10(z)) + 1, 1, 3);
    let x1 = Infinity;
    let y1 = Infinity;
    let x2 = -Infinity;
    let y2 = -Infinity;
    for (let i = 0; i < points.length; i += 2) {
      x1 = Math.min(x1, points[i]!);
      y1 = Math.min(y1, points[i + 1]!);
      x2 = Math.max(x2, points[i]!);
      y2 = Math.max(y2, points[i + 1]!);
    }
    const rel = points.map((v, i) => Math.round((v - (i % 2 === 0 ? x1 : y1)) * q) / q);
    const el: PenElement = {
      id: newId(),
      type: 'pen',
      x: x1,
      y: y1,
      w: Math.max(1, x2 - x1),
      h: Math.max(1, y2 - y1),
      z: topKeys(this.session, 1)[0]!,
      points: rel,
      color: this.inkColor,
      // The same width as the preview (no lower limit: a thin stroke drawn zoomed in stays thin).
      stroke: Math.max(0.01, Math.round((this.penWidth / z) * 1000) / 1000),
    };
    addElements(this.session, [el]);
    this.settleFrames([el.id]);
  }

  // ---------------------------------------------------------------- text editing

  /** Write in a text, a note, a shape or the name of a frame. All that is typed until the field is
   *  left is one step of Undo. */
  startEditing(id: string): void {
    if (this.editing.value) this.commitEditing();
    if (!this.session.inGesture) this.session.beginGesture(true);
    this.selection.set(new Set([id]));
    this.editing.set(id);
  }

  /** The keyboard of the phone is up: what is written in moves to where it can be seen. */
  showEdited(): void {
    const el = this.session.store.get(this.editing.value ?? '');
    const r = this.root?.getBoundingClientRect();
    if (!el || !r) return;
    const vv = window.visualViewport;
    const seen = inPage(Math.min(r.bottom, vv ? vv.offsetTop + vv.height : r.bottom) - r.top);
    const b = rectToScreen(this.camera.value, bounds(el));
    const top = el.type === 'frame' ? b.y - 30 : b.y;
    const bottom = el.type === 'frame' ? b.y + 20 : b.y + b.h;
    const low = bottom - (seen - 16);
    const by = low > 0 ? -Math.min(low, top - 12) : top < 12 ? 12 - top : 0;
    if (by) this.animateCamera({ ...this.camera.value, y: this.camera.value.y + by }, 90);
  }

  /** Called by the text editor on each change. */
  setText(id: string, text: string): void {
    const el = this.session.store.get(id);
    if (!el) return;
    if (el.type === 'frame') patchOne(this.session, id, { name: text } as Partial<FrameElement>);
    else patchOne(this.session, id, { text } as Partial<TextElement>);
  }

  /** What the field has and the canvas not yet (TextEditor.tsx sends it a moment after a key). */
  typed: (() => void) | null = null;

  commitEditing(): void {
    const id = this.editing.value;
    if (!id) return;
    this.typed?.();
    this.typed = null;
    this.editing.set(null);
    this.fitEditingText.cancel();
    const el = this.session.store.get(id);
    // (An empty note stays, an empty text goes.)
    if (el?.type === 'text' && !el.text.trim()) {
      deleteElements(this.session, [id]);
      this.clearSelection();
    }
    this.session.endGesture();
    // Store the size of the text (for selection and fit).
    if (el?.type === 'text') requestAnimationFrame(() => this.measureText(id));
  }

  /** Ctrl+Z in a field in which nothing was typed: the thing it was made with goes, else the last
   *  change is taken back. */
  undoEditing(): void {
    const id = this.editing.value;
    this.commitEditing();
    // (A new text without a word is gone already, and is no step.)
    if (id && this.session.store.get(id)) undo();
  }

  /** While a text is edited: its box is the size of the text field (world px). */
  fitEditingText = rafThrottle((id: string, w: number, h: number) => {
    const el = this.session.store.get(id);
    if (!el || el.type !== 'text' || this.editing.value !== id) return;
    const width = el.autoW === false ? el.w : w;
    if (Math.abs(width - el.w) < 0.5 && Math.abs(h - el.h) < 0.5) return;
    patchOne(this.session, id, resizedKeepCorner(el, width, h));
    // Its frame grows with it.
    if (el.frame) this.settleFrames([id]);
  });

  /** Text of the selection one step bigger (dir 1) or smaller (dir -1): steps of 25 %. */
  textSize(dir: 1 | -1): void {
    const texts = this.selected().filter((e): e is TextElement => e.type === 'text' && !e.locked);
    if (!texts.length) return;
    const next = (s: number) => (dir > 0 ? Math.max(s + 1, Math.round(s * 1.25)) : Math.max(4, Math.min(s - 1, Math.round(s / 1.25))));
    patchElements(this.session, new Map(texts.map((t) => [t.id, { size: next(t.size) } as Partial<TextElement>])));
    requestAnimationFrame(() => {
      for (const t of texts) this.measureText(t.id);
    });
  }

  /** Store the size of a text element as it shows on the screen (after a change of the text). No
   *  step of Undo: the change it follows is one. */
  measureText(id: string): void {
    const node = this.root?.querySelector<HTMLElement>(`.world [data-id="${id}"]`);
    const el = this.session.store.get(id);
    if (!node || !el || el.type !== 'text' || !node.offsetWidth) return;
    patchElements(this.session, new Map([[id, resizedKeepCorner(el, node.offsetWidth, node.offsetHeight)]]), true);
    this.settleFrames([id], undefined, true);
  }

  /** Font of the texts and sticky notes of the selection (a FONTS key). New texts and notes
   *  then get it too. */
  setFont(key: string): void {
    const patches = new Map<string, Partial<CanvasElement>>();
    const texts: string[] = [];
    for (const e of this.selected()) {
      if (e.locked) continue;
      if (e.type === 'text') {
        this.textFont = key;
        texts.push(e.id);
      } else if (e.type === 'sticky') this.stickyFont = key;
      else continue;
      patches.set(e.id, { font: key } as Partial<TextElement>);
    }
    patchElements(this.session, patches);
    this.measureTextsLater(texts);
  }

  /** Bold on or off for the texts of the selection. */
  setBold(on: boolean): void {
    const texts = this.selected().filter((e): e is TextElement => e.type === 'text' && !e.locked);
    patchElements(this.session, new Map(texts.map((t) => [t.id, { bold: on ? true : undefined } as Partial<TextElement>])));
    this.measureTextsLater(texts.map((t) => t.id));
  }

  /** After a change of the font or the weight: store the new size of the texts when the font
   *  is ready. */
  private measureTextsLater(ids: string[]): void {
    if (!ids.length) return;
    requestAnimationFrame(() => {
      const loads = ids.map((id) => {
        const t = this.session.store.get(id);
        return t?.type === 'text' ? loadFont(t.font, t.bold, t.text) : undefined;
      });
      void Promise.all(loads).then(() =>
        requestAnimationFrame(() => {
          for (const id of ids) this.measureText(id);
        }),
      );
    });
  }

  /** Texts on the screen whose stored size is not the size that shows (a font that loaded
   *  later): store the size that shows. No undo step. Not the text that is written now. */
  refitTexts(): void {
    const root = this.root;
    if (!root || this.gesture) return;
    // Only texts that were not measured as they are now: reading the size of all
    // texts on each new view area made the browser lay out the page each time.
    if (this.fittedFonts !== fontsVersion.value) {
      this.fittedFonts = fontsVersion.value;
      this.fitted = new WeakSet();
    }
    const patches = new Map<string, Partial<CanvasElement>>();
    for (const node of root.querySelectorAll<HTMLElement>('.world .el-text[data-id]')) {
      const el = this.session.store.get(node.dataset.id!);
      if (!el || el.type !== 'text' || el.id === this.editing.value || this.fitted.has(el)) continue;
      const w = node.offsetWidth;
      const h = node.offsetHeight;
      if (!w || !h) continue;
      this.fitted.add(el);
      // 2 px, and 1 in 100 of a wide text: no back and forth for rounding between two devices.
      if (Math.abs(w - el.w) > Math.max(2, w / 100) || Math.abs(h - el.h) > 2) patches.set(el.id, resizedKeepCorner(el, w, h));
    }
    if (patches.size) {
      patchElements(this.session, patches, true);
      this.settleFrames(patches.keys(), undefined, true);
    }
  }

  // ---------------------------------------------------------------- crop

  startCrop(id: string): void {
    const el = this.session.store.get(id);
    if (!el || el.type !== 'image' || el.locked) return;
    const crop = el.crop ?? { x: 0, y: 0, w: el.nw, h: el.nh };
    const sx = el.w / crop.w;
    const sy = el.h / crop.h;
    const full = { x: el.x - crop.x * sx, y: el.y - crop.y * sy, w: el.nw * sx, h: el.nh * sy };
    this.selection.set(new Set([id]));
    this.cropping.set({ id, full, crop: { x: el.x, y: el.y, w: el.w, h: el.h } });
  }

  private moveCrop(g: Extract<Gesture, { kind: 'crop' }>, p: Point): void {
    const st = this.cropping.value;
    if (!st) return;
    const f = st.full;
    let { x, y, w, h } = g.orig;
    // The crop box is in the axes of the image: turn the pointer move back.
    const el = this.session.store.get(st.id);
    const d = rotate({ x: p.x - g.start.x, y: p.y - g.start.y }, el?.r ? (-el.r * Math.PI) / 180 : 0);
    const dx = d.x;
    const dy = d.y;
    const min = 8 / this.camera.value.z;
    if (g.handle === 'move') {
      x = clamp(x + dx, f.x, f.x + f.w - w);
      y = clamp(y + dy, f.y, f.y + f.h - h);
    } else {
      if (g.handle.includes('w')) {
        const nx = clamp(x + dx, f.x, x + w - min);
        w += x - nx;
        x = nx;
      }
      if (g.handle.includes('e')) w = clamp(w + dx, min, f.x + f.w - x);
      if (g.handle.includes('n')) {
        const ny = clamp(y + dy, f.y, y + h - min);
        h += y - ny;
        y = ny;
      }
      if (g.handle.includes('s')) h = clamp(h + dy, min, f.y + f.h - y);
    }
    this.cropping.set({ ...st, crop: { x, y, w, h } });
  }

  commitCrop(): void {
    const st = this.cropping.value;
    if (!st) return;
    this.cropping.set(null);
    const el = this.session.store.get(st.id) as ImageElement | undefined;
    if (!el) return;
    const sx = st.full.w / el.nw;
    const sy = st.full.h / el.nh;
    const c = st.crop;
    const crop = { x: (c.x - st.full.x) / sx, y: (c.y - st.full.y) / sy, w: c.w / sx, h: c.h / sy };
    const isFull = crop.x < 0.5 && crop.y < 0.5 && Math.abs(crop.w - el.nw) < 1 && Math.abs(crop.h - el.nh) < 1;
    // A rotated image turns around the centre of the new box: keep the crop box in its place.
    const m = localToWorld(el, c.x - el.x + c.w / 2, c.y - el.y + c.h / 2);
    patchOne(this.session, el.id, {
      x: m.x - c.w / 2,
      y: m.y - c.h / 2,
      w: c.w,
      h: c.h,
      crop: isFull ? undefined : { x: Math.round(crop.x), y: Math.round(crop.y), w: Math.round(crop.w), h: Math.round(crop.h) },
    } as Partial<ImageElement>);
    this.settleFrames([el.id]);
  }

  cancelCrop(): void {
    this.cropping.set(null);
  }

  // ---------------------------------------------------------------- commands

  /** Delete the selection (not what is locked). */
  deleteSelection(): void {
    const ids = this.selected()
      .filter((e) => !e.locked)
      .map((e) => e.id);
    if (ids.length) {
      exitElements(ids, 'out');
      deleteElements(this.session, ids);
    }
    this.clearSelection();
  }

  duplicate(): void {
    const sel = this.selected();
    if (!sel.length) return;
    const off = 24 / this.camera.value.z;
    const copies = cloneElements(this.session, sel, off, off);
    markFresh(copies.map((c) => c.id));
    addElements(this.session, copies);
    this.settleFrames(copies.map((c) => c.id));
    this.selection.set(new Set(copies.map((c) => c.id)));
  }

  /** Undo and redo do not jump: items that come back pop in, items that go get
   *  smaller and fade, items that move or change size glide to their new place. */
  private animated(change: () => void): void {
    const boxes = () => new Map<string, Was>(this.session.store.all().map((e) => [e.id, { x: e.x, y: e.y, w: e.w, h: e.h, moveOnly: e.type === 'arrow' }]));
    const was = boxes();
    glideFrames();
    // (The box of a crop is of the picture as it was.)
    this.cancelCrop();
    change();
    // (Sizes of texts that were measured later are no steps: their frames fit again.)
    const frames = this.session.store.all().filter((e) => e.type === 'frame');
    if (frames.length) {
      const fit = fitFrames(this.session.store.all(), frames.map((f) => f.id));
      if (fit.size) patchElements(this.session, fit, true);
    }
    // The page draws the change a little later (React): the items that went still show here.
    const now = boxes();
    exitElements(
      [...was.keys()].filter((id) => !now.has(id)),
      'out',
    );
    markFresh([...now.keys()].filter((id) => !was.has(id)));
    requestAnimationFrame(() => glideFrom(was, now));
  }

  front(): void {
    bringToFront(this.session, this.selection.value as Set<string>);
  }

  back(): void {
    sendToBack(this.session, this.selection.value as Set<string>);
  }

  group(): void {
    const sel = this.selected();
    if (sel.length < 2) return;
    const g = newId();
    patchElements(this.session, new Map(sel.map((e) => [e.id, { group: g }])));
  }

  ungroup(): void {
    patchElements(this.session, new Map(this.selected().map((e) => [e.id, { group: undefined }])));
  }

  toggleLock(): void {
    const sel = this.selected();
    const lock = !sel.every((e) => e.locked);
    patchElements(this.session, new Map(sel.map((e) => [e.id, { locked: lock ? true : undefined }])));
  }

  /** Change images of the selection. */
  imageProp(fn: (el: ImageElement) => Partial<ImageElement>): void {
    const imgs = this.selected().filter((e): e is ImageElement => e.type === 'image');
    patchElements(this.session, new Map(imgs.map((e) => [e.id, fn(e)])));
    this.settleFrames(imgs.map((e) => e.id));
  }

  flipX(): void {
    this.imageProp((e) => ({ flipX: e.flipX ? undefined : true }));
  }

  flipY(): void {
    this.imageProp((e) => ({ flipY: e.flipY ? undefined : true }));
  }

  toggleGray(): void {
    const imgs = this.selected().filter((e): e is ImageElement => e.type === 'image');
    const on = !imgs.every((e) => e.gray);
    this.imageProp(() => ({ gray: on ? true : undefined }));
  }

  resetImage(): void {
    this.imageProp((e) => {
      const crop = e.crop ?? { x: 0, y: 0, w: e.nw, h: e.nh };
      const s = e.w / crop.w;
      const w = e.nw * s;
      const h = e.nh * s;
      // The full image, not rotated, at the place where it is now.
      const m = localToWorld(e, -crop.x * s + w / 2, -crop.y * s + h / 2);
      return { flipX: undefined, flipY: undefined, gray: undefined, crop: undefined, r: undefined, x: m.x - w / 2, y: m.y - h / 2, w, h };
    });
  }

  /** Set a colour key on the selection (text, pen, shape, arrow, sticky, frame). */
  setColor(key: string): void {
    const patches = new Map<string, Partial<CanvasElement>>();
    for (const e of this.selected()) {
      if (e.type === 'sticky') {
        this.stickyColor = key;
        patches.set(e.id, { color: key } as Partial<StickyElement>);
      } else if (e.type === 'frame') {
        this.frameColor = key;
        patches.set(e.id, { color: key } as Partial<FrameElement>);
      } else if (e.type === 'text' || e.type === 'pen' || e.type === 'shape' || e.type === 'arrow') {
        this.inkColor = key;
        patches.set(e.id, { color: key } as Partial<TextElement>);
      }
    }
    patchElements(this.session, patches);
  }

  /** Line width of the pen strokes and shapes of the selection: option i (thin, medium,
   *  thick) of their own list (palette PEN_WIDTHS, WIDTHS), in px on the screen now. */
  setWidth(i: number): void {
    const z = this.camera.value.z;
    const patches = new Map<string, Partial<CanvasElement>>();
    for (const e of this.selected()) {
      if (e.locked || (e.type !== 'pen' && e.type !== 'shape')) continue;
      const px = widthsOf(e.type)[i].px;
      if (e.type === 'pen') this.penWidth = px;
      else this.shapeWidth = px;
      patches.set(e.id, { stroke: Math.max(e.type === 'pen' ? 0.01 : 0.5, Math.round((px / z) * 1000) / 1000) } as Partial<ShapeElement>);
    }
    patchElements(this.session, patches);
  }

  // ---------------------------------------------------------------- align

  /** Units: a group moves as one unit. Arrows bound at both ends are not moved. */
  private units(): { ids: string[]; r: Rect }[] {
    const byGroup = new Map<string, CanvasElement[]>();
    const out: { ids: string[]; r: Rect }[] = [];
    for (const el of this.selected()) {
      if (el.locked || (el.type === 'arrow' && el.a.bind && el.b.bind)) continue;
      if (el.group) {
        const list = byGroup.get(el.group) ?? [];
        list.push(el);
        byGroup.set(el.group, list);
      } else out.push({ ids: [el.id], r: bounds(el) });
    }
    for (const list of byGroup.values()) out.push({ ids: list.map((e) => e.id), r: union(list.map(bounds))! });
    return out;
  }

  /** Move units (align, arrow keys). A frame takes the elements in it along; the frames then
   *  fit their elements (an element that went a little out: its frame grows). */
  private moveUnits(moves: { ids: string[]; dx: number; dy: number }[]): void {
    const all = this.session.store.all();
    const patches = new Map<string, Partial<CanvasElement>>();
    const frames = new Set<string>();
    for (const m of moves) {
      if (Math.abs(m.dx) < 1e-6 && Math.abs(m.dy) < 1e-6) continue;
      const ids = new Set(m.ids);
      for (const id of m.ids) {
        if (this.session.store.get(id)?.type !== 'frame') continue;
        frames.add(id);
        for (const c of membersOf(all, id)) if (!c.locked) ids.add(c.id);
      }
      for (const id of ids) {
        const el = this.session.store.get(id);
        if (el && !patches.has(id)) patches.set(id, movedProps(el, m.dx, m.dy));
      }
    }
    patchElements(this.session, patches);
    this.settleFrames([...patches.keys()].filter((id) => !frames.has(id) && !frames.has(this.session.store.get(id)?.frame ?? '')));
  }

  align(mode: 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom'): void {
    const units = this.units();
    if (units.length < 2) return;
    const box = union(units.map((u) => u.r))!;
    this.moveUnits(
      units.map((u) => {
        const r = u.r;
        switch (mode) {
          case 'left':
            return { ids: u.ids, dx: box.x - r.x, dy: 0 };
          case 'center':
            return { ids: u.ids, dx: box.x + box.w / 2 - (r.x + r.w / 2), dy: 0 };
          case 'right':
            return { ids: u.ids, dx: box.x + box.w - (r.x + r.w), dy: 0 };
          case 'top':
            return { ids: u.ids, dx: 0, dy: box.y - r.y };
          case 'middle':
            return { ids: u.ids, dx: 0, dy: box.y + box.h / 2 - (r.y + r.h / 2) };
          case 'bottom':
            return { ids: u.ids, dx: 0, dy: box.y + box.h - (r.y + r.h) };
        }
      }),
    );
  }

  distribute(axis: 'x' | 'y'): void {
    const units = this.units();
    if (units.length < 3) return;
    const size = (r: Rect) => (axis === 'x' ? r.w : r.h);
    const pos = (r: Rect) => (axis === 'x' ? r.x : r.y);
    units.sort((a, b) => pos(a.r) - pos(b.r));
    const first = units[0]!.r;
    const last = units[units.length - 1]!.r;
    const span = pos(last) + size(last) - pos(first);
    const gap = (span - units.reduce((s, u) => s + size(u.r), 0)) / (units.length - 1);
    let cur = pos(first);
    this.moveUnits(
      units.map((u) => {
        const d = cur - pos(u.r);
        cur += size(u.r) + gap;
        return axis === 'x' ? { ids: u.ids, dx: d, dy: 0 } : { ids: u.ids, dx: 0, dy: d };
      }),
    );
  }

  /** Arrange the selection in tight rows (PureRef "arrange"), from the top-left of the selection. */
  arrange(): void {
    const units = this.units();
    if (units.length < 2) return;
    const box = union(units.map((u) => u.r))!;
    const gap = 16 / Math.max(this.camera.value.z, 0.05);
    const area = units.reduce((s, u) => s + (u.r.w + gap) * (u.r.h + gap), 0);
    const maxW = Math.max(Math.sqrt(area) * 1.3, ...units.map((u) => u.r.w));
    // Reading order of the current layout, then rows of similar height.
    units.sort((a, b) => b.r.h - a.r.h);
    let x = box.x;
    let y = box.y;
    let rowH = 0;
    const moves = units.map((u) => {
      if (x > box.x && x + u.r.w > box.x + maxW) {
        x = box.x;
        y += rowH + gap;
        rowH = 0;
      }
      const m = { ids: u.ids, dx: x - u.r.x, dy: y - u.r.y };
      x += u.r.w + gap;
      rowH = Math.max(rowH, u.r.h);
      return m;
    });
    this.moveUnits(moves);
  }

  // ---------------------------------------------------------------- clipboard

  /** Copy: the things as text (the "copy" event), also for another canvas. */
  onCopy = (e: ClipboardEvent, cut = false): void => {
    if (isTyping() || isCovered() || this.selection.value.size === 0) return;
    e.clipboardData?.setData('text/plain', this.clip());
    e.preventDefault();
    if (cut) this.deleteSelection();
  };

  /** Copy from the menu (a phone has no Ctrl+C). */
  copy(): void {
    void navigator.clipboard?.writeText(this.clip()).catch(() => {});
  }

  /** What is picked, as text. */
  private clip(): string {
    const lookup = (id: string) => this.session.store.get(id);
    // Arrow ends with the place where they show: an end on an element that is not copied
    // stays there after the paste.
    const els = this.selected().map((el) => {
      if (el.type !== 'arrow') return el;
      const p = arrowEnds(el, lookup);
      return { ...el, a: { ...el.a, ...p.a }, b: { ...el.b, ...p.b } };
    });
    const text = CLIP_PREFIX + JSON.stringify({ from: this.session.id, elements: els });
    keepClip(this.session.id, text);
    return text;
  }

  /** Paste from the menu. What cannot be read of the clipboard (the Android app, a browser that
   *  says no) leaves what was copied on a canvas last. */
  async pasteAt(p: Point): Promise<void> {
    let text = '';
    try {
      for (const item of await navigator.clipboard.read()) {
        const type = item.types.find((t) => t.startsWith('image/'));
        if (type) return this.images.addFiles([new File([await item.getType(type)], '', { type })], p);
        if (item.types.includes('text/plain')) text = await (await item.getType('text/plain')).text();
      }
    } catch {
      text = lastClip();
      if (!text) return toast(TOUCH_DEVICE ? 'The clipboard cannot be read here.' : 'Press Ctrl+V to paste.', true);
    }
    if (text.startsWith(CLIP_PREFIX)) return this.pasteElements(text.slice(CLIP_PREFIX.length), p);
    const data = new DataTransfer();
    data.setData('text/plain', text);
    const links = linksIn(data);
    if (links.length) this.addLinks(links, p);
    else this.addText(text, p);
  }

  onPaste = (e: ClipboardEvent): void => {
    if (isTyping() || isCovered()) return;
    const data = e.clipboardData;
    if (!data) return;
    const text = data.getData('text/plain');
    e.preventDefault();
    if (text.startsWith(CLIP_PREFIX)) {
      this.pasteElements(text.slice(CLIP_PREFIX.length));
      return;
    }
    const files = [...data.files];
    if (files.length) {
      this.images.addFiles(files, this.insertPoint());
      return;
    }
    // A web address: a card with its name and where it goes.
    const links = linksIn(data);
    if (links.length) return this.addLinks(links, this.insertPoint());
    this.addText(text, this.insertPoint());
  };

  /** A new text from outside (a paste, a drop, the tray). */
  addText(text: string, p: Point): void {
    if (text.trim()) {
      const size = clamp(Math.round(22 / this.camera.value.z), 6, 600);
      const el: TextElement = { id: newId(), type: 'text', x: p.x, y: p.y, w: 100, h: size, z: topKeys(this.session, 1)[0], text: text.trim().slice(0, 5000), size, color: this.inkColor, font: this.textFont, autoW: true };
      // (A long line of a paste wraps.)
      if (Math.max(...el.text.split('\n').map((l) => l.length)) > 70) {
        el.autoW = false;
        el.w = size * 24;
      }
      addElements(this.session, [el]);
      this.selection.set(new Set([el.id]));
      requestAnimationFrame(() => this.measureText(el.id));
    }
  }

  addLinks(links: { url: string; title: string }[], p: Point): void {
    const k = 1 / this.camera.value.z;
    const keys = topKeys(this.session, links.length);
    const els = links.map(
      (l, i): LinkElement => ({ id: newId(), type: 'link', url: l.url, title: l.title || nameOfUrl(l.url), x: p.x - (LINK_W / 2) * k, y: p.y - (LINK_H / 2 - i * (LINK_H + 12)) * k, w: LINK_W * k, h: LINK_H * k, z: keys[i] }),
    );
    markFresh(els.map((el) => el.id));
    addElements(this.session, els);
    this.settleFrames(els.map((el) => el.id));
    this.selection.set(new Set(els.map((el) => el.id)));
  }

  private pasteElements(json: string, at?: Point): void {
    let clip: { from: string; elements: CanvasElement[] };
    try {
      clip = JSON.parse(json) as typeof clip;
      if (!Array.isArray(clip.elements)) return;
    } catch {
      return;
    }
    const box = union(clip.elements.map(bounds));
    if (!box) return;
    const p = at ?? this.insertPoint();
    const same = clip.from === this.session.id;
    // Paste at the cursor; in the same canvas at least a small offset.
    let dx = p.x - (box.x + box.w / 2);
    let dy = p.y - (box.y + box.h / 2);
    if (same && Math.abs(dx) < 4 && Math.abs(dy) < 4) {
      dx = 24 / this.camera.value.z;
      dy = dx;
    }
    // Arrow ends on elements that are not pasted stay where they showed (cloneElements).
    const copies = cloneElements(this.session, clip.elements, dx, dy);
    const ids = new Set(copies.map((c) => c.id));
    markFresh(ids);
    addElements(this.session, copies);
    this.settleFrames(ids);
    this.selection.set(ids);
  }

  /** Copy the selected picture to the clipboard, for another program. */
  async copyImage(): Promise<void> {
    const img = this.selected().find((e): e is ImageElement => e.type === 'image');
    if (!img) return;
    try {
      // PNG for all targets: the clipboard does not take WebP.
      const data = await (await fetch(imageUrl(img.asset))).blob();
      const bmp = await createImageBitmap(data);
      const c = document.createElement('canvas');
      c.width = bmp.width;
      c.height = bmp.height;
      c.getContext('2d')!.drawImage(bmp, 0, 0);
      bmp.close();
      const png = await new Promise<Blob>((r) => c.toBlob((b) => r(b!), 'image/png'));
      c.width = 0; // up to 64 MB for a 4096 px picture: free it now
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
      toast('Picture copied.');
    } catch {
      toast('The picture could not be copied.', true);
    }
  }

  // ---------------------------------------------------------------- the tray

  /** Place things of the tray at a point (none: the middle of the view). They leave the tray. */
  place(items: TrayItem[], at?: Point): string[] {
    const { w, h } = this.size;
    const p = at ?? screenToWorld(this.camera.value, w / 2, h / 2);
    this.commitEditing();
    if (this.tool.value !== 'select') this.setTool('select');
    const ids: string[] = [];
    items.forEach((t, i) => {
      const q = { x: p.x + (i * 28) / this.camera.value.z, y: p.y + (i * 28) / this.camera.value.z };
      if (t.kind === 'image') this.images.place(t, q);
      else if (t.kind === 'link') this.addLinks([t], q);
      else this.addText(t.text, q);
      ids.push(...this.selection.value);
    });
    this.selection.set(new Set(ids));
    takeFromTray(items, 'place');
    return ids;
  }

  /** A thing dragged out of the tray comes onto the canvas: from here on it moves as any other. */
  placeAndMove(item: TrayItem, e: PointerEvent): void {
    const world = this.clientToWorld(e.clientX, e.clientY);
    this.place([item], world);
    this.byTouch = e.pointerType === 'touch';
    if (this.byTouch) this.touches.set(e.pointerId, this.clientToScreen(e.clientX, e.clientY));
    this.startMove(e, world, false);
  }

  /** What the tray can hold of the selection. */
  forTray(): CanvasElement[] {
    return this.selected().filter((e) => !e.locked && (e.type === 'image' || e.type === 'link' || (e.type === 'text' && !!e.text.trim()) || (e.type === 'sticky' && !!e.text.trim())));
  }

  /** Off the canvas and into the tray, for another canvas or later. */
  toTray(): void {
    const els = this.forTray();
    if (!els.length) return;
    addToTray(
      els.map((e) =>
        e.type === 'image'
          ? { kind: 'image' as const, asset: e.asset, w: e.nw, h: e.nh }
          : e.type === 'link'
            ? { kind: 'link' as const, url: e.url, title: e.title }
            : { kind: 'text' as const, text: (e as TextElement | StickyElement).text },
      ),
    );
    const ids = els.map((e) => e.id);
    exitElements(ids, 'out');
    deleteElements(this.session, ids);
    this.clearSelection();
  }

  // ---------------------------------------------------------------- drop

  /** Nothing is dragged out of the canvas (a text selection, an image): the pointer moves elements. */
  onDragStart = (e: React.DragEvent): void => {
    const t = e.target instanceof Element ? e.target : null;
    if (!t?.closest('input, textarea')) e.preventDefault();
  };

  onDragOver = (e: React.DragEvent): void => {
    if (this.dragFromPage) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    this.dropHint.set(true);
  };

  onDragLeave = (e: React.DragEvent): void => {
    if (e.currentTarget === e.target) this.dropHint.set(false);
  };

  onDrop = (e: React.DragEvent): void => {
    e.preventDefault();
    this.dropHint.set(false);
    if (this.dragFromPage) return;
    const at = this.clientToWorld(e.clientX, e.clientY);
    const files = [...e.dataTransfer.files];
    if (files.length) {
      this.images.addFiles(files, at);
      return;
    }
    const links = linksIn(e.dataTransfer);
    if (links.length) return this.addLinks(links, at);
    this.addText(e.dataTransfer.getData('text/plain'), at);
  };

  // ---------------------------------------------------------------- keyboard

  onKeyDown = (e: KeyboardEvent): void => {
    if (isTyping()) return;
    const k = e.key;
    const ctrl = e.ctrlKey || e.metaKey;
    if (!k.startsWith('Arrow')) this.endNudge();
    if (this.help.value) {
      // The list of keys is open: H or F1 closes it (Escape: the dialog itself).
      if (k === 'F1' || (!ctrl && k.toLowerCase() === 'h')) {
        this.help.set(false);
        e.preventDefault();
      }
      return;
    }
    if (isCovered()) return;
    // A button that has the focus takes Enter; Space and the letters are for the canvas.
    if (k === 'Enter' && document.activeElement?.closest('button, a')) return;
    if (k === 'F1') {
      this.help.set(true);
      e.preventDefault();
      return;
    }
    if (k === ' ') {
      // Hold Space: the Hand tool. Release it: back to the tool from before.
      e.preventDefault();
      if (!this.spaceDown) {
        this.spaceDown = true;
        if (this.tool.value !== 'hand') {
          this.toolBeforeSpace = this.tool.value;
          this.tool.set('hand');
        }
      }
      return;
    }
    // Ctrl+Z during a crop or a drag: that is what is taken back.
    if (undoKey(e) === 'undo' && (this.cropping.value || (this.gesture && this.gesture.kind !== 'pan' && this.gesture.kind !== 'pinch'))) {
      if (this.gesture) this.dropGesture();
      else this.cancelCrop();
      e.preventDefault();
      return;
    }
    if (ctrl) {
      const lk = k.toLowerCase();
      // (Else Ctrl+Z and Ctrl+Y are of all of Bento, Ctrl + and Ctrl − its text size: App.tsx.)
      if (lk === 'a') this.selectAll();
      else if (lk === 'd') this.duplicate();
      else if (lk === 'g' && e.shiftKey) this.ungroup();
      else if (lk === 'g') this.group();
      else if (lk === 'l' && e.shiftKey) this.toggleLock();
      else if (k === ']') this.front();
      else if (k === '[') this.back();
      else if (lk === 'c' && e.shiftKey) void this.copyImage();
      // Ctrl+Shift+. and Ctrl+Shift+, (by key position): text bigger, smaller.
      else if (e.shiftKey && e.code === 'Period') this.textSize(1);
      else if (e.shiftKey && e.code === 'Comma') this.textSize(-1);
      else return;
      e.preventDefault();
      return;
    }
    if (e.altKey) {
      const map: Record<string, Parameters<Editor['align']>[0]> = { a: 'left', d: 'right', w: 'top', s: 'bottom', h: 'center', v: 'middle' };
      const m = map[k.toLowerCase()];
      if (m) {
        this.align(m);
        e.preventDefault();
      }
      return;
    }
    if (this.cropping.value) {
      if (k === 'Enter') this.commitCrop();
      else if (k === 'Escape') this.cancelCrop();
      return;
    }
    switch (k) {
      case 'Delete':
      case 'Backspace':
        this.deleteSelection();
        break;
      case 'Escape':
        if (this.gesture) this.dropGesture();
        else if (!this.stepBack()) return;
        break;
      case 'Tab':
        this.full.set(!this.full.value);
        break;
      case 'Enter': {
        const s = this.selected();
        if (s.length === 1 && !s[0].locked && ['text', 'sticky', 'shape', 'frame'].includes(s[0].type)) this.startEditing(s[0].id);
        else if (s.length === 1 && s[0].type === 'link') openLink(s[0]);
        break;
      }
      case 'ArrowLeft':
      case 'ArrowRight':
      case 'ArrowUp':
      case 'ArrowDown': {
        if (this.selection.value.size === 0) {
          this.frameStep(k === 'ArrowRight' || k === 'ArrowDown' ? 1 : -1);
          break;
        }
        const step = (e.shiftKey ? 10 : 1) / this.camera.value.z;
        const dx = k === 'ArrowLeft' ? -step : k === 'ArrowRight' ? step : 0;
        const dy = k === 'ArrowUp' ? -step : k === 'ArrowDown' ? step : 0;
        this.startNudge();
        this.moveUnits([{ ids: this.selected().filter((el) => !el.locked).map((el) => el.id), dx, dy }]);
        break;
      }
      default: {
        if (e.shiftKey && k === 'H') this.flipX();
        else if (e.shiftKey && k === 'V') this.flipY();
        else {
          const tools: Record<string, Tool> = { v: 'select', t: 'text', n: 'sticky', p: 'pen', e: 'eraser', a: 'arrow', r: 'rect', o: 'ellipse', f: 'frame' };
          const t = tools[k];
          if (t) this.setTool(t);
          else if (k === 'h') this.help.set(true);
          // Z: fit all, or the selection when there is one.
          else if (k === 'z') this.fit();
          else if (k === '1') this.zoomTo(1);
          else if (k === '+' || k === '=') this.zoomBy(1.25);
          else if (k === '-') this.zoomBy(0.8);
          else if (k === 'g') this.toggleGray();
          else if (k === 'x') {
            const s = this.selected();
            if (s.length === 1 && s[0]!.type === 'image') this.startCrop(s[0]!.id);
          } else if (k === 'i') this.pickFiles();
          else return;
        }
      }
    }
    e.preventDefault();
  };

  onKeyUp = (e: KeyboardEvent): void => {
    if (e.key.startsWith('Arrow')) this.endNudge();
    if (e.key !== ' ') return;
    this.spaceDown = false;
    // During a drag of the view, the tool changes back at the end of the drag.
    if (this.gesture?.kind !== 'pan') this.endSpaceHand();
  };

  /** Escape, and the back button of the phone: the crop, the tool, the selection, then the rest of
   *  Bento that stepped aside. False: nothing of it was there. */
  stepBack(): boolean {
    if (this.cropping.value) this.cancelCrop();
    else if (this.tool.value !== 'select') this.tool.set('select');
    else if (this.selection.value.size) this.clearSelection();
    else if (this.full.value) this.full.set(false);
    else return false;
    return true;
  }

  private startNudge(): void {
    window.clearTimeout(this.nudging);
    if (!this.nudging) this.session.beginGesture();
    this.nudging = window.setTimeout(() => this.endNudge(), 900);
  }

  private endNudge(): void {
    if (!this.nudging) return;
    window.clearTimeout(this.nudging);
    this.nudging = 0;
    this.session.endGesture();
  }

  /** Show the next or previous frame (arrow keys). */
  frameStep(dir: 1 | -1): void {
    const frames = framesInOrder(this.session.store.all());
    if (!frames.length) return;
    const cam = this.camera.value;
    const { w, h } = this.size;
    const c = screenToWorld(cam, w / 2, h / 2);
    let idx = frames.findIndex((f) => contains(bounds(f), { x: c.x, y: c.y, w: 0, h: 0 }));
    idx = idx < 0 ? (dir > 0 ? 0 : frames.length - 1) : (idx + dir + frames.length) % frames.length;
    this.showRect(bounds(frames[idx]));
  }

  pickFiles(at?: Point): void {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.accept = 'image/*';
    input.onchange = () => {
      if (input.files?.length) this.images.addFiles([...input.files], at ?? this.insertPoint());
    };
    input.click();
  }
}

/** Frames in reading order: top to bottom, then left to right. */
export function framesInOrder(all: CanvasElement[]): FrameElement[] {
  return all
    .filter((e): e is FrameElement => e.type === 'frame')
    .sort((a, b) => (Math.abs(a.y - b.y) > Math.min(a.h, b.h) / 2 ? a.y - b.y : a.x - b.x));
}

export function openLink(el: LinkElement): void {
  if (/^https?:\/\//i.test(el.url)) window.open(el.url, '_blank', 'noreferrer');
}

/** A menu, a list or a dialog of Bento is open over the canvas: the keys are for it. */
const isCovered = (): boolean => !!document.querySelector('[data-popover], .dialog-backdrop');

export function isTyping(): boolean {
  const a = document.activeElement as HTMLElement | null;
  return !!a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT' || a.isContentEditable);
}

