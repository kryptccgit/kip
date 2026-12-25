import { useState } from 'react';
import { Check, Plus, Trash2, X } from 'lucide-react';
import type { Task } from '@shared/types';
import { useApp } from '../state/store';
import { ResizeHandle, usePanelSize } from '../components/Resize';
import { usePanel } from '../lib/shell';
import { cls, timeAgo } from '../lib/format';
import { KipDesk } from './KipDesk';

// Kip's list beside his conversation: what needs you, what is being handled,
// what got done. Kip keeps it up to date; you can too.

const GROUPS: Array<{ status: Task['status']; label: string; dot: string }> = [
  { status: 'handling', label: 'Being handled', dot: 'bg-krypt-purple' },
  { status: 'done', label: 'Done', dot: 'bg-emerald-400' },
];

export function TasksPanel({ onClose }: { onClose: () => void }) {
  const [width, setWidth, resetWidth] = usePanelSize('kiplist', 300);
  const panel = usePanel();
  const tasks = useApp((s) => s.tasks);
  const select = useApp((s) => s.selectThread);
  const threads = useApp((s) => s.threads);
  const [draft, setDraft] = useState('');
  const add = (): void => {
    if (draft.trim()) void window.krypt.memory.addTask(draft).then(() => setDraft(''));
  };
  const row = (t: Task) => {
    const linked = t.tid && threads.some((x) => x.id === t.tid);
    return (
      <div key={t.id} className="group rounded-lg px-2 py-1.5 hover:bg-white/[0.04]">
        <div className="flex items-start gap-1.5">
          <button onClick={() => linked && void select(t.tid!)} disabled={!linked} className={cls('min-w-0 flex-1 text-left text-[13px]', t.status === 'done' ? 'text-white/45 line-through decoration-white/20' : 'text-white/85', linked && 'hover:text-white')}>
            {t.title}
          </button>
          {t.status !== 'done' && (
            <button title="Done" onClick={() => void window.krypt.memory.updateTask(t.id, { status: 'done' })} className="rounded p-0.5 text-white/35 opacity-0 hover:text-emerald-300 group-hover:opacity-100">
              <Check className="h-3.5 w-3.5" />
            </button>
          )}
          <button title="Remove" onClick={() => void window.krypt.memory.removeTask(t.id)} className="rounded p-0.5 text-white/35 opacity-0 hover:text-rose-300 group-hover:opacity-100">
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
        {(t.note || linked) && (
          <div className="truncate text-[11px] text-white/40">
            {t.note}
            {t.note && linked ? ' · ' : ''}
            {linked ? 'open thread' : ''}
          </div>
        )}
        <div className="text-[10px] text-white/25">{timeAgo(new Date(t.doneAt ?? t.at).toISOString())}</div>
      </div>
    );
  };
  const needs = tasks.filter((t) => t.status === 'needs').slice(0, 50);
  return (
    <div style={{ width, ...panel.style }} className={cls('glass-card relative z-10 flex h-full min-w-[240px] shrink flex-col overflow-hidden rounded-none', panel.border)}>
      <ResizeHandle side={panel.handle} size={width} set={setWidth} reset={resetWidth} min={240} max={panel.room} label="Kip's list" />
      <div className="flex h-[52px] shrink-0 items-center gap-2 border-b border-white/[0.06] pl-[max(1rem,var(--win-l,0px))] pr-[max(1rem,var(--win-r,150px))]">
        <span className="text-sm font-semibold text-white">Kip&apos;s list</span>
        <button title="Close" onClick={onClose} className="ml-auto rounded-md p-1 text-white/45 hover:bg-white/10 hover:text-white">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
        <KipDesk tasks={needs.length} taskList={needs.map(row)} />
        {GROUPS.map((g) => {
          const list = tasks.filter((t) => t.status === g.status).slice(0, g.status === 'done' ? 12 : 50);
          return (
            <div key={g.status} className="mb-4">
              <div className="mb-1 flex items-center gap-2 px-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-krypt-muted">
                <span className={cls('h-1.5 w-1.5 rounded-full', g.dot)} /> {g.label}
                <span className="text-white/30">{list.length || ''}</span>
              </div>
              {list.length === 0 && <div className="px-1 text-xs text-white/30">Nothing.</div>}
              {list.map(row)}
            </div>
          );
        })}
      </div>
      <div className="flex gap-1.5 border-t border-white/[0.06] p-3">
        <input className="input flex-1 py-1.5 text-xs" placeholder="Add a task" value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
        <button disabled={!draft.trim()} onClick={add} title="Add" className="rounded-lg bg-white/10 px-2 text-white/70 hover:text-white disabled:opacity-30">
          <Plus className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
