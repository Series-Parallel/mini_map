/* ═══════════════════════════════════════════════════════════
   MiniMap - AI Chat Navigator | Content Script
   Supports: ChatGPT, Claude, Perplexity
   ═══════════════════════════════════════════════════════════ */

(function () {
  'use strict';

  // Prevent double injection on re-runs
  if (window.__miniMapInjected) return;
  window.__miniMapInjected = true;

  // ─────────────────────────────────────────────────────────
  //  Platform Configurations
  // ─────────────────────────────────────────────────────────
  const PLATFORMS = {
    chatgpt: {
      hostnames: ['chatgpt.com', 'chat.openai.com'],
      // Primary selector + broad fallbacks for different ChatGPT versions
      turnSelector: 'article[data-testid^="conversation-turn"]',
      // Fallback selectors tried if primary finds nothing
      fallbackSelectors: [
        '[data-message-author-role]',          // role divs directly
        '[class*="ConversationItem"]',          // older ChatGPT class names
        'main [class*="group"]'                // generic grouped turns
      ],
      getRole(el) {
        // If el itself has the role attr (fallback path)
        if (el.hasAttribute('data-message-author-role')) {
          return el.getAttribute('data-message-author-role');
        }
        const roleEl = el.querySelector('[data-message-author-role]');
        return roleEl ? roleEl.getAttribute('data-message-author-role') : null;
      },
      getText(el, role) {
        if (role === 'user') {
          // Try multiple selectors for user text
          const t = el.querySelector('.whitespace-pre-wrap, [data-message-author-role="user"] p, .text-base');
          return t ? t.innerText.trim() : el.innerText.trim();
        }
        // AI: try markdown containers
        const t = el.querySelector('.markdown, .prose, [class*="markdown"], [class*="prose"]');
        return t ? t.innerText.trim() : el.innerText.trim();
      }
    },
    claude: {
      hostnames: ['claude.ai'],
      turnSelector: '[data-testid="human-turn"], [data-testid="ai-turn"]',
      fallbackSelectors: [
        '.font-claude-message',
        '[class*="HumanTurn"], [class*="AiTurn"]'
      ],
      getRole(el) {
        const t = el.getAttribute('data-testid');
        if (t === 'human-turn') return 'user';
        if (t === 'ai-turn') return 'assistant';
        // Fallback: check class names
        if (el.className && /human|user/i.test(el.className)) return 'user';
        if (el.className && /ai|claude|assistant/i.test(el.className)) return 'assistant';
        return null;
      },
      getText(el) {
        const paras = el.querySelectorAll('p');
        if (paras.length) return Array.from(paras).map(p => p.innerText).join(' ').trim();
        return el.innerText.trim();
      }
    },
    perplexity: {
      hostnames: ['perplexity.ai', 'www.perplexity.ai'],
      turnSelector: '[data-testid^="query"], .break-words',
      fallbackSelectors: [
        '[class*="AnswerBody"]',
        '[class*="QueryText"]'
      ],
      getRole(el) {
        if (el.hasAttribute('data-testid')) return 'user';
        if (el.classList.contains('break-words') || el.closest('[class*="answer"], [class*="Answer"]')) return 'assistant';
        return null;
      },
      getText(el) {
        const t = el.querySelector('p, span, .prose');
        return t ? t.innerText.trim() : el.innerText.trim();
      }
    }
  };

  // ─────────────────────────────────────────────────────────
  //  State
  // ─────────────────────────────────────────────────────────
  let platform = null;          // { name, config }
  let messages = [];            // [{ id, role, text, element }]
  let isExpanded = false;
  let isDragging = false;
  let dragOffset = { x: 0, y: 0 };
  let domObserver = null;
  let scrapeTimer = null;
  let activeScrollTimer = null;

  // ─────────────────────────────────────────────────────────
  //  Platform Detection
  // ─────────────────────────────────────────────────────────
  function detectPlatform() {
    const host = window.location.hostname;
    for (const [name, config] of Object.entries(PLATFORMS)) {
      if (config.hostnames.some(h => host.includes(h))) {
        return { name, config };
      }
    }
    return null;
  }

  // ─────────────────────────────────────────────────────────
  //  Message Scraping
  // ─────────────────────────────────────────────────────────
  function scrapeMessages() {
    if (!platform) return;
    const { config } = platform;

    // Collect turns using primary selector
    let turns = [];
    const primarySelectors = config.turnSelector.split(',').map(s => s.trim());
    primarySelectors.forEach(sel => {
      try { turns.push(...Array.from(document.querySelectorAll(sel))); } catch (_) {}
    });

    // If primary found nothing, try fallback selectors
    if (turns.length === 0 && config.fallbackSelectors) {
      for (const sel of config.fallbackSelectors) {
        try {
          const found = Array.from(document.querySelectorAll(sel));
          if (found.length > 0) { turns = found; break; }
        } catch (_) {}
      }
    }

    // Sort by DOM document order
    turns.sort((a, b) => {
      const pos = a.compareDocumentPosition(b);
      if (pos & Node.DOCUMENT_POSITION_FOLLOWING) return -1;
      if (pos & Node.DOCUMENT_POSITION_PRECEDING) return 1;
      return 0;
    });

    // Deduplicate nested elements (keep outermost)
    turns = turns.filter((el, _, arr) =>
      !arr.some(other => other !== el && other.contains(el))
    );

    const newMessages = [];
    turns.forEach((turn, index) => {
      const role = config.getRole(turn);
      if (!role || (role !== 'user' && role !== 'assistant')) return;

      const rawText = config.getText(turn, role);
      if (!rawText || rawText.length < 2) return;

      newMessages.push({
        id: `mm-msg-${index}`,
        role,
        text: rawText.substring(0, 600),
        element: turn
      });
    });

    messages = newMessages;
    renderAll();
    return messages.length;
  }

  // Debounced scrape for MutationObserver
  function scheduleScrape(delay = 600) {
    clearTimeout(scrapeTimer);
    scrapeTimer = setTimeout(scrapeMessages, delay);
  }

  // Multi-retry scrape — fires at 1s, 2s, 4s, 8s after call.
  // Stops retrying once messages are found.
  function scrapeWithRetry() {
    const delays = [800, 2000, 4000, 8000];
    let attempt = 0;

    const tryOnce = () => {
      const found = scrapeMessages();
      attempt++;
      if (found === 0 && attempt < delays.length) {
        setTimeout(tryOnce, delays[attempt]);
      } else {
        // Done — show how many we found in the rescan button tooltip
        const btn = document.getElementById('mm-rescan-btn');
        if (btn) btn.title = `Rescan (${found} messages found)`;
      }
    };

    setTimeout(tryOnce, delays[0]);
  }

  // ─────────────────────────────────────────────────────────
  //  MutationObserver
  // ─────────────────────────────────────────────────────────
  function startObserving() {
    if (domObserver) domObserver.disconnect();
    domObserver = new MutationObserver(() => scheduleScrape(700));
    domObserver.observe(document.body, { childList: true, subtree: true });
  }

  // ─────────────────────────────────────────────────────────
  //  Build the Minimap Widget DOM
  // ─────────────────────────────────────────────────────────
  function buildWidget() {
    const old = document.getElementById('mm-container');
    if (old) old.remove();

    const el = document.createElement('div');
    el.id = 'mm-container';
    el.className = 'mm-collapsed';
    el.setAttribute('role', 'complementary');
    el.setAttribute('aria-label', 'MiniMap Chat Navigator');

    el.innerHTML = `
      <!-- ── Header / drag handle ── -->
      <div id="mm-header">
        <div id="mm-title">
          <span class="mm-radar-pulse" aria-hidden="true"></span>
          <span class="mm-title-text">MINI<span class="mm-title-accent">MAP</span></span>
        </div>
        <div id="mm-controls">
          <button id="mm-rescan-btn" title="Rescan chat messages" aria-label="Rescan messages">⟳</button>
          <button id="mm-toggle-btn" title="Expand / Collapse" aria-label="Toggle MiniMap">⌃</button>
          <button id="mm-close-btn" title="Close MiniMap" aria-label="Close MiniMap">✕</button>
        </div>
      </div>

      <!-- ── Collapsed view: radar blips ── -->
      <div id="mm-mini-view" title="Click to expand">
        <div id="mm-blips-track">
          <div id="mm-blips"></div>
          <div id="mm-viewport-box" aria-hidden="true"></div>
        </div>
        <div id="mm-legend">
          <div class="mm-legend-item">
            <span class="mm-legend-dot mm-legend-dot-user"></span>You
          </div>
          <div class="mm-legend-item">
            <span class="mm-legend-dot mm-legend-dot-ai"></span>AI
          </div>
        </div>
        <div id="mm-last-msg">
          <span class="mm-last-role">YOU</span>
          <span id="mm-last-text">Scanning…</span>
        </div>
      </div>

      <!-- ── Expanded view: message list ── -->
      <div id="mm-expanded-view" aria-live="polite">
        <div id="mm-search-bar">
          <input id="mm-search" type="search" placeholder="🔍 Search your messages…" autocomplete="off" />
        </div>
        <div id="mm-msg-list" role="list"></div>
        <div id="mm-footer">
          <span id="mm-msg-count">Scanning…</span>
          <span class="mm-platform-badge" id="mm-platform-name"></span>
        </div>
      </div>
    `;

    document.body.appendChild(el);

    // Restore last saved position
    restorePosition(el);

    // Platform badge
    const badge = el.querySelector('#mm-platform-name');
    if (badge && platform) badge.textContent = platform.name.toUpperCase();

    attachEventListeners(el);
    return el;
  }

  // ─────────────────────────────────────────────────────────
  //  Position Persistence
  // ─────────────────────────────────────────────────────────
  function savePosition(el) {
    try {
      const rect = el.getBoundingClientRect();
      localStorage.setItem('mm-pos', JSON.stringify({ left: rect.left, top: rect.top }));
    } catch (_) {}
  }

  function restorePosition(el) {
    try {
      const saved = localStorage.getItem('mm-pos');
      if (!saved) return;
      const pos = JSON.parse(saved);
      // Clamp to viewport
      const w = el.offsetWidth || 230;
      const h = el.offsetHeight || 150;
      const maxLeft = window.innerWidth - w;
      const maxTop = window.innerHeight - h;
      const left = Math.max(0, Math.min(pos.left, maxLeft));
      const top = Math.max(0, Math.min(pos.top, maxTop));
      el.style.right = 'auto';
      el.style.bottom = 'auto';
      el.style.left = left + 'px';
      el.style.top = top + 'px';
    } catch (_) {}
  }

  // ─────────────────────────────────────────────────────────
  //  Event Listeners
  // ─────────────────────────────────────────────────────────
  function attachEventListeners(container) {
    const header      = container.querySelector('#mm-header');
    const toggleBtn   = container.querySelector('#mm-toggle-btn');
    const closeBtn    = container.querySelector('#mm-close-btn');
    const rescanBtn   = container.querySelector('#mm-rescan-btn');
    const miniView    = container.querySelector('#mm-mini-view');
    const searchInput = container.querySelector('#mm-search');

    // ── Expand/collapse ──
    toggleBtn.addEventListener('click', e => { e.stopPropagation(); toggleExpand(); });
    miniView.addEventListener('click', () => { if (!isExpanded) toggleExpand(); });

    // ── Rescan button ──
    rescanBtn.addEventListener('click', e => {
      e.stopPropagation();
      // Spin animation
      rescanBtn.classList.add('mm-spinning');
      rescanBtn.disabled = true;
      const found = scrapeMessages();
      setTimeout(() => {
        rescanBtn.classList.remove('mm-spinning');
        rescanBtn.disabled = false;
        rescanBtn.title = found > 0
          ? `Rescan — found ${found} messages`
          : 'Rescan (scroll down to load more messages, then rescan)';
      }, 700);
    });

    // ── Close ──
    closeBtn.addEventListener('click', e => {
      e.stopPropagation();
      container.style.display = 'none';
    });

    // ── Drag ──
    header.addEventListener('mousedown', onDragStart);

    // ── Search ──
    searchInput.addEventListener('input', e => renderMsgList(e.target.value.trim()));

    // ── Scroll tracking ──
    const onScroll = () => {
      clearTimeout(activeScrollTimer);
      activeScrollTimer = setTimeout(() => {
        updateViewportBox();
        highlightActiveMsg();
      }, 60);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    document.addEventListener('scroll', onScroll, { passive: true, capture: true });
  }

  // ─────────────────────────────────────────────────────────
  //  Drag Logic
  // ─────────────────────────────────────────────────────────
  function onDragStart(e) {
    if (e.target.closest('button')) return;
    e.preventDefault();

    const container = document.getElementById('mm-container');
    const rect = container.getBoundingClientRect();
    dragOffset.x = e.clientX - rect.left;
    dragOffset.y = e.clientY - rect.top;
    isDragging = true;
    container.classList.add('mm-dragging');

    const onMove = e => {
      if (!isDragging) return;
      const newLeft = Math.max(0, Math.min(e.clientX - dragOffset.x, window.innerWidth - container.offsetWidth));
      const newTop  = Math.max(0, Math.min(e.clientY - dragOffset.y, window.innerHeight - container.offsetHeight));
      container.style.left   = newLeft + 'px';
      container.style.top    = newTop + 'px';
      container.style.right  = 'auto';
      container.style.bottom = 'auto';
    };

    const onUp = () => {
      isDragging = false;
      container.classList.remove('mm-dragging');
      savePosition(container);
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
    };

    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  }

  // ─────────────────────────────────────────────────────────
  //  Toggle Expand / Collapse
  // ─────────────────────────────────────────────────────────
  function toggleExpand() {
    isExpanded = !isExpanded;
    const container = document.getElementById('mm-container');
    const toggleBtn = document.getElementById('mm-toggle-btn');
    if (!container) return;

    if (isExpanded) {
      container.classList.remove('mm-collapsed');
      container.classList.add('mm-expanded');
      toggleBtn.textContent = '⌄';
      toggleBtn.title = 'Collapse';
      renderMsgList();
    } else {
      container.classList.remove('mm-expanded');
      container.classList.add('mm-collapsed');
      toggleBtn.textContent = '⌃';
      toggleBtn.title = 'Expand';
    }

    // Re-clamp position after size change
    setTimeout(() => {
      const c = document.getElementById('mm-container');
      if (!c) return;
      const rect = c.getBoundingClientRect();
      if (rect.right > window.innerWidth) {
        c.style.left = Math.max(0, window.innerWidth - c.offsetWidth) + 'px';
      }
      if (rect.bottom > window.innerHeight) {
        c.style.top = Math.max(0, window.innerHeight - c.offsetHeight) + 'px';
      }
    }, 360);
  }

  // ─────────────────────────────────────────────────────────
  //  Render: Main entry point
  // ─────────────────────────────────────────────────────────
  function renderAll() {
    renderBlips();
    updateLastMessage();
    updateViewportBox();
    updateFooterCount();
    if (isExpanded) renderMsgList(currentSearch());
    highlightActiveMsg();
  }

  function currentSearch() {
    const inp = document.getElementById('mm-search');
    return inp ? inp.value.trim() : '';
  }

  // ─────────────────────────────────────────────────────────
  //  Render: Blips (collapsed radar view)
  // ─────────────────────────────────────────────────────────
  function renderBlips() {
    const container = document.getElementById('mm-blips');
    if (!container) return;
    container.innerHTML = '';

    if (messages.length === 0) {
      container.innerHTML = '<div class="mm-no-msgs">No messages yet</div>';
      return;
    }

    messages.forEach((msg, i) => {
      const blip = document.createElement('div');
      blip.className = `mm-blip mm-blip-${msg.role}`;
      // Width proportional to message length (20% – 95%)
      const pct = Math.min(95, Math.max(20, (msg.text.length / 600) * 100));
      blip.style.width = pct + '%';
      blip.dataset.msgIndex = i;
      blip.title = msg.text.substring(0, 80);
      blip.addEventListener('click', e => {
        e.stopPropagation();
        jumpToMessage(i);
      });
      container.appendChild(blip);
    });
  }

  // ─────────────────────────────────────────────────────────
  //  Render: Expanded message list
  // ─────────────────────────────────────────────────────────
  function renderMsgList(filter = '') {
    const list = document.getElementById('mm-msg-list');
    if (!list) return;
    list.innerHTML = '';

    const lc = filter.toLowerCase();
    const filtered = filter
      ? messages.filter(m => m.text.toLowerCase().includes(lc))
      : messages;

    if (filtered.length === 0) {
      list.innerHTML = `
        <div class="mm-empty">
          <span class="mm-empty-icon">${filter ? '🔍' : '💬'}</span>
          ${filter ? 'No messages match your search.' : 'Start chatting — your messages will appear here!'}
        </div>`;
      return;
    }

    filtered.forEach(msg => {
      const originalIndex = messages.indexOf(msg);
      const item = document.createElement('div');
      item.className = `mm-msg-item mm-msg-${msg.role}`;
      item.dataset.index = originalIndex;
      item.setAttribute('role', 'listitem');
      item.setAttribute('aria-label', `${msg.role === 'user' ? 'Your message' : 'AI response'}: ${msg.text.substring(0, 60)}`);

      const preview = msg.text.substring(0, 130) + (msg.text.length > 130 ? '…' : '');
      const badge   = msg.role === 'user' ? '👤 YOU' : '🤖 AI';

      item.innerHTML = `
        <div class="mm-msg-role-badge">${badge}</div>
        <span class="mm-msg-num">#${originalIndex + 1}</span>
        <div class="mm-msg-preview">${escapeHtml(preview)}</div>
      `;

      item.addEventListener('click', () => jumpToMessage(originalIndex));
      list.appendChild(item);
    });

    highlightActiveMsg();
  }

  // ─────────────────────────────────────────────────────────
  //  Render: Last message preview (collapsed footer)
  // ─────────────────────────────────────────────────────────
  function updateLastMessage() {
    const textEl = document.getElementById('mm-last-text');
    if (!textEl) return;

    const userMsgs = messages.filter(m => m.role === 'user');
    if (userMsgs.length === 0) {
      textEl.textContent = 'Start chatting…';
      return;
    }
    const last = userMsgs[userMsgs.length - 1];
    textEl.textContent = last.text.substring(0, 90) + (last.text.length > 90 ? '…' : '');
  }

  // ─────────────────────────────────────────────────────────
  //  Render: Footer count
  // ─────────────────────────────────────────────────────────
  function updateFooterCount() {
    const el = document.getElementById('mm-msg-count');
    if (!el) return;
    const you = messages.filter(m => m.role === 'user').length;
    el.textContent = `${you} questions · ${messages.length} total`;
  }

  // ─────────────────────────────────────────────────────────
  //  Viewport box (the white rectangle in LoL minimap)
  // ─────────────────────────────────────────────────────────
  function updateViewportBox() {
    const track = document.getElementById('mm-blips-track');
    const box   = document.getElementById('mm-viewport-box');
    if (!track || !box || messages.length === 0) return;

    const docH   = document.documentElement.scrollHeight;
    const winH   = window.innerHeight;
    const scrollY = window.scrollY || document.documentElement.scrollTop;

    const trackH   = track.clientHeight;
    const ratio     = winH / docH;
    const boxH      = Math.max(8, ratio * trackH);
    const scrollRatio = docH > winH ? scrollY / (docH - winH) : 0;
    const boxTop    = scrollRatio * (trackH - boxH);

    box.style.height = boxH + 'px';
    box.style.top    = boxTop + 'px';
  }

  // ─────────────────────────────────────────────────────────
  //  Highlight the message currently in view
  // ─────────────────────────────────────────────────────────
  function highlightActiveMsg() {
    if (messages.length === 0) return;

    const scrollMid = (window.scrollY || 0) + window.innerHeight / 2;
    let bestIdx = 0;
    let bestDist = Infinity;

    messages.forEach((msg, i) => {
      if (!msg.element) return;
      const rect = msg.element.getBoundingClientRect();
      const elMid = (window.scrollY || 0) + rect.top + rect.height / 2;
      const dist = Math.abs(elMid - scrollMid);
      if (dist < bestDist) { bestDist = dist; bestIdx = i; }
    });

    // Update blips
    document.querySelectorAll('.mm-blip').forEach(b => {
      b.classList.toggle('mm-blip-active', parseInt(b.dataset.msgIndex) === bestIdx);
    });

    // Update list items
    document.querySelectorAll('.mm-msg-item').forEach(item => {
      item.classList.toggle('mm-msg-active', parseInt(item.dataset.index) === bestIdx);
    });
  }

  // ─────────────────────────────────────────────────────────
  //  Jump to a message
  // ─────────────────────────────────────────────────────────
  function jumpToMessage(index) {
    const msg = messages[index];
    if (!msg || !msg.element) return;
    msg.element.scrollIntoView({ behavior: 'smooth', block: 'center' });
    // Neon flash
    msg.element.classList.remove('mm-highlight-flash');
    void msg.element.offsetWidth; // force reflow
    msg.element.classList.add('mm-highlight-flash');
    setTimeout(() => msg.element.classList.remove('mm-highlight-flash'), 2400);
  }

  // ─────────────────────────────────────────────────────────
  //  Utilities
  // ─────────────────────────────────────────────────────────
  function escapeHtml(str) {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // ─────────────────────────────────────────────────────────
  //  SPA Navigation Detection (ChatGPT, Claude change URL
  //  without full page reload)
  // ─────────────────────────────────────────────────────────
  let lastUrl = location.href;
  new MutationObserver(() => {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      messages = [];
      renderAll();
      // Wait for new chat to load then re-scrape
      setTimeout(() => {
        scrapeMessages();
        startObserving();
      }, 2500);
    }
  }).observe(document.documentElement, { subtree: true, childList: true });

  // ─────────────────────────────────────────────────────────
  //  Init
  // ─────────────────────────────────────────────────────────
  function init() {
    platform = detectPlatform();
    if (!platform) return; // not on a supported site

    const tryBoot = () => {
      buildWidget();
      // Start observing immediately so new messages are caught
      startObserving();
      // Multi-retry scrape: tries at 800ms, 2s, 4s, 8s
      // This handles existing chats that are already rendered
      scrapeWithRetry();
    };

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', tryBoot);
    } else {
      tryBoot();
    }
  }

  init();

})();
