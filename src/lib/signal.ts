import { useSyncExternalStore } from 'react';

/** A value that parts of the page can watch. */
export class Signal<T> {
  value: T;
  private subs = new Set<() => void>();

  constructor(value: T) {
    this.value = value;
  }

  set(value: T): void {
    if (Object.is(value, this.value)) return;
    this.value = value;
    for (const fn of [...this.subs]) fn();
  }

  subscribe = (fn: () => void): (() => void) => {
    this.subs.add(fn);
    return () => this.subs.delete(fn);
  };
}

export function useSignal<T>(signal: Signal<T>): T {
  return useSyncExternalStore(signal.subscribe, () => signal.value);
}

// ---------- short messages at the bottom of the window ----------

export interface Toast {
  id: number;
  text: string;
  error: boolean;
  /** Shown bold after the text ("Text size 115%"). */
  strong?: string;
  /** A toast of the same kind takes the place of the one before (each press of Ctrl +). */
  kind?: string;
  /** In front of the text (the bell of a reminder: lib/notify.ts). */
  icon?: string;
  /** A button at its end (Reopen). */
  action?: { label: string; run: () => void };
}

export const toasts = new Signal<Toast[]>([]);
let toastId = 0;

export function toast(text: string, error = false, { strong, kind, icon, ms, action }: { strong?: string; kind?: string; icon?: string; ms?: number; action?: Toast['action'] } = {}): void {
  const id = ++toastId;
  toasts.set([...toasts.value.filter((t) => !kind || t.kind !== kind), { id, text, error, strong, kind, icon, action }]);
  window.setTimeout(() => dropToast(id), ms ?? (error ? 7000 : 4000));
}

/** Its time is over, or the person clicked it. */
export function dropToast(id: number): void {
  if (toasts.value.some((t) => t.id === id)) toasts.set(toasts.value.filter((t) => t.id !== id));
}
