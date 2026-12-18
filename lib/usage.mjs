// Locating the agy CLI, running `agy usage`, and parsing its report.
// This module has no Magpie API dependency so it can be tested with plain node.

import { spawn } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"

const MAX_OUTPUT_BYTES = 1024 * 1024

function isExecutable(file) {
  try {
    const stat = fs.statSync(file)
    if (!stat.isFile()) return false
    if (process.platform !== "win32") fs.accessSync(file, fs.constants.X_OK)
    return true
  } catch {
    return false
  }
}

function expandHome(value, home) {
  const text = String(value || "")
  if (text === "~") return home
  if (text.startsWith("~/")) return path.join(home, text.slice(2))
  return text
}

// Mirrors the lookup order of the community agy CLI plugin: an explicit option
// or env first, then PATH, then the usual user install folders, then Magpie's
// own downloaded copy.
export function findAgy({ optionPath, env = process.env, home = os.homedir() } = {}) {
  const names = process.platform === "win32" ? ["agy.exe", "agy.cmd", "agy.bat"] : ["agy"]
  const candidates = []
  for (const explicit of [optionPath, env.AGY_PATH, env.AGY_BIN]) {
    if (explicit) candidates.push(expandHome(explicit, home))
  }
  for (const dir of String(env.PATH || "").split(path.delimiter)) {
    const clean = dir.replace(/^"|"$/g, "")
    if (clean) for (const name of names) candidates.push(path.join(clean, name))
  }
  const dataHome = env.XDG_DATA_HOME || path.join(home, ".local", "share")
  const dirs = [
    path.join(home, ".local", "bin"),
    path.join(home, ".gemini", "bin"),
    path.join(dataHome, "magpie-agy-cli"),
    ...(process.platform === "win32"
      ? [
          path.join(env.LOCALAPPDATA || path.join(home, "AppData", "Local"), "agy", "bin"),
          path.join(env.LOCALAPPDATA || path.join(home, "AppData", "Local"), "Programs", "Antigravity", "bin"),
        ]
      : ["/usr/local/bin", "/opt/homebrew/bin"]),
  ]
  for (const dir of dirs) for (const name of names) candidates.push(path.join(dir, name))

  const seen = new Set()
  for (const candidate of candidates) {
    if (!candidate || seen.has(candidate)) continue
    seen.add(candidate)
    if (isExecutable(candidate)) return candidate
  }
  return null
}

function addCapped(chunks, chunk, state) {
  if (state.total >= MAX_OUTPUT_BYTES) return
  const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk))
  const room = MAX_OUTPUT_BYTES - state.total
  const piece = buffer.length > room ? buffer.subarray(0, room) : buffer
  chunks.push(piece)
  state.total += piece.length
}

function killTree(child) {
  if (!child || !child.pid) return
  if (process.platform === "win32") {
    try { child.kill("SIGKILL") } catch {}
    return
  }
  try { process.kill(-child.pid, "SIGKILL") } catch {
    try { child.kill("SIGKILL") } catch {}
  }
}

// The environment an agy usage read runs in. MAGPIE_* values never go to agy,
// and auto-update stays off so a manual balance check cannot replace the CLI
// binary underneath a running request.
export function agyUsageEnv({ parent = process.env, home = null } = {}) {
  const env = {}
  for (const [key, value] of Object.entries(parent || {})) {
    if (/^MAGPIE_/i.test(key)) continue
    if (value === undefined) continue
    env[key] = value
  }
  env.AGY_CLI_DISABLE_AUTO_UPDATE = "true"
  env.TERM = "dumb"
  env.NO_COLOR = "1"
  if (home) {
    env.HOME = home
    if (process.platform === "win32") env.USERPROFILE = home
    // Keep agy on the file-based sign-in under this account's home instead of
    // a keyring shared by every account (same as the community plugin).
    env.SSH_CONNECTION = "127.0.0.1 0 127.0.0.1 0"
  }
  return env
}

// Run `agy usage` once. Resolves (never rejects) with the captured output and
// timing. It does not decide how to parse the report.
export function runAgyUsage({ agyPath, home = null, env = process.env, timeoutMs = 45000 } = {}) {
  return new Promise((resolve) => {
    const started = Date.now()
    let settled = false
    let timedOut = false
    let timer = null
    let child
    const stdoutChunks = []
    const stderrChunks = []
    const stdoutState = { total: 0 }
    const stderrState = { total: 0 }

    const finish = (extra = {}) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve({
        ok: false,
        code: null,
        signal: null,
        timedOut,
        durationMs: Date.now() - started,
        stdout: Buffer.concat(stdoutChunks).toString("utf8"),
        stderr: Buffer.concat(stderrChunks).toString("utf8"),
        ...extra,
      })
    }

    if (!agyPath) {
      finish({ error: "未找到 agy CLI。请先在 Magpie 的 Antigravity 插件登录，或设置本插件的 agyPath 选项。" })
      return
    }

    try {
      child = spawn(agyPath, ["usage"], {
        env: agyUsageEnv({ parent: env, home }),
        stdio: ["ignore", "pipe", "pipe"],
        detached: process.platform !== "win32",
        windowsHide: true,
      })
    } catch (error) {
      finish({ error: `无法启动 agy：${error?.message || error}` })
      return
    }

    timer = setTimeout(() => {
      timedOut = true
      killTree(child)
    }, Math.max(1000, Number(timeoutMs) || 45000))

    child.stdout?.on("data", (chunk) => addCapped(stdoutChunks, chunk, stdoutState))
    child.stderr?.on("data", (chunk) => addCapped(stderrChunks, chunk, stderrState))
    child.once("error", (error) => finish({ error: `无法启动 agy：${error?.message || error}` }))
    child.once("close", (code, signal) => {
      finish({ ok: !timedOut && code === 0, code: code ?? null, signal: signal ?? null })
    })
  })
}

export function normalizePoolName(name) {
  const raw = String(name || "").trim()
  const stripped = raw.replace(/\s+models?$/i, "").replace(/\s+and\s+/gi, " & ").trim()
  const lower = stripped.toLowerCase()
  if (lower === "gemini" || lower.includes("gemini")) return { id: "gemini", name: "Gemini" }
  if (lower.includes("claude") || lower.includes("gpt")) return { id: "claude-gpt", name: "Claude & GPT" }
  const id = lower.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "quota"
  return { id, name: stripped || raw || "Quota" }
}

export function normalizeWindowName(name) {
  const raw = String(name || "").trim()
  const lower = raw.toLowerCase()
  if (/weekly|week|7d|seven/.test(lower)) return { id: "weekly", kind: "weekly", spanSeconds: 604800 }
  if (/five[ _-]?hour|5h|5 hour|session/.test(lower)) return { id: "five_hour", kind: "five_hour", spanSeconds: 18000 }
  const id = lower.replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "window"
  return { id, kind: "other", spanSeconds: null }
}

function normalizeReset(value) {
  const raw = String(value || "").trim()
  if (!raw) return null
  if (/^1970-01-01[ T]/.test(raw)) return null
  const ms = /^\d+$/.test(raw) ? Number(raw) * (Number(raw) < 1e11 ? 1000 : 1) : Date.parse(raw)
  if (!Number.isFinite(ms) || ms <= 0) return raw
  return new Date(ms).toISOString()
}

// Parse the tab-separated report printed by `agy usage`, for example:
//   Gemini Models\tWeekly Limit Remaining\t71%\t2026-12-21T02:55:50Z
//   Claude and GPT models\tFive Hour Limit Remaining\t100%\t
// Returns { pools: [{ id, name, windows: [{ id, kind, spanSeconds, remaining, resetsAt }] }] }.
export function parseUsageOutput(stdout) {
  const pools = new Map()
  for (const rawLine of String(stdout || "").split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) continue
    const fields = rawLine.split("\t").map((part) => part.trim())
    if (fields.length < 3) continue
    const percent = /^(\d+(?:\.\d+)?)\s*%$/.exec(fields[2])
    if (!percent) continue
    const remaining = Number(percent[1])
    if (!Number.isFinite(remaining)) continue
    const poolInfo = normalizePoolName(fields[0])
    const windowInfo = normalizeWindowName(fields[1])
    const resetsAt = normalizeReset(fields[3] ?? "")
    let pool = pools.get(poolInfo.id)
    if (!pool) {
      pool = { id: poolInfo.id, name: poolInfo.name, windows: [] }
      pools.set(poolInfo.id, pool)
    }
    pool.windows.push({
      id: windowInfo.id,
      kind: windowInfo.kind,
      label: fields[1] || windowInfo.kind,
      spanSeconds: windowInfo.spanSeconds,
      remaining,
      resetsAt,
    })
  }
  const result = [...pools.values()]
  if (!result.some((pool) => pool.windows.length > 0)) {
    throw new Error("agy usage 没有返回可识别的额度行")
  }
  return { pools: result }
}
