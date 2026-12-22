// AGY Bridge 余额 page.
//
// Magpie sandboxes plugin pages with connect-src 'none', so the page reads the
// snapshot written by the plugin worker to data.js and triggers a manual read
// by saving a request into this plugin's options via magpie.options.set().
//
// Instead of calling location.reload() (which flashes the whole iframe and can
// loop behind cookie proxies or inlined documents), we dynamically append a
// cache-busted <script src="data.js?t=..."> via document.head.appendChild().
// Magpie's bridge.js intercepts appendChild when inlined and fetches data.js
// through the parent window with cookies, updating globalThis.AGY_BALANCE in
// place with zero flicker. Polling only runs while a manual click is active.

const POLL_INTERVAL_MS = 1400;
const INITIAL_POLL_DELAY_MS = 900;
const SCRIPT_TIMEOUT_MS = 6000;
const REQUEST_TIMEOUT_MS = 120_000;
const FUTURE_SKEW_MS = 60_000;

const STRINGS = {
  zh: {
    title: "AGY Bridge 余额",
    manualBadge: "手动刷新",
    refresh: "刷新余额",
    refreshing: "刷新中…",
    submitting: "正在提交刷新请求…",
    readingProgress: "正在读取第 {n} / {total} 个账号…",
    readingGeneric: "正在调用本机 agy usage…",
    idleStatus: "尚未读取 · 仅在点击按钮时调用 agy usage",
    updatedJustNow: "刚刚更新",
    updatedAgo: "{ago}前更新",
    updatedAt: "更新于 {time}",
    took: "耗时 {s}s",
    accountCount: "{n} 个账号",
    primaryTag: "主账号",
    statusOk: "正常",
    statusReading: "读取中…",
    statusQueued: "等待中",
    statusUpdated: "已更新",
    statusFailed: "失败",
    fiveHour: "5 小时窗口",
    weekly: "每周窗口",
    fullQuota: "满额",
    fullWindowNote: "满额 · 未触发计窗",
    noReset: "无重置时间",
    resetNow: "已到重置时间",
    resetsIn: "{left}后重置",
    usedPct: "已用 {n}%",
    minFiveHour: "5h 最低 {n}%",
    minWeekly: "周最低 {n}%",
    summaryGemini: "Gemini 平均剩余",
    summaryClaude: "Claude & GPT 平均剩余",
    summaryAccounts: "账户状态",
    summaryAllOk: "全部读取正常",
    summaryPartialFail: "{bad} 个账号读取失败",
    summaryReading: "正在刷新额度…",
    failedPrefix: "读取失败",
    emptyPools: "agy usage 未返回额度窗口",
    waitingAccount: "等待本机 agy usage 返回该账号额度…",
    emptyTitle: "尚未读取 Antigravity 额度",
    emptyBody: "点击「刷新余额」执行一次本机 agy usage 读取。插件不会在后台自动轮询，也不会修改你的路由或凭据。",
    expired: "上次刷新请求已过期，请重新点击「刷新余额」。",
    timeout: "等待刷新超时（超过 2 分钟）。请重新点击「刷新余额」，如持续失败请检查 Magpie 日志。",
    submitFailed: "提交失败",
    footnote: "仅在手动点击时调用本机 agy usage · 不在后台轮询 · 不修改路由或凭据",
    day: "天",
    hour: "小时",
    minute: "分",
    second: "秒",
  },
  "zh-TW": {
    title: "AGY Bridge 餘額",
    manualBadge: "手動重新整理",
    refresh: "重新整理餘額",
    refreshing: "重新整理中…",
    submitting: "正在送出重新整理請求…",
    readingProgress: "正在讀取第 {n} / {total} 個帳號…",
    readingGeneric: "正在呼叫本機 agy usage…",
    idleStatus: "尚未讀取 · 僅在點擊按鈕時呼叫 agy usage",
    updatedJustNow: "剛剛更新",
    updatedAgo: "{ago}前更新",
    updatedAt: "更新於 {time}",
    took: "耗時 {s}s",
    accountCount: "{n} 個帳號",
    primaryTag: "主帳號",
    statusOk: "正常",
    statusReading: "讀取中…",
    statusQueued: "等待中",
    statusUpdated: "已更新",
    statusFailed: "失敗",
    fiveHour: "5 小時視窗",
    weekly: "每週視窗",
    fullQuota: "滿額",
    fullWindowNote: "滿額 · 未觸發計窗",
    noReset: "無重置時間",
    resetNow: "已到重置時間",
    resetsIn: "{left}後重置",
    usedPct: "已用 {n}%",
    minFiveHour: "5h 最低 {n}%",
    minWeekly: "週最低 {n}%",
    summaryGemini: "Gemini 平均剩餘",
    summaryClaude: "Claude & GPT 平均剩餘",
    summaryAccounts: "帳號狀態",
    summaryAllOk: "全部讀取正常",
    summaryPartialFail: "{bad} 個帳號讀取失敗",
    summaryReading: "正在重新整理額度…",
    failedPrefix: "讀取失敗",
    emptyPools: "agy usage 未回傳額度視窗",
    waitingAccount: "等待本機 agy usage 回傳該帳號額度…",
    emptyTitle: "尚未讀取 Antigravity 額度",
    emptyBody: "點擊「重新整理餘額」執行一次本機 agy usage 讀取。外掛不會在背景自動輪詢，也不會修改路由或憑證。",
    expired: "上次重新整理請求已過期，請重新點擊「重新整理餘額」。",
    timeout: "等待重新整理逾時（超過 2 分鐘）。請重新點擊「重新整理餘額」，如持續失敗請檢查 Magpie 記錄。",
    submitFailed: "送出失敗",
    footnote: "僅在手動點擊時呼叫本機 agy usage · 不在背景輪詢 · 不修改路由或憑證",
    day: "天",
    hour: "小時",
    minute: "分",
    second: "秒",
  },
  en: {
    title: "AGY Bridge Balance",
    manualBadge: "Manual",
    refresh: "Refresh balance",
    refreshing: "Refreshing…",
    submitting: "Sending refresh request…",
    readingProgress: "Reading account {n} of {total}…",
    readingGeneric: "Running local agy usage…",
    idleStatus: "Not read yet · runs agy usage only when you click",
    updatedJustNow: "Updated just now",
    updatedAgo: "Updated {ago} ago",
    updatedAt: "Updated {time}",
    took: "{s}s",
    accountCount: "{n} accounts",
    primaryTag: "Primary",
    statusOk: "Ready",
    statusReading: "Reading…",
    statusQueued: "Queued",
    statusUpdated: "Updated",
    statusFailed: "Failed",
    fiveHour: "5-hour window",
    weekly: "Weekly window",
    fullQuota: "Full",
    fullWindowNote: "Full · no active window",
    noReset: "No reset time",
    resetNow: "Reset reached",
    resetsIn: "Resets in {left}",
    usedPct: "{n}% used",
    minFiveHour: "5h min {n}%",
    minWeekly: "wk min {n}%",
    summaryGemini: "Gemini average left",
    summaryClaude: "Claude & GPT average left",
    summaryAccounts: "Accounts",
    summaryAllOk: "All accounts healthy",
    summaryPartialFail: "{bad} account(s) failed",
    summaryReading: "Refreshing quota…",
    failedPrefix: "Read failed",
    emptyPools: "agy usage returned no quota windows",
    waitingAccount: "Waiting for local agy usage…",
    emptyTitle: "No Antigravity quota loaded yet",
    emptyBody: "Click “Refresh balance” to run local agy usage once. Nothing polls in the background and no routing or credentials are changed.",
    expired: "The previous refresh request expired. Click “Refresh balance” again.",
    timeout: "Refresh timed out after 2 minutes. Click “Refresh balance” again or check Magpie's logs.",
    submitFailed: "Request failed",
    footnote: "Runs local agy usage only on manual click · no background polling · read-only",
    day: "d",
    hour: "h",
    minute: "m",
    second: "s",
  },
};

const SVG_NS = "http://www.w3.org/2000/svg";
const $ = (id) => document.getElementById(id);

let lang = "zh";
let snapshot = normalizeSnapshot(globalThis.AGY_BALANCE);
let activeRequest = null; // { id, at, startedLocalAt } while a refresh is in-flight
let submitting = false;
let timedOut = false;
let bannerError = "";
let pageVisible = true;
let pollTimer = null;
let elapsedTimer = null;
let clockTimer = null;
let loadInFlight = false;

function normalizeSnapshot(raw) {
  if (raw && typeof raw === "object" && Array.isArray(raw.accounts)) return raw;
  return { state: "idle", requestId: "", at: null, accounts: [] };
}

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

function t(key, vars) {
  let text = (STRINGS[lang] && STRINGS[lang][key]) || STRINGS.en[key] || key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      text = text.replaceAll(`{${k}}`, String(v));
    }
  }
  return text;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function svgEl(tag, attrs, children = []) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs || {})) node.setAttribute(k, String(v));
  for (const child of children) node.appendChild(child);
  return node;
}

function makePoolIcon(poolId) {
  if (poolId === "gemini") {
    return svgEl("svg", { viewBox: "0 0 16 16", width: 13, height: 13, fill: "none", "aria-hidden": "true" }, [
      svgEl("path", {
        d: "M8 1.5C8.5 5.1 10.9 7.5 14.5 8C10.9 8.5 8.5 10.9 8 14.5C7.5 10.9 5.1 8.5 1.5 8C5.1 7.5 7.5 5.1 8 1.5Z",
        fill: "currentColor",
      }),
    ]);
  }
  if (poolId === "claude-gpt") {
    return svgEl("svg", { viewBox: "0 0 16 16", width: 13, height: 13, fill: "none", "aria-hidden": "true" }, [
      svgEl("path", {
        d: "M8 2v12M2 8h12M3.76 3.76l8.48 8.48M12.24 3.76l-8.48 8.48",
        stroke: "currentColor",
        "stroke-width": 1.6,
        "stroke-linecap": "round",
      }),
    ]);
  }
  return svgEl("svg", { viewBox: "0 0 16 16", width: 13, height: 13, fill: "none", "aria-hidden": "true" }, [
    svgEl("circle", { cx: 8, cy: 8, r: 5, stroke: "currentColor", "stroke-width": 1.6 }),
  ]);
}

function makeClockIcon() {
  return svgEl("svg", { viewBox: "0 0 14 14", width: 11, height: 11, fill: "none", "aria-hidden": "true" }, [
    svgEl("circle", { cx: 7, cy: 7, r: 5.5, stroke: "currentColor", "stroke-width": 1.25 }),
    svgEl("path", { d: "M7 4v3.2l2.1 1.2", stroke: "currentColor", "stroke-width": 1.25, "stroke-linecap": "round", "stroke-linejoin": "round" }),
  ]);
}

function makeCheckIcon() {
  return svgEl("svg", { viewBox: "0 0 14 14", width: 11, height: 11, fill: "none", "aria-hidden": "true" }, [
    svgEl("path", { d: "M2.8 7.3l2.7 2.7 5.7-5.8", stroke: "currentColor", "stroke-width": 1.5, "stroke-linecap": "round", "stroke-linejoin": "round" }),
  ]);
}

function formatDurationShort(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  if (days > 0) return hours > 0 ? `${days}${t("day")} ${hours}${t("hour")}` : `${days}${t("day")}`;
  if (hours > 0) return minutes > 0 ? `${hours}${t("hour")} ${minutes}${t("minute")}` : `${hours}${t("hour")}`;
  if (minutes > 0) return `${minutes}${t("minute")}`;
  return `${Math.max(1, total % 60)}${t("second")}`;
}

function formatRelativeUpdated(iso) {
  const date = iso ? new Date(iso) : null;
  if (!date || !Number.isFinite(date.getTime())) return "";
  const ageMs = Date.now() - date.getTime();
  if (ageMs < 45_000) return t("updatedJustNow");
  if (ageMs < 24 * 3600_000) return t("updatedAgo", { ago: formatDurationShort(ageMs) });
  try {
    const formatted = new Intl.DateTimeFormat(localeOf(lang), {
      month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false,
    }).format(date);
    return t("updatedAt", { time: formatted });
  } catch {
    return t("updatedAt", { time: date.toLocaleString() });
  }
}

function formatClockFull(iso) {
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

function formatResetShort(iso) {
  if (!iso) return null;
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return null;
  const diff = date.getTime() - Date.now();
  const sameDay = new Date().toDateString() === date.toDateString();
  let clock = "";
  try {
    clock = new Intl.DateTimeFormat(localeOf(lang), sameDay
      ? { hour: "2-digit", minute: "2-digit", hour12: false }
      : { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).format(date);
  } catch {
    clock = date.toLocaleString();
  }
  return {
    passed: diff <= 0,
    countdown: diff <= 0 ? t("resetNow") : t("resetsIn", { left: formatDurationShort(diff) }),
    clock,
    iso: date.toISOString(),
  };
}

function formatPct(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return "—";
  const rounded = Math.round(num * 10) / 10;
  return String(rounded);
}

function toneOf(remaining) {
  const num = Number(remaining);
  if (!Number.isFinite(num)) return "";
  if (num <= 20) return "red";
  if (num <= 50) return "amber";
  return "";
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

function isFinalForRequest(snap, req) {
  return Boolean(
    snap && req && snap.requestId === req.id &&
    (snap.state === "done" || snap.state === "error" || snap.state === "expired")
  );
}

function isFreshRequest(req) {
  if (!req) return false;
  const age = Date.now() - req.at;
  return age <= REQUEST_TIMEOUT_MS && age >= -FUTURE_SKEW_MS;
}

function applyStaticTexts() {
  document.documentElement.lang = lang === "zh-TW" ? "zh-TW" : lang === "zh" ? "zh-CN" : "en";
  document.querySelectorAll("[data-t]").forEach((node) => {
    const key = node.dataset.t;
    if (key === "refresh") return;
    node.textContent = t(key);
  });
  const foot = $("meta");
  if (foot) foot.textContent = t("footnote");
  paintRefreshButton();
}

function paintRefreshButton() {
  const btn = $("refresh");
  if (!btn) return;
  const loading = Boolean(submitting || activeRequest);
  btn.classList.toggle("loading", loading);
  btn.disabled = loading;
  const label = btn.querySelector("[data-t='refresh']");
  if (label) label.textContent = loading ? t("refreshing") : t("refresh");
}

function paintStatusLine() {
  const line = $("status");
  const textNode = $("status-text");
  if (!line || !textNode) return;

  if (submitting) {
    line.className = "status-line loading";
    line.title = "";
    textNode.textContent = t("submitting");
    return;
  }

  if (activeRequest) {
    const elapsedSec = Math.max(0, (Date.now() - activeRequest.startedLocalAt) / 1000).toFixed(1);
    const prog = snapshot.requestId === activeRequest.id && snapshot.progress ? snapshot.progress : null;
    let msg = t("readingGeneric");
    if (prog && Number(prog.total) > 0) {
      const current = Math.min(Number(prog.total), Number(prog.completed || 0) + 1);
      msg = t("readingProgress", { n: current, total: prog.total });
    }
    line.className = "status-line loading";
    line.title = "";
    textNode.textContent = `${msg} · ${elapsedSec}s`;
    return;
  }

  if (timedOut) {
    line.className = "status-line bad";
    line.title = "";
    textNode.textContent = t("timeout");
    return;
  }

  if (snapshot.state === "expired") {
    line.className = "status-line warn";
    line.title = "";
    textNode.textContent = snapshot.error || t("expired");
    return;
  }

  if (snapshot.state === "error" && snapshot.error) {
    line.className = "status-line bad";
    line.title = "";
    textNode.textContent = snapshot.error;
    return;
  }

  const accounts = Array.isArray(snapshot.accounts) ? snapshot.accounts : [];
  if (!accounts.length) {
    line.className = "status-line";
    line.title = "";
    textNode.textContent = t("idleStatus");
    return;
  }

  const failed = accounts.filter((a) => a.ok === false).length;
  const parts = [];
  if (snapshot.at) parts.push(formatRelativeUpdated(snapshot.at));
  if (Number.isFinite(snapshot.durationMs)) parts.push(t("took", { s: (snapshot.durationMs / 1000).toFixed(1) }));
  parts.push(t("accountCount", { n: accounts.length }));
  line.className = `status-line ${failed > 0 ? "warn" : "ok"}`;
  line.title = snapshot.at ? formatClockFull(snapshot.at) : "";
  textNode.textContent = parts.join(" · ");
}

function paintBanner() {
  const box = $("error");
  const textNode = $("error-text");
  const msg = bannerError || (snapshot.state === "error" && !activeRequest ? snapshot.error : "");
  if (!msg) {
    box.hidden = true;
    textNode.textContent = "";
    return;
  }
  box.hidden = false;
  textNode.textContent = msg;
}

function summarizePool(accounts, poolId) {
  const fiveHours = [];
  const weeklies = [];
  const all = [];
  for (const account of accounts) {
    if (!account.ok || !Array.isArray(account.pools)) continue;
    const pool = account.pools.find((p) => p.id === poolId);
    if (!pool || !Array.isArray(pool.windows)) continue;
    for (const win of pool.windows) {
      const val = Number(win.remaining);
      if (!Number.isFinite(val)) continue;
      all.push(val);
      if (win.kind === "five_hour") fiveHours.push(val);
      else if (win.kind === "weekly") weeklies.push(val);
    }
  }
  if (!all.length) return null;
  const primaryList = weeklies.length ? weeklies : all;
  const avg = Math.round(primaryList.reduce((sum, n) => sum + n, 0) / primaryList.length);
  return {
    avg,
    min5h: fiveHours.length ? Math.round(Math.min(...fiveHours)) : null,
    minWk: weeklies.length ? Math.round(Math.min(...weeklies)) : null,
  };
}

function renderSummary(accounts) {
  const host = $("summary");
  host.replaceChildren();
  const readyAccounts = accounts.filter((a) => !a.pending && typeof a.ok === "boolean");
  if (!accounts.length) {
    host.hidden = true;
    return;
  }

  const gemini = summarizePool(accounts, "gemini");
  const claude = summarizePool(accounts, "claude-gpt");
  if (!gemini && !claude && !readyAccounts.length) {
    host.hidden = true;
    return;
  }
  host.hidden = false;

  const makePoolTile = (label, poolId, stats) => {
    const tile = el("div", "tile");
    const head = el("div", "tile-head");
    const lbl = el("span", "tile-label");
    lbl.append(makePoolIcon(poolId), document.createTextNode(label));
    head.append(lbl);
    tile.append(head);

    const valRow = el("div", "tile-value-row");
    const val = el("div", "tile-value", stats ? String(stats.avg) : "—");
    if (stats) val.append(el("small", "", "%"));
    valRow.append(val);
    tile.append(valRow);

    const subBits = [];
    if (stats && stats.min5h !== null) subBits.push(t("minFiveHour", { n: stats.min5h }));
    if (stats && stats.minWk !== null) subBits.push(t("minWeekly", { n: stats.minWk }));
    tile.append(el("div", "tile-sub", subBits.join(" · ") || "—"));

    const bar = el("div", `tile-bar ${stats ? toneOf(stats.avg) : ""}`.trim());
    const fill = document.createElement("i");
    fill.style.width = `${stats ? Math.max(0, Math.min(100, stats.avg)) : 0}%`;
    bar.append(fill);
    tile.append(bar);
    return tile;
  };

  host.append(
    makePoolTile(t("summaryGemini"), "gemini", gemini),
    makePoolTile(t("summaryClaude"), "claude-gpt", claude),
  );

  // Accounts health tile
  const okCount = accounts.filter((a) => a.ok === true).length;
  const badCount = accounts.filter((a) => a.ok === false).length;
  const total = accounts.length;
  const acctTile = el("div", "tile");
  const acctHead = el("div", "tile-head");
  acctHead.append(el("span", "tile-label", t("summaryAccounts")));
  acctTile.append(acctHead);

  const val = el("div", "tile-value", `${okCount}`);
  val.append(el("small", "", ` / ${total}`));
  acctTile.append(val);

  const subText = activeRequest
    ? t("summaryReading")
    : badCount > 0
      ? t("summaryPartialFail", { bad: badCount })
      : t("summaryAllOk");
  acctTile.append(el("div", "tile-sub", subText));

  const ratio = total > 0 ? Math.round((okCount / total) * 100) : 0;
  const barTone = activeRequest ? "accent" : badCount > 0 ? (okCount === 0 ? "red" : "amber") : "";
  const acctBar = el("div", `tile-bar ${barTone}`.trim());
  const acctFill = document.createElement("i");
  acctFill.style.width = `${ratio}%`;
  acctBar.append(acctFill);
  acctTile.append(acctBar);
  host.append(acctTile);
}

function renderWindow(win) {
  const remaining = Number(win.remaining);
  const hasVal = Number.isFinite(remaining);
  const clamped = hasVal ? Math.max(0, Math.min(100, remaining)) : 0;
  const tone = toneOf(remaining);

  const row = el("div", "window");

  const top = el("div", "window-top");
  top.append(el("span", "window-name", windowLabel(win)));
  const pct = el("span", `window-pct ${tone}`.trim(), formatPct(remaining));
  if (hasVal) pct.append(el("small", "", "%"));
  top.append(pct);

  const meter = el("div", `meter ${tone}`.trim());
  const fill = document.createElement("i");
  fill.style.width = `${clamped}%`;
  meter.append(fill);

  const foot = el("div", "window-foot");
  const reset = formatResetShort(win.resetsAt);
  const left = el("span", "window-reset-left");
  const right = el("span", "window-reset-right");

  if (reset) {
    left.append(makeClockIcon(), document.createTextNode(reset.countdown));
    left.title = reset.iso;
    right.textContent = reset.clock;
    right.title = reset.iso;
  } else if (hasVal && remaining >= 100) {
    left.append(makeCheckIcon(), document.createTextNode(t("fullWindowNote")));
  } else {
    left.textContent = t("noReset");
    if (hasVal) right.textContent = t("usedPct", { n: Math.round((100 - remaining) * 10) / 10 });
  }

  foot.append(left, right);
  row.append(top, meter, foot);
  return row;
}

function poolSummaryBadge(pool) {
  const list = Array.isArray(pool.windows) ? pool.windows : [];
  const nums = list.map((w) => Number(w.remaining)).filter(Number.isFinite);
  if (!nums.length) return null;
  const lowest = Math.min(...nums);
  if (lowest >= 100) return { text: t("fullQuota"), tone: "full" };
  if (lowest <= 20) return { text: `${Math.round(lowest)}%`, tone: "low" };
  if (lowest <= 50) return { text: `${Math.round(lowest)}%`, tone: "warn" };
  return null;
}

function accountTagOf(account) {
  const id = String(account.id || "");
  if (id === "agy-cli") return { text: t("primaryTag"), primary: true };
  if (id.startsWith("agy-cli#")) return { text: `#${id.slice("agy-cli#".length)}`, primary: false };
  return null;
}

function avatarLetter(label) {
  const clean = String(label || "A").trim();
  const match = /[a-zA-Z0-9\u4e00-\u9fff]/.exec(clean);
  return match ? match[0].toUpperCase() : "A";
}

function renderAccount(account, index) {
  const prog = activeRequest && snapshot.requestId === activeRequest.id ? snapshot.progress : null;
  const isCurrentlyReading = Boolean(
    activeRequest && (
      (prog && prog.currentId && prog.currentId === account.id) ||
      (!prog && account.pending !== false)
    )
  );
  const isQueued = Boolean(activeRequest && account.pending && !isCurrentlyReading);
  const isFresh = Boolean(activeRequest && account.fresh);

  const card = el("article", `account${isCurrentlyReading ? " is-loading" : ""}`);

  // Header
  const head = el("div", "account-head");
  const identity = el("div", "account-identity");
  const avatarTone = account.ok === false ? "err" : index % 2 === 1 ? "alt" : "";
  identity.append(el("span", `avatar ${avatarTone}`.trim(), avatarLetter(account.label || account.id)));

  const titles = el("div", "account-titles");
  titles.append(el("span", "account-name", account.label || account.id || "agy"));
  const tag = accountTagOf(account);
  if (tag) titles.append(el("span", `account-tag${tag.primary ? " primary" : ""}`, tag.text));
  identity.append(titles);

  let pillClass = "account-pill";
  let pillText = "";
  if (isCurrentlyReading) {
    pillClass += " loading";
    pillText = t("statusReading");
  } else if (isQueued) {
    pillText = t("statusQueued");
  } else if (account.ok === false) {
    pillClass += " bad";
    pillText = t("statusFailed");
  } else if (account.ok === true) {
    pillClass += " ok";
    const sec = Number.isFinite(account.durationMs) ? ` · ${(account.durationMs / 1000).toFixed(1)}s` : "";
    pillText = `${isFresh ? t("statusUpdated") : t("statusOk")}${sec}`;
  }

  const pill = el("span", pillClass);
  if (pillText) {
    pill.append(el("span", "pill-dot"), document.createTextNode(pillText));
  }
  head.append(identity, pill);
  card.append(head);

  // Body
  if (account.ok === false) {
    const note = el("div", "account-body-note error", `${t("failedPrefix")}：${account.error || "unknown error"}`);
    card.append(note);
    return card;
  }

  const pools = Array.isArray(account.pools) ? account.pools : [];
  if (!pools.length) {
    const cls = account.pending ? "pending" : "error";
    const msg = account.pending ? t("waitingAccount") : t("emptyPools");
    card.append(el("div", `account-body-note ${cls}`, msg));
    return card;
  }

  const poolsGrid = el("div", `pools${pools.length === 1 ? " single" : ""}`);
  for (const pool of pools) {
    const sec = el("section", "pool");
    const pHead = el("div", "pool-head");
    const pTitle = el("div", "pool-title");
    const iconTone = pool.id === "claude-gpt" ? "claude" : pool.id === "gemini" ? "" : "other";
    const iconWrap = el("span", `pool-icon ${iconTone}`.trim());
    iconWrap.append(makePoolIcon(pool.id));
    pTitle.append(iconWrap, el("h2", "pool-name", pool.name || pool.id || "Quota"));
    pHead.append(pTitle);

    const badge = poolSummaryBadge(pool);
    if (badge) pHead.append(el("span", `pool-badge ${badge.tone}`, badge.text));
    sec.append(pHead);

    const winBox = el("div", "windows");
    const windows = Array.isArray(pool.windows)
      ? [...pool.windows].sort((a, b) => windowOrder(a) - windowOrder(b))
      : [];
    for (const win of windows) winBox.append(renderWindow(win));
    sec.append(winBox);
    poolsGrid.append(sec);
  }
  card.append(poolsGrid);
  return card;
}

function renderEmptyState() {
  const box = el("div", "empty-card");
  const icon = el("div", "empty-icon");
  icon.append(svgEl("svg", { viewBox: "0 0 24 24", width: 22, height: 22, fill: "none", "aria-hidden": "true" }, [
    svgEl("path", { d: "M6.2 16.4A7.5 7.5 0 1 1 17.8 16.4", stroke: "currentColor", "stroke-opacity": 0.32, "stroke-width": 2, "stroke-linecap": "round" }),
    svgEl("path", { d: "M6.2 16.4A7.5 7.5 0 0 1 17.2 7.2", stroke: "currentColor", "stroke-width": 2, "stroke-linecap": "round" }),
    svgEl("path", { d: "M12 8.2L13 11.2L16 12.2L13 13.2L12 16.2L11 13.2L8 12.2L11 11.2Z", fill: "currentColor" }),
  ]));
  box.append(icon, el("h2", "", t("emptyTitle")), el("p", "", t("emptyBody")));
  const cta = el("button", "refresh-btn", t("refresh"));
  cta.type = "button";
  cta.disabled = Boolean(submitting || activeRequest);
  cta.addEventListener("click", () => { void requestRefresh(); });
  box.append(cta);
  return box;
}

function renderAll() {
  paintRefreshButton();
  paintStatusLine();
  paintBanner();

  const accounts = Array.isArray(snapshot.accounts) ? snapshot.accounts : [];
  renderSummary(accounts);

  const accountsNode = $("accounts");
  accountsNode.replaceChildren();
  if (accounts.length) {
    accounts.forEach((account, index) => {
      accountsNode.append(renderAccount(account, index));
    });
  } else if (!activeRequest && !submitting) {
    accountsNode.append(renderEmptyState());
  }
}

// Dynamically reload data.js without reloading the iframe.
// Uses document.head.appendChild explicitly so Magpie's bridge.js intercepts
// it in inlined mode and fetches data.js via parent with cookies.
function loadDataScript() {
  if (loadInFlight) return Promise.resolve(false);
  loadInFlight = true;
  const previous = globalThis.AGY_BALANCE;

  return new Promise((resolve) => {
    const script = document.createElement("script");
    script.setAttribute("src", `data.js?t=${Date.now()}`);
    let settled = false;
    let timer = null;

    const done = (updated) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      loadInFlight = false;
      try { script.remove(); } catch {}
      resolve(updated);
    };

    script.onload = () => {
      if (settled) {
        try { script.remove(); } catch {}
        return;
      }
      const next = globalThis.AGY_BALANCE;
      if (next && next !== previous) {
        snapshot = normalizeSnapshot(next);
        done(true);
      } else {
        done(false);
      }
    };
    script.onerror = () => {
      if (settled) {
        try { script.remove(); } catch {}
        return;
      }
      done(false);
    };
    timer = setTimeout(() => done(false), SCRIPT_TIMEOUT_MS);

    document.head.appendChild(script);
  });
}

function stopPolling() {
  clearTimeout(pollTimer);
  pollTimer = null;
  clearInterval(elapsedTimer);
  elapsedTimer = null;
}

function startElapsedTicker() {
  clearInterval(elapsedTimer);
  elapsedTimer = setInterval(() => {
    if (!activeRequest) {
      clearInterval(elapsedTimer);
      elapsedTimer = null;
      return;
    }
    paintStatusLine();
  }, 250);
}

function scheduleNextPoll(delayMs = POLL_INTERVAL_MS) {
  clearTimeout(pollTimer);
  if (!activeRequest || !pageVisible) return;
  pollTimer = setTimeout(() => { void pollOnce(); }, delayMs);
}

async function pollOnce() {
  if (!activeRequest) {
    stopPolling();
    return;
  }

  const elapsed = Date.now() - activeRequest.startedLocalAt;
  if (elapsed > REQUEST_TIMEOUT_MS) {
    activeRequest = null;
    timedOut = true;
    stopPolling();
    renderAll();
    return;
  }

  await loadDataScript();

  if (!activeRequest) {
    stopPolling();
    return;
  }

  if (isFinalForRequest(snapshot, activeRequest)) {
    activeRequest = null;
    timedOut = false;
    stopPolling();
    renderAll();
    return;
  }

  renderAll();
  scheduleNextPoll(POLL_INTERVAL_MS);
}

async function currentRequest() {
  try {
    const opts = (await magpie.options.get()) || {};
    const req = opts.request;
    if (
      req && typeof req === "object" &&
      req.action === "refresh" &&
      typeof req.id === "string" && req.id &&
      Number.isFinite(Number(req.at))
    ) {
      return { id: req.id, at: Number(req.at) };
    }
  } catch {}
  return null;
}

function newId() {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === "function") return globalThis.crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

async function requestRefresh() {
  if (submitting || activeRequest) return;
  submitting = true;
  timedOut = false;
  bannerError = "";
  const request = { id: newId(), action: "refresh", at: Date.now() };
  renderAll();

  try {
    const current = (await magpie.options.get()) || {};
    await magpie.options.set({ ...current, request });
    submitting = false;
    activeRequest = { id: request.id, at: request.at, startedLocalAt: Date.now() };
    startElapsedTicker();
    renderAll();
    scheduleNextPoll(INITIAL_POLL_DELAY_MS);
  } catch (error) {
    submitting = false;
    activeRequest = null;
    stopPolling();
    bannerError = `${t("submitFailed")}：${error?.message || error}`;
    renderAll();
  }
}

function startRelativeClock() {
  clearInterval(clockTimer);
  clockTimer = setInterval(() => {
    if (!pageVisible || activeRequest || submitting) return;
    if (snapshot.accounts && snapshot.accounts.length) {
      renderAll();
    }
  }, 30_000);
}

(async () => {
  let theme = {};
  const host = typeof magpie !== "undefined" ? magpie : null;
  try { theme = (host && (await host.ready)) || {}; } catch {}
  lang = pickLang(theme.lang || document.documentElement.lang);
  pageVisible = host ? host.visible !== false : true;
  applyStaticTexts();

  if (host && typeof host.onTheme === "function") {
    host.onTheme((next) => {
      const picked = pickLang(next?.lang || "");
      if (picked !== lang) {
        lang = picked;
        applyStaticTexts();
        renderAll();
      }
    });
  }

  if (host && typeof host.onVisibility === "function") {
    host.onVisibility((visible) => {
      pageVisible = Boolean(visible);
      if (!pageVisible) {
        clearTimeout(pollTimer);
        pollTimer = null;
        clearInterval(elapsedTimer);
        elapsedTimer = null;
      } else if (activeRequest) {
        startElapsedTicker();
        void pollOnce();
      } else if (snapshot.accounts && snapshot.accounts.length) {
        renderAll();
      }
    });
  }

  $("refresh").addEventListener("click", () => { void requestRefresh(); });

  // Render initial inlined snapshot immediately so there is no blank frame.
  renderAll();

  // Check once whether an option request exists and differs from our inlined snapshot.
  const req = await currentRequest();
  if (req && !isFinalForRequest(snapshot, req)) {
    // One single non-repeating check of data.js in case the worker already finished
    // before the page opened or the HTML was served with an older snapshot.
    await loadDataScript();
    if (!isFinalForRequest(snapshot, req) && isFreshRequest(req)) {
      activeRequest = { id: req.id, at: req.at, startedLocalAt: Math.min(Date.now(), req.at) };
      startElapsedTicker();
      scheduleNextPoll(POLL_INTERVAL_MS);
    }
    renderAll();
  }

  startRelativeClock();
})();
