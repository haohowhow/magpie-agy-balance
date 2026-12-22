// magpie-agy-balance — Magpie plugin host side.
//
// The page has no network access (Magpie sandboxes plugin pages), so a click on
// "刷新余额" saves a request into this plugin's options with magpie.options.set.
// Magpie restarts the plugin host with the new options. This entry notices the
// request and starts a detached worker (worker.mjs) that runs `agy usage` once
// per account and writes the snapshot to page/data.js. A detached worker is
// used because Magpie may restart the plugin host again a few seconds after an
// options change; the worker survives those restarts, so a click never runs
// agy twice and never gets cut off halfway.
//
// Nothing reads agy in the background: without a fresh request this plugin
// only leaves the existing snapshot alone.

import { spawn } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"

import { discoverAccounts, stateHomeOf } from "./lib/accounts.mjs"
import { readJson, writeJsonAtomic, writePageData } from "./lib/files.mjs"
import { findAgy } from "./lib/usage.mjs"

const ROOT = path.dirname(fileURLToPath(import.meta.url))
const PAGE_DATA_FILE = path.join(ROOT, "page", "data.js")
const WORKER_PATH = path.join(ROOT, "worker.mjs")
const MAX_REQUEST_AGE_MS = 10 * 60_000
const FUTURE_SKEW_MS = 60_000
const DEFAULT_TIMEOUT_MS = 45_000
const LOCK_START_GRACE_MS = 5_000

function idleSnapshot() {
  return { state: "idle", requestId: "", at: null, accounts: [] }
}

function validSnapshot(value) {
  return Boolean(value && typeof value === "object" && Array.isArray(value.accounts))
}

function readRequest(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  if (raw.action !== "refresh") return null
  const id = typeof raw.id === "string" ? raw.id.trim() : ""
  if (!id || id.length > 100) return null
  const at = Number(raw.at)
  if (!Number.isFinite(at)) return null
  return { id, at }
}

function requestExpired(request, now) {
  return now - request.at > MAX_REQUEST_AGE_MS || request.at - now > FUTURE_SKEW_MS
}

function safeId(id) {
  return String(id).replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 80) || "request"
}

function pageDataLooksValid(file) {
  try {
    return fs.statSync(file).size > 0 && fs.readFileSync(file, "utf8").includes("AGY_BALANCE")
  } catch {
    return false
  }
}

function parseSnapshotFile(file) {
  try {
    const text = fs.readFileSync(file, "utf8")
    const match = /globalThis\.AGY_BALANCE\s*=\s*(\{.*\})\s*;?\s*$/s.exec(text)
    if (!match) return null
    const parsed = JSON.parse(match[1])
    return validSnapshot(parsed) ? parsed : null
  } catch {
    return null
  }
}

function timeoutOf(options) {
  const value = Number(options?.timeoutMs)
  return Number.isFinite(value) && value >= 1000 ? Math.min(value, 120_000) : DEFAULT_TIMEOUT_MS
}

function stateDirOf(env = process.env, home = os.homedir()) {
  return path.join(stateHomeOf(env, home), "magpie-agy-balance")
}

function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error?.code === "EPERM"
  }
}

function workerAlive(stateDir, requestId) {
  const lockFile = path.join(stateDir, `worker-${safeId(requestId)}.lock`)
  try {
    const stat = fs.statSync(lockFile)
    const info = readJson(lockFile, null)
    if (info && pidAlive(Number(info.pid))) return true
    // A worker that just created its lock and has not written its pid yet.
    return Date.now() - stat.mtimeMs < LOCK_START_GRACE_MS
  } catch {
    return false
  }
}

function resolveAccounts({ env, home, options }) {
  try {
    return discoverAccounts({ env, home, options })
  } catch (error) {
    console.error("[magpie-agy-balance] account discovery failed:", error?.message || error)
    return [{ id: "local", label: "本机 agy 登录", home: null }]
  }
}

function launchWorker({ stateDir, taskFile, logFile }) {
  fs.mkdirSync(stateDir, { recursive: true })
  const fd = fs.openSync(logFile, "a")
  try {
    const child = spawn(process.execPath, [WORKER_PATH, taskFile], {
      detached: true,
      stdio: ["ignore", fd, fd],
      env: process.env,
      cwd: ROOT,
      windowsHide: true,
    })
    child.once("error", (error) => {
      console.error("[magpie-agy-balance] worker failed to start:", error?.message || error)
    })
    child.unref()
    return child.pid
  } finally {
    try { fs.closeSync(fd) } catch {}
  }
}

export default async function AgyBalancePlugin(_input, options = {}) {
  void handleLoad(options && typeof options === "object" ? options : {}).catch((error) => {
    console.error("[magpie-agy-balance]", error?.stack || error)
  })
  return {}
}

async function handleLoad(options) {
  const env = process.env
  const home = os.homedir()
  const stateDir = stateDirOf(env, home)
  const stateFile = path.join(stateDir, "state.json")
  const state = readJson(stateFile, {}) || {}
  const pageSnap = parseSnapshotFile(PAGE_DATA_FILE)
  const prev = validSnapshot(state.lastSnapshot) ? state.lastSnapshot : pageSnap || idleSnapshot()
  const request = readRequest(options.request)

  if (!request) {
    if (!pageDataLooksValid(PAGE_DATA_FILE)) writePageData(PAGE_DATA_FILE, prev)
    return
  }

  const now = Date.now()
  const nowIso = new Date(now).toISOString()

  if (request.id !== state.handledRequestId) {
    if (requestExpired(request, now)) {
      writeJsonAtomic(stateFile, { ...state, handledRequestId: request.id, handledAt: nowIso, lastSnapshot: prev })
      writePageData(PAGE_DATA_FILE, {
        ...prev,
        state: "expired",
        requestId: request.id,
        at: prev.at || nowIso,
        durationMs: prev.durationMs ?? null,
        progress: null,
        error: "刷新请求已过去太久，未执行。请重新点击「刷新余额」。",
      })
      return
    }

    const accounts = resolveAccounts({ env, home, options })

    // Claim the request before starting anything, so repeated host starts
    // with the same options cannot run the same click again.
    writeJsonAtomic(stateFile, { ...state, handledRequestId: request.id, handledAt: nowIso, lastSnapshot: prev })
    writePageData(PAGE_DATA_FILE, {
      ...prev,
      state: "refreshing",
      requestId: request.id,
      at: prev.at || null,
      startedAt: nowIso,
      durationMs: prev.durationMs ?? null,
      progress: {
        completed: 0,
        total: accounts.length,
        currentId: accounts[0]?.id || null,
        currentLabel: accounts[0]?.label || null,
      },
      error: null,
    })

    const agyPath = findAgy({ optionPath: options.agyPath, env, home })
    const taskFile = path.join(stateDir, `task-${safeId(request.id)}.json`)
    writeJsonAtomic(taskFile, {
      request,
      stateFile,
      pageDataFile: PAGE_DATA_FILE,
      stateDir,
      accounts,
      agyPath,
      timeoutMs: timeoutOf(options),
    })
    launchWorker({ stateDir, taskFile, logFile: path.join(stateDir, "worker.log") })
    return
  }

  // Same request as already claimed: finish or resume only when needed.
  const finished = pageSnap && pageSnap.requestId === request.id &&
    ["done", "error", "expired"].includes(pageSnap.state)
  if (finished) return

  // Never resurrect an ancient unfinished request on later Magpie restarts.
  if (requestExpired(request, now)) {
    writePageData(PAGE_DATA_FILE, {
      ...prev,
      state: "expired",
      requestId: request.id,
      at: prev.at || nowIso,
      durationMs: prev.durationMs ?? null,
      progress: null,
      error: "上次刷新请求已过期，未继续执行。请重新点击「刷新余额」。",
    })
    return
  }

  if (workerAlive(stateDir, request.id)) return

  const accounts = resolveAccounts({ env, home, options })

  if (!pageSnap || pageSnap.requestId !== request.id) {
    // The host stopped after claiming but before/while publishing data.js.
    writePageData(PAGE_DATA_FILE, {
      ...prev,
      state: "refreshing",
      requestId: request.id,
      at: prev.at || null,
      startedAt: nowIso,
      durationMs: prev.durationMs ?? null,
      progress: {
        completed: 0,
        total: accounts.length,
        currentId: accounts[0]?.id || null,
        currentLabel: accounts[0]?.label || null,
      },
      error: null,
    })
  }

  // The detached worker is gone but the request never finished (crash or
  // reboot): start a replacement. The worker's lock keeps this single-run.
  const taskFile = path.join(stateDir, `task-${safeId(request.id)}.json`)
  try {
    if (!fs.statSync(taskFile).isFile()) throw new Error("missing task file")
  } catch {
    writeJsonAtomic(taskFile, {
      request,
      stateFile,
      pageDataFile: PAGE_DATA_FILE,
      stateDir,
      accounts,
      agyPath: findAgy({ optionPath: options.agyPath, env, home }),
      timeoutMs: timeoutOf(options),
    })
  }
  launchWorker({ stateDir, taskFile, logFile: path.join(stateDir, "worker.log") })
}
