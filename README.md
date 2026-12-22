# magpie-agy-balance

A **Magpie** page plugin that adds an **“AGY Bridge Balance”** tab to Magpie’s window. It reads Antigravity quota from your local [`agy`](https://antigravity.google) CLI **only when you click “Refresh balance”** — Magpie never polls `agy usage` in the background for this plugin.

> 中文简介：Magpie 页面插件，在窗口侧边栏加入「AGY Bridge 余额」标签页；只有手动点击「刷新余额」时才调用本机 `agy usage`，展示每个已登录 Antigravity 账号的 Gemini / Claude & GPT 5 小时与每周剩余额度。不会自动刷新。

## Why this plugin exists

Recent Magpie versions deliberately **do not read Antigravity usage automatically** for the `agy-cli` provider (`noUsage: true` in `/api/providers`): reading it runs `agy`’s `/usage`, which makes about a dozen calls to Google each time, and developers have reported account suspensions from frequent reads. As a result, the `agy-cli` account card / `magpie quota` has no balance for Antigravity.

This plugin works around that without background polling:

- it adds its own page and runs `agy usage` **only on an explicit click**;
- it never touches routing groups, providers, accounts or credentials;
- it still shows all signed-in `agy-cli` accounts, including additional Google accounts that Magpie stores under `agy-cli#…` with a separate `agyHome`.

Tested against Magpie **v0.1.5140**.

## How it works

Magpie serves plugin pages in a sandboxed iframe with `connect-src 'none'`, so a page cannot fetch anything itself. The plugin uses Magpie’s own page + options pattern (the same approach as the WorkBuddy Plus plugin):

1. `page/data.js` holds the last snapshot (`globalThis.AGY_BALANCE`); the page only renders it.
2. Clicking **“Refresh balance”** writes `{ request: { id, action: "refresh", at } }` into this plugin’s options with `magpie.options.set()`.
3. Magpie persists the options and restarts the plugin host. `index.mjs` notices the new request, records it in a state file, writes a `refreshing` snapshot and starts a **detached** `worker.mjs`.
4. The worker takes a per-request lock (`worker-<id>.lock` with `O_EXCL`), runs `agy usage` once for each account sequentially, writes progressive updates after each account, parses the report into `Gemini` and `Claude & GPT` pools with 5-hour / weekly windows, and writes the final `done` snapshot back to `page/data.js` and `state.json`.
5. While a manual refresh is in flight, the page updates in place by dynamically appending `<script src="data.js?t=...">` via `document.head.appendChild()` (which Magpie’s `bridge.js` proxies through the parent window with cookies when the page is inlined) — **never calling `location.reload()`**. There is zero full-page flicker, polling pauses when the tab is hidden, and polling stops immediately once the snapshot reaches `done`, `error` or `expired`.

Why a detached worker? Magpie may restart the plugin host a couple of times in the seconds after options change. A normal background promise inside the host gets killed mid-run, which can either lose the result or cause the same click to run `agy usage` twice. The detached worker survives those restarts; its lock makes a click run once, and it refuses to overwrite a newer request if you click again while an older read is still running.

Safety details:

- Requests older than 10 minutes are marked `expired` and never executed (leftover options after a restart won’t silently run `agy`).
- The `agy` child process environment strips all `MAGPIE_*` variables and sets `AGY_CLI_DISABLE_AUTO_UPDATE=true` so reading quota cannot replace the CLI binary.
- No token, refresh token or API key is read, stored or logged; the plugin only runs the already-signed-in `agy usage` command.
- Failed accounts show a short error line (first line, at most 300 characters) on that account’s card.

## Install

The plugin folder must be writable by the user running Magpie, because the runtime rewrites `page/data.js` and keeps `state.json` under `$XDG_STATE_HOME/magpie-agy-balance/`.

### Local / desktop Magpie

```bash
git clone https://github.com/haohowhow/magpie-agy-balance.git
magpie plugin add /absolute/path/to/magpie-agy-balance
```

Then open Magpie → sidebar **Plugins** → **AGY Bridge Balance**.

### Magpie in Docker

The folder has to live inside a path mounted into the container (for example under the Magpie config volume). For the common `magpie-magpie-1` container whose config volume is `/config`:

```bash
docker cp magpie-agy-balance magpie-magpie-1:/config/plugins/magpie-agy-balance
docker exec magpie-magpie-1 chown -R 65532:65532 /config/plugins/magpie-agy-balance
docker exec magpie-magpie-1 magpie plugin add /config/plugins/magpie-agy-balance
```

`65532` is the container’s non-root user; adjust if your image runs as another uid. Adding the plugin restarts the plugin host only — no gateway restart is needed.

### Uninstall

```bash
magpie plugin rm /absolute/path/to/magpie-agy-balance
```

or remove it from Magpie’s Plugins page, then delete the folder. Nothing outside the plugin folder needs cleanup.

## Usage

1. Open Magpie (desktop window or `magpie web`).
2. In the sidebar **Plugins** group open **AGY Bridge Balance** (titles: 中文「AGY Bridge 余额」 / 繁體「AGY Bridge 餘額」).
3. Click **Refresh balance** (刷新余额).
   - The page shows “Refreshing balance…”; the worker runs `agy usage` for each signed-in account. With two accounts this usually takes about 12–16 seconds (45 s timeout per account).
   - Each account card shows **Gemini** and **Claude & GPT** pools, with 5-hour and weekly windows: percentage left, percentage used, progress bar and reset time in your browser’s local time.
   - `1970-01-01…` or an empty reset time (common at 100%) is shown as “No reset time”.
4. Nothing runs until you click. Clicking again performs one fresh read.

### Which accounts are read

By default the plugin reads all `agy-cli` / `agy-cli#…` entries from Magpie’s `plugin-auth.json` (`$XDG_CONFIG_HOME/magpie/plugin-auth.json`, e.g. `~/.config/magpie/plugin-auth.json` or `/config/magpie/plugin-auth.json` in Docker):

- `agy-cli`: uses the process `$HOME` as agy’s home folder (the primary local agy sign-in).
- `agy-cli#…`: when `metadata.agyHome` is present, uses `$XDG_STATE_HOME/agy-bridge/accounts/<agyHome>` as `HOME` and sets `SSH_CONNECTION` so agy uses that folder’s file-based sign-in instead of a shared keyring.

If no `agy-cli` account is found, it falls back to one “Local agy login” account using the process `$HOME`.

### Options

All are optional and live in the plugin’s `options` object in Magpie’s `plugins.json`:

| Option | Default | Description |
|---|---|---|
| `agyPath` | auto-detected | Explicit path to the `agy` executable. Detection order: `AGY_PATH`/`AGY_BIN`, `PATH`, `~/.local/bin/agy`, `~/.gemini/bin/agy`, `$XDG_DATA_HOME/magpie-agy-cli/agy`. |
| `timeoutMs` | `45000` | Timeout per account for `agy usage`, in milliseconds (1000–120000). |
| `accounts` | auto-discovered | Override the account list, e.g. `[{"label":"Main","home":null},{"label":"Alt","home":"/state/agy-bridge/accounts/b588cd79df874c2d"}]`. A string entry means a label with the default home. |

## Security and caveats

- **Manual only.** The plugin runs `agy usage` only after a fresh click (plus a rare retry if a detached worker died mid-request). Don’t automate or spam clicks: Magpie warns that frequent `/usage` reads can put an Antigravity account at risk.
- **Snapshot data.** `page/data.js` contains account labels (usually the email from Magpie’s `plugin-auth.json`) and quota percentages — no credentials. It is readable by Magpie’s sandboxed page and on disk in the plugin folder.
- **Not a replacement for native support.** Newer Magpie versions may add native Antigravity usage/card actions (`auth.action` requires Magpie ≥ v0.1.5169; v0.1.5140 does not have `cardActions`). If you upgrade Magpie and native quota works for you, you can uninstall this plugin or keep it for the manual read button.
- **Format dependency.** Parsing assumes the tab-separated four-column output of `agy usage` on agy 1.5.x. If a future agy changes that format, the account card shows a parse error instead of silent wrong values.

## Project layout

```
magpie-agy-balance/
├── package.json          # Magpie plugin metadata: page tab, titles, icon
├── index.mjs             # plugin host entry: claim refresh request, spawn detached worker
├── worker.mjs            # detached worker: locked one-shot agy usage run, publishes snapshots
├── lib/
│   ├── usage.mjs         # find agy, clean child env, run agy usage, parse TSV report
│   ├── accounts.mjs      # discover agy-cli accounts from plugin-auth.json
│   └── files.mjs         # atomic state/page snapshot writes
├── page/
│   ├── index.html        # page shell (loads _magpie/bridge.js, data.js, app.js)
│   ├── style.css         # follows Magpie --magpie-* theme variables
│   ├── app.js            # rendering, refresh click, pending poll/reload
│   ├── data.js           # runtime snapshot (idle placeholder in the repo)
│   └── icon.svg
├── test/plugin.test.mjs  # node --test unit + integration tests
├── LICENSE               # MIT
└── README.md
```

## Development and tests

Requires Node.js 18+ for the tests (the plugin itself runs in Magpie’s Bun plugin host).

```bash
node --test test/plugin.test.mjs
```

The tests cover:

- parsing the real `agy usage` four-line TSV (including `1970-01-01` and empty reset values);
- environment isolation (`MAGPIE_*` not passed to agy) and multi-account file sign-in env;
- account discovery from `plugin-auth.json`, fallback, and `accounts` option override;
- plugin host + detached worker integration with a fake `agy`: one click runs `agy` once, publishes a `done` snapshot, duplicate request ids do not rerun, stale requests are marked `expired` without running.

Manual test in Magpie: after installing, open the page, once before clicking it should show the idle message; click Refresh and verify two accounts appear with pools and reset times. Check worker diagnostics at `$XDG_STATE_HOME/magpie-agy-balance/worker.log` and Magpie logs with `magpie log -n 100`.

## License

[MIT](LICENSE)
