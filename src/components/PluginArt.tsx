import type { ReactNode } from 'react';
import type { PluginDef } from '@shared/plugins';
import type { StepArt } from '@shared/pluginsetup';
import { cls } from '../lib/format';
import { useStep } from './Loops';

// The plugins' short animations: one per plugin that shows what it does, and one per setup step that shows what to
// press. Drawn, not filmed, in the person's own accent colours. They show the idea, never a result: no figures. With
// reduced motion on, each stands still at its last step.

const EASE = 'transition-all duration-500 ease-out motion-reduce:transition-none';

/** A group that is there from step `at` (until `to`), sliding in from `dx, dy`. */
function In({ n, at = 0, to = 99, dx = 0, dy = 10, children }: { n: number; at?: number; to?: number; dx?: number; dy?: number; children: ReactNode }) {
  const on = n >= at && n < to;
  return (
    <g className={EASE} style={{ opacity: on ? 1 : 0, transform: on ? 'none' : `translate(${dx}px, ${dy}px)` }}>
      {children}
    </g>
  );
}
/** A group that sits at the `n`th place, the last one from then on. */
function Go({ n, to, children }: { n: number; to: Array<[number, number]>; children: ReactNode }) {
  const [x, y] = to[Math.max(0, Math.min(n, to.length - 1))];
  return (
    <g className="transition-transform duration-700 ease-in-out motion-reduce:transition-none" style={{ transform: `translate(${x}px, ${y}px)` }}>
      {children}
    </g>
  );
}
const Box = ({ x, y, w, h, r = 10, tone = 'fill-white/[0.04] stroke-white/15' }: { x: number; y: number; w: number; h: number; r?: number; tone?: string }) => <rect x={x} y={y} width={w} height={h} rx={r} className={cls(EASE, tone)} />;
const Bar = ({ x, y, w, tone = 'fill-white/20', h = 7 }: { x: number; y: number; w: number; tone?: string; h?: number }) => <rect x={x} y={y} width={Math.max(0, w)} height={h} rx={h / 2} className={cls(EASE, tone)} />;
const T = ({ x, y, children, tone = 'fill-white/80', size = 12, mid, bold }: { x: number; y: number; children: ReactNode; tone?: string; size?: number; mid?: boolean; bold?: boolean }) => (
  <text x={x} y={y} fontSize={size} textAnchor={mid ? 'middle' : 'start'} className={cls(EASE, tone, bold && 'font-semibold')}>
    {children}
  </text>
);
const Btn = ({ x, y, w, children, hot, done }: { x: number; y: number; w: number; children: ReactNode; hot?: boolean; done?: boolean }) => (
  <>
    <Box x={x} y={y} w={w} h={26} r={8} tone={done ? 'fill-emerald-500/25 stroke-emerald-400/50' : hot ? 'fill-krypt-purple stroke-white/40' : 'fill-white/[0.07] stroke-white/20'} />
    <T x={x + w / 2} y={y + 17} mid bold tone={done ? 'fill-emerald-200' : 'fill-white/90'} size={11.5}>
      {children}
    </T>
  </>
);
const Dot = ({ x, y, tone, r = 5 }: { x: number; y: number; tone: string; r?: number }) => <circle cx={x} cy={y} r={r} className={cls(EASE, tone)} />;
const Tick = ({ x, y, on = true, s = 1 }: { x: number; y: number; on?: boolean; s?: number }) => (
  <g className={EASE} style={{ opacity: on ? 1 : 0 }}>
    <circle cx={x} cy={y} r={9 * s} className="fill-emerald-500/25" />
    <path d={`M${x - 4 * s} ${y} l${3 * s} ${3.5 * s} l${5.5 * s} ${-7 * s}`} fill="none" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="stroke-emerald-300" />
  </g>
);
/** The mouse pointer; `press` rings where it clicks. */
const Pointer = ({ press, own }: { press?: boolean; own?: boolean }) => (
  <g>
    <circle r={12} className={cls(EASE, 'fill-none stroke-white/70')} style={{ opacity: press ? 1 : 0 }} strokeWidth={1.5} />
    <path d="M0 0 L0 17 L4.5 13 L7.5 19.5 L10.5 18 L7.5 11.8 L13 11.5 Z" className={own ? 'fill-krypt-purple stroke-white' : 'fill-white stroke-black/60'} strokeWidth={1} />
  </g>
);
/** What somebody says. `me`: the person; otherwise the agent. */
const Say = ({ x, y, w, me, children }: { x: number; y: number; w: number; me?: boolean; children: ReactNode }) => (
  <>
    <Box x={x} y={y} w={w} h={28} r={14} tone={me ? 'fill-krypt-purple/35 stroke-krypt-purple/60' : 'fill-white/[0.07] stroke-white/15'} />
    <T x={x + 14} y={y + 18}>{children}</T>
  </>
);
const Win = ({ x, y, w, h, title }: { x: number; y: number; w: number; h: number; title?: string }) => (
  <>
    <Box x={x} y={y} w={w} h={h} tone="fill-[rgb(var(--k-hero-1))] stroke-white/15" />
    <path d={`M${x} ${y + 24} h${w}`} className="stroke-white/10" />
    {[0, 1, 2].map((i) => (
      <Dot key={i} x={x + 13 + i * 10} y={y + 12} r={2.8} tone="fill-white/25" />
    ))}
    {title && (
      <T x={x + 46} y={y + 16} size={10.5} tone="fill-white/50">
        {title}
      </T>
    )}
  </>
);
const Phone = ({ x, y, h = 170, children }: { x: number; y: number; h?: number; children?: ReactNode }) => (
  <>
    <Box x={x} y={y} w={92} h={h} r={16} tone="fill-[rgb(var(--k-hero-1))] stroke-white/30" />
    <Bar x={x + 33} y={y + 7} w={26} h={4} tone="fill-white/25" />
    {children}
  </>
);

interface Scene {
  /** What is said under each step: the number of steps is its length. */
  say: string[];
  draw(n: number): ReactNode;
}
const two = [0, 1];

export const SCENES: Record<PluginDef['id'], Scene> = {
  kryptpay: {
    say: ['Your shop, in a thread.', 'The agent finds the order.', 'It asks before it changes anything.', 'You say yes. Done.'],
    draw: (n) => (
      <>
        <Win x={20} y={20} w={215} h={180} title="Your shop" />
        {[0, 1, 2].map((i) => (
          <g key={i}>
            <Box x={34} y={58 + i * 44} w={187} h={34} r={8} tone={i === 1 && n >= 1 ? 'fill-krypt-purple/20 stroke-krypt-purple/70' : 'fill-white/[0.03] stroke-white/10'} />
            <T x={46} y={79 + i * 44}>{['Ana', 'Sam', 'Lee'][i]}</T>
          </g>
        ))}
        <In n={n} at={3} dx={8} dy={0}><T x={158} y={123} tone="fill-emerald-300" bold size={11}>Refunded</T></In>
        <Say x={255} y={38} w={190} me>Refund Sam&apos;s order</Say>
        <In n={n} at={2}><Box x={255} y={86} w={190} h={76} tone="fill-white/[0.05] stroke-amber-300/40" /><T x={270} y={110} bold>Refund this order?</T><Btn x={270} y={122} w={70} hot={n === 2} done={n >= 3}>Allow</Btn><Btn x={350} y={122} w={60}>No</Btn></In>
        <In n={n} at={2}><Go n={n - 2} to={[[330, 150], [318, 140]]}><Pointer press={n >= 3} /></Go></In>
      </>
    ),
  },
  kryptbio: {
    say: ['Your page on krypt.cc.', 'An agent starts working: the light goes on.', 'Your tokens add up on the page.'],
    draw: (n) => (
      <>
        <Win x={130} y={12} w={220} h={200} title="krypt.cc/you" />
        <circle cx={240} cy={70} r={22} className="fill-krypt-purple/50 stroke-white/30" />
        <Bar x={200} y={102} w={80} tone="fill-white/45" />
        <Box x={200} y={118} w={80} h={22} r={11} tone={n >= 1 ? 'fill-emerald-500/20 stroke-emerald-400/50' : 'fill-white/[0.04] stroke-white/10'} />
        <Dot x={213} y={129} r={4} tone={n >= 1 ? 'fill-emerald-300' : 'fill-white/20'} />
        <T x={223} y={133} size={10.5} tone={n >= 1 ? 'fill-emerald-200' : 'fill-white/30'}>Working</T>
        {[18, 26, 14, 32, 24, 38, 44].map((h, i) => (
          <rect key={i} x={164 + i * 23} y={200 - (n >= 2 ? h : 4)} width={14} height={n >= 2 ? h : 4} rx={3} className={cls(EASE, i === 6 ? 'fill-krypt-purple' : 'fill-white/25')} style={{ transitionDelay: `${i * 60}ms` }} />
        ))}
      </>
    ),
  },
  marketo: {
    say: ['You ask for a reel.', 'The agent makes it.', 'It goes up on your accounts.'],
    draw: (n) => (
      <>
        <Say x={24} y={30} w={170} me>Make today&apos;s reel</Say>
        <In n={n} at={1}><Phone x={215} y={20}><Box x={223} y={40} w={76} h={136} r={8} tone="fill-krypt-purple/30 stroke-none" /><path d="M252 92 l22 14 l-22 14 z" className="fill-white/90" /><Bar x={232} y={150} w={56} tone="fill-white/70" /><Bar x={240} y={162} w={40} tone="fill-white/50" /></Phone></In>
        {['Instagram', 'TikTok', 'YouTube', 'X'].map((s, i) => (
          <g key={s} style={{ transitionDelay: `${i * 120}ms` }} className={EASE} opacity={n >= 2 ? 1 : 0.3}>
            <Box x={336} y={34 + i * 40} w={120} h={30} r={8} />
            <T x={350} y={53 + i * 40}>{s}</T>
            <Tick x={440} y={49 + i * 40} on={n >= 2} s={0.8} />
          </g>
        ))}
      </>
    ),
  },
  editor: {
    say: ['Your video, open in Krypt Editor.', 'The agent cuts the dead parts.', 'It adds the captions.'],
    draw: (n) => (
      <>
        <Win x={90} y={10} w={300} h={205} title="Krypt Editor" />
        <Box x={160} y={42} w={160} h={90} r={6} tone="fill-white/[0.06] stroke-white/10" />
        <circle cx={240} cy={78} r={16} className="fill-white/25" />
        <path d="M212 118 a28 22 0 0 1 56 0" className="fill-white/20" />
        <In n={n} at={2}><Box x={190} y={108} w={100} h={18} r={4} tone="fill-black/70 stroke-none" /><T x={240} y={121} mid bold size={11}>so I tried it</T></In>
        {[[104, 70], [180, 34], [220, 62], [288, 30], [324, 52]].map(([x, w], i) => {
          const cut = i % 2 === 1;
          const shift = n >= 1 ? [0, 0, -38, 0, -72][i] : 0;
          return <rect key={i} x={x} y={148} width={w} height={26} rx={5} style={{ transform: `translateX(${shift}px)`, opacity: cut && n >= 1 ? 0 : 1 }} className={cls(EASE, cut ? 'fill-rose-400/40' : 'fill-krypt-purple/60')} />;
        })}
        <In n={n} at={2}>{[104, 146, 184, 232].map((x, i) => <Bar key={i} x={x} y={184} w={32} tone="fill-amber-300/70" h={10} />)}</In>
      </>
    ),
  },
  databases: {
    say: ['You ask in plain words.', 'The agent reads your tables.', 'You get the answer.'],
    draw: (n) => (
      <>
        <Say x={24} y={24} w={196} me>Who signed up today?</Say>
        <Win x={250} y={24} w={206} h={170} title="users" />
        {[0, 1, 2, 3, 4].map((i) => (
          <g key={i}>
            {n >= 1 && i > 2 ? <Box x={260} y={56 + i * 26} w={186} h={22} r={5} tone="fill-krypt-purple/30 stroke-krypt-purple/60" /> : null}
            <Bar x={270} y={63 + i * 26} w={46} tone="fill-white/40" />
            <Bar x={330} y={63 + i * 26} w={[70, 54, 80, 62, 74][i]} />
          </g>
        ))}
        <In n={n} at={2}><Box x={24} y={84} w={196} h={70} /><T x={38} y={110} bold>Two people:</T><Bar x={38} y={122} w={110} tone="fill-white/45" /><Bar x={38} y={136} w={90} tone="fill-white/45" /></In>
      </>
    ),
  },
  codesearch: {
    say: ['Ask for what the code does.', 'It looks by meaning, on this computer.', 'The right file, right away.'],
    draw: (n) => (
      <>
        <Say x={24} y={92} w={180} me>Where do people log in?</Say>
        {['theme.css', 'utils.ts', 'session.ts', 'images.ts', 'readme.md'].map((f, i) => (
          <g key={f}>
            <Box x={250} y={20 + i * 38} w={200} h={30} r={8} tone={i === 2 && n >= 2 ? 'fill-krypt-purple/35 stroke-krypt-purple' : 'fill-white/[0.03] stroke-white/10'} />
            <T x={266} y={39 + i * 38} tone={n >= 2 && i !== 2 ? 'fill-white/30' : 'fill-white/80'}>{f}</T>
          </g>
        ))}
        <Go n={n} to={[[232, 26], [232, 176], [232, 100]]}><circle r={11} className="fill-none stroke-white/80" strokeWidth={2.5} /><path d="M-8 8 l-9 9" className="stroke-white/80" strokeWidth={3} strokeLinecap="round" /></Go>
        <Tick x={432} y={111} on={n >= 2} s={0.9} />
      </>
    ),
  },
  github: {
    say: ['Your repositories, in Kip.', 'Open one, or ask about an issue.', 'The agent fixes it.', 'And opens the pull request.'],
    draw: (n) => (
      <>
        <Win x={24} y={24} w={200} h={170} title="github.com" />
        {['shop', 'website', 'game'].map((s, i) => (
          <g key={s}>
            <Box x={38} y={60 + i * 42} w={172} h={32} r={8} tone={n >= 1 && i === 1 ? 'fill-krypt-purple/30 stroke-krypt-purple/70' : undefined} />
            <T x={52} y={80 + i * 42} bold>{s}</T>
          </g>
        ))}
        <In n={n} at={1} dx={16} dy={0}><Say x={248} y={36} w={186} me>Fix the login issue.</Say></In>
        <In n={n} at={2} dx={-16} dy={0}><Say x={248} y={80} w={150}>Found it. Fixed.</Say></In>
        <In n={n} at={3}><Box x={248} y={126} w={208} h={48} tone="fill-emerald-500/15 stroke-emerald-400/50" /><T x={264} y={155} bold>Pull request opened</T><Tick x={434} y={150} /></In>
      </>
    ),
  },
  gitlab: {
    say: ['Your merge request on GitLab.', 'A check fails.', 'Kip wakes the thread, and it is fixed.', 'All green.'],
    draw: (n) => (
      <>
        <Win x={24} y={24} w={240} h={170} title="gitlab.com" />
        <T x={40} y={72} bold>Add dark mode</T>
        {['build', 'test', 'deploy'].map((s, i) => {
          const bad = i === 1 && (n === 1 || n === 2);
          return (
            <g key={s}>
              {i > 0 && <path d={`M${76 + (i - 1) * 68} 118 h36`} className="stroke-white/20" strokeWidth={2} />}
              <circle cx={62 + i * 68} cy={118} r={14} className={cls(EASE, bad ? 'fill-rose-500/40 stroke-rose-300' : (i === 0 && n >= 1) || n >= 3 ? 'fill-emerald-500/30 stroke-emerald-300' : 'fill-white/[0.05] stroke-white/20')} />
              <T x={62 + i * 68} y={152} mid size={11} tone="fill-white/50">{s}</T>
            </g>
          );
        })}
        <In n={n} at={2} dx={-16} dy={0}><Say x={284} y={60} w={176}>The test failed. Fixing.</Say></In>
        <In n={n} at={3}><Say x={284} y={100} w={120}>Fixed it.</Say></In>
      </>
    ),
  },
  issues: {
    say: ['Someone reports a bug.', 'Paste its link in Kip.', 'The agent starts with all of it.'],
    draw: (n) => (
      <>
        <Win x={250} y={24} w={206} h={170} title="New thread" />
        <Go n={n} to={[[30, 60], [262, 60]]}><Box x={0} y={0} w={182} h={76} tone="fill-[rgb(var(--k-card-1))] stroke-white/25" /><Dot x={18} y={20} tone="fill-emerald-400" /><T x={32} y={24} bold>Button does nothing</T><Bar x={14} y={40} w={140} /><Bar x={14} y={54} w={104} /></Go>
        <In n={n} at={2}><Say x={262} y={150} w={150}>On it. Looking now.</Say></In>
      </>
    ),
  },
  voices: {
    say: ['Press Read aloud on a reply.', 'A natural voice reads it to you.'],
    draw: (n) => (
      <>
        <Box x={60} y={30} w={360} h={92} />
        {[300, 270, 200].map((w, i) => <Bar key={i} x={78} y={50 + i * 18} w={w} tone={n >= 1 ? 'fill-white/60' : 'fill-white/20'} />)}
        <Btn x={78} y={136} w={98} hot={n >= 1}>Read aloud</Btn>
        <Go n={n} to={[[250, 190], [150, 154]]}><Pointer press={n >= 1} /></Go>
        {Array.from({ length: 22 }, (_, i) => (
          <rect key={i} x={200 + i * 10} y={149} width={4} height={1} className={cls('origin-center fill-krypt-purple', n >= 1 && 'animate-glow')} style={{ transformBox: 'fill-box', transformOrigin: 'center', transform: `scaleY(${n >= 1 ? 8 + ((i * 7) % 5) * 6 : 3})`, transition: 'transform .5s', animationDelay: `${(i % 6) * 120}ms` }} />
        ))}
      </>
    ),
  },
  trim: {
    say: ['A command prints a wall of text.', 'Kip cuts the boring middle.', 'The error stays. Fewer tokens read.'],
    draw: (n) => (
      <>
        <Win x={110} y={14} w={260} h={196} title="Output" />
        {Array.from({ length: 11 }, (_, i) => {
          const keep = i === 0 || i === 6 || i === 10;
          const y = n >= 1 ? ({ 0: 0, 6: 1, 10: 2 } as Record<number, number>)[i] ?? 1 : i;
          return <rect key={i} x={126} y={50} width={[180, 210, 150, 220, 190, 160, 200, 220, 140, 200, 170][i]} height={7} rx={3.5} className={cls(EASE, i === 6 ? 'fill-rose-400/80' : 'fill-white/25')} style={{ transform: `translateY(${y * (n >= 1 ? 22 : 14)}px)`, opacity: n >= 1 && !keep ? 0 : 1 }} />;
        })}
        <In n={n} at={2}><T x={240} y={160} mid bold tone="fill-emerald-300">Only what matters is left</T></In>
      </>
    ),
  },
  checks: {
    say: ['Tests print a lot.', 'A helper reads it instead of your thread.', 'Only the failure comes back.'],
    draw: (n) => (
      <>
        <Win x={20} y={30} w={190} h={160} title="Your thread" />
        <Win x={270} y={30} w={190} h={160} title="Helper" />
        <In n={n} at={1}>{[0, 1, 2, 3, 4, 5, 6].map((i) => <Bar key={i} x={286} y={66 + i * 16} w={[140, 110, 150, 90, 130, 150, 100][i]} tone={i === 4 ? 'fill-rose-400/80' : 'fill-white/20'} />)}</In>
        <Say x={34} y={66} w={110} me>Run the tests</Say>
        <Go n={n} to={[[284, 126], [284, 126], [34, 112]]}><g style={{ opacity: n >= 2 ? 1 : 0 }} className={EASE}><Box x={0} y={0} w={160} h={30} r={8} tone="fill-rose-500/20 stroke-rose-300/60" /><T x={12} y={19}>1 failed: login.test</T></g></Go>
      </>
    ),
  },
  findings: {
    say: ['One thread works something out.', 'It leaves a note.', 'The next thread picks it up.'],
    draw: (n) => (
      <>
        <Win x={20} y={24} w={140} h={120} title="Thread 1" />
        <Win x={320} y={24} w={140} h={120} title="Thread 2" />
        <Box x={180} y={160} w={120} h={44} tone="fill-white/[0.04] stroke-white/20" />
        <T x={240} y={191} mid tone="fill-white/45">Shared notes</T>
        <Go n={n} to={[[50, 66], [200, 108], [350, 66]]}><path d="M0 0 h80 v44 l-12 12 h-68 z" className="fill-amber-200/90" /><Bar x={10} y={12} w={54} tone="fill-black/40" /><Bar x={10} y={26} w={40} tone="fill-black/40" /></Go>
      </>
    ),
  },
  mail: {
    say: ['One thread needs to know something.', 'It asks another thread.', 'The answer comes back.'],
    draw: (n) => (
      <>
        <Win x={20} y={40} w={170} h={140} title="Website" />
        <Win x={290} y={40} w={170} h={140} title="Server" />
        <In n={n} at={0}><Say x={32} y={76} w={146}>What is the address?</Say></In>
        <Go n={n} to={[[120, 122], [300, 122], [120, 122]]}><g className={EASE} style={{ opacity: n >= 2 ? 0 : 1 }}><rect width={46} height={30} rx={5} className="fill-krypt-purple stroke-white/50" /><path d="M2 4 l21 14 l21 -14" fill="none" className="stroke-white" strokeWidth={2} /></g></Go>
        <In n={n} at={1}><Say x={302} y={76} w={92}>/api/v2</Say></In>
        <In n={n} at={2} dx={120} dy={0}><Say x={32} y={118} w={92}>/api/v2</Say></In>
      </>
    ),
  },
  batch: {
    say: ['Four files to read.', 'One trip instead of four.'],
    draw: (n) => (
      <>
        {[0, 1, 2, 3].map((i) => (
          <Go key={i} n={n} to={[[60 + i * 95, 40], [205 + i * 10, 78 + i * 8]]}><path d="M0 0 h48 l14 14 v62 h-62 z" className="fill-[rgb(var(--k-card-1))] stroke-white/35" /><Bar x={10} y={28} w={38} /><Bar x={10} y={42} w={30} /><Bar x={10} y={56} w={36} /></Go>
        ))}
        <In n={n} at={1}><Tick x={320} y={130} s={1.4} /></In>
        <T x={240} y={205} mid tone="fill-white/50">{n >= 1 ? 'One call' : 'Four calls'}</T>
      </>
    ),
  },
  fresh: {
    say: ['A thread gets very long.', 'Kip writes a short note.', 'You start fresh with it.'],
    draw: (n) => (
      <>
        <Win x={40} y={14} w={170} h={196} title="Old thread" />
        {Array.from({ length: 10 }, (_, i) => <Bar key={i} x={54} y={50 + i * 15} w={[120, 90, 140, 110, 130, 80, 140, 100, 120, 90][i]} />)}
        <In n={n} at={2} dx={20} dy={0}><Win x={270} y={44} w={170} h={136} title="New thread" /></In>
        <Go n={n} to={[[70, 90], [70, 90], [286, 84]]}><g className={EASE} style={{ opacity: n >= 1 ? 1 : 0 }}><Box x={0} y={0} w={136} h={56} tone="fill-krypt-purple/80 stroke-white/50" /><T x={12} y={22} bold>Where we are</T><Bar x={12} y={32} w={100} tone="fill-white/60" /><Bar x={12} y={43} w={70} tone="fill-white/60" /></g></Go>
      </>
    ),
  },
  instr: {
    say: ['Your project has instruction files.', 'Kip weighs them.', 'It points at the heavy one.'],
    draw: (n) => (
      <>
        {[['AGENTS.md', 70], ['rules.md', 230], ['style.md', 50]].map(([f, w], i) => (
          <g key={f}>
            <T x={50} y={60 + i * 52} bold>{f}</T>
            <Bar x={140} y={50 + i * 52} w={280} h={14} tone="fill-white/[0.06]" />
            <Bar x={140} y={50 + i * 52} w={n >= 1 ? Number(w) : 0} h={14} tone={i === 1 && n >= 2 ? 'fill-amber-300' : 'fill-white/35'} />
          </g>
        ))}
        <In n={n} at={2}><T x={140} y={136} tone="fill-amber-200" bold size={11.5}>Too long. It is read on every message.</T></In>
      </>
    ),
  },
  cachefit: {
    say: ['You send a message, then pause.', 'Kip learns how long you pause.', 'It keeps the chat ready just long enough.'],
    draw: (n) => (
      <>
        <circle cx={130} cy={108} r={62} className="fill-white/[0.03] stroke-white/25" strokeWidth={3} />
        <circle cx={130} cy={108} r={62} fill="none" strokeWidth={6} strokeDasharray={390} strokeDashoffset={390 - (n >= 2 ? 150 : n >= 1 ? 100 : 0)} transform="rotate(-90 130 108)" className={cls(EASE, 'stroke-krypt-purple')} />
        <g className="transition-transform duration-700" style={{ transformOrigin: '130px 108px', transform: `rotate(${[0, 92, 138][n] ?? 138}deg)` }}><path d="M130 108 v-44" className="stroke-white" strokeWidth={4} strokeLinecap="round" /></g>
        <Say x={240} y={50} w={150} me>Now fix the footer</Say>
        <Box x={240} y={100} w={200} h={66} tone={n >= 2 ? 'fill-emerald-500/15 stroke-emerald-400/50' : 'fill-white/[0.04] stroke-white/15'} />
        <T x={256} y={126} bold>Conversation</T><T x={256} y={148} tone={n >= 2 ? 'fill-emerald-200' : 'fill-white/40'}>{n >= 2 ? 'Still ready' : 'Waiting'}</T>
      </>
    ),
  },
  small: {
    say: ['You ask for one small thing.', 'Without it: a pile of extra code.', 'With it: just the change.'],
    draw: (n) => (
      <>
        <Say x={24} y={92} w={150} me>Make the logo link</Say>
        <Win x={220} y={14} w={236} h={196} title="Changes" />
        {Array.from({ length: 10 }, (_, i) => (
          <g key={i} className={EASE} style={{ opacity: n === 0 ? 0 : n >= 2 && i > 1 ? 0 : 1, transitionDelay: n === 1 ? `${i * 50}ms` : '0ms' }}>
            <T x={234} y={57 + i * 15} tone="fill-emerald-300" size={11}>+</T>
            <Bar x={248} y={50 + i * 15} w={[150, 110, 180, 130, 160, 90, 170, 120, 150, 100][i]} tone={i < 2 ? 'fill-emerald-400/60' : 'fill-white/20'} />
          </g>
        ))}
        <Tick x={426} y={60} on={n >= 2} />
      </>
    ),
  },
  ocr: {
    say: ['A picture of a screen.', 'Kip finds the words in it.', 'Any model can read it now.'],
    draw: (n) => (
      <>
        <Win x={24} y={24} w={210} h={170} title="Screenshot" />
        {['Sign in', 'Email', 'Password'].map((w, i) => (
          <g key={w}>
            <Box x={56} y={62 + i * 42} w={140} h={28} r={5} tone={n >= 1 ? 'fill-amber-300/10 stroke-amber-300' : 'fill-white/[0.04] stroke-transparent'} />
            <T x={70} y={81 + i * 42}>{w}</T>
            <In n={n} at={2} dx={-60} dy={0}><Box x={290} y={62 + i * 42} w={150} h={28} r={5} /><T x={304} y={81 + i * 42} tone="fill-amber-200">&quot;{w}&quot;</T></In>
          </g>
        ))}
      </>
    ),
  },
  images: {
    say: ['Describe a picture.', 'Your graphics card draws it.', 'It lands in your project.'],
    draw: (n) => (
      <>
        <Say x={24} y={92} w={180} me>A red fox in the snow</Say>
        <Box x={250} y={24} w={190} h={160} tone="fill-[rgb(var(--k-hero-1))] stroke-white/20" />
        <g className={EASE} style={{ opacity: n >= 1 ? 1 : 0, filter: n >= 2 ? 'none' : 'blur(9px)' }}>
          <rect x={256} y={30} width={178} height={148} rx={7} className="fill-sky-900" />
          <path d="M256 150 q50 -26 90 -10 t88 -4 v42 h-178 z" className="fill-white/85" />
          <path d="M318 92 l8 -22 l14 14 h14 l14 -14 l8 22 l-29 38 z" className="fill-orange-500" />
          <path d="M330 108 l17 22 l17 -22 z" className="fill-white" /><Dot x={338} y={98} r={2.5} tone="fill-black" /><Dot x={356} y={98} r={2.5} tone="fill-black" /><Dot x={347} y={127} r={3} tone="fill-black" />
        </g>
        <In n={n} at={2}><T x={345} y={204} mid tone="fill-white/60" size={11}>fox.png</T></In>
      </>
    ),
  },
  share: {
    say: ['Your site runs on this computer only.', 'Press Share: you get a link.', 'Anyone with it can look, until you stop it.'],
    draw: (n) => (
      <>
        <Win x={24} y={34} w={210} h={150} title="localhost" />
        <Box x={40} y={74} w={178} h={46} r={6} tone="fill-krypt-purple/35 stroke-none" /><Bar x={40} y={134} w={120} /><Bar x={40} y={150} w={90} />
        <Btn x={170} y={37} w={56} hot={n >= 1}>Share</Btn>
        <Go n={n} to={[[150, 130], [204, 54]]}><Pointer press={n === 1} /></Go>
        <In n={n} at={1} dx={-20} dy={0}><path d="M244 108 h70" className="stroke-krypt-purple" strokeWidth={3} strokeDasharray="7 6" /></In>
        <Phone x={340} y={20}><In n={n} at={2}><Box x={348} y={42} w={76} h={36} r={5} tone="fill-krypt-purple/35 stroke-none" /><Bar x={348} y={90} w={60} /><Bar x={348} y={104} w={46} /></In></Phone>
      </>
    ),
  },
  recording: {
    say: ['The agent starts recording.', 'It uses the page.', 'You get a video.'],
    draw: (n) => (
      <>
        <Win x={24} y={24} w={250} h={170} title="Preview" />
        <Dot x={254} y={36} r={5} tone={n < 2 ? 'fill-rose-500 animate-glow' : 'fill-white/20'} />
        <Bar x={44} y={70} w={150} tone="fill-white/35" /><Btn x={44} y={120} w={90} hot={n >= 1}>Buy</Btn>
        <Go n={n} to={[[210, 160], [110, 136]]}><Pointer own press={n === 1} /></Go>
        <In n={n} at={2} dx={-40} dy={0}><Box x={310} y={62} w={140} h={90} tone="fill-white/[0.06] stroke-white/25" /><path d="M368 88 l26 16 l-26 16 z" className="fill-white" /><T x={380} y={174} mid tone="fill-white/60" size={11}>demo.mp4</T></In>
      </>
    ),
  },
  docker: {
    say: ['Your containers.', 'One has stopped.', 'The agent reads why, and restarts it.', 'Running again.'],
    draw: (n) => (
      <>
        {['web', 'database', 'worker'].map((c, i) => {
          const bad = i === 1 && (n === 1 || n === 2);
          return (
            <g key={c}>
              <Box x={30} y={30 + i * 56} w={200} h={44} tone={bad ? 'fill-rose-500/15 stroke-rose-300/60' : 'fill-white/[0.04] stroke-white/15'} />
              <Dot x={52} y={52 + i * 56} tone={bad ? 'fill-rose-400' : 'fill-emerald-400'} /><T x={68} y={56 + i * 56} bold>{c}</T>
            </g>
          );
        })}
        <In n={n} at={1}><Say x={262} y={40} w={186} me>Why is my site down?</Say></In>
        <In n={n} at={2}><Say x={262} y={84} w={196}>The database crashed.</Say></In>
        <In n={n} at={3}><Say x={262} y={128} w={150}>Restarted. It is up.</Say></In>
      </>
    ),
  },
  dictation: {
    say: ['Press the microphone.', 'Talk.', 'It types what you said.'],
    draw: (n) => (
      <>
        <Box x={50} y={76} w={380} h={64} r={16} tone="fill-[rgb(var(--k-hero-1))] stroke-white/25" />
        <circle cx={396} cy={108} r={18} className={cls(EASE, n >= 1 ? 'fill-krypt-purple' : 'fill-white/10')} />
        <rect x={391} y={97} width={10} height={15} rx={5} className="fill-white" /><path d="M387 108 a9 9 0 0 0 18 0 M396 117 v4" fill="none" className="stroke-white" strokeWidth={2} />
        {n === 1 && [0, 1, 2].map((i) => <circle key={i} cx={396} cy={108} r={26 + i * 9} className="animate-glow fill-none stroke-krypt-purple/60" style={{ animationDelay: `${i * 180}ms` }} />)}
        <T x={72} y={113} size={14} tone={n >= 2 ? 'fill-white' : 'fill-white/30'}>{n >= 2 ? 'Make the header smaller' : n === 1 ? 'Listening' : 'What do you want done?'}</T>
      </>
    ),
  },
  link: {
    say: ['Your laptop and your other computer.', 'Send a job over.', 'It works there. You keep going here.'],
    draw: (n) => (
      <>
        {two.map((i) => (
          <g key={i}><Box x={40 + i * 250} y={50} w={150} h={96} tone="fill-[rgb(var(--k-hero-1))] stroke-white/30" /><path d={`M${28 + i * 250} 156 h174 l-10 10 h-154 z`} className="fill-white/20" /><T x={115 + i * 250} y={190} mid tone="fill-white/50">{i ? 'Your desktop' : 'Your laptop'}</T></g>
        ))}
        <path d="M196 98 h88" className="stroke-krypt-purple/70" strokeWidth={3} strokeDasharray="6 6" />
        <Go n={n} to={[[62, 84], [304, 84]]}><Box x={0} y={0} w={106} h={28} r={8} tone="fill-krypt-purple stroke-white/40" /><T x={53} y={18} mid bold size={11.5}>Fix the tests</T></Go>
        <In n={n} at={2}><Bar x={308} y={122} w={90} tone="fill-emerald-400/70" /></In>
      </>
    ),
  },
  android: {
    say: ['A phone on your screen.', 'The agent taps through your app.', 'It tells you what broke.'],
    draw: (n) => (
      <>
        <Phone x={90} y={18} h={186}><Box x={98} y={38} w={76} h={150} r={8} tone="fill-emerald-500/10 stroke-none" />{[0, 1, 2].map((i) => <Box key={i} x={106} y={50 + i * 34} w={60} h={26} r={6} tone={n >= 1 && i === 1 ? 'fill-krypt-purple/60 stroke-white/40' : 'fill-white/[0.08] stroke-none'} />)}<Bar x={118} y={194} w={36} h={3} tone="fill-white/40" /></Phone>
        <Go n={n} to={[[190, 170], [140, 98], [140, 98]]}><Pointer own press={n === 1} /></Go>
        <Say x={226} y={48} w={190} me>Try my app on a phone</Say>
        <In n={n} at={2}><Say x={226} y={96} w={210}>The menu covers the button.</Say></In>
      </>
    ),
  },
  iphone: {
    say: ['An iPhone on your screen.', 'The agent opens your app on it.', 'You see it run.'],
    draw: (n) => (
      <>
        <Phone x={194} y={18} h={186}>
          <In n={n} to={1}>{Array.from({ length: 9 }, (_, i) => <rect key={i} x={206 + (i % 3) * 24} y={46 + Math.floor(i / 3) * 26} width={18} height={18} rx={5} className={i === 4 ? 'fill-krypt-purple' : 'fill-white/20'} />)}</In>
          <g className={EASE} style={{ transformOrigin: '239px 81px', transform: n >= 1 ? 'scale(1)' : 'scale(.2)', opacity: n >= 1 ? 1 : 0 }}><Box x={202} y={36} w={76} h={154} r={8} tone="fill-krypt-purple/40 stroke-none" /><Bar x={212} y={56} w={56} tone="fill-white/80" /></g>
          <In n={n} at={2}><Bar x={212} y={76} w={44} tone="fill-white/50" /><Box x={212} y={96} w={56} h={50} r={6} tone="fill-white/20 stroke-none" /><Tick x={240} y={168} /></In>
        </Phone>
      </>
    ),
  },
  desktop: {
    say: ['You keep your own mouse.', 'The agent works in another app.', 'It fills things in for you.', 'It asks before it sends.'],
    draw: (n) => (
      <>
        <Win x={24} y={40} w={180} h={150} title="What you are doing" />
        {[130, 100, 140].map((w, i) => <Bar key={i} x={40} y={82 + i * 18} w={w} />)}
        <Go n={n} to={[[90, 100], [130, 130], [80, 150], [120, 110]]}><Pointer /></Go>
        <Win x={250} y={20} w={206} h={180} title="Another app" />
        {['Name', 'Email'].map((f, i) => (
          <g key={f}><Box x={266} y={56 + i * 42} w={174} h={30} r={6} tone={n === i + 1 ? 'fill-krypt-purple/20 stroke-krypt-purple' : 'fill-white/[0.04] stroke-white/15'} /><T x={278} y={76 + i * 42} tone={n >= i + 1 ? 'fill-white' : 'fill-white/30'}>{n >= i + 1 ? ['Sam Lee', 'sam@mail.com'][i] : f}</T></g>
        ))}
        <Btn x={266} y={144} w={70} hot={n >= 3}>Send</Btn>
        <In n={n} at={1}><Go n={n - 1} to={[[400, 76], [400, 118], [318, 160]]}><Pointer own /></Go></In>
        <In n={n} at={3}><Box x={344} y={140} w={104} h={34} r={8} tone="fill-amber-500/20 stroke-amber-300/60" /><T x={396} y={161} mid bold size={11.5} tone="fill-amber-100">Send it?</T></In>
      </>
    ),
  },
};

const FRAME = 'overflow-hidden rounded-2xl border border-white/10 bg-black/30';

function Stage({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <svg viewBox="0 0 480 224" role="img" aria-label={label} className={cls('block w-full select-none', className)} style={{ fontFamily: 'inherit' }}>
      {children}
    </svg>
  );
}

/** What a plugin does, round and round, with a line under it for each step. */
export function PluginScene({ id }: { id: PluginDef['id'] }) {
  const s = SCENES[id];
  const n = useStep(s.say.length, 1700, 1);
  return (
    <div className={FRAME} data-plugin-scene={id} data-step={n}>
      <Stage label={s.say.join(' ')}>{s.draw(n)}</Stage>
      <div className="border-t border-white/[0.07] px-4 py-2.5 text-center text-sm font-medium text-white/80">{s.say[n]}</div>
    </div>
  );
}

function ArtPath({ a }: { a: Extract<StepArt, { kind: 'path' }> }) {
  const last = a.clicks.length;
  const n = useStep(last + (a.key ? 3 : 1), 1000, 1);
  const y = (i: number): number => 46 + i * 42;
  return (
    <Stage label={`On ${a.at}: ${a.clicks.join(', then ')}${a.key ? ', then copy the key and paste it here' : ''}.`}>
      <Win x={16} y={8} w={a.key ? 250 : 448} h={208} title={a.at} />
      {a.clicks.map((c, i) => (
        <g key={c}>
          <Btn x={34} y={y(i)} w={170} hot={n === i} done={n > i}>{c}</Btn>
          <Tick x={222} y={y(i) + 13} on={n > i} s={0.8} />
        </g>
      ))}
      {a.key && (
        <>
          <Win x={290} y={54} w={174} h={110} title="Kip" />
          <Box x={302} y={96} w={150} h={30} r={7} tone={n >= last + 1 ? 'fill-krypt-purple/20 stroke-krypt-purple' : 'fill-white/[0.03] stroke-white/20'} />
          <T x={314} y={148} size={11} tone={n >= last + 1 ? 'fill-emerald-300' : 'fill-white/40'}>{n >= last + 1 ? 'Saved' : 'Paste it here'}</T>
          <g className={EASE} style={{ opacity: n >= last ? 1 : 0 }}><Go n={n >= last + 1 ? 1 : 0} to={[[48, y(last)], [308, 99]]}><Box x={0} y={0} w={136} h={24} r={6} tone="fill-amber-200 stroke-none" /><T x={68} y={16} mid bold size={11.5} tone="fill-black/80">your key ••••••</T></Go></g>
        </>
      )}
      <Go n={n} to={[...a.clicks.map((_, i): [number, number] => [170, y(i) + 14]), [150, y(last) + 10], ...(a.key ? [[420, 112] as [number, number]] : [])]}><Pointer press /></Go>
    </Stage>
  );
}

function ArtInstall({ name }: { name: string }) {
  const n = useStep(4, 900, 2);
  return (
    <Stage label={`${name} is put on this computer.`}>
      <Box x={150} y={92} w={180} h={96} r={10} tone="fill-[rgb(var(--k-hero-1))] stroke-white/30" />
      <path d="M130 196 h220 l-14 12 h-192 z" className="fill-white/20" />
      <Go n={n} to={[[182, 12], [182, 104], [182, 104]]}><g className={EASE} style={{ opacity: n >= 2 ? 0.95 : 1 }}><Box x={0} y={0} w={116} h={36} r={9} tone="fill-krypt-purple stroke-white/50" /><T x={58} y={23} mid bold>{name.length > 15 ? 'Installer' : name}</T></g></Go>
      <Bar x={170} y={160} w={140} h={8} tone="fill-white/10" />
      <Bar x={170} y={160} w={[0, 14, 140][Math.min(n, 2)]} h={8} tone={n >= 3 ? 'fill-emerald-400' : 'fill-krypt-purple'} />
      <Tick x={330} y={92} on={n >= 3} s={1.5} />
    </Stage>
  );
}

function ArtOpen({ a }: { a: Extract<StepArt, { kind: 'open' }> }) {
  const n = useStep(a.clicks.length + 1, 1100, 1);
  return (
    <Stage label={`In ${a.name}: ${a.clicks.join(', then ')}.`}>
      <Win x={90} y={8} w={300} h={208} title={a.name} />
      {a.clicks.map((c, i) => (
        <g key={c}><T x={112} y={67 + i * 52} tone="fill-white/40" bold>{i + 1}</T><Btn x={132} y={50 + i * 52} w={190} hot={n === i} done={n > i}>{c}</Btn><Tick x={346} y={63 + i * 52} on={n > i} /></g>
      ))}
      <Go n={n} to={a.clicks.map((_, i): [number, number] => [286, 64 + i * 52])}><Pointer press={n < a.clicks.length} /></Go>
    </Stage>
  );
}

function ArtForm({ a }: { a: Extract<StepArt, { kind: 'form' }> }) {
  const k = a.rows.length;
  const n = useStep(k + 3, 900, 1);
  return (
    <Stage label={`Fill in ${a.rows.join(' and ')}, then press ${a.press}.`}>
      <Win x={100} y={12} w={280} h={200} title="Kip" />
      {a.rows.map((r, i) => (
        <g key={r}><Box x={120} y={52 + i * 44} w={240} h={32} r={7} tone={n === i + 1 ? 'fill-krypt-purple/20 stroke-krypt-purple' : 'fill-white/[0.04] stroke-white/15'} /><T x={134} y={73 + i * 44} tone={n > i ? 'fill-white' : 'fill-transparent'}>{r}</T></g>
      ))}
      <Btn x={120} y={58 + k * 44} w={80} hot={n === k + 1} done={n >= k + 2}>{a.press}</Btn>
      <Go n={n} to={[[330, 190], ...a.rows.map((_, i): [number, number] => [330, 72 + i * 44]), [176, 74 + k * 44]]}><Pointer press={n > 0 && n < k + 2} /></Go>
    </Stage>
  );
}

function ArtPair() {
  const n = useStep(4, 1200, 1);
  return (
    <Stage label="One computer shows a code. Type it on the other. They are linked.">
      {two.map((i) => (
        <g key={i}><Box x={30 + i * 250} y={40} w={170} h={110} tone="fill-[rgb(var(--k-hero-1))] stroke-white/30" /><path d={`M${18 + i * 250} 160 h194 l-10 10 h-174 z`} className="fill-white/20" /><T x={115 + i * 250} y={194} mid tone="fill-white/50">{i ? 'The other one' : 'This computer'}</T></g>
      ))}
      <Btn x={50} y={56} w={130} hot={n === 0} done={n > 0}>Show a link code</Btn>
      <In n={n} at={1}><T x={115} y={124} mid bold size={22} tone="fill-amber-200">•••  •••</T></In>
      <Box x={300} y={62} w={130} h={34} r={7} tone={n >= 2 ? 'fill-krypt-purple/20 stroke-krypt-purple' : 'fill-white/[0.04] stroke-white/15'} />
      <In n={n} at={2}><T x={365} y={86} mid bold size={18} tone="fill-amber-200">••• •••</T></In>
      <In n={n} at={3}><path d="M202 96 h76" className="stroke-emerald-400" strokeWidth={4} strokeLinecap="round" /><Tick x={240} y={96} s={1.3} /></In>
    </Stage>
  );
}

function ArtSwitch() {
  const n = useStep(2, 1300, 1);
  return (
    <Stage label="Turn it on.">
      <rect x={180} y={80} width={120} height={60} rx={30} className={cls(EASE, n ? 'fill-krypt-purple' : 'fill-white/15')} />
      <circle cx={210} cy={110} r={24} className={cls(EASE, 'fill-white')} style={{ transform: `translateX(${n ? 60 : 0}px)` }} />
      <Go n={n} to={[[340, 180], [272, 116]]}><Pointer press={n > 0} /></Go>
    </Stage>
  );
}

/** What to press in one setup step. */
export function SetupArt({ art }: { art: StepArt }) {
  return <div className={FRAME} data-setup-art={art.kind}>{art.kind === 'path' ? <ArtPath a={art} /> : art.kind === 'install' ? <ArtInstall name={art.name} /> : art.kind === 'open' ? <ArtOpen a={art} /> : art.kind === 'form' ? <ArtForm a={art} /> : art.kind === 'pair' ? <ArtPair /> : <ArtSwitch />}</div>;
}
