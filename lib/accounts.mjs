// Finds the Antigravity accounts already signed in to Magpie's agy-cli plugin,
// so one click can show every account's quota. Falls back to the local agy
// sign-in when no agy-cli accounts are found (or when options.accounts is set).

import fs from "node:fs"
import os from "node:os"
import path from "node:path"

const HOME_ID = /^[a-z0-9]{8,32}$/

export function configHomeOf(env = process.env, home = os.homedir()) {
  const xdg = env.XDG_CONFIG_HOME
  return xdg && path.isAbsolute(xdg) ? xdg : path.join(home, ".config")
}

export function stateHomeOf(env = process.env, home = os.homedir()) {
  const xdg = env.XDG_STATE_HOME
  return xdg && path.isAbsolute(xdg) ? xdg : path.join(home, ".local", "state")
}

function expandHome(value, home) {
  const text = String(value || "")
  if (text === "~") return home
  if (text.startsWith("~/")) return path.join(home, text.slice(2))
  return text
}

export function normalizeAccountsOption(list, home = os.homedir()) {
  if (!Array.isArray(list)) return null
  const out = []
  for (let index = 0; index < list.length; index++) {
    const item = list[index]
    if (typeof item === "string" && item.trim()) {
      out.push({ id: `option-${index}`, label: item.trim(), home: null })
    } else if (item && typeof item === "object") {
      const label = String(item.label || item.email || item.id || `账户 ${index + 1}`)
      const rawHome = item.home == null || item.home === "" ? null : expandHome(item.home, home)
      out.push({ id: String(item.id || `option-${index}`), label, home: rawHome })
    }
  }
  return out.length ? out : null
}

export function discoverAccounts({ env = process.env, home = os.homedir(), options = {} } = {}) {
  const override = normalizeAccountsOption(options.accounts, home)
  if (override) return override

  const configHome = configHomeOf(env, home)
  const stateHome = stateHomeOf(env, home)
  const authFile = path.join(configHome, "magpie", "plugin-auth.json")
  let auths = null
  try {
    auths = JSON.parse(fs.readFileSync(authFile, "utf8"))
  } catch {
    auths = null
  }

  const accounts = []
  const seen = new Set()
  if (auths && typeof auths === "object" && !Array.isArray(auths)) {
    const keys = Object.keys(auths).filter((key) => key === "agy-cli" || key.startsWith("agy-cli#"))
    keys.sort((a, b) => {
      if (a === "agy-cli") return -1
      if (b === "agy-cli") return 1
      return a.localeCompare(b)
    })
    for (const key of keys) {
      const auth = auths[key]
      if (!auth || typeof auth !== "object") continue
      const metadata = auth.metadata && typeof auth.metadata === "object" ? auth.metadata : {}
      const agyHome = typeof metadata.agyHome === "string" && HOME_ID.test(metadata.agyHome) ? metadata.agyHome : ""
      const accountHome = agyHome ? path.join(stateHome, "agy-bridge", "accounts", agyHome) : null
      const label = String(metadata.email || (key === "agy-cli" ? "agy-cli" : key.slice("agy-cli#".length) || key))
      const dedupeKey = `${label}\n${accountHome || ""}`
      if (seen.has(dedupeKey)) continue
      seen.add(dedupeKey)
      accounts.push({ id: key, label, home: accountHome })
    }
  }

  if (!accounts.length) {
    accounts.push({ id: "local", label: "本机 agy 登录", home: null })
  }
  return accounts
}
