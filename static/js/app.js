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

document.addEventListener("DOMContentLoaded", () => {
  getOrCreateDeviceId();
  persistDeviceLockFromCookie();

  // 2. Auto-hide Top-Left Animated Flash Toasts
  const toasts = document.querySelectorAll(".iw-flash-toast");
  toasts.forEach((toast, idx) => {
    setTimeout(() => {
      toast.classList.remove("opacity-0", "-translate-x-8");
      toast.classList.add("opacity-100", "translate-x-0");
    }, idx * 100 + 30);

    setTimeout(() => {
      toast.classList.add("opacity-0", "-translate-x-8");
      setTimeout(() => toast.remove(), 350);
    }, 4500 + idx * 300);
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
