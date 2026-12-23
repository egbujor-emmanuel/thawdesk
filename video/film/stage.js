// Runs inside every filmed page. Lets the recorder stop time between frames,
// and draws the pointer.
(() => {
  if (window.__film) return;
  const realNow = performance.now.bind(performance);
  const realFrame = window.requestAnimationFrame.bind(window);
  const realDate = Date.now;
  let stopped = false;
  let shift = 0;
  let time = 0;
  let dateAtStop = 0;
  let timeAtStop = 0;
  let nextId = 1;
  let waiting = new Map();
  const moved = new Set();

  performance.now = () => (stopped ? time : realNow() + shift);
  Date.now = () => (stopped ? Math.round(dateAtStop + time - timeAtStop) : realDate());
  window.requestAnimationFrame = (run) => {
    const id = nextId++;
    waiting.set(id, run);
    if (!stopped) realFrame(() => { if (!stopped) fire(id); });
    return id;
  };
  window.cancelAnimationFrame = (id) => { waiting.delete(id); };
  const fire = (id) => {
    const run = waiting.get(id);
    waiting.delete(id);
    if (run) run(performance.now());
  };

  // Timers set while time is stopped wait for the film's clock, so a message
  // meant to show for two seconds shows for two seconds.
  const realTimer = window.setTimeout.bind(window);
  const realClear = window.clearTimeout.bind(window);
  const timers = new Map();
  window.setTimeout = (run, wait = 0, ...rest) => {
    if (!stopped || typeof run !== 'function') return realTimer(run, wait, ...rest);
    const id = -(nextId++);
    timers.set(id, { due: time + wait, run: () => run(...rest) });
    return id;
  };
  window.clearTimeout = (id) => { if (!timers.delete(id)) realClear(id); };

  let pointer;
  const draw = ({ x, y, press }) => {
    if (!pointer?.isConnected) {
      pointer = document.createElement('div');
      pointer.style.cssText = 'position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;width:0;height:0';
      pointer.innerHTML = '<i></i><svg width="34" height="42" viewBox="0 0 17 21"><path d="M1 1v16l4.2-4 2.7 6.4 2.9-1.2L8.1 12H14z" fill="#0e3440" stroke="#fff" stroke-width="1.4" stroke-linejoin="round"/></svg>';
      const [ring, arrow] = pointer.children;
      ring.style.cssText = 'position:absolute;left:-30px;top:-30px;width:60px;height:60px;border-radius:50%;box-sizing:border-box;border:5px solid #f2a516;opacity:0';
      arrow.style.cssText = 'position:absolute;left:-2px;top:-2px;filter:drop-shadow(0 2px 3px rgba(14,52,64,.35))';
      document.documentElement.append(pointer);
    }
    pointer.style.transform = `translate(${x}px,${y}px)`;
    const ring = pointer.firstChild;
    ring.style.opacity = press > 0 && press < 1 ? String(1 - press) : '0';
    ring.style.transform = `scale(${0.35 + press})`;
  };

  window.__film = {
    stop() {
      if (stopped) return;
      time = performance.now(); timeAtStop = time; dateAtStop = realDate(); stopped = true;
    },
    go() {
      if (!stopped) return;
      shift = time - realNow();
      stopped = false;
      for (const a of moved) if (a.playState === 'paused') a.play();
      moved.clear();
      for (const { due, run } of timers.values()) realTimer(run, Math.max(0, due - time));
      timers.clear();
      for (const id of [...waiting.keys()]) realFrame(() => fire(id));
    },
    step(ms, cursor) {
      this.stop();
      time += ms;
      for (const a of document.getAnimations()) {
        if (!moved.has(a) && a.playState === 'running') { a.pause(); moved.add(a); }
        if (!moved.has(a)) continue;
        const end = a.effect?.getComputedTiming().endTime ?? 0;
        const at = Number(a.currentTime ?? 0) + ms;
        if (at >= end) { moved.delete(a); a.finish(); } else a.currentTime = at;
      }
      for (const [id, { due, run }] of [...timers]) if (due <= time) { timers.delete(id); run(); }
      const now = waiting;
      waiting = new Map();
      for (const run of now.values()) run(time);
      if (cursor) draw(cursor); else if (pointer) pointer.style.opacity = '0';
      if (cursor && pointer) pointer.style.opacity = '1';
      return new Promise((done) => realFrame(() => realFrame(() => done())));
    },
  };
})();
