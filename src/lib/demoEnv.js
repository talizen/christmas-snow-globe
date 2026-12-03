// 案例运行器的统一生命周期环境：隔离 DOM 查询、事件监听、定时器、rAF、WebGL 与音频资源
export function createDemoEnv(root) {
  let disposed = false;
  const listeners = [];
  const rafs = new Set();
  const timers = new Set();
  const intervals = new Set();
  const cleanups = [];
  const renderers = [];

  const $ = (id) => root.querySelector(`#${id}`);

  function on(target, type, fn, opts) {
    if (!target || disposed) return;
    target.addEventListener(type, fn, opts);
    listeners.push([target, type, fn, opts]);
  }

  function raf(fn) {
    if (disposed) return 0;
    const id = requestAnimationFrame((now) => {
      rafs.delete(id);
      if (!disposed) fn(now);
    });
    rafs.add(id);
    return id;
  }

  function setTimeoutTracked(fn, ms) {
    if (disposed) return 0;
    const id = setTimeout(() => {
      timers.delete(id);
      if (!disposed) fn();
    }, ms);
    timers.add(id);
    return id;
  }

  function setIntervalTracked(fn, ms) {
    if (disposed) return 0;
    const id = setInterval(() => {
      if (!disposed) fn();
    }, ms);
    intervals.add(id);
    return id;
  }

  function trackRenderer(renderer) {
    if (renderer) renderers.push(renderer);
    return renderer;
  }

  function addCleanup(fn) {
    if (typeof fn === "function") cleanups.push(fn);
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    for (const id of rafs) cancelAnimationFrame(id);
    rafs.clear();
    for (const id of timers) clearTimeout(id);
    timers.clear();
    for (const id of intervals) clearInterval(id);
    intervals.clear();
    for (const [target, type, fn, opts] of listeners) {
      try {
        target.removeEventListener(type, fn, opts);
      } catch (_) {}
    }
    listeners.length = 0;
    for (const fn of cleanups) {
      try {
        fn();
      } catch (_) {}
    }
    cleanups.length = 0;
    for (const r of renderers) {
      try {
        r.dispose();
        const gl = r.getContext && r.getContext();
        const ext = gl && gl.getExtension("WEBGL_lose_context");
        if (ext) ext.loseContext();
      } catch (_) {}
    }
    renderers.length = 0;
    root.innerHTML = "";
  }

  return {
    root,
    $,
    on,
    raf,
    timeout: setTimeoutTracked,
    interval: setIntervalTracked,
    trackRenderer,
    addCleanup,
    dispose,
    get disposed() {
      return disposed;
    },
  };
}
