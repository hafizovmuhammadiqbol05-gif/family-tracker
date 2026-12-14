// Login & sync between devices — using only GitHub, no other service.
//
// Login:  auth-vault.json (made by tools/build-vault.mjs from .env) holds, per CEO
//         account, the GitHub token + data key encrypted with a key derived from
//         "email + password". The right email and password decrypt it — that IS the
//         check: if it opens → logged in as CEO, else → wrong email or password.
// Data:   ceo.json in the private repository from .env, encrypted with the data key.
//         Every device reads and writes that one file, so all devices show the same
//         data. Every save is a GitHub commit, so older versions are never lost.
// Lock:   5 wrong passwords → login blocked for 20 minutes.
//
// app.js keeps working exactly as before on localStorage; this file mirrors that
// state to GitHub and pulls changes made on other devices back in.
// Loaded as a normal script (not a module) so it also runs when index.html is opened
// directly as a file on the computer.
(function () {

const ITERATIONS_FALLBACK = 600000;
const MAX_FAILURES = 5;
const LOCK_MINUTES = 20;
const POLL_SECONDS = 20;
const PUSH_DELAY_MS = 1500;

const SESSION_KEY = "family_tracker_session";   // decrypted login of this device
const BASE_KEY = "family_tracker_sync_base";    // { sha, data } — last version agreed with GitHub
const DIRTY_KEY = "family_tracker_sync_dirty";  // "1" = changes not uploaded yet
const GUARD_KEY = "family_tracker_login_guard"; // { failures, last }
const DATA_KEYS = {
  needs: "family_tracker_needs",
  purchases: "family_tracker_purchases",
  budget: "family_tracker_budget",
  monthlyPlans: "family_tracker_plans",
  planMeta: "family_tracker_plan_meta"
};
// The example items app.js shows on a brand-new device (ids + names)
const SAMPLE_NEEDS = { "1": "Winter Coat for Alex", "2": "Rice (10kg bag)", "3": "Electric Kettle" };
const SAMPLE_PURCHASES = { "p1": "Rice (10kg bag)" };

const $ = id => document.getElementById(id);
const enc = new TextEncoder();
const dec = new TextDecoder();

let session = null;     // { email, role, repo, path, token, dataKey }
let dataCryptoKey = null;
let syncStatus = "idle";
let syncChain = Promise.resolve();
let pushTimer = null;
let pollTimer = null;
let changeCount = 0;    // bumps on every local edit, so a sync never overwrites an edit made while it ran

// ---------- Small helpers ----------

function msg(key, vars = {}) {
  return Object.entries(vars).reduce((s, [k, v]) => s.replace(`{${k}}`, v), t(key));
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const fromB64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
function toB64(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function readJson(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}

// ---------- Data shape: app arrays  <->  maps keyed by id ----------
// Maps make it possible to merge changes from two devices item by item.

function byId(list) {
  const map = {};
  (list || []).forEach(item => { if (item && item.id != null) map[String(item.id)] = item; });
  return map;
}

function sortedValues(map) {
  return Object.values(map || {}).sort((a, b) =>
    String(a.createdAt || "").localeCompare(String(b.createdAt || "")) ||
    String(a.id).localeCompare(String(b.id), undefined, { numeric: true }));
}

function appAsMaps() {
  return {
    needs: byId(appState.needs),
    purchases: byId(appState.purchases),
    budget: appState.budget || defaultBudget,
    monthlyPlans: appState.monthlyPlans || {},
    planMeta: appState.planMeta || {}
  };
}

function normalize(d) {
  d = d || {};
  return {
    needs: d.needs || {}, purchases: d.purchases || {}, budget: d.budget || defaultBudget,
    monthlyPlans: d.monthlyPlans || {}, planMeta: d.planMeta || {},
    // ids of outdated copies of items (e.g. an old snapshot on one device); never re-added
    superseded: d.superseded || {}
  };
}

function applyToApp(data) {
  appState.needs = sortedValues(data.needs);
  appState.purchases = sortedValues(data.purchases);
  appState.budget = data.budget;
  appState.monthlyPlans = data.monthlyPlans;
  appState.planMeta = data.planMeta;
  for (const [field, key] of Object.entries(DATA_KEYS)) {
    localStorage.setItem(key, JSON.stringify(appState[field]));
  }
  refreshFromState();
}

// Three-way merge: for every item, a change made on this device since the last
// sync wins; everything else comes from GitHub (i.e. from the other devices).
function merge(base, local, remote) {
  const out = { budget: same(local.budget, base.budget) ? remote.budget : local.budget, superseded: remote.superseded || {} };
  for (const field of ["needs", "purchases", "monthlyPlans", "planMeta"]) {
    const b = base[field], l = local[field], r = remote[field], m = {};
    for (const key of new Set([...Object.keys(b), ...Object.keys(l), ...Object.keys(r)])) {
      const value = same(l[key], b[key]) ? r[key] : l[key];
      if (value !== undefined) m[key] = value;
    }
    out[field] = m;
  }
  return out;
}

// First login on a device: add whatever only this device has. Nothing is removed.
function addMissing(remote, local) {
  const out = JSON.parse(JSON.stringify(remote));
  let added = 0;
  for (const field of ["needs", "purchases", "planMeta"]) {
    const skip = (out.superseded && out.superseded[field]) || [];
    for (const [key, value] of Object.entries(local[field])) {
      if (!(key in out[field]) && !skip.includes(key)) { out[field][key] = value; added++; }
    }
  }
  for (const [month, items] of Object.entries(local.monthlyPlans)) {
    const have = out.monthlyPlans[month] || [];
    const missing = items.filter(item => !have.some(c =>
      (item.needId && c.needId === item.needId) || (!item.needId && c.itemName === item.itemName && c.category === item.category)));
    if (missing.length) { out.monthlyPlans[month] = [...have, ...missing]; added += missing.length; }
  }
  return { data: out, added };
}

function onlySampleItems(d) {
  return Object.keys(d.monthlyPlans).length === 0 &&
    Object.values(d.needs).every(n => SAMPLE_NEEDS[n.id] === n.name) &&
    Object.values(d.purchases).every(p => SAMPLE_PURCHASES[p.id] === p.itemName);
}

// ---------- Encryption ----------

async function accountKey(email, password, saltB64, iterations) {
  const material = await crypto.subtle.importKey("raw", enc.encode(`${email}\n${password}`), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: fromB64(saltB64), iterations },
    material, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
}

async function emailId(email) {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(email)));
  return Array.from(hash, b => b.toString(16).padStart(2, "0")).join("");
}

async function loadDataKey() {
  dataCryptoKey = await crypto.subtle.importKey("raw", fromB64(session.dataKey), "AES-GCM", false, ["encrypt", "decrypt"]);
}

async function encryptData(data) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, dataCryptoKey, enc.encode(JSON.stringify(data))));
  return JSON.stringify({ v: 1, iv: toB64(iv), ct: toB64(ct) });
}

async function decryptData(text) {
  const box = JSON.parse(text);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64(box.iv) }, dataCryptoKey, fromB64(box.ct));
  return normalize(JSON.parse(dec.decode(plain)));
}

// ---------- GitHub ----------

async function github(method, body) {
  const api = session.api || "https://api.github.com";
  const res = await fetch(`${api}/repos/${session.repo}/contents/${session.path}`, {
    method,
    cache: "no-store",
    headers: {
      Authorization: `Bearer ${session.token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      ...(body ? { "Content-Type": "application/json" } : {})
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

async function fetchRemote() {
  const { status, json } = await github("GET");
  if (status === 404) return { sha: null, data: null };
  if (status !== 200) throw Object.assign(new Error(`GitHub ${status}`), { status });
  const text = dec.decode(fromB64(json.content.replace(/\s/g, "")));
  return { sha: json.sha, data: await decryptData(text) };
}

// Returns the new sha, or null when someone else saved first (then we merge and retry)
async function pushRemote(data, sha) {
  const content = toB64(enc.encode(await encryptData(data)));
  const device = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent) ? "phone" : "computer";
  const { status, json } = await github("PUT", {
    message: `Update from ${device} (${session.email})`,
    content,
    ...(sha ? { sha } : {})
  });
  if (status === 409 || status === 422) return null;
  if (status !== 200 && status !== 201) throw Object.assign(new Error(`GitHub ${status}`), { status });
  return json.content.sha;
}

// ---------- Sync ----------

function queue(task) {
  syncChain = syncChain.then(task, task);
  return syncChain;
}

function syncNow() {
  return queue(async () => {
    if (!session) return;
    if (!navigator.onLine) return setStatus("offline");
    setStatus("syncing");
    const changesAtStart = changeCount;
    try {
      for (let attempt = 0; attempt < 4; attempt++) {
        const remote = await fetchRemote();
        const remoteData = remote.data || normalize(null);
        const stored = readJson(BASE_KEY);
        const dirty = localStorage.getItem(DIRTY_KEY) === "1";
        const base = stored && stored.data ? normalize(stored.data) : remoteData;
        const result = dirty ? merge(base, appAsMaps(), remoteData) : remoteData;

        let sha = remote.sha;
        if (!remote.data || !same(result, remoteData)) {
          sha = await pushRemote(result, remote.sha);
          if (sha === null) continue; // another device saved in between — merge again
        }
        localStorage.setItem(BASE_KEY, JSON.stringify({ sha, data: result }));
        if (changeCount !== changesAtStart) return; // edited meanwhile — the next sync uploads that edit
        localStorage.removeItem(DIRTY_KEY);
        if (!same(result, appAsMaps())) applyToApp(result);
        return setStatus("synced");
      }
      setStatus("error");
    } catch (err) {
      if (err.status === 401 || err.status === 403) {
        setStatus("error");
        showToast(t("syncTokenProblem"), "info");
      } else {
        setStatus(navigator.onLine ? "error" : "offline");
      }
    }
  });
}

// First sync after login on this device
function linkDevice() {
  return queue(async () => {
    const remote = await fetchRemote();
    let local = appAsMaps();
    const hasLocal = Object.keys(local.needs).length || Object.keys(local.purchases).length || Object.keys(local.monthlyPlans).length;
    if (hasLocal) {
      // Full copy of this device's data, kept before anything else happens
      localStorage.setItem(`family_tracker_backup_before_login_${Date.now()}`, JSON.stringify({
        needs: appState.needs, purchases: appState.purchases, budget: appState.budget,
        monthlyPlans: appState.monthlyPlans, planMeta: appState.planMeta
      }));
    }
    if (onlySampleItems(local)) local = { ...normalize(null), budget: local.budget };

    const { data, added } = remote.data ? addMissing(remote.data, local) : { data: local, added: 1 };
    let sha = remote.sha;
    if (!remote.data || added) {
      sha = await pushRemote(data, remote.sha);
      if (sha === null) throw new Error("conflict"); // another device was linking at the same moment — try again
    }
    localStorage.setItem(BASE_KEY, JSON.stringify({ sha, data }));
    localStorage.removeItem(DIRTY_KEY);
    applyToApp(data);
  });
}

// Called by app.js saveState() after every change
window.onAppStateSaved = function () {
  if (!session) return;
  changeCount++;
  localStorage.setItem(DIRTY_KEY, "1");
  setStatus(navigator.onLine ? "syncing" : "offline");
  clearTimeout(pushTimer);
  pushTimer = setTimeout(syncNow, PUSH_DELAY_MS);
};

function startPolling() {
  stopPolling();
  pollTimer = setInterval(() => { if (document.visibilityState === "visible") syncNow(); }, POLL_SECONDS * 1000);
}
function stopPolling() {
  clearInterval(pollTimer);
  clearTimeout(pushTimer);
  pollTimer = null;
}

// ---------- Login / logout ----------

function readGuard() {
  const g = readJson(GUARD_KEY) || { failures: 0, last: 0 };
  if (Date.now() - g.last > LOCK_MINUTES * 60000) return { failures: 0, last: 0 }; // 20 minutes passed
  return g;
}
function minutesLocked() {
  const g = readGuard();
  if (g.failures < MAX_FAILURES) return 0;
  return Math.max(1, Math.ceil((g.last + LOCK_MINUTES * 60000 - Date.now()) / 60000));
}
function recordFailure() {
  const g = readGuard();
  const next = { failures: g.failures + 1, last: Date.now() };
  localStorage.setItem(GUARD_KEY, JSON.stringify(next));
  return next.failures;
}

// On the web: auth-vault.json, always fresh. Opened as a file the browser blocks
// fetch(), so the same content is loaded from auth-vault.js instead.
function loadVault() {
  const fail = () => Object.assign(new Error("vault"), { code: "vault" });
  if (location.protocol === "file:") {
    if (window.FAMILY_TRACKER_VAULT) return Promise.resolve(window.FAMILY_TRACKER_VAULT);
    return new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = "auth-vault.js?" + Date.now();
      s.onload = () => window.FAMILY_TRACKER_VAULT ? resolve(window.FAMILY_TRACKER_VAULT) : reject(fail());
      s.onerror = () => reject(fail());
      document.head.appendChild(s);
    });
  }
  return fetch("auth-vault.json", { cache: "no-store" }).then(res => {
    if (!res.ok) throw fail();
    return res.json();
  });
}

async function unlockAccount(email, password) {
  const vault = await loadVault();
  const iterations = (vault.kdf && vault.kdf.iterations) || ITERATIONS_FALLBACK;
  const entry = vault.accounts[await emailId(email)];
  // Unknown emails take as long as known ones, so the timing reveals nothing
  const key = await accountKey(email, password, entry ? entry.salt : toB64(crypto.getRandomValues(new Uint8Array(16))), iterations);
  if (!entry) return null;
  try {
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64(entry.iv) }, key, fromB64(entry.ct));
    return JSON.parse(dec.decode(plain));
  } catch {
    return null; // wrong password
  }
}

async function handleLogin(e) {
  e.preventDefault();
  const email = $("authEmailInput").value.trim().toLowerCase();
  const password = $("authPasswordInput").value;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return showAuthError(t("authErrorInvalidEmail"));

  const locked = minutesLocked();
  if (locked) return showAuthError(msg("authLocked", { min: locked }));
  if (!navigator.onLine) return showAuthError(t("authErrorNetwork"));

  setBusy(true);
  showAuthError("");
  try {
    const secret = await unlockAccount(email, password);
    if (!secret) {
      const failures = recordFailure();
      return showAuthError(failures >= MAX_FAILURES
        ? msg("authLocked", { min: LOCK_MINUTES })
        : msg("authAttemptsLeft", { n: MAX_FAILURES - failures }));
    }

    // if right email + password → log in
    localStorage.removeItem(GUARD_KEY);
    session = secret;
    await loadDataKey();
    await linkDevice();
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    $("authPasswordInput").value = "";
    renderLoggedIn();
    setStatus("synced");
    startPolling();
    showToast(t("syncLinked"), "success");
  } catch (err) {
    session = null;
    dataCryptoKey = null;
    showAuthError(err.code === "vault" ? t("cloudNotConfigured")
      : err.status === 401 || err.status === 403 ? t("syncTokenProblem")
      : !navigator.onLine ? t("authErrorNetwork")
      : `${t("syncDataError")} (${err.status || err.message})`);
  } finally {
    setBusy(false);
  }
}

async function logout() {
  if (!confirm(t("logoutConfirm"))) return;
  clearTimeout(pushTimer);
  if (localStorage.getItem(DIRTY_KEY) === "1") await syncNow();
  if (localStorage.getItem(DIRTY_KEY) === "1") {
    // Never throw away changes that are not on GitHub yet
    showToast(t("logoutPending"), "info");
    return;
  }
  stopPolling();
  session = null;
  dataCryptoKey = null;

  // Everything is on GitHub; remove the private copy from this device
  appState.needs = [];
  appState.purchases = [];
  appState.budget = JSON.parse(JSON.stringify(defaultBudget));
  appState.monthlyPlans = {};
  appState.planMeta = {};
  for (const [field, key] of Object.entries(DATA_KEYS)) {
    localStorage.setItem(key, JSON.stringify(appState[field]));
  }
  for (const key of [SESSION_KEY, BASE_KEY, DIRTY_KEY]) localStorage.removeItem(key);
  sessionStorage.setItem("family_tracker_logged_out", "1");
  location.reload();
}

// ---------- UI ----------

function setStatus(status) {
  syncStatus = status;
  const colors = { synced: "bg-emerald-500", syncing: "bg-amber-400", offline: "bg-slate-400", error: "bg-rose-500", idle: "bg-slate-300" };
  const labels = { synced: "syncStatusSynced", syncing: "syncStatusSyncing", offline: "syncStatusOffline", error: "syncStatusError", idle: "syncStatusSyncing" };
  for (const id of ["syncDot", "syncDotLarge"]) {
    const el = $(id);
    el.className = el.className.replace(/\bbg-\S+/g, "").trim() + " " + colors[status];
  }
  $("syncStatusText").textContent = t(labels[status]);
  $("accountBtn").title = t(labels[status]);
}

function renderLoggedIn() {
  const isCeo = session.role === "ceo";
  document.body.classList.remove("locked"); // show the app only now
  $("accountBtn").classList.remove("hidden");
  $("accountInitial").textContent = session.email.charAt(0).toUpperCase();
  $("accountRoleShort").textContent = isCeo ? "CEO" : session.email;
  $("accountEmail").textContent = session.email;
  const badge = $("accountRoleBadge");
  badge.textContent = t(isCeo ? "roleCeo" : "rolePersonal");
  badge.className = "inline-block mt-1 px-2.5 py-0.5 rounded-full text-xs font-bold " +
    (isCeo ? "bg-indigo-100 text-indigo-700 border border-indigo-200" : "bg-slate-100 text-slate-700 border border-slate-200");
  setStatus(syncStatus);
}

function showAuthError(text) {
  const el = $("authError");
  el.textContent = text;
  el.classList.toggle("hidden", !text);
}

function setBusy(busy) {
  const btn = $("loginSubmitBtn");
  btn.disabled = busy;
  btn.textContent = busy ? t("authChecking") : t("loginBtn");
}

function showLoginScreen() {
  document.body.classList.add("locked");
  const locked = minutesLocked();
  showAuthError(locked ? msg("authLocked", { min: locked }) : "");
  setTimeout(() => $("authEmailInput").focus(), 50);
}

function wireUi() {
  $("authForm").addEventListener("submit", handleLogin);
  $("accountBtn").addEventListener("click", () => {
    $("accountModal").classList.remove("hidden");
    syncNow();
  });
  $("closeAccountModalBtn").addEventListener("click", () => $("accountModal").classList.add("hidden"));
  $("logoutBtn").addEventListener("click", logout);
  $("togglePasswordBtn").addEventListener("click", () => {
    const input = $("authPasswordInput");
    input.type = input.type === "password" ? "text" : "password";
  });
  // Texts set from code follow the language switch too
  $("langSelect").addEventListener("change", () => {
    if (session) renderLoggedIn();
    setStatus(syncStatus);
  });
  window.addEventListener("online", () => { if (session) syncNow(); });
  window.addEventListener("offline", () => { if (session) setStatus("offline"); });
  document.addEventListener("visibilitychange", () => {
    if (session && document.visibilityState === "visible") syncNow();
  });
}

async function init() {
  wireUi();
  if (sessionStorage.getItem("family_tracker_logged_out")) {
    sessionStorage.removeItem("family_tracker_logged_out");
    showToast(t("loggedOut"), "info");
  }
  const saved = readJson(SESSION_KEY);
  if (!saved || !saved.token || !saved.dataKey) return showLoginScreen();
  session = saved;
  await loadDataKey();
  renderLoggedIn();
  setStatus(navigator.onLine ? "syncing" : "offline");
  startPolling();
  syncNow();
}

init();
})();
