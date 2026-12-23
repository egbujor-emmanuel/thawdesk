import { useEffect, useRef, useState } from 'react';
import type { BlockState, IceScene } from './scene.ts';

const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The block, drawn to scale. `description` says in words what it shows. */
export function IceBlock({ state, description }: { state: BlockState; description: string }) {
  const frame = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<IceScene | null>(null);
  const latest = useRef(state);
  const [flat, setFlat] = useState(false);

  useEffect(() => {
    const box = frame.current!;
    let stop = () => {};
    let gone = false;
    Promise.all([import('./scene.ts'), document.fonts.load('600 40px "Familjen Grotesk Variable"')]).then(([{ IceScene: Scene }]) => {
      if (gone) return;
      const made = new Scene(canvas.current!);
      scene.current = made;
      const fit = () => made.resize(box.clientWidth, box.clientHeight);
      fit();
      made.show(latest.current, false);
      const watcher = new ResizeObserver(fit);
      watcher.observe(box);
      const move = (e: PointerEvent) => {
        const { left, top, width, height } = box.getBoundingClientRect();
        made.point((e.clientX - left) / width, (e.clientY - top) / height);
      };
      if (!calm()) window.addEventListener('pointermove', move, { passive: true });
      stop = () => {
        watcher.disconnect();
        window.removeEventListener('pointermove', move);
        made.dispose();
        scene.current = null;
      };
    }).catch((error: unknown) => {
      console.warn('3D is not available here, showing the flat block.', error);
      setFlat(true);
    });
    return () => {
      gone = true;
      stop();
    };
  }, []);

  useEffect(() => {
    latest.current = state;
    scene.current?.show(state, !calm());
  }, [state.amount, state.ice, state.disputedShare]);

  const iceFrom = state.ice === 'all' ? 0 : state.ice === 'none' ? 1 : 1 - state.disputedShare;
  return (
    <div ref={frame} className="block" role="img" aria-label={description}>
      {flat ? (
        <div className="block-flat">
          <span>{state.amount}</span>
          <i style={{ left: `${iceFrom * 100}%` }} />
        </div>
      ) : <canvas ref={canvas} />}
    </div>
  );
}
