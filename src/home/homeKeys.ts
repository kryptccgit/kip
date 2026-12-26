import { useEffect } from 'react';
import { COLS, MAX_ROWS, widgetDef } from '@shared/profile';
import { modalInFront } from '../lib/front';
import { useApp } from '../state/store';
import { boxOf, clampBox, MAX_H, moveBy, type Box } from './grid';
import { duplicate, held, homesNow, place, removeWidgets, reveal, shown, stage, stepHome, travel, useHome } from './useEdit';

// The keyboard on the home screen. While it is arranged these keys come before the app's own (Ctrl+D copies a widget
// and does not open Changes); in a field they are the field's.

const TYPED = /^(text|search|url|email|tel|password|number|date|time)$/;
const typing = (el: Element | null): boolean => (el instanceof HTMLInputElement ? TYPED.test(el.type) : el instanceof HTMLTextAreaElement || (el instanceof HTMLElement && el.isContentEditable));
/** A field with nothing in it has no words for a key to move through. */
const empty = (el: Element | null): boolean => (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) && !el.value;

const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

function nudge(dx: number, dy: number, size: boolean): void {
  const { sel } = useHome.getState();
  const mine = shown().widgets.filter((w) => sel.includes(w.id));
  if (!mine.length) return;
  const by = size ? { dx: 0, dy: 0 } : moveBy(mine, dx, dy);
  const to = new Map<string, Box>();
  for (const w of mine) {
    const def = widgetDef(w.type);
    const b = boxOf(w);
    to.set(w.id, size ? { ...b, w: Math.max(def.minW, Math.min(COLS - b.x, b.w + dx)), h: Math.max(def.minH, Math.min(MAX_ROWS - b.y, MAX_H, b.h + dy)) } : clampBox({ ...b, x: b.x + by.dx, y: b.y + by.dy }));
  }
  if (mine.every((w) => ['x', 'y', 'w', 'h'].every((k) => w[k as keyof Box] === to.get(w.id)![k as keyof Box]))) return;
  place(to, { key: `${size ? 'size' : 'nudge'}:${sel.join()}` });
  reveal(sel[sel.length - 1]);
}

export function useHomeKeys(on: boolean, editing: boolean): void {
  useEffect(() => {
    if (!on) return;
    const onKey = (e: KeyboardEvent): void => {
      if (held.cancel) {
        // Everything stands still for the keyboard while something is carried; Esc puts it back.
        if (['Alt', 'Shift', 'Control', 'Meta'].includes(e.key)) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (e.key === 'Escape') held.cancel();
        return;
      }
      // A dialog, the palette or a menu in front takes its own keys.
      if (e.defaultPrevented || modalInFront() || document.querySelector('[role="menu"], [role="dialog"][aria-modal="true"]')) return;
      const el = document.activeElement;
      const ctrl = e.ctrlKey || e.metaKey;
      const taken = (): void => {
        e.preventDefault();
        e.stopPropagation();
      };
      if (ctrl && e.altKey && !e.shiftKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        if (homesNow().list.length < 2 || (typing(el) && !empty(el))) return;
        taken();
        return stepHome(e.key === 'ArrowRight' ? 1 : -1);
      }
      if (!editing || e.altKey) return;
      const at = e.target instanceof Element ? e.target : null;
      const st = useHome.getState();
      if (e.key === 'Escape') {
        if (at?.closest('[data-own-esc]')) return;
        taken();
        if (st.open) return useHome.setState({ open: null });
        if (st.panel) return useHome.setState({ panel: null });
        if (st.sel.length) return useHome.setState({ sel: [] });
        return useApp.getState().setEditHome(false);
      }
      if (typing(el)) return;
      const key = (e.key ?? '').toLowerCase();
      if (ctrl && (key === 'z' || key === 'y')) {
        taken();
        return travel(key === 'z' && !e.shiftKey);
      }
      if (ctrl && key === 'd') {
        taken();
        duplicate(st.sel);
        const id = useHome.getState().sel[0];
        if (!id) return;
        reveal(id);
        // The copy is the one picked: Enter and Tab go on from it.
        if (at instanceof HTMLElement && at.dataset.wid) requestAnimationFrame(() => stage.canvas?.querySelector<HTMLElement>(`[data-wid="${id}"]`)?.focus({ preventScroll: true }));
        return;
      }
      if (ctrl && key === 'a') {
        taken();
        return useHome.setState({ sel: shown().widgets.map((w) => w.id), open: null });
      }
      // Tabs, sliders and lists use the plain keys themselves.
      if (ctrl || at?.closest('[data-own-keys]')) return;
      const arrow = ARROWS[e.key];
      if (arrow && st.sel.length) {
        taken();
        return nudge(arrow[0], arrow[1], e.shiftKey);
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && st.sel.length) {
        taken();
        return removeWidgets(st.sel);
      }
      if (e.key === 'Enter' && at instanceof HTMLElement && at.dataset.wid) {
        taken();
        useHome.setState({ sel: [at.dataset.wid], open: at.dataset.wid, panel: null });
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [on, editing]);
}
