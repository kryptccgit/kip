import { useEffect, useState } from 'react';
import { cls } from '../lib/format';

/** The picture of Kip's head (the app's logo), with eyelids over its two eyes now and then. */
export function Head({ size, busy, className }: { size: number; busy?: boolean; className?: string }) {
  const [shut, setShut] = useState(false);
  useEffect(() => {
    let t = 0;
    const next = (): void => {
      t = window.setTimeout(() => {
        setShut(true);
        t = window.setTimeout(() => {
          setShut(false);
          next();
        }, 130);
      }, 3500 + Math.random() * 3500);
    };
    next();
    return () => window.clearTimeout(t);
  }, []);
  return (
    <span className={cls('relative block', busy && 'animate-kip-bob', className)} style={{ width: size, height: size }}>
      <img src="./kip.png" alt="" draggable={false} className="h-full w-full drop-shadow-[0_4px_10px_rgb(0_0_0/calc(0.45*var(--k-shade,1)))]" />
      {/* The eyes sit at 34-43% and 57-66% across, 48-63% down in the picture. */}
      {shut && [33.4, 56.4].map((x) => <span key={x} className="absolute bg-[#20183a]" style={{ left: `${x}%`, width: '10.2%', top: '47%', height: '17%' }} />)}
    </span>
  );
}
