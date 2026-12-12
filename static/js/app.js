async function sha256Hex(str) {
  const encoder = new TextEncoder();
  const hashBuffer = await crypto.subtle.digest("SHA-256", encoder.encode(str));
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, 32);
}

function getCanvasFingerprint() {
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 240;
    canvas.height = 60;
    const ctx = canvas.getContext("2d");
    ctx.textBaseline = "top";
    ctx.font = "14px 'Arial'";
    ctx.fillStyle = "#be123c";
    ctx.fillRect(10, 5, 80, 22);
    ctx.fillStyle = "#fb7185";
    ctx.fillText("EverWork-FP-2026", 12, 10);
    ctx.fillStyle = "rgba(245, 158, 11, 0.75)";
    ctx.fillText("EW৳", 180, 12);
    return canvas.toDataURL().slice(-80);
  } catch (e) {
    return "no-canvas";
  }
}

function getWebGLFingerprint() {
  try {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl") || canvas.getContext("experimental-webgl");
    if (!gl) return "no-webgl";
    const dbg = gl.getExtension("WEBGL_debug_renderer_info");
    const exts = (gl.getSupportedExtensions() || []).length;
    const base = dbg
      ? `${gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL)}|${gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)}`
      : `${gl.getParameter(gl.VENDOR)}|${gl.getParameter(gl.RENDERER)}`;
    return `${base}|${exts}|${gl.getParameter(gl.MAX_TEXTURE_SIZE)}`;
  } catch (e) {
    return "no-webgl";
  }
}

// 4-Layer Persistent Lock (Cookie + localStorage + IndexedDB + CacheStorage)
function readCookie(name) {
  const m = document.cookie.match(new RegExp("(^| )" + name + "=([^;]+)"));
  return m ? decodeURIComponent(m[2]) : "";
}

function idbGet(key) {
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open("InfinityWorkLockDB", 1);
      req.onupgradeneeded = () => req.result.createObjectStore("kv");
      req.onsuccess = () => {
        const tx = req.result.transaction("kv", "readonly");
        const getReq = tx.objectStore("kv").get(key);
        getReq.onsuccess = () => resolve(getReq.result || "");
        getReq.onerror = () => resolve("");
      };
      req.onerror = () => resolve("");
    } catch (e) {
      resolve("");
    }
  });
}

function idbSet(key, val) {
  try {
    const req = indexedDB.open("InfinityWorkLockDB", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("kv");
    req.onsuccess = () => {
      const tx = req.result.transaction("kv", "readwrite");
      tx.objectStore("kv").put(val, key);
    };
  } catch (e) {}
}

async function cacheGetLock() {
  try {
    if (!("caches" in window)) return "";
    const cache = await caches.open("iw-lock-cache-v1");
    const res = await cache.match("/__iw_lock");
    return res ? await res.text() : "";
  } catch (e) {
    return "";
  }
}

async function cacheSetLock(val) {
  try {
    if (!("caches" in window)) return;
    const cache = await caches.open("iw-lock-cache-v1");
    await cache.put("/__iw_lock", new Response(val));
  } catch (e) {}
}

// 1. Generate Deterministic Device ID & Recover Persistent Lock Token
async function getOrCreateDeviceId() {
  const raw = [
    getWebGLFingerprint(),
    screen.width + "x" + screen.height + "x" + screen.colorDepth,
    window.devicePixelRatio || 1,
    navigator.hardwareConcurrency || 0,
    navigator.deviceMemory || 0,
    navigator.maxTouchPoints || 0,
    navigator.platform || "",
    navigator.language || "",
    Intl.DateTimeFormat().resolvedOptions().timeZone || "",
    getCanvasFingerprint(),
  ].join("|");

  const deviceId = await sha256Hex(raw);

  const fromCookie = readCookie("iw_lock_token");
  const fromLS = localStorage.getItem("iw_lock_token") || "";
  const fromIDB = await idbGet("iw_lock_token");
  const fromCache = await cacheGetLock();

  const existingLock = fromCookie || fromLS || fromIDB || fromCache || "";
  if (existingLock) {
    localStorage.setItem("iw_lock_token", existingLock);
    idbSet("iw_lock_token", existingLock);
    cacheSetLock(existingLock);
  }

  const devInput = document.getElementById("device_id_input");
  const lockInput = document.getElementById("lock_token_input");
  if (devInput) devInput.value = deviceId;
  if (lockInput) lockInput.value = existingLock;

  return { deviceId, existingLock };
}

function persistDeviceLockFromCookie() {
  const token = readCookie("iw_lock_token");
  if (token) {
    localStorage.setItem("iw_lock_token", token);
    idbSet("iw_lock_token", token);
    cacheSetLock(token);
  }
}

function dismissFlashToast(el) {
  const toast = el && el.closest ? el.closest(".iw-flash-toast") : el;
  if (!toast || toast.dataset.dismissing === "1") return;
  toast.dataset.dismissing = "1";
  toast.classList.add("opacity-0", "-translate-y-3", "sm:translate-x-6");
  setTimeout(() => toast.remove(), 320);
}

function initAntiDoubleClick() {
  const CLICKABLE_SEL = "button, a, [role='button'], input[type='submit'], input[type='button']";

  // 1. Prevent accidental rapid double-clicks / double-taps on any button or link sitewide
  document.addEventListener(
    "click",
    (e) => {
      if (e.target && (e.target.type === "file" || (e.target.closest && e.target.closest("label")))) return;
      const target = e.target && e.target.closest ? e.target.closest(CLICKABLE_SEL) : null;
      if (!target) return;

      // Only keep rapid multi-tap responsive for runner game controls
      if (
        target.id === "btn-jump" ||
        target.id === "btn-duck" ||
        target.id === "runner-canvas"
      ) {
        return;
      }

      const now = Date.now();
      const lockedUntil = Number(target.dataset.ewBusyUntil || 0);
      if (lockedUntil > now) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        return false;
      }
      target.dataset.ewBusyUntil = String(now + 700);
    },
    true
  );

  // 2. Block native dblclick events on all buttons, links, and clickable controls
  document.addEventListener(
    "dblclick",
    (e) => {
      const target = e.target && e.target.closest ? e.target.closest(CLICKABLE_SEL) : null;
      if (!target) return;
      if (target.id === "btn-jump" || target.id === "btn-duck" || target.id === "runner-canvas") return;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
    },
    true
  );

  // 3. Prevent duplicate form submissions across the entire site
  document.addEventListener(
    "submit",
    (e) => {
      const form = e.target;
      if (!form || form.dataset.allowMultiSubmit === "true") return;
      if (form.dataset.ewSubmitting === "1") {
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      form.dataset.ewSubmitting = "1";
      const submitBtns = form.querySelectorAll('button[type="submit"], button:not([type]), input[type="submit"]');
      submitBtns.forEach((btn) => {
        btn.dataset.ewOrigDisabled = btn.disabled ? "1" : "0";
        btn.disabled = true;
        btn.classList.add("opacity-75", "cursor-wait", "pointer-events-none");
      });
      // Safety restore in case submission is a file download or cancelled navigation
      setTimeout(() => {
        form.dataset.ewSubmitting = "0";
        submitBtns.forEach((btn) => {
          if (btn.dataset.ewOrigDisabled !== "1") btn.disabled = false;
          btn.classList.remove("opacity-75", "cursor-wait", "pointer-events-none");
        });
      }, 6000);
    },
    true
  );
}

function initChromeTopLoader() {
  const loader = window.ewTopLoader;
  if (!loader) return;

  // Trigger on internal navigation link clicks
  document.addEventListener("click", (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const link = e.target && e.target.closest ? e.target.closest("a[href]") : null;
    if (!link) return;
    const href = (link.getAttribute("href") || "").trim();
    if (
      !href ||
      href.startsWith("#") ||
      href.startsWith("javascript:") ||
      href.startsWith("mailto:") ||
      href.startsWith("tel:") ||
      link.hasAttribute("download") ||
      (link.target && link.target !== "_self")
    ) {
      return;
    }
    try {
      sessionStorage.setItem("ew_top_nav_at", String(Date.now()));
    } catch {}
    loader.start();
  });

  // Trigger on form submissions
  document.addEventListener("submit", (e) => {
    if (e.defaultPrevented) return;
    try {
      sessionStorage.setItem("ew_top_nav_at", String(Date.now()));
    } catch {}
    loader.start();
  });

  // Catch programmatic window.location navigations
  window.addEventListener("beforeunload", () => {
    try {
      sessionStorage.setItem("ew_top_nav_at", String(Date.now()));
    } catch {}
    loader.start();
  });

  // Clear cleanly on bfcache back/forward restore & reload authenticated pages so balances never stay stale
  window.addEventListener("pageshow", (event) => {
    loader.done();
    if (event.persisted && document.body && document.body.dataset.userBalance !== "") {
      window.location.reload();
    }
  });

  // Wrap fetch() so background API requests also show the Chrome-blue top bar
  if (typeof window.fetch === "function" && !window.__ewFetchWrapped) {
    const origFetch = window.fetch.bind(window);
    window.__ewRawFetch = origFetch;
    let activeFetches = 0;
    window.fetch = function () {
      activeFetches += 1;
      loader.start();
      return origFetch.apply(this, arguments).finally(() => {
        activeFetches = Math.max(0, activeFetches - 1);
        if (activeFetches === 0) loader.done();
      });
    };
    window.__ewFetchWrapped = true;
  }
}

function initForegroundDataSync() {
  if (!document.body || document.body.dataset.userBalance === "") return;
  let hiddenAt = 0;
  let syncing = false;

  document.addEventListener("visibilitychange", async () => {
    if (document.visibilityState === "hidden") {
      hiddenAt = Date.now();
      return;
    }
    if (document.visibilityState !== "visible") return;
    if (hiddenAt === 0 || Date.now() - hiddenAt < 12000 || syncing) return;

    const activeTag = document.activeElement ? document.activeElement.tagName : "";
    if (activeTag === "INPUT" || activeTag === "TEXTAREA" || activeTag === "SELECT") return;
    if (document.querySelector('form[data-ew-submitting="1"]')) return;

    syncing = true;
    try {
      const fetchFn = window.__ewRawFetch || window.fetch.bind(window);
      const res = await fetchFn("/api/me/sync?_t=" + Date.now(), {
        cache: "no-store",
        credentials: "same-origin",
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data && data.ok && Number.isFinite(Number(data.balance))) {
        const liveBal = Number(data.balance).toFixed(2);
        const pageBal = document.body.dataset.userBalance;
        if (pageBal !== "" && liveBal !== pageBal) {
          window.location.reload();
        }
      }
    } catch {}
    finally {
      syncing = false;
    }
  });
}

document.addEventListener("DOMContentLoaded", () => {
  getOrCreateDeviceId();
  persistDeviceLockFromCookie();
  initAntiDoubleClick();
  initChromeTopLoader();
  initForegroundDataSync();

  // 2. Auto-show & Auto-hide Redesigned Flash Toasts
  const toasts = document.querySelectorAll(".iw-flash-toast");
  toasts.forEach((toast, idx) => {
    setTimeout(() => {
      toast.classList.remove("opacity-0", "-translate-y-3", "sm:translate-x-6");
      toast.classList.add("opacity-100", "translate-y-0", "sm:translate-x-0");
    }, idx * 90 + 25);

    setTimeout(() => {
      dismissFlashToast(toast);
    }, 6000 + idx * 300);
  });

  // 2b. Full-Site Scroll & Staggered Reveal Animations (respecting reduced motion)
  initEverWorkAnimations();
});

function initEverWorkAnimations() {
  const prefersReduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (prefersReduced) return;

  const targets = document.querySelectorAll("main section, .ew-reveal, .ew-surface, .soft-card, .flat-card");
  if (!("IntersectionObserver" in window)) return;

  const vh = window.innerHeight || 800;
  const io = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add("ew-visible");
          io.unobserve(entry.target);
        }
      });
    },
    { threshold: 0.06, rootMargin: "0px 0px -20px 0px" }
  );

  targets.forEach((el, idx) => {
    if (el.closest(".ew-no-motion") || el.closest("#welcome-notice-popup") || el.closest("#iw-opening-screen") || el.classList.contains("hidden")) {
      return;
    }
    const rect = el.getBoundingClientRect();
    if (rect.top > vh * 0.92) {
      el.classList.add("ew-reveal-ready");
      el.style.transitionDelay = `${Math.min((idx % 4) * 55, 180)}ms`;
      io.observe(el);
    }
  });
}

// 3. Support Dock Widget Controller
function toggleSupportWidget(forceClose = false) {
  const panel = document.getElementById("ew-support-panel");
  const trigger = document.getElementById("ew-support-trigger");
  if (!panel || !trigger) return;

  const isOpen = !panel.classList.contains("hidden");
  if (forceClose || isOpen) {
    panel.classList.add("opacity-0", "translate-y-2", "scale-95");
    setTimeout(() => panel.classList.add("hidden"), 180);
    trigger.setAttribute("aria-expanded", "false");
  } else {
    panel.classList.remove("hidden");
    requestAnimationFrame(() => {
      panel.classList.remove("opacity-0", "translate-y-2", "scale-95");
      panel.classList.add("opacity-100", "translate-y-0", "scale-100");
    });
    trigger.setAttribute("aria-expanded", "true");
  }
}

document.addEventListener("click", (e) => {
  const dock = document.getElementById("ew-support-dock");
  const panel = document.getElementById("ew-support-panel");
  if (dock && panel && !panel.classList.contains("hidden") && !dock.contains(e.target)) {
    toggleSupportWidget(true);
  }
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") toggleSupportWidget(true);
});

// 4. Toggle Sidebar Menu Drawer
function toggleMenuDrawer(forceClose = false) {
  const drawer = document.getElementById("iw-drawer");
  const backdrop = document.getElementById("iw-drawer-backdrop");
  const toggleBtn = document.getElementById("ew-drawer-toggle");
  if (!drawer || !backdrop) return;

  const isOpen = !drawer.classList.contains("translate-x-full");
  if (forceClose || isOpen) {
    drawer.classList.add("translate-x-full");
    backdrop.classList.add("hidden");
    if (toggleBtn) toggleBtn.setAttribute("aria-expanded", "false");
  } else {
    drawer.classList.remove("translate-x-full");
    backdrop.classList.remove("hidden");
    if (toggleBtn) toggleBtn.setAttribute("aria-expanded", "true");
  }
}

// 5. Copy Text Helper
function copyText(text, btnId) {
  navigator.clipboard.writeText(text).then(() => {
    const btn = document.getElementById(btnId);
    if (btn) {
      const old = btn.innerText;
      btn.innerText = "কপি হয়েছে ✓";
      setTimeout(() => (btn.innerText = old), 2000);
    }
  });
}

// 6. Register PWA Service Worker & Handle Install Prompt
(function initPWA() {
  if ("serviceWorker" in navigator) {
    const registerSw = () => {
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {});
    };
    if (document.readyState === "complete") registerSw();
    else window.addEventListener("load", registerSw);
  }

  const isStandalone = () =>
    window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;

  const syncInstallButton = () => {
    const btn = document.getElementById("pwa-install-btn");
    if (!btn) return;
    if (isStandalone()) {
      btn.classList.add("hidden");
    } else {
      btn.classList.remove("hidden");
    }
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", syncInstallButton);
  } else {
    syncInstallButton();
  }

  window.addEventListener("ew:pwa-ready", syncInstallButton);
  window.addEventListener("appinstalled", () => {
    window.__ewDeferredPrompt = null;
    const btn = document.getElementById("pwa-install-btn");
    if (btn) btn.classList.add("hidden");
  });
})();

async function installInfinityPWA() {
  const promptEvt = window.__ewDeferredPrompt;
  if (promptEvt) {
    promptEvt.prompt();
    await promptEvt.userChoice;
    window.__ewDeferredPrompt = null;
    const btn = document.getElementById("pwa-install-btn");
    if (btn) btn.classList.add("hidden");
    return;
  }
  window.location.href = "/app";
}
