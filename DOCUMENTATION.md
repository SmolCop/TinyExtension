# Tiny Extension — Developer Documentation (v1.8.0)

**Cross-Browser Manifest V3** extension (Chromium: Chrome/Vivaldi/Brave/Edge + Firefox 121+) built with **vanilla JS/CSS and zero build step**. A user-configured, session-scoped bridge that forwards dice rolls, action/spell descriptions, and condition cards from user-authorized local or hosted HTML pages into Owl20 on Owlbear Rodeo.

---

## 1. Architecture & Data Flow

```text
[User-Connected Source Tab] (session-only via chrome.storage.session; never saved to disk)
  1. User pastes http:// or https:// URL in popup & clicks Connect
     ├─ chrome.permissions.request({ origins: [parsed.origin + '/*'] })
     ├─ Adds origin pattern to sessionOrigins in chrome.storage.session
     └─ background.js injects statblock-reader.js + content-roller.js via scripting.executeScript
  2. Structural DOM check (content-roller.js)
     ├─ Guarded by window.__tinyExtInitialized; checks #pagecontent, .ve-stats, .out-roll-wrp, .out-roll-item
     └─ Reports { type: 'SOURCE_STATUS', compatible: true/false } to background.js
  3. Re-injection on F5 Refresh (background.js)
     ├─ chrome.tabs.onUpdated (status === 'complete') reads sessionOrigins from chrome.storage.session
     └─ Re-injects matching origins during the active browser session; ignores all other tabs
  4. Capture-phase click + MutationObserver (when compatible === true)
     ├─ Inspects clicked .roller / [data-packed-dice], reads sanitized description & strips DCs
     ├─ Watches .out-roll-item for total, formula, diceRolls, parts[], kept-d20 Nat 20 (isCrit)
     └─ If bridgeEnabled && autoRollDamage && To-Hit: dispatches MouseEvent('click', { shiftKey: isCrit })
        on sibling damage rollers, buffers results for up to 250ms, and bundles into one roll object
          │
          ▼  chrome.runtime.sendMessage({ action: 'SEND_ROLL', roll })
[Background Worker / Script] (background.js — single source of truth for masking, routing & session state)
  ├─ Verifies sender origin is still in sessionOrigins (blocks immediately on Disconnect)
  ├─ Applies showCreatureName, showActionName (preserving standard saves/checks/Initiative), and sendDescriptions
  └─ Resolves single targetObrTabId (prioritizing active GM /room/ tabs)
          │
          ▼  chrome.tabs.sendMessage(tab.id, { action: 'DISPATCH_ROLL', roll })
[Owlbear Rodeo Tab] (content-obr.js)
  ├─ Verifies isOwlbearGm() before dispatching
  ├─ Converts roll into Owl20-compatible rendered-roll payload + HTML card (default character fallback: "DM")
  └─ Clones detail with cloneInto() on Firefox and dispatches CustomEvent('Beyond20_Roll', { detail })
          │
          ▼
[Owl20 Extension] ──► PostMessages to Owl20 iframe ──► Renders in Owlbear Rodeo chat
```

---

## 2. File-by-File Breakdown

| File | Responsibility |
| --- | --- |
| `manifest.json` | Cross-browser MV3 config (`service_worker` + Firefox `background.scripts` & `browser_specific_settings.gecko`), `permissions` (`tabs`, `scripting`, `storage`), `host_permissions` (only `owlbear.rodeo`), and `optional_host_permissions` (`*://*/*`). |
| `statblock-reader.js` | Parses active statblocks (`#pagecontent`, `.ve-stats`, `.stats`), strips links/UI elements, and exposes `readCurrentStatblock`, `extractCleanStatblockText`, and `findStatblockActionDescription` (which calls `findStatblockContainer` + `parseSections` directly). |
| `content-roller.js` | Guards against double-injection (`window.__tinyExtInitialized`), checks structural DOM compatibility (`isCompatibleRollerPage`), reports `SOURCE_STATUS`, observes `.out-roll-item` rollbox entries, caches click context, triggers native damage rollers on To-Hit, strips DCs, and injects **Send to Owl20** buttons on condition cards. |
| `background.js` | MV3 background script & single source of truth for masking/redaction, single-table routing (`targetObrTabId`), toolbar icon state (`updateIconState`), `sessionOrigins` persistence (`chrome.storage.session`), F5 re-injection, and startup permission cleanup. |
| `content-obr.js` | Enforces GM-only gate (`isOwlbearGm`), translates rolls and conditions into Owl20-compatible `rendered-roll` JSON + HTML (boxed hover tooltips, inline damage, collapsible descriptions), and dispatches `Beyond20_Roll`. |
| `popup.html` / `popup.css` / `popup.js` | Toolbar switchboard UI showing the two-state `GM only` badge (Orange idle / Green active), `Active Table` selector (when 2+ OBR tabs are open), visibility/feature toggles, and **Source Page (Current Session)** Connect / Disconnect / End Session controls. |

---

## 3. Core Mechanics

### Session-Only Origins & Refresh Survival (`popup.js`, `background.js`, `content-roller.js`)
- **Zero Auto-Detection / Zero Disk Persistence:** Opening any local or hosted page does nothing until the user pastes its `http://` or `https://` URL into the popup and clicks **Connect**. No source URLs or origins are ever written to `chrome.storage.local` or `chrome.storage.sync`.
- **Session Storage (`chrome.storage.session`):** Connected origins are stored in `chrome.storage.session` as `{ origin, pattern, label, compatible }` entries so they survive MV3 service worker sleep and `F5` page refreshes during the active browser session, and clear automatically when the browser closes.
- **Re-Inject on Refresh:** `chrome.tabs.onUpdated` (`changeInfo.status === 'complete'`) checks `sessionOrigins` in `chrome.storage.session` and re-injects `['statblock-reader.js', 'content-roller.js']` only if the tab's origin is in `sessionOrigins`.
- **Instant Disconnect & GM-Only Banner (`"DM roller not connected"`):** Clicking **Disconnect** (or **End Session**) removes the origin from `chrome.storage.session`, sends `TINY_EXT_DISCONNECT` to matching tabs so `content-roller.js` tears down its listeners and resets `window.__tinyExtInitialized = false` immediately (no refresh required), revokes the permission via `chrome.permissions.remove`, and sends `TINY_EXT_ROLLER_STATUS` (`connected: false, isGm: true`). On confirmed GM Owlbear Rodeo tabs (`isOwlbearGm() === true`), `content-obr.js` renders a persistent top-center banner (`#FFFBEB` / `#D97706`) reminding the GM to connect a source and refresh Owlbear Rodeo and the statblock page; the banner stays pinned until a source connects (`connected: true`) or the GM dismisses it for the current page view via `×`, and remains completely inert for players.
- **Two-State `GM only` Badge:** `popup.js` listens to `chrome.storage.onChanged` (`session`) and `TINY_EXT_STATUS_UPDATE` so the `GM only` badge flips live between **Orange** (GM verified, no compatible source connected) and **Green** (GM verified, compatible source connected and ready).

### Roll Scraping & Native Auto-Damage (`content-roller.js`)
- **Click Caching:** `handleStatblockDiceClick` runs in the capture phase (`evt.isTrusted` guard ignores synthetic clicks). It identifies `d20` To-Hit, Recharge, and damage rollers, grabs adjacent damage types (`DAMAGE_TYPE_REGEX`), and locates sibling damage rollers (`findSiblingDamageRollers`, excluding `d20` and `Recharge` rollers).
- **Nat 20 Detection:** `parseRollItem` computes `isCrit` from the actual **kept** d20 die value (`!d.isDiscarded && d.dieVal === 20`), handling single d20s as well as Advantage (`2d20dl1` / `kh1`) and Disadvantage (`2d20dh1` / `kl1`).
- **Native Crit Trigger & Collection Buffer:** When `autoRollDamage` is `true` on a To-Hit roll with sibling damage rollers, `dispatchParsedRoll` opens a 250ms `autoRollCollector` buffer and dispatches `new MouseEvent('click', { bubbles: true, cancelable: true, shiftKey: Boolean(roll.isCrit) })` on each damage roller, bundling all resulting `.out-roll-item` entries into one payload.

### Statblock Parsing, Sanitization & Condition Cards (`statblock-reader.js`, `content-roller.js`)
- `extractCleanStatblockText` clones DOM nodes, removes hidden/UI-only elements (`.ve-hidden`, `.mon__btn-scale-cr`, `.rd__h-toggle`, buttons, `[aria-hidden="true"]`), strips `href`, `on*`, `data-vet*`, and `data-packed-dice` attributes, and preserves line breaks.
- `findStatblockActionDescription` calls `findStatblockContainer` and `parseSections` directly so attack clicks don't re-parse AC, HP, Speed, or ability scores.
- `stripDcsFromDescription` removes explicit DC numbers (`/\bDC\s*\d+\s*/gi`) from action descriptions when `sendDescriptions` is ON.
- `scanNodeForConditions` injects a `Send to Owl20` button (guarded by `data-owl20-injected="true"`) on condition pages and `.hwin` condition hover popups.

### Owl20 Payload Schema (`content-obr.js`)
- **Payload Fields:** Emits `action: 'rendered-roll'`, `character` (defaults to `"DM"` if missing), `title`, `whisper`, `html`, `description`, and `roll` (omitting any `avatar` / `charUrl` fields).
  - Combined attacks set `type: 'attack'`, `to-hit` / `to_hit`, `attack_rolls`, `damages`, `damage_rolls` (`[label, rollObj]` tuples), `damage-types` / `damage_types`, `attack-source`, and `range`.
  - Saving throws set `type: 'saving-throw'` and `save-ability` / `save_ability`.
- **Hover Tooltips:** `parseRollParts` extracts each die group (`amount`, `faces`, `formula`, `rolls: [{ roll, discarded, critical, critical_failure }]`) and numeric modifier from breakdown HTML (including `rll__max--muted` / `rll__min--muted` / `rll__dropped`). `buildTooltipBox` renders `.beyond20-tooltip` / `.beyond20-tooltip-content` with a top `.beyond20-roll-formula` box and `.beyond20-roll-die-result` boxes.
- **Inline Damage & Collapsible Descriptions:** Combined attacks render To-Hit inside `.beyond20-roll-cell` and each damage underneath as unboxed `.beyond20-roll-damage` inline text (`<b>Piercing Damage:</b> <total>`). Roll descriptions wrap the title in `<details><summary>...</summary>...</details>` (collapsed by default); when `sendDescriptions` is OFF, metadata (`attack-source`, `range`, `save-ability`) is omitted and `description` renders as blackout `REDACTED` bars.

---

## 4. State & Storage Keys

### `chrome.storage.local` (UI preferences only; zero URLs)
| Key | Default | Behavior |
| --- | --- | --- |
| `bridgeEnabled` | `true` | When `false`, pauses roll forwarding and condition sends. |
| `showCreatureName` | `false` | When `false`, replaces `character` with `"DM"` (in `background.js`). |
| `showActionName` | `false` | When `false`, masks custom action titles as `"Attack"`, `"Damage"`, `"Recharge"`, or `"Roll"` while preserving standard rolls (`Initiative`, saves, ability checks, and 18 skills via `isStandardRoll`). |
| `sendDescriptions` | `true` | When `false`, renders blackout `REDACTED` bars, omits `attackSource` / `range` / `saveAbility`, and disables condition sends. |
| `autoRollDamage` | `true` | When `false`, disables auto-clicking sibling damage rollers on To-Hit rolls. |

### `chrome.storage.session` (cleared on browser close)
| Key | Default | Purpose |
| --- | --- | --- |
| `targetObrTabId` | `null` | Selected Owlbear Rodeo target tab ID (for multi-room selection). |
| `sessionOrigins` | `[]` | Active user-connected source entries (`[{ origin, pattern, label, compatible }]`). |

---

## 5. Cross-Browser Manifest & Local Development

- **No Build Step:** Edit any `.js`, `.html`, `.css`, or `manifest.json` file directly.
- **Optional Host Permissions:** Source URLs are **not** hardcoded in `manifest.json`. Runtime access is requested on demand via `optional_host_permissions: ["*://*/*"]`.
- **Firefox MV3 Keys (`manifest.json`):**
  - `background.scripts: ["background.js"]` alongside `background.service_worker: "background.js"`
  - `browser_specific_settings.gecko.id`: `"tiny-extension@livingchronicles.local"`
  - `browser_specific_settings.gecko.strict_min_version`: `"121.0"`
  - `browser_specific_settings.gecko.data_collection_permissions`: `{ "required": ["none"] }`
- **Debug Logging:** Each JS file defines `const DEBUG = false;` at the top. Set `DEBUG = true` in the script(s) you want to inspect to enable `[Tiny Extension]` console logs (errors always log via `console.error`).
- **Reloading After Edits:** Open `chrome://extensions` / `vivaldi://extensions` (or `about:debugging` in Firefox), reload **Tiny Extension**, refresh Owlbear Rodeo, and reconnect your source page via the popup.
