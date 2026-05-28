<div align="center">

# 🗺️ MiniMap — AI Chat Navigator

**Navigate massive AI chats instantly, like a game HUD minimap.**  
Never lose your place in a long ChatGPT, Claude, or Perplexity conversation again.

![Version](https://img.shields.io/badge/version-1.0.0-00c3ff?style=for-the-badge)
![Manifest](https://img.shields.io/badge/Manifest-V3-00c3ff?style=for-the-badge)
![Platforms](https://img.shields.io/badge/Works%20on-ChatGPT%20%7C%20Claude%20%7C%20Perplexity-ff4444?style=for-the-badge)
![License](https://img.shields.io/badge/license-MIT-brightgreen?style=for-the-badge)

</div>

---

## 🎯 The Problem

You're deep in grind mode. You've had a 50-message conversation with ChatGPT, and you need to quickly refer back to something you asked earlier — but finding it means **endless scrolling**, breaking your flow, killing your momentum.

Sound familiar? That's exactly what MiniMap fixes.

---

## 💡 What is MiniMap?

MiniMap is a Chrome Extension that puts a **game-style HUD minimap** (think League of Legends bottom-right corner) onto any AI chat page. It gives you a **bird's-eye view of your entire conversation** so you can jump to any message in one click — no scrolling, no hunting, no flow-breaking.

```
Your 100-message ChatGPT chat  →  MiniMap shows it all  →  Click → teleport there instantly ✨
```

---

## ✨ Features

| Feature | Description |
|---|---|
| 🗺️ **Radar Blips View** | Collapsed minimap shows every message as a colored bar — cyan for you, red for AI |
| 📍 **Viewport Indicator** | A glowing box slides as you scroll, showing exactly where you are in the chat (just like LoL!) |
| 🔍 **Instant Search** | Expand the minimap and search through all your messages in real-time |
| ⚡ **One-Click Jump** | Click any message in the list → smooth scroll + neon flash on the target |
| 🔄 **Auto-Refresh** | MutationObserver watches the page — new messages appear in the minimap automatically |
| 🔁 **Manual Rescan** | Hit the ⟳ button any time to force a fresh scan of the page |
| 🖱️ **Fully Draggable** | Drag the minimap anywhere on screen — position is saved between sessions |
| 💾 **Position Memory** | Minimap remembers exactly where you placed it (uses localStorage) |
| 🌐 **Multi-Platform** | Works on ChatGPT, Claude, and Perplexity |

---

## 🖥️ Supported Platforms

| Platform | URL | Status |
|---|---|---|
| **ChatGPT** | `chatgpt.com` / `chat.openai.com` | ✅ Supported |
| **Claude** | `claude.ai` | ✅ Supported |
| **Perplexity** | `perplexity.ai` | ✅ Supported |

---

## 🎮 How It Looks

### Collapsed State *(default)*
A slim panel sits in the bottom-right corner:
- **Colored blips** — tiny horizontal bars representing every message in the chat
  - 🔵 **Cyan** = your messages
  - 🔴 **Red** = AI responses
- **Viewport box** — glowing rectangle that moves as you scroll
- **Last message preview** — your most recent question shown at the bottom

### Expanded State *(click to open)*
- Full scrollable **message list** with numbered entries (`#1`, `#2`, `#3`…)
- **Search bar** — type anything to instantly filter messages
- **Active highlight** — the message currently on your screen glows
- Click any item → **jump directly to it**

---

## 📦 Installation

> No npm, no build step, no store needed. It's a plain Chrome extension you load directly.

### Step 1 — Download the extension
Clone or download this repository to your computer:
```
mini_map/
├── manifest.json
├── content.js
├── minimap.css
└── icons/
    ├── icon16.png
    ├── icon48.png
    └── icon128.png
```

### Step 2 — Open Chrome Extensions
Navigate to:
```
chrome://extensions/
```

### Step 3 — Enable Developer Mode
Toggle **Developer Mode** ON in the top-right corner of the extensions page.

### Step 4 — Load the Extension
Click **"Load unpacked"** and select the `mini_map` folder.

### Step 5 — Start navigating! 🎉
Open [ChatGPT](https://chatgpt.com), [Claude](https://claude.ai), or [Perplexity](https://perplexity.ai) — the minimap will appear in the bottom-right corner automatically.

---

## 🕹️ Usage Guide

### Basic Controls

| Action | How to do it |
|---|---|
| **Expand** the minimap | Click anywhere on the collapsed minimap |
| **Collapse** it | Click the `⌄` button in the header |
| **Jump to a message** | Click any blip (collapsed) or any list item (expanded) |
| **Search messages** | Expand → type in the search bar |
| **Move** the minimap | Drag it by the header bar |
| **Force rescan** | Click the `⟳` button in the header |
| **Close** it | Click the `✕` button |

### Tips

- 💡 **Long chats not showing?** ChatGPT lazy-loads messages. Scroll down to load them, then hit `⟳` Rescan.
- 💡 **Switched to a new chat?** The minimap auto-resets and rescans the new conversation after ~2 seconds.
- 💡 **Moved the minimap?** Its position is saved — it'll be in the same spot next time you visit.
- 💡 **Flash not visible?** The neon cyan outline flashes on the target message for ~2 seconds after jumping.

---

## 🛠️ How It Works (Technical)

### Message Detection
MiniMap reads messages directly from the **rendered DOM** — no network interception needed.

It uses platform-specific CSS selectors:
```js
// ChatGPT
'article[data-testid^="conversation-turn"]'

// Claude
'[data-testid="human-turn"], [data-testid="ai-turn"]'

// Perplexity
'[data-testid^="query"], .break-words'
```

If the primary selector finds nothing (e.g. on older layouts), it falls back to broader selectors automatically.

### Smart Retry Scraping
On page load, MiniMap tries to scrape at **800ms → 2s → 4s → 8s** intervals — so even if ChatGPT takes a while to render an existing conversation, messages will eventually appear.

### Live Updates
A `MutationObserver` watches the page for DOM changes and rescans (debounced at 700ms) whenever new content appears — so messages added during streaming are picked up automatically.

### SPA Navigation
ChatGPT and Claude are single-page apps — they change URLs without full page reloads. MiniMap detects URL changes and resets + rescans the new conversation automatically.

---

## 📁 File Structure

```
mini_map/
│
├── manifest.json     ← Chrome Extension config (Manifest V3)
│                       Declares permissions, content script URLs,
│                       and icon paths
│
├── content.js        ← Main logic (injected into AI chat pages)
│                       Platform detection, DOM scraping,
│                       drag & drop, expand/collapse, jump-to-message
│
├── minimap.css       ← All styles
│                       Glassmorphism panel, neon HUD design,
│                       blips, animations, scrollbar
│
└── icons/
    ├── icon16.png    ← 16×16 toolbar icon
    ├── icon48.png    ← 48×48 extension card icon
    └── icon128.png   ← 128×128 Chrome Web Store icon
```

---

## 🎨 Design Philosophy

MiniMap is designed to feel like a **premium game HUD**:

- **Dark glassmorphism** — translucent dark panel with blur, so it never fully blocks content
- **Neon cyan** (`#00c3ff`) for your messages — feels active, important, *yours*
- **Neon red** (`#ff4444`) for AI responses — distinct, easy to differentiate at a glance
- **Radar pulse dot** — animated indicator that the extension is alive and listening
- **Scanline overlay** on the blip track — subtle CRT/radar aesthetic
- **Smooth animations** everywhere — expand, jump, highlight, drag

---

## 🤝 Contributing

Got ideas? Found a bug? PRs are welcome!

Some things that would make MiniMap even better:
- [ ] Support for more platforms (Gemini, Grok, etc.)
- [ ] Keyboard shortcut to toggle the minimap
- [ ] Click to jump + auto-collapse
- [ ] Option to show only your messages (filter AI out)
- [ ] Dark/light theme toggle

---

## 📄 License

MIT — do whatever you want with it. Attribution appreciated but not required.

---

<div align="center">

**Built for people who work fast and hate losing their place. Stay in grind mode. 🚀**

</div>
