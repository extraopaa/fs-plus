// Exécuté par WebView2 avant les scripts de l'application.
(() => {
  if (window.top !== window || !window.chrome?.webview || window.__fsPlus) return;
  window.__fsPlus = true;
  // Bus partagé : une seule interception de l'historique et un seul MutationObserver global.
  window.__fspBus = (() => {
    const routeListeners = new Set();
    const domListeners = new Set();
    let domTimer = 0;
    let domWatching = false;
    const fireRoute = () => {
      for (const fn of routeListeners) {
        try { fn(); } catch {}
      }
    };
    for (const method of ['pushState', 'replaceState']) {
      try {
        const orig = history[method];
        if (typeof orig === 'function' && !orig.__fspBusWrapped) {
          const wrapped = function (...args) {
            const out = orig.apply(this, args);
            try { queueMicrotask(fireRoute); } catch { setTimeout(fireRoute, 0); }
            return out;
          };
          wrapped.__fspBusWrapped = true;
          history[method] = wrapped;
        }
      } catch {}
    }
    window.addEventListener('popstate', fireRoute);
    const scheduleDom = () => {
      if (domTimer || document.hidden) return;
      const run = () => {
        domTimer = 0;
        if (document.hidden) return;
        for (const fn of domListeners) {
          try { fn(); } catch {}
        }
      };
      domTimer = typeof requestAnimationFrame === 'function'
        ? requestAnimationFrame(run)
        : setTimeout(run, 0);
    };
    const ensureDom = () => {
      if (domWatching || !document.documentElement) return;
      domWatching = true;
      try {
        new MutationObserver(scheduleDom).observe(document.documentElement, { childList: true, subtree: true });
      } catch {}
    };
    return {
      onRoute(fn) {
        if (typeof fn === 'function') routeListeners.add(fn);
        return () => routeListeners.delete(fn);
      },
      onDom(fn) {
        if (typeof fn === 'function') {
          domListeners.add(fn);
          ensureDom();
        }
        return () => domListeners.delete(fn);
      },
    };
  })();
  /*NOTES*/
  /*PC*/
  /*FOLLOW*/
  /*ACTIONS*/
  /*MCP*/
  /*WORK*/
  /*QUEUE*/
  /*IMPORT*/
  /*DOCS*/
  /*REMOTE*/
  /*MODULE*/
  // La page interdit le WebAssembly. Le module est déjà converti en JavaScript :
  // ce remplaçant, visible ici seulement, le donne au chargeur de wasm-bindgen.
  class Instance {
    constructor(exports) {
      this.exports = exports;
    }
  }
  const WebAssembly = {
    Instance,
    Module: class {},
    instantiate: async (_, imports) => new Instance(fsPlusModule(imports.wbg)),
  };
  /*GLUE*/
  const report = (e) => window.chrome.webview.postMessage('fsplus:report:page : ' + (e?.stack ?? e));
  const start = () => wasm_bindgen({ module_or_path: {} }).catch(report);
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', start);
  else start();
})();
