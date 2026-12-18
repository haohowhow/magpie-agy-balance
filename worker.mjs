// Detached refresh worker for magpie-agy-balance. Started by index.mjs after
// a manual click, one task file per click. It survives Magpie restarting the
// plugin host, holds a per-request lock so duplicate host starts cannot run
// `agy usage` twice, and publishes the result into page/data.js only while
// its request is still the newest one.

import fs from "node:fs"
import path from "node:path"

import { readJson, writeJsonAtomic, writePageData } from "./lib/files.mjs"
import { parseUsageOutput, runAgyUsage } from "./lib/usage.mjs"

function safeId(id) {
  return String(id).replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 80) || "request"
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

function acquireLock(lockFile, requestId) {
  fs.mkdirSync(path.dirname(lockFile), { recursive: true })
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = fs.openSync(lockFile, "wx")
      try {
        fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, requestId, at: Date.now() }))
      } finally {
        try { fs.closeSync(fd) } catch {}
      }
      return true
    } catch (error) {
      if (error?.code !== "EEXIST") throw error
      const info = readJson(lockFile, null)
      if (info && pidAlive(Number(info.pid))) return false
      if (!info) {
        // Another worker may have just created the file and not written its
        // pid yet; give it a few seconds before calling the lock stale.
        try {
          if (Date.now() - fs.statSync(lockFile).mtimeMs < 5000) return false
        } catch {}
      }
      try { fs.rmSync(lockFile, { force: true }) } catch {}
    }
  }
  return false
}

function releaseLock(lockFile) {
  try {
    const info = readJson(lockFile, null)
    if (info && Number(info.pid) === process.pid) fs.rmSync(lockFile, { force: true })
  } catch {}
}

function parseSnapshotFile(file) {
  try {
    const text = fs.readFileSync(file, "utf8")
    const match = /globalThis\.AGY_BALANCE\s*=\s*(\{.*\})\s*;?\s*$/s.exec(text)
    if (!match) return null
    const parsed = JSON.parse(match[1])
    return parsed && typeof parsed === "object" && Array.isArray(parsed.accounts) ? parsed : null
  } catch {
    return null
  }
}

function brief(text, limit = 300) {
  const line = String(text || "")
    .split(/\r?\n/)
    .map((part) => part.trim())
    .find(Boolean) || ""
  return line.replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, limit)
}

async function refreshAccounts({ accounts, agyPath, timeoutMs }) {
  const results = []
  const list = Array.isArray(accounts) ? accounts : []
  // Sequential on purpose: each agy process is large, and concurrent usage
  // reads would compete for the same account's sign-in refresh.
  for (const account of list) {
    const t0 = Date.now()
    if (!agyPath) {
      results.push({
        id: account.id,
        label: account.label,
        ok: false,
        durationMs: Date.now() - t0,
        error: "未找到 agy CLI。请先在 Magpie 的 Antigravity 插件登录，或在插件选项里设置 agyPath。",
      })
      continue
    }
    const run = await runAgyUsage({ agyPath, home: account.home, env: process.env, timeoutMs })
    const durationMs = Date.now() - t0
    if (run.timedOut) {
      results.push({
        id: account.id,
        label: account.label,
        ok: false,
        durationMs,
        error: `agy usage 超时（超过 ${Math.round(timeoutMs / 1000)} 秒）`,
      })
      continue
    }
    if (run.error) {
      results.push({ id: account.id, label: account.label, ok: false, durationMs, error: run.error })
      continue
    }
    if (run.code !== 0) {
      const detail = brief(run.stderr || run.stdout)
      results.push({
        id: account.id,
        label: account.label,
        ok: false,
        durationMs,
        error: `agy usage 退出码 ${run.code}${detail ? `：${detail}` : ""}`,
      })
      continue
    }
    try {
      const parsed = parseUsageOutput(run.stdout)
      results.push({ id: account.id, label: account.label, ok: true, durationMs, pools: parsed.pools })
    } catch (error) {
      const detail = brief(run.stdout || run.stderr)
      results.push({
        id: account.id,
        label: account.label,
        ok: false,
        durationMs,
        error: `${error?.message || error}${detail ? `：${detail}` : ""}`,
      })
    }
  }
  return results
}

async function main() {
  const taskFile = process.argv[2]
  if (!taskFile) throw new Error("missing task file")
  const task = JSON.parse(fs.readFileSync(taskFile, "utf8"))
  const request = task.request
  const { stateFile, pageDataFile, stateDir, accounts, agyPath, timeoutMs } = task
  if (!request || typeof request.id !== "string") throw new Error("invalid task request")

  const lockFile = path.join(stateDir, `worker-${safeId(request.id)}.lock`)
  if (!acquireLock(lockFile, request.id)) return

  try {
    let state = readJson(stateFile, {}) || {}
    if (state.handledRequestId !== request.id) return

    let pageSnap = parseSnapshotFile(pageDataFile)
    if (pageSnap && pageSnap.requestId === request.id && ["done", "error", "expired"].includes(pageSnap.state)) return

    const started = Date.now()
    const startedIso = new Date(started).toISOString()
    if (!pageSnap || pageSnap.requestId !== request.id || pageSnap.state !== "refreshing") {
      writePageData(pageDataFile, {
        ...(pageSnap || { accounts: [] }),
        state: "refreshing",
        requestId: request.id,
        at: startedIso,
        startedAt: startedIso,
        durationMs: null,
        error: null,
      })
    }

    const results = await refreshAccounts({
      accounts,
      agyPath,
      timeoutMs: Number.isFinite(Number(timeoutMs)) && Number(timeoutMs) >= 1000 ? Number(timeoutMs) : 45_000,
    })

    const snapshot = {
      state: "done",
      requestId: request.id,
      at: new Date().toISOString(),
      startedAt: startedIso,
      durationMs: Date.now() - started,
      accounts: results,
    }

    // A newer click may have replaced this request while agy was reading.
    // Never let an older worker overwrite the newer request's state.
    state = readJson(stateFile, {}) || {}
    if (state.handledRequestId !== request.id) return
    writePageData(pageDataFile, snapshot)
    writeJsonAtomic(stateFile, {
      ...state,
      handledRequestId: request.id,
      handledAt: snapshot.at,
      lastSnapshot: snapshot,
    })
  } catch (error) {
    try {
      const state = readJson(stateFile, {}) || {}
      if (state.handledRequestId === request.id) {
        const prev = parseSnapshotFile(pageDataFile) || { accounts: [] }
        writePageData(pageDataFile, {
          ...prev,
          state: "error",
          requestId: request.id,
          at: new Date().toISOString(),
          durationMs: null,
          error: `刷新失败：${error?.message || error}`,
        })
      }
    } catch {}
    console.error("[magpie-agy-balance worker]", error?.stack || error)
    process.exitCode = 1
  } finally {
    releaseLock(lockFile)
    try { fs.rmSync(taskFile, { force: true }) } catch {}
  }
}

await main()
