# Faraday

Faraday is a minimal, strictly zero-telemetry Manifest V3 Chrome & Brave extension (WXT + React + TypeScript + Tailwind CSS) that provides a clean local-only interface for [Ollama](https://ollama.com) at `http://127.0.0.1:11434`.

## Features

- **Side Panel & Full-Tab Mode** — Clicking the extension icon opens the browser Side Panel by default; expand to a Full Tab sharing the exact same IndexedDB history.
- **Collapsible Chat History** — Smooth sidebar with New Chat (`Ctrl+K`), full-text search across titles, models, and message content, inline Rename, and 2-step Delete.
- **Local Model & RAM Controls** — Model switcher pinning custom `u-*` aliases above raw `hf.co/` refs, live `/api/ps` memory badge, and 1-click Unload (`keep_alive: 0`).
- **Streaming Reasoning & Markdown** — NDJSON streaming with `AbortController` (`Esc` to stop), Think ON/OFF toggle, collapsible `Thought for Xs` drawer, local-bundled Markdown (`react-markdown` + `remark-gfm` + `rehype-highlight`), 1-click copy on code blocks and messages, edit-and-regenerate, and Clear Context.
- **Live Telemetry** — Context meter (`used / num_ctx` tokens) and `tok/s` generation speed indicator.
- **Power Features** — On-demand **Attach Tab** (`activeTab` + `chrome.scripting.executeScript`, runs only on click), drag-and-drop / file picker for `.txt`, `.md`, `.py`, `.ts`, `.js`, `.json`, and `.log` files via `FileReader`.
- **Per-Model Tuning & Backup** — Slide-over Settings drawer for loopback host/port, `temperature`, `num_ctx`, `num_thread`, custom system prompt, JSON Export/Import (`merge` or `replace`), and Wipe All Data with confirmation.
- **Three Zero-Flicker Themes** — Paper Light (default), Carbon Dark, and Mono Terminal, saved in `localStorage` and synced across open views.

## Privacy Architecture

Faraday is designed so no prompt, page text, file content, or usage telemetry can ever leave your machine:

1. **Hard Loopback Lock** — `src/lib/ollama.ts` validates every endpoint strictly against `http://127.0.0.1:<port>` or `http://localhost:<port>`. Non-HTTP schemes, URL credentials, query strings, paths, and non-loopback hosts are rejected before `fetch` is called.
2. **Zero External Assets** — No analytics, no remote APIs, no CDNs, no web fonts, and no remote scripts. Syntax highlighting grammars, styles, icons, and React runtime are bundled locally inside the extension package.
3. **Local-Only Persistence** — Chats, messages, and per-model presets live in browser IndexedDB (`faraday-db` via Dexie). Theme and endpoint preferences live in extension `localStorage`.
4. **No Background Scraping** — There are no persistent content scripts. Reading the current tab runs strictly when you click **Attach Tab**.

## Manifest Permission Audit

Production output `.output/chrome-mv3/manifest.json` declares only the minimum required MV3 permissions:

```json
{
  "manifest_version": 3,
  "name": "Faraday",
  "description": "Minimal zero-telemetry local-only UI for Ollama.",
  "permissions": ["sidePanel", "storage", "activeTab", "scripting"],
  "host_permissions": [
    "http://127.0.0.1:11434/*",
    "http://localhost:11434/*"
  ]
}
```

| Permission | Purpose |
| --- | --- |
| `sidePanel` | Opens Faraday in Chrome/Brave's native Side Panel when clicking the extension icon. |
| `storage` | Reserved for local extension storage scope; zero cloud sync is used. |
| `activeTab` | Grants temporary access to the active tab only when you click **Attach Tab**. |
| `scripting` | Runs the on-demand text extractor inside the active tab after you click **Attach Tab**. |
| `http://127.0.0.1:11434/*` | Loopback access to your local Ollama server. |
| `http://localhost:11434/*` | Loopback alias access to your local Ollama server. |

You can audit this yourself after building by opening `.output/chrome-mv3/manifest.json` and inspecting DevTools Network — 100% of traffic targets loopback.

## Ollama CORS Setup

Ollama restricts browser-origin requests by default. Allow extension origins by setting `OLLAMA_ORIGINS`.

### Linux (systemd)

```bash
sudo systemctl edit ollama
```

Add the following (replace `*` with your exact extension ID from `chrome://extensions` for tighter scoping):

```ini
[Service]
Environment="OLLAMA_ORIGINS=chrome-extension://*"
```

Reload and restart Ollama:

```bash
sudo systemctl daemon-reload
sudo systemctl restart ollama
```

### Foreground / Manual Run

```bash
OLLAMA_ORIGINS="chrome-extension://*" ollama serve
```

If Ollama is stopped, Faraday displays an offline banner with a copyable `sudo systemctl start ollama` command.

## Install in Chrome or Brave (Unpacked)

1. Build Faraday from source:
   ```bash
   npm install
   npx wxt prepare
   npx tsc --noEmit && npm run build
   ```
2. Open `chrome://extensions` (Chrome) or `brave://extensions` (Brave).
3. Enable **Developer mode** (top right).
4. Click **Load unpacked** and select `.output/chrome-mv3`.
5. Pin **Faraday** to the toolbar and click its icon to open the Side Panel.

## Development & Release Commands

```bash
npm install           # Install dependencies
npx wxt prepare       # Generate .wxt TypeScript definitions
npm run dev           # Start WXT dev server
npx tsc --noEmit      # Strict TypeScript check
npm run build         # Production MV3 build (.output/chrome-mv3)
npm run zip           # Create Chrome Web Store release archive (.output/*.zip)
```

## License

Faraday documentation and contribution guidelines are structured under the **GNU Affero General Public License v3.0 (AGPLv3)**. See [LICENSE](./LICENSE) for the full license text in this repository. *(Note: update `LICENSE` to the official AGPLv3 text if aligning repository files prior to publishing.)*

Key AGPLv3 terms in summary:
- You may use, study, modify, and redistribute Faraday under the same license.
- Any distributed modified version must include complete corresponding source code and preserve license/copyright notices.
- If you run a modified version as a network service for others, you must make the modified source code available to those users.
