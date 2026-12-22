# Faraday Privacy Policy

**Effective Date:** December 23, 2026

Faraday is a local-only, zero-telemetry browser extension for interacting with a locally running [Ollama](https://ollama.com) instance.

## Zero Data Collection

Faraday does **not** collect, transmit, store remotely, sell, or share any personal data, browsing history, prompts, responses, attached files, or usage analytics.

- **No servers:** The developer operates no backend servers, databases, or telemetry endpoints for Faraday.
- **No analytics or tracking:** No third-party SDKs, cookies, beacons, crash reporters, or advertising identifiers are included.
- **No external network calls:** All extension code, styles, icons, and syntax-highlighting assets are bundled locally.

## 100% Loopback Operation

Network requests made by Faraday are strictly locked to your local loopback interface:

- `http://127.0.0.1:11434/*` (default)
- `http://localhost:11434/*` (optional loopback alias)

The client validates endpoint URLs before every request and blocks non-loopback hosts, non-HTTP schemes, URL credentials, query strings, and unexpected paths.

## Local Data Storage

All user data stays entirely on your device inside your browser profile:

- **IndexedDB (`faraday-db`):** Stores your chat titles, messages, reasoning traces, generation statistics, and per-model presets.
- **`localStorage`:** Stores your selected theme (`paper-light`, `carbon-dark`, or `mono-terminal`), loopback host/port preference, and last selected model name.

You can export your data as JSON, import backups, or permanently wipe all stored chats and presets at any time from **Settings & Tuning**.

## Browser Permissions

- **`sidePanel`:** Displays Faraday in the Chrome/Brave Side Panel when you click the extension icon.
- **`storage`:** Scopes local extension storage without cloud sync.
- **`activeTab` & `scripting`:** Used **strictly on demand** when you click **Attach Tab** to read the visible text of the current tab and attach it to your local prompt chip. Faraday never reads tabs automatically or injects persistent content scripts.
- **Local File Picker / Drag-and-Drop:** Reads user-selected `.txt`, `.md`, `.py`, `.ts`, `.js`, `.json`, and `.log` files locally via `FileReader` inside your browser.

## Children's Privacy

Because Faraday collects no data and operates entirely offline/loopback, it does not knowingly collect information from anyone, including children.

## Changes & Contact

Updates to this privacy policy will be published in this repository. For questions or privacy audits, open an issue at:

https://github.com/sumitxau/faraday/issues
