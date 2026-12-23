import { useLayoutEffect, useRef, useSyncExternalStore, type RefObject } from 'react';
import type { Session } from './doc';
import type { Editor } from './editor';
import type { Camera } from './geometry';

/** Draws again when anything on the canvas changed. */
export function useStoreVersion(session: Session): number {
  return useSyncExternalStore(session.store.subscribe, session.store.getVersion);
}

/** A layer in px of the screen over the canvas (selection, handles): it is drawn for
 *  one camera, and a pan only moves it (a CSS translate of a layer of its own: no new render,
 *  nothing painted again). It renders again when the zoom changes, and when its own content
 *  changes. Returns the camera to draw with. */
export function usePanLayer(editor: Editor, layer: RefObject<HTMLElement | null>): Camera {
  // A new zoom: draw again. A pan alone: no new render.
  useSyncExternalStore(editor.camera.subscribe, () => editor.camera.value.z);
  const cam = editor.camera.value;
  const drawn = useRef(cam);
  drawn.current = cam;
  useLayoutEffect(() => {
    const move = () => {
      const c = editor.camera.value;
      const d = drawn.current;
      const el = layer.current;
      if (el) el.style.transform = c.x === d.x && c.y === d.y ? '' : `translate(${c.x - d.x}px, ${c.y - d.y}px)`;
    };
    move();
    return editor.camera.subscribe(move);
  });
  return cam;
}
