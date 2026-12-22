import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

import { discoverAccounts } from "../lib/accounts.mjs"
import { writePageData } from "../lib/files.mjs"
import { agyUsageEnv, normalizePoolName, normalizeWindowName, parseUsageOutput } from "../lib/usage.mjs"

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.dirname(HERE)

const SAMPLE = [
  "Gemini Models\tWeekly Limit Remaining\t71%\t2026-12-21T02:55:50Z",
  "Gemini Models\tFive Hour Limit Remaining\t83%\t2026-12-18T11:29:48Z",
  "Claude and GPT models\tWeekly Limit Remaining\t100%\t1970-01-01T00:00:00Z",
  "Claude and GPT models\tFive Hour Limit Remaining\t100%\t",
  "",
].join("\n")

test("parseUsageOutput turns agy usage TSV into pools and windows", () => {
  const { pools } = parseUsageOutput(SAMPLE)
  assert.equal(pools.length, 2)
  assert.equal(pools[0].id, "gemini")
  assert.equal(pools[0].name, "Gemini")
  assert.deepEqual(
    pools[0].windows.map((w) => [w.kind, w.remaining, w.resetsAt]),
    [
      ["weekly", 71, "2026-12-21T02:55:50.000Z"],
      ["five_hour", 83, "2026-12-18T11:29:48.000Z"],
    ],
  )
  assert.equal(pools[1].id, "claude-gpt")
  assert.equal(pools[1].name, "Claude & GPT")
  assert.equal(pools[1].windows[0].remaining, 100)
  assert.equal(pools[1].windows[0].resetsAt, null, "1970 placeholders mean no reset time")
  assert.equal(pools[1].windows[1].resetsAt, null)
})

test("parseUsageOutput rejects output with no recognizable quota rows", () => {
  assert.throws(() => parseUsageOutput("Not logged in\n"), /没有返回可识别的额度行/)
  assert.throws(() => parseUsageOutput(""), /没有返回可识别的额度行/)
})

test("pool and window name normalization", () => {
  assert.deepEqual(normalizePoolName("Gemini Models"), { id: "gemini", name: "Gemini" })
  assert.deepEqual(normalizePoolName("Claude and GPT models"), { id: "claude-gpt", name: "Claude & GPT" })
  assert.deepEqual(normalizePoolName("Other Quota Models"), { id: "other-quota", name: "Other Quota" })
  assert.equal(normalizeWindowName("Five Hour Limit Remaining").kind, "five_hour")
  assert.equal(normalizeWindowName("Weekly Limit Remaining").kind, "weekly")
})

test("agyUsageEnv keeps MAGPIE secrets out and pins secondary accounts to file sign-in", () => {
  const env = agyUsageEnv({
    parent: { PATH: "/usr/bin", MAGPIE_WEB_KEY: "secret", magpie_public_url: "x", HOME: "/config/home" },
    home: "/state/accounts/abc12345",
  })
  assert.equal(env.PATH, "/usr/bin")
  assert.equal(env.MAGPIE_WEB_KEY, undefined)
  assert.equal(env.magpie_public_url, undefined)
  assert.equal(env.HOME, "/state/accounts/abc12345")
  assert.match(env.SSH_CONNECTION, /^127\.0\.0\.1 /)
  assert.equal(env.AGY_CLI_DISABLE_AUTO_UPDATE, "true")
})

test("writePageData produces pure ASCII JS so base64 data: scripts never mojibake", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "agy-bal-files-"))
  try {
    const file = path.join(dir, "data.js")
    writePageData(file, { state: "error", requestId: "r1", error: "刷新失败：未找到 <agy>", accounts: [] })
    const raw = fs.readFileSync(file, "utf8")
    assert.equal(/[^\x00-\x7f]/.test(raw), false, "output should contain only ASCII bytes")
    assert.equal(raw.includes("<agy>"), false, "angle brackets should be escaped")
    const match = /globalThis\.AGY_BALANCE\s*=\s*(\{.*\})\s*;?\s*$/s.exec(raw)
    assert.ok(match)
    assert.equal(JSON.parse(match[1]).error, "刷新失败：未找到 <agy>")
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test("page/app.js uses appendChild script reload instead of location.reload", () => {
  const src = fs.readFileSync(path.join(ROOT, "page", "app.js"), "utf8")
  const codeOnly = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "")
  assert.equal(/\blocation\.reload\s*\(/.test(codeOnly), false, "must never call location.reload()")
  assert.match(codeOnly, /document\.head\.appendChild\s*\(/, "must use appendChild for bridge.js interception")
})

test("discoverAccounts reads agy-cli accounts from plugin-auth and falls back to local", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "agy-bal-accounts-"))
  try {
    const env = { XDG_CONFIG_HOME: path.join(dir, "config"), XDG_STATE_HOME: path.join(dir, "state"), PATH: "" }
    const authDir = path.join(dir, "config", "magpie")
    fs.mkdirSync(authDir, { recursive: true })
    fs.writeFileSync(path.join(authDir, "plugin-auth.json"), JSON.stringify({
      "agy-cli": { type: "api", key: "x", metadata: { email: "one@example.com" } },
      "agy-cli#abc123": { type: "api", key: "y", metadata: { email: "two@example.com", agyHome: "b588cd79df874c2d" } },
      "trae-cn": { type: "oauth" },
    }))
    const accounts = discoverAccounts({ env, home: dir })
    assert.equal(accounts.length, 2)
    assert.deepEqual(accounts[0], { id: "agy-cli", label: "one@example.com", home: null })
    assert.deepEqual(accounts[1], {
      id: "agy-cli#abc123",
      label: "two@example.com",
      home: path.join(dir, "state", "agy-bridge", "accounts", "b588cd79df874c2d"),
    })

    const fallback = discoverAccounts({ env: { ...env, XDG_CONFIG_HOME: path.join(dir, "empty") }, home: dir })
    assert.deepEqual(fallback, [{ id: "local", label: "本机 agy 登录", home: null }])

    const override = discoverAccounts({
      env,
      home: dir,
      options: { accounts: [{ label: "Work", home: "~/agy-home" }] },
    })
    assert.deepEqual(override, [{ id: "option-0", label: "Work", home: path.join(dir, "agy-home") }])
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test("plugin host runs agy once per click, publishes data.js, and ignores duplicate or stale requests", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "agy-bal-plugin-"))
  const savedEnv = { HOME: process.env.HOME, XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME, XDG_STATE_HOME: process.env.XDG_STATE_HOME, XDG_DATA_HOME: process.env.XDG_DATA_HOME }
  try {
    const pluginDir = path.join(dir, "plugin")
    fs.mkdirSync(path.join(pluginDir, "page"), { recursive: true })
    fs.mkdirSync(path.join(pluginDir, "lib"), { recursive: true })
    for (const file of ["index.mjs", "worker.mjs", "lib/usage.mjs", "lib/accounts.mjs", "lib/files.mjs", "page/data.js"]) {
      fs.copyFileSync(path.join(ROOT, file), path.join(pluginDir, file))
    }

    const home = path.join(dir, "home")
    fs.mkdirSync(home, { recursive: true })
    const counterFile = path.join(dir, "agy-calls.txt")
    const fakeAgy = path.join(dir, "fake-agy")
    fs.writeFileSync(fakeAgy, `#!/bin/sh
printf 'call\\n' >> '${counterFile}'
printf '%s\\n' 'Gemini Models	Weekly Limit Remaining	71%	2026-12-21T02:55:50Z' 'Gemini Models	Five Hour Limit Remaining	83%	2026-12-18T11:29:48Z' 'Claude and GPT models	Weekly Limit Remaining	100%	1970-01-01T00:00:00Z' 'Claude and GPT models	Five Hour Limit Remaining	100%	'
`, { mode: 0o755 })

    process.env.HOME = home
    process.env.XDG_CONFIG_HOME = path.join(dir, "config")
    process.env.XDG_STATE_HOME = path.join(dir, "state")
    process.env.XDG_DATA_HOME = path.join(dir, "data")

    const { default: plugin } = await import(pathToFileURL(path.join(pluginDir, "index.mjs")).href)
    const dataFile = path.join(pluginDir, "page", "data.js")
    const readSnapshot = () => {
      const text = fs.readFileSync(dataFile, "utf8")
      const match = /globalThis\.AGY_BALANCE\s*=\s*(\{.*\})\s*;?\s*$/s.exec(text)
      return match ? JSON.parse(match[1]) : null
    }
    const waitFor = async (predicate, label) => {
      const deadline = Date.now() + 8000
      while (Date.now() < deadline) {
        try { if (predicate()) return } catch {}
        await new Promise((resolve) => setTimeout(resolve, 25))
      }
      throw new Error(`timed out waiting for ${label}`)
    }

    const hooks = await plugin({}, { request: { id: "req-1", action: "refresh", at: Date.now() }, agyPath: fakeAgy, timeoutMs: 5000 })
    assert.deepEqual(hooks, {})
    await waitFor(() => readSnapshot()?.state === "done", "first refresh")
    const first = readSnapshot()
    assert.equal(first.requestId, "req-1")
    assert.equal(first.accounts.length, 1)
    assert.equal(first.accounts[0].ok, true)
    assert.equal(first.accounts[0].label, "本机 agy 登录")
    assert.equal(first.accounts[0].pools[0].windows[0].remaining, 71)
    assert.equal(fs.readFileSync(counterFile, "utf8").trim().split("\n").length, 1)

    // Same request id (host restarted with unchanged options): no second run.
    await plugin({}, { request: { id: "req-1", action: "refresh", at: Date.now() }, agyPath: fakeAgy, timeoutMs: 5000 })
    await new Promise((resolve) => setTimeout(resolve, 250))
    assert.equal(fs.readFileSync(counterFile, "utf8").trim().split("\n").length, 1)

    // A stale request from long ago is not replayed.
    await plugin({}, { request: { id: "req-old", action: "refresh", at: Date.now() - 20 * 60_000 }, agyPath: fakeAgy, timeoutMs: 5000 })
    await waitFor(() => readSnapshot()?.state === "expired", "stale request expiry")
    assert.equal(readSnapshot().requestId, "req-old")
    assert.equal(fs.readFileSync(counterFile, "utf8").trim().split("\n").length, 1)

    // A previously claimed but unfinished ancient request also expires on restart instead of resurrecting.
    const stateFile = path.join(dir, "state", "magpie-agy-balance", "state.json")
    const state = JSON.parse(fs.readFileSync(stateFile, "utf8"))
    state.handledRequestId = "req-abandoned"
    fs.writeFileSync(stateFile, JSON.stringify(state))
    writePageData(dataFile, { ...first, state: "refreshing", requestId: "req-abandoned" })
    await plugin({}, { request: { id: "req-abandoned", action: "refresh", at: Date.now() - 20 * 60_000 }, agyPath: fakeAgy, timeoutMs: 5000 })
    await waitFor(() => readSnapshot()?.state === "expired" && readSnapshot()?.requestId === "req-abandoned", "abandoned request expiry")
    assert.equal(fs.readFileSync(counterFile, "utf8").trim().split("\n").length, 1)
  } finally {
    for (const [key, value] of Object.entries(savedEnv)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
