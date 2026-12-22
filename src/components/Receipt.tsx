import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { Receipt } from '@shared/types';
import { cls, tinyUsd } from '../lib/format';
import { claudeLabel } from '../lib/models';
import { cash } from '../lib/screen';
import { useApp } from '../state/store';
import { usePlanCost } from './SimpleStart';

// A turn's receipt, or a thread's: what it used, what it cost, what the same
// work would have cost with none of the savings, and why. Main reads it from
// the usage records it already keeps, so opening one calls no model.

const k = (n: number): string => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(2)}M` : n >= 10_000 ? `${Math.round(n / 1000)}k` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(Math.round(n)));
const usd = (v: number): string => cash(usdPlain(v));
const usdPlain = (v: number): string => {
  const a = Math.abs(v);
  if (a === 0) return '$0';
  return a >= 0.01 ? `$${a < 1 ? a.toFixed(3) : a.toFixed(2)}` : tinyUsd(a);
};

type Plan = 'all' | 'part' | null;
/** How much of it a Claude plan covers, by what the work ran on: the thread may be on something else by now. */
const planOf = (r: Receipt, onPlan: boolean): Plan => (!onPlan ? null : r.providers.every((p) => p === 'claude') ? 'all' : r.onClaude > 0 ? 'part' : null);

function Line({ label, value, sub, tone }: { label: ReactNode; value: ReactNode; sub?: ReactNode; tone?: 'good' | 'warn' }) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-white/70">{label}</span>
        <span className={cls('shrink-0 font-mono', tone === 'good' ? 'text-emerald-200' : tone === 'warn' ? 'text-amber-200/90' : 'text-white/80')}>{value}</span>
      </div>
      {sub && <div className="mt-0.5 leading-relaxed text-white/40">{sub}</div>}
    </div>
  );
}

/** A receipt as text to paste. No project, file or thread name in it. */
function asText(r: Receipt, plan: Plan, checked?: string): string {
  const own = Math.max(0, r.saved.routing + r.saved.models + r.saved.trim);
  const l = [checked, r.cost === null ? '' : `${usdPlain(r.cost)}${r.noPrice ? '+' : ''}${plan === 'all' ? ' at API prices' : plan ? ` (${usdPlain(r.onClaude)} of it on a Claude plan)` : ''}`, r.cost !== null && !r.noPrice && own > 0 ? `${Math.round((own / (r.cost + own)) * 100)}% less than without Kip Agent's savings (estimate)` : '', r.models.map((m) => claudeLabel(m.model)).join(', ')];
  return `${l.filter(Boolean).join('\n')}\nKip Agent`;
}

/** What to do about something a turn paid for and did not need. */
function WasteLine({ w }: { w: NonNullable<Receipt['waste']>[number] }) {
  const trim = useApp((s) => s.settings.trim);
  return (
    <Line
      label={<span className="break-all">{w.kind === 'again' ? `Read ${w.what} ${w.n} times` : `Long answer: ${w.what}`}</span>}
      value={`${k(w.tokens)} tokens`}
      tone="warn"
      sub={w.kind === 'again' ? 'Nothing had changed in between.' : trim ? undefined : 'Trim, in Plugins, shortens long command output.'}
    />
  );
}

function Body({ r, turn, checked }: { r: Receipt; turn: boolean; checked?: string }) {
  const plan = planOf(r, usePlanCost('claude'));
  const [copied, setCopied] = useState(false);
  const prompt = r.input + r.cacheRead + r.cacheWrite;
  const less = r.cost !== null && r.without !== null && r.without > 0 && r.saved.total > 0 ? Math.round((r.saved.total / r.without) * 100) : 0;
  const b = r.breaks;
  return (
    <>
      <div className="flex items-baseline justify-between">
        <div className="font-semibold text-white">{turn ? 'This turn' : 'This thread'}</div>
        <div className="font-mono text-white/45">{turn ? `${k(prompt + r.output)} tokens` : `${r.turns} turn${r.turns === 1 ? '' : 's'} · ${k(prompt + r.output)} tokens`}</div>
      </div>

      {checked && <div className={cls('mt-2 font-semibold', checked.startsWith('Checks passed') ? 'text-emerald-300' : 'text-amber-200')}>{checked}</div>}

      <div className="mt-3 space-y-1.5">
        <Line
          label={plan === 'all' ? 'At API prices' : 'Cost'}
          value={r.cost === null ? 'price not known' : `${plan ? '≈ ' : ''}${usd(r.cost)}${r.noPrice ? '+' : ''}`}
          sub={
            [
              plan === 'all' && 'Your Claude plan covers this. The figure is what the same work costs per token.',
              plan === 'part' && `${usd(r.onClaude)} of this ran on your Claude plan, which covers it. That part is what the same work costs per token.`,
              r.cost !== null && r.noPrice && 'Some of the work has no known price and is left out.',
            ]
              .filter(Boolean)
              .join(' ') || undefined
          }
        />
        {r.without !== null && r.saved.total > 0 && <Line label="Without the savings below" value={`≈ ${usd(r.without)}`} sub={less > 0 ? `About ${less}% less than that.` : undefined} />}
      </div>

      <div className="mt-3 border-t border-white/[0.07] pt-3">
        <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-white/35">Tokens</div>
        <div className="space-y-1">
          <Line label="Sent fresh" value={k(r.input)} />
          <Line label="Read from the cache" value={`${k(r.cacheRead)}${r.cacheShare !== null ? ` · ${Math.round(r.cacheShare * 100)}%` : ''}`} />
          <Line label="Written to the cache" value={k(r.cacheWrite)} />
          <Line label="Output" value={k(r.output)} />
        </div>
        {r.models.length > 1 && (
          <div className="mt-2 space-y-1">
            {r.models.map((m) => (
              <Line key={m.model} label={<span className="font-mono text-[11px] text-white/55">{claudeLabel(m.model)}</span>} value={m.cost === null ? `${k(m.input + m.output + m.cacheRead + m.cacheWrite)} tokens` : usd(m.cost)} />
            ))}
          </div>
        )}
      </div>

      {(r.saved.cache !== 0 || r.saved.routing !== 0 || r.saved.models > 0 || r.saved.trim > 0 || r.trimTokens > 0) && (
        <div className="mt-3 border-t border-white/[0.07] pt-3">
          <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-white/35">Why</div>
          <div className="space-y-2">
            {r.saved.cache > 0 && <Line label="Prompt cache" value={`${usd(r.saved.cache)} saved`} tone="good" sub="Read from the cache at about a tenth of the price, less what writing it cost." />}
            {r.saved.cache < 0 && (
              <Line
                label="Prompt cache"
                value={`${usd(r.saved.cache)} extra`}
                tone="warn"
                sub={turn ? 'This turn wrote more to the cache than it read. Writing costs more than plain input; the next turns read it back cheaply.' : 'More was written to the cache than read back so far.'}
              />
            )}
            {r.saved.routing > 0 && <Line label="Auto model" value={`${usd(r.saved.routing)} saved`} tone="good" sub={`Against ${r.against ? claudeLabel(r.against) : 'the model you would have used'} for the same tokens.`} />}
            {r.saved.routing < 0 && <Line label="Auto model" value={`${usd(r.saved.routing)} extra`} tone="warn" sub={`Cost more than ${r.against ? claudeLabel(r.against) : 'the model you would have used'} would have for the same tokens.`} />}
            {r.saved.models > 0 && <Line label="Cheaper model" value={`${usd(r.saved.models)} saved`} tone="good" sub={`Against ${claudeLabel(r.reference ?? '')} for the same tokens.`} />}
            {(r.saved.trim > 0 || r.trimTokens > 0) && <Line label="Trim" value={r.saved.trim > 0 ? `${usd(r.saved.trim)} saved` : `${k(r.trimTokens)} tokens`} tone="good" sub={`About ${k(r.trimTokens)} tokens of tool output kept out before the model read it.`} />}
          </div>
        </div>
      )}

      {b.count > 0 && b.last && (
        <div className="mt-3 rounded-lg border border-amber-300/20 bg-amber-300/[0.06] p-2.5 leading-relaxed text-amber-100/85">
          {turn ? 'This turn wrote the conversation to the cache again instead of reading it' : `${b.count} turn${b.count === 1 ? '' : 's'} wrote the conversation to the cache again instead of reading it`}
          {b.lost > 0 ? ` (about ${usd(b.lost)})` : ''}.{' '}
          {turn || b.count === 1
            ? b.last.why === 'expired'
              ? `The cache had run out: ${b.last.gapMin} minutes since the turn before, and it lasts ${b.last.ttlMin}.`
              : 'The prompt changed: a different tool list, a compaction, or an edited history.'
            : `The last time, ${b.last.why === 'expired' ? `the cache had run out (${b.last.gapMin} minutes idle, it lasts ${b.last.ttlMin})` : 'the prompt had changed'}.`}
        </div>
      )}

      {!!r.waste?.length && (
        <div className="mt-3 border-t border-white/[0.07] pt-3">
          <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-white/45">Biggest waste</div>
          <div className="space-y-2">
            {r.waste.map((w) => (
              <WasteLine key={`${w.kind}${w.what}`} w={w} />
            ))}
          </div>
        </div>
      )}

      <button
        type="button"
        onClick={() => {
          void navigator.clipboard.writeText(asText(r, plan, checked));
          setCopied(true);
        }}
        className="mt-3 rounded-lg border border-white/10 px-2.5 py-1 font-semibold text-white/80 hover:bg-white/[0.06]"
      >
        {copied ? 'Copied' : 'Copy receipt'}
      </button>
      <div className="mt-3 leading-relaxed text-white/35">Estimates, at the prices the app knows. Read from the app's own records: opening this calls no model.</div>
    </>
  );
}

/** Text that opens a receipt when pressed: a turn's with `rid` (the id of its result line), else the thread's. */
export function ReceiptButton({ tid, rid, checked, title, className, children }: { tid: string; rid?: string; /** What the project's checks said about this turn. */ checked?: string; title?: string; className?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState<{ left: number; top?: number; bottom?: number } | null>(null);
  const [r, setR] = useState<Receipt | null | undefined>(undefined);
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    let live = true;
    setR(undefined);
    void window.krypt.usageReceipt(tid, rid).then(
      (x) => live && setR(x),
      () => live && setR(null),
    );
    const close = (e: MouseEvent | KeyboardEvent): void => {
      if (e instanceof KeyboardEvent) {
        if (e.key !== 'Escape') return;
        // Closes this only: caught first and marked used, so the thread behind does not also stop its turn.
        e.preventDefault();
        e.stopPropagation();
      } else if ((e.target as HTMLElement).closest('[data-receipt]')) return;
      setOpen(false);
    };
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', close, true);
    return () => {
      live = false;
      window.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', close, true);
    };
  }, [open, tid, rid]);
  return (
    <>
      <button
        ref={btn}
        type="button"
        data-receipt
        title={title ?? 'What this used and saved'}
        onClick={() => {
          const b = btn.current!.getBoundingClientRect();
          const left = Math.min(Math.max(12, b.left + b.width / 2 - 170), window.innerWidth - 352);
          // Above the text when it sits in the lower half of the window, below it otherwise.
          setAt(b.top > window.innerHeight / 2 ? { left, bottom: window.innerHeight - b.top + 8 } : { left, top: b.bottom + 8 });
          setOpen((v) => !v);
        }}
        className={cls('no-drag rounded px-1 hover:bg-white/[0.06] hover:text-white/70', className)}
      >
        {children}
      </button>
      {open &&
        at &&
        createPortal(
          <div data-receipt role="dialog" aria-label="Receipt" className="glass-card no-drag fixed z-50 max-h-[80vh] w-[340px] overflow-y-auto rounded-xl p-3.5 text-xs" style={at}>
            {r === undefined ? (
              <div className="text-white/45">Reading the records…</div>
            ) : r === null ? (
              <div className="leading-relaxed text-white/55">Nothing was recorded for {rid ? 'this turn' : 'this thread'}. {rid ? 'Turns from before receipts were kept have no breakdown: the thread total in the message box footer covers them.' : ''}</div>
            ) : (
              <Body r={r} turn={!!rid} checked={checked} />
            )}
          </div>,
          document.body,
        )}
    </>
  );
}
