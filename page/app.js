// AGY Bridge 余额 page. Magpie sandboxes plugin pages (no fetch), so the page
// only reads the snapshot from data.js and asks for a refresh by saving a
// request into this plugin's Magpie options. Saving options restarts the
// plugin host, which runs `agy usage` once and rewrites data.js; the page then
// reloads itself to pick up the new snapshot.

const STRINGS = {
  zh: {
    title: "AGY Bridge 余额",
    subtitle: "读取本机 agy CLI 中 Antigravity 账户的剩余额度。只有点击按钮才会执行，Magpie 不会自动刷新。",
    refresh: "刷新余额",
    refreshing: "正在刷新余额…",
    submitting: "已发送刷新请求，等待 agy usage 返回…",
    idle: "尚未读取。点击「刷新余额」查看当前额度。",
    lastRefresh: "上次刷新",
    took: "耗时",
    reset: "重置",
    noReset: "无重置时间",
    resetNow: "已到重置时间",
    noResetTitle: "100% 时通常显示 1970 或无重置时间",
    fiveHour: "5 小时窗口",
    weekly: "每周窗口",
    remaining: "剩余",
    used: "已用",
    failed: "读取失败",
    source: "数据来源：本机 agy usage（手动刷新）",
    noAccounts: "还没有余额数据。点击右上角「刷新余额」开始读取。",
    accountTime: "耗时 {s}s",
    emptyPools: "agy usage 未返回额度窗口",
    expired: "刷新请求已过期，请重新点击「刷新余额」。",
    timeout: "等待刷新超时。可以重新点击「刷新余额」；如果反复失败，请查看 Magpie 日志。",
    clickToRetry: "请重新点击「刷新余额」。",
    left: "剩",
    day: "天",
    hour: "小时",
    minute: "分",
    second: "秒",
    noAgy: "未找到 agy CLI",
  },
  "zh-TW": {
    title: "AGY Bridge 餘額",
    subtitle: "讀取本機 agy CLI 中 Antigravity 帳號的剩餘額度。只有點擊按鈕才會執行，Magpie 不會自動重新整理。",
    refresh: "重新整理餘額",
    refreshing: "正在重新整理餘額…",
    submitting: "已送出重新整理請求，等待 agy usage 回傳…",
    idle: "尚未讀取。點擊「重新整理餘額」查看目前額度。",
    lastRefresh: "上次重新整理",
    took: "耗時",
    reset: "重置",
    noReset: "無重置時間",
    resetNow: "已到重置時間",
    noResetTitle: "100% 時通常顯示 1970 或無重置時間",
    fiveHour: "5 小時視窗",
    weekly: "每週視窗",
    remaining: "剩餘",
    used: "已用",
    failed: "讀取失敗",
    source: "資料來源：本機 agy usage（手動重新整理）",
    noAccounts: "還沒有餘額資料。點擊右上角「重新整理餘額」開始讀取。",
    accountTime: "耗時 {s}s",
    emptyPools: "agy usage 未回傳額度視窗",
    expired: "重新整理請求已過期，請重新點擊「重新整理餘額」。",
    timeout: "等待重新整理逾時。可以重新點擊「重新整理餘額」；如果反覆失敗，請查看 Magpie 記錄。",
    clickToRetry: "請重新點擊「重新整理餘額」。",
    left: "剩",
    day: "天",
    hour: "小時",
    minute: "分",
    second: "秒",
    noAgy: "找不到 agy CLI",
  },
  en: {
    title: "AGY Bridge Balance",
    subtitle: "Reads the remaining Antigravity quota of your local agy CLI accounts. It only runs when you click the button — Magpie never refreshes it in the background.",
    refresh: "Refresh balance",
    refreshing: "Refreshing balance…",
    submitting: "Refresh requested; waiting for agy usage…",
    idle: "Nothing read yet. Click “Refresh balance” to check your current quota.",
    lastRefresh: "Last refreshed",
    took: "took",
    reset: "Resets",
    noReset: "No reset time",
    resetNow: "Reset time passed",
    noResetTitle: "At 100% agy usually shows 1970 or no reset time",
    fiveHour: "5-hour window",
    weekly: "Weekly window",
    remaining: "left",
    used: "used",
    failed: "Read failed",
    source: "Source: local agy usage (manual refresh)",
    noAccounts: "No balance data yet. Click “Refresh balance” at the top right to start.",
    accountTime: "took {s}s",
    emptyPools: "agy usage returned no quota windows",
    expired: "The refresh request expired. Click “Refresh balance” again.",
    timeout: "Waiting for the refresh timed out. Click “Refresh balance” again; if it keeps failing, check Magpie's logs.",
    clickToRetry: "Click “Refresh balance” again.",
    left: "in",
    day: "d",
    hour: "h",
    minute: "m",
    second: "s",
    noAgy: "agy CLI not found",
  },
};

const $ = (id) => document.getElementById(id);
let lang = "zh";
let busy = false;
let pollTimer = null;

function pickLang(raw) {
  const value = String(raw || "").toLowerCase();
  if (value === "zh-tw" || value === "zh-hk" || value === "zh-hant") return "zh-TW";
  if (value.startsWith("zh")) return "zh";
  return "en";
}

function localeOf(code) {
  if (code === "zh-TW") return "zh-TW";
  if (code === "zh") return "zh-CN";
  return "en-US";
}

function t(key) {
  return (STRINGS[lang] && STRINGS[lang][key]) || STRINGS.en[key] || key;
}

function applyTexts() {
  document.documentElement.lang = lang === "zh-TW" ? "zh-TW" : lang === "zh" ? "zh-CN" : "en";
  document.querySelectorAll("[data-t]").forEach((el) => {
    const key = el.dataset.t;
    if (key === "refresh") return; // label changes with busy state
    el.textContent = t(key);
  });
  paintRefreshButton();
}

function paintRefreshButton() {
  const button = $("refresh");
  if (!button) return;
  const label = button.querySelector("[data-t='refresh']");
  const pending = button.dataset.pending === "1";
  const loading = busy || pending;
  button.classList.toggle("loading", loading);
  button.disabled = loading;
  if (label) label.textContent = loading ? t("refreshing") : t("refresh");
}

function formatClock(iso) {
  const date = iso ? new Date(iso) : null;
  if (!date || !Number.isFinite(date.getTime())) return "";
  try {
    return new Intl.DateTimeFormat(localeOf(lang), {
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
    }).format(date);
  } catch {
    return date.toLocaleString();
  }
}

function formatReset(iso) {
  if (!iso) return { text: t("noReset"), title: t("noResetTitle") };
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return { text: t("noReset"), title: "" };
  const diff = date.getTime() - Date.now();
  let absolute = "";
  try {
    absolute = new Intl.DateTimeFormat(localeOf(lang), {
      month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false,
    }).format(date);
  } catch {
    absolute = date.toLocaleString();
  }
  if (diff <= 0) return { text: `${absolute} · ${t("resetNow")}`, title: date.toISOString() };
  return { text: absolute, title: `${t("reset")} ${date.toISOString()} · ${t("left")} ${formatLeft(diff)}` };
}

function formatLeft(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  if (days > 0) return `${days}${t("day")} ${hours}${t("hour")}`;
  if (hours > 0) return `${hours}${t("hour")} ${minutes}${t("minute")}`;
  if (minutes > 0) return `${minutes}${t("minute")}`;
  return `${total % 60}${t("second")}`;
}

function windowLabel(win) {
  if (win.kind === "five_hour") return t("fiveHour");
  if (win.kind === "weekly") return t("weekly");
  return win.label || win.kind || "";
}

function windowOrder(win) {
  if (win.kind === "five_hour") return 0;
  if (win.kind === "weekly") return 1;
  return 2;
}

function meterTone(remaining) {
  if (!Number.isFinite(remaining)) return "";
  if (remaining <= 20) return "red";
  if (remaining <= 50) return "amber";
  return "";
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function renderWindow(win) {
  const remaining = Number(win.remaining);
  const safe = Number.isFinite(remaining) ? Math.max(0, Math.min(100, remaining)) : 0;
  const box = el("div", "window");
  const top = el("div", "window-top");
  top.append(el("span", "window-name", windowLabel(win)));
  const left = el("span", "window-left", Number.isFinite(remaining) ? String(Math.round(remaining * 10) / 10) : "—");
  if (Number.isFinite(remaining)) left.append(el("small", "", "%"));
  top.append(left);
  const meter = el("div", `meter ${meterTone(remaining)}`.trim());
  const fill = document.createElement("i");
  fill.style.width = `${safe}%`;
  meter.append(fill);
  const bottom = el("div", "window-bottom");
  bottom.append(el("span", "", Number.isFinite(remaining) ? `${t("used")} ${Math.round((100 - remaining) * 10) / 10}%` : ""));
  const reset = formatReset(win.resetsAt);
  const resetNode = el("span", "window-reset", `${t("reset")}：${reset.text}`);
  if (reset.title) resetNode.title = reset.title;
  bottom.append(resetNode);
  box.append(top, meter, bottom);
  return box;
}

function renderAccount(account, stale) {
  const card = el("article", `account${stale ? " stale" : ""}`);
  const head = el("div", "account-head");
  head.append(el("div", "account-name", account.label || account.id || "agy"));
  const metaBits = [];
  if (account.ok && Number.isFinite(account.durationMs)) {
    metaBits.push(t("accountTime").replace("{s}", (account.durationMs / 1000).toFixed(1)));
  }
  head.append(el("div", "account-meta", metaBits.join(" · ")));
  card.append(head);

  if (!account.ok) {
    card.append(el("p", "account-error", `${t("failed")}：${account.error || "unknown error"}`));
    return card;
  }

  const pools = Array.isArray(account.pools) ? account.pools : [];
  if (!pools.length) {
    card.append(el("p", "account-error", t("emptyPools")));
    return card;
  }

  const poolsBox = el("div", "pools");
  for (const pool of pools) {
    const section = el("section", "pool");
    section.append(el("h2", "pool-name", pool.name || pool.id || "Quota"));
    const windows = el("div", "windows");
    const list = Array.isArray(pool.windows) ? [...pool.windows].sort((a, b) => windowOrder(a) - windowOrder(b)) : [];
    for (const win of list) windows.append(renderWindow(win));
    section.append(windows);
    poolsBox.append(section);
  }
  card.append(poolsBox);
  return card;
}

function setStatus(text, tone = "") {
  const node = $("status");
  node.textContent = text;
  node.className = `status${tone ? ` ${tone}` : ""}`;
}

function setError(text) {
  const node = $("error");
  if (!text) {
    node.hidden = true;
    node.textContent = "";
    return;
  }
  node.hidden = false;
  node.textContent = text;
}

async function currentRequest() {
  try {
    const opts = (await magpie.options.get()) || {};
    const req = opts.request;
    if (req && typeof req === "object" && req.action === "refresh" && typeof req.id === "string" && req.id && Number.isFinite(Number(req.at))) {
      return { id: req.id, at: Number(req.at) };
    }
  } catch {}
  return null;
}

function newId() {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === "function") return globalThis.crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

function schedulePoll() {
  clearTimeout(pollTimer);
  pollTimer = setTimeout(() => {
    try { location.reload(); } catch {}
  }, 1800);
}

function render(snapshot, request) {
  const accountsNode = $("accounts");
  const metaNode = $("meta");
  const button = $("refresh");
  accountsNode.replaceChildren();
  metaNode.textContent = "";
  setError("");

  const snap = snapshot && typeof snapshot === "object" ? snapshot : { state: "idle", requestId: "", accounts: [] };
  const accounts = Array.isArray(snap.accounts) ? snap.accounts : [];
  const requestPending = Boolean(request && (snap.requestId !== request.id || snap.state === "refreshing"));

  if (requestPending) {
    const age = request ? Date.now() - request.at : 0;
    if (request && age > 120_000) {
      button.dataset.pending = "0";
      paintRefreshButton();
      setStatus(t("timeout"), "bad");
      return;
    }
    button.dataset.pending = "1";
    paintRefreshButton();
    setStatus(t("refreshing"));
    for (const account of accounts) accountsNode.append(renderAccount(account, true));
    schedulePoll();
    return;
  }

  button.dataset.pending = "0";
  paintRefreshButton();

  if (snap.state === "expired") {
    setStatus(snap.error || t("expired"), "bad");
  } else if (snap.state === "error" && snap.error) {
    setStatus(t("clickToRetry"), "bad");
    setError(snap.error);
  } else if (!accounts.length) {
    setStatus(t("idle"));
  } else {
    const last = snap.at ? `${t("lastRefresh")} ${formatClock(snap.at)}` : "";
    const took = Number.isFinite(snap.durationMs) ? ` · ${t("took")} ${(snap.durationMs / 1000).toFixed(1)}s` : "";
    setStatus(`${last}${took}`, "ok");
  }

  if (accounts.length) {
    for (const account of accounts) accountsNode.append(renderAccount(account, false));
  } else if (snap.state !== "error") {
    accountsNode.append(el("div", "empty", t("noAccounts")));
  }

  const bits = [];
  if (snap.at) bits.push(`${t("lastRefresh")}：${formatClock(snap.at)}`);
  if (Number.isFinite(snap.durationMs)) bits.push(`${t("took")} ${(snap.durationMs / 1000).toFixed(1)}s`);
  bits.push(t("source"));
  metaNode.textContent = bits.join(" · ");
}

async function requestRefresh() {
  if (busy) return;
  busy = true;
  paintRefreshButton();
  setError("");
  setStatus(t("submitting"));
  try {
    const current = (await magpie.options.get()) || {};
    const request = { id: newId(), action: "refresh", at: Date.now() };
    await magpie.options.set({ ...current, request });
    schedulePoll();
  } catch (error) {
    busy = false;
    paintRefreshButton();
    setStatus(`${t("failed")}：${error?.message || error}`, "bad");
  }
}

(async () => {
  let theme = {};
  try { theme = (await magpie.ready) || {}; } catch {}
  lang = pickLang(theme.lang || document.documentElement.lang);
  applyTexts();
  if (typeof magpie.onTheme === "function") {
    magpie.onTheme((next) => {
      const picked = pickLang(next?.lang || "");
      if (picked !== lang) {
        lang = picked;
        applyTexts();
        render(globalThis.AGY_BALANCE, lastRequest);
      }
    });
  }

  let lastRequest = await currentRequest();
  render(globalThis.AGY_BALANCE, lastRequest);

  $("refresh").addEventListener("click", () => { void requestRefresh(); });
})();
