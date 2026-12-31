/**
 * Enterprise Central AI Assistant â€” Reusable Shadow DOM Web Component
 * Integrated from enterprise_ai_assistance (apps/ai-widget/src/assistant.ts)
 */
export class EnterpriseAiAssistantElement extends HTMLElement {
  private root: ShadowRoot;
  private isOpen = false;
  private isLoading = false;
  private hasGreeted = false;
  private showFaqDrawer = false;
  private faqTopics: Array<{ id: string; title: string }> = [];
  private faqItems: Array<{ id: string; topicId: string; question: string; answer: string }> = [];
  private faqsLoaded = false;
  private token: string | null = null;
  private conversationId: string | null = null;
  private typingTimer: number | null = null;
  private messages: Array<{
    role: 'USER' | 'ASSISTANT';
    text: string;
    isTyping?: boolean;
    citations?: Array<{ title: string; page?: number; section?: string }>;
    navs?: Array<{ title: string; route: string; fullUrl?: string }>;
  }> = [];

  static get observedAttributes() {
    return ['application-code', 'api-base', 'current-route', 'current-menu-code'];
  }

  constructor() {
    super();
    this.root = this.attachShadow({ mode: 'open' });
  }

  connectedCallback() {
    this.render();
    window.addEventListener('enterprise-ai:token-updated', (ev: Event) => {
      const detail = (ev as CustomEvent<{ token: string }>).detail;
      if (detail?.token) {
        this.token = detail.token;
      }
    });
  }

  private get appCode(): string {
    return (this.getAttribute('application-code') || 'GLOBAL').toUpperCase();
  }

  private get apiBase(): string {
    return (this.getAttribute('api-base') || '/api/v1').replace(/\/$/, '');
  }

  private async ensureSession(): Promise<string> {
    if (this.token) return this.token;
    const resp = await fetch(`${this.apiBase}/auth/public/session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ applicationCode: this.appCode }),
    });
    if (!resp.ok) {
      throw new Error('Ø¯Ø³ØªØ±Ø³ÛŒ Ø¹Ù…ÙˆÙ…ÛŒ Ø¨Ø±Ø§ÛŒ Ø§ÛŒÙ† Ø³Ø§Ù…Ø§Ù†Ù‡ ÙØ¹Ø§Ù„ Ù†ÛŒØ³Øª ÛŒØ§ Ù†ÛŒØ§Ø² Ø¨Ù‡ ÙˆØ±ÙˆØ¯ Ø¯Ø§Ø±ÛŒØ¯.');
    }
    const data = (await resp.json()) as { token: string };
    this.token = data.token;
    return this.token;
  }

  private async loadFaqs() {
    if (this.faqsLoaded) return;
    try {
      const resp = await fetch(`${this.apiBase}/faq/public?applicationCode=${encodeURIComponent(this.appCode)}`);
      if (resp.ok) {
        const data = (await resp.json()) as {
          topics?: Array<{ id: string; title: string }>;
          items?: Array<{ id: string; topicId: string; question: string; answer: string }>;
        };
        this.faqTopics = data.topics ?? [];
        this.faqItems = data.items ?? [];
        this.faqsLoaded = true;
      }
    } catch {
      // ignore FAQ fetch errors silently
    }
  }

  private get hostFont(): string {
    try {
      return getComputedStyle(document.body).fontFamily || 'yekanbakh, Vazirmatn, Tahoma, sans-serif';
    } catch {
      return 'yekanbakh, Vazirmatn, Tahoma, sans-serif';
    }
  }

  private typewriteMessage(
    fullText: string,
    citations?: Array<{ title: string; page?: number; section?: string }>,
    navs?: Array<{ title: string; route: string; fullUrl?: string }>,
  ) {
    if (this.typingTimer !== null) {
      window.clearInterval(this.typingTimer);
      this.typingTimer = null;
    }
    const chars = Array.from(fullText);
    const msgIdx = this.messages.length;
    this.messages.push({
      role: 'ASSISTANT',
      text: '',
      isTyping: true,
      citations,
      navs,
    });
    this.render();

    let pos = 0;
    const chunkSize = 2;
    this.typingTimer = window.setInterval(() => {
      if (pos >= chars.length) {
        if (this.typingTimer !== null) {
          window.clearInterval(this.typingTimer);
          this.typingTimer = null;
        }
        if (this.messages[msgIdx]) {
          this.messages[msgIdx].isTyping = false;
        }
        this.render();
        return;
      }
      this.messages[msgIdx].text += chars.slice(pos, pos + chunkSize).join('');
      pos += chunkSize;
      const msgEl = this.root.querySelector(`[data-msg-idx="${msgIdx}"] .msg-body`);
      if (msgEl) {
        msgEl.textContent = this.messages[msgIdx].text;
        const box = this.root.querySelector('.messages');
        if (box) box.scrollTop = box.scrollHeight;
      } else {
        this.render();
      }
    }, 16);
  }

  private async sendMessage(text: string) {
    if (!text.trim() || this.isLoading) return;
    this.showFaqDrawer = false;
    this.messages.push({ role: 'USER', text });
    this.isLoading = true;
    this.render();

    try {
      const authToken = await this.ensureSession();
      const resp = await fetch(`${this.apiBase}/chat/message`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          conversationId: this.conversationId,
          message: text,
          context: {
            applicationCode: this.appCode,
            currentRoute: this.getAttribute('current-route') || window.location.pathname,
            currentMenuCode: this.getAttribute('current-menu-code') || undefined,
            pageTitle: document.title,
            locale: 'fa-IR',
          },
        }),
      });

      if (!resp.ok) {
        throw new Error(`Ø®Ø·Ø§ Ø¯Ø± Ø§Ø±ØªØ¨Ø§Ø· Ø¨Ø§ Ø¯Ø³ØªÛŒØ§Ø± (${resp.status})`);
      }

      const data = await resp.json();
      this.conversationId = data.conversationId;
      this.isLoading = false;
      this.typewriteMessage(data.answer || '', data.citations, data.navigationSuggestions);
      return;
    } catch (err) {
      this.isLoading = false;
      this.typewriteMessage(err instanceof Error ? err.message : 'Ø®Ø·Ø§ÛŒ ØºÛŒØ±Ù…Ù†ØªØ¸Ø±Ù‡ Ø±Ø® Ø¯Ø§Ø¯.');
      return;
    }
  }

  private render() {
    const font = this.hostFont;
    this.root.innerHTML = `
      <style>
        :host { display: block; font-family: ${font}; direction: rtl; }
        .panel, .fab, .messages, .msg, .msg-body, .faq-bar, .faq-drawer, .faq-q-btn, input, button {
          font-family: ${font};
          direction: rtl;
        }
        .fab {
          position: fixed; bottom: 24px; left: 24px; z-index: 99999;
          width: 62px; height: 62px; border-radius: 50%; border: 2px solid rgba(147, 197, 253, 0.45); cursor: pointer;
          background: radial-gradient(circle at 30% 25%, #2563eb, #1e3a8a 58%, #0f172a 100%);
          color: #fff; padding: 0;
          box-shadow: 0 12px 28px rgba(15, 23, 42, 0.36), 0 0 0 4px rgba(37, 99, 235, 0.14);
          display: flex; align-items: center; justify-content: center;
          transition: transform 0.25s cubic-bezier(0.34, 1.56, 0.64, 1), box-shadow 0.25s ease, border-color 0.25s ease;
          animation: aiFloat 3.6s ease-in-out infinite;
          overflow: visible;
        }
        .fab:hover,
        .fab:focus-visible,
        .fab.is-awake {
          transform: translateY(-3px) scale(1.07);
          border-color: rgba(125, 211, 252, 0.9);
          box-shadow: 0 16px 34px rgba(29, 78, 216, 0.45), 0 0 0 6px rgba(56, 189, 248, 0.2);
          outline: none;
        }
        .bot-svg {
          width: 40px;
          height: 40px;
          display: block;
          overflow: visible;
        }
        /* Sleeping state (default) */
        .eyes-sleep {
          opacity: 1;
          transition: opacity 0.2s ease;
        }
        .zzz {
          opacity: 0.9;
          animation: zzzFloat 2.4s ease-in-out infinite;
        }
        .eyes-awake {
          opacity: 0;
          transition: opacity 0.2s ease;
        }
        .eye-lid {
          transform-box: fill-box;
          transform-origin: center;
        }
        /* Awake state on hover, touch, focus, or open panel */
        .fab:hover .eyes-sleep,
        .fab:focus-visible .eyes-sleep,
        .fab.is-awake .eyes-sleep,
        .fab:hover .zzz,
        .fab:focus-visible .zzz,
        .fab.is-awake .zzz {
          opacity: 0;
        }
        .fab:hover .eyes-awake,
        .fab:focus-visible .eyes-awake,
        .fab.is-awake .eyes-awake {
          opacity: 1;
        }
        .fab:hover .eye-lid,
        .fab:focus-visible .eye-lid,
        .fab.is-awake .eye-lid {
          animation: aiBlink 3.8s infinite;
        }
        @keyframes aiBlink {
          0%, 44%, 48%, 92%, 96%, 100% {
            transform: scaleY(1);
          }
          46%, 94% {
            transform: scaleY(0.08);
          }
        }
        @keyframes aiFloat {
          0%, 100% { transform: translateY(0); }
          50% { transform: translateY(-3px); }
        }
        @keyframes zzzFloat {
          0%, 100% { transform: translate(0, 0) scale(0.92); opacity: 0.45; }
          50% { transform: translate(-2px, -3px) scale(1.05); opacity: 1; }
        }
        .panel {
          position: fixed; bottom: 92px; left: 24px; z-index: 99999;
          width: min(390px, calc(100vw - 32px)); height: 520px;
          background: #ffffff; border-radius: 16px; border: 1px solid #e2e8f0;
          box-shadow: 0 20px 45px rgba(15,23,42,0.22); display: ${this.isOpen ? 'flex' : 'none'};
          flex-direction: column; overflow: hidden;
        }
        .header {
          background: linear-gradient(135deg, #0f172a, #1e3a8a); color: #f8fafc; padding: 13px 16px;
          display: flex; justify-content: space-between; align-items: center; font-size: 14px; font-weight: 600;
        }
        .header-left { display: flex; align-items: center; gap: 8px; }
        .badge { background: rgba(255,255,255,0.16); padding: 2px 8px; border-radius: 999px; font-size: 11px; }
        .close-btn { background: transparent; border: none; color: #cbd5e1; cursor: pointer; font-size: 16px; padding: 2px 6px; }
        .close-btn:hover { color: #ffffff; }
        .messages { flex: 1; padding: 14px; overflow-y: auto; background: #f8fafc; display: flex; flex-direction: column; gap: 10px; }
        .msg { max-width: 85%; padding: 10px 12px; border-radius: 12px; font-size: 13px; line-height: 1.75; text-align: right; unicode-bidi: plaintext; }
        .msg-body { white-space: pre-wrap; unicode-bidi: plaintext; }
        .msg.user { align-self: flex-start; background: #1d4ed8; color: #fff; }
        .msg.assistant { align-self: flex-end; background: #fff; color: #0f172a; border: 1px solid #e2e8f0; }
        .cites, .navs { margin-top: 8px; padding-top: 6px; border-top: 1px dashed #cbd5e1; font-size: 11px; }
        .nav-btn {
          display: inline-block; margin: 4px 0 0 4px; padding: 4px 9px; border-radius: 6px;
          background: #eff6ff; color: #1d4ed8; text-decoration: none; border: 1px solid #bfdbfe; cursor: pointer;
          font-family: inherit; font-size: 11px;
        }
        .nav-btn:hover { background: #dbeafe; }
        .footer { display: flex; gap: 8px; padding: 10px; background: #fff; border-top: 1px solid #e2e8f0; }
        .faq-bar { display: flex; justify-content: space-between; align-items: center; padding: 6px 12px; background: #f1f5f9; border-bottom: 1px solid #e2e8f0; font-size: 12px; }
        .faq-toggle { background: #fff; border: 1px solid #cbd5e1; color: #1e3a8a; border-radius: 999px; padding: 3px 10px; cursor: pointer; font-family: inherit; font-size: 11px; font-weight: 600; }
        .faq-toggle:hover { background: #eff6ff; border-color: #93c5fd; }
        .faq-drawer { max-height: 240px; overflow-y: auto; padding: 10px 12px; background: #fff; border-bottom: 1px solid #e2e8f0; }
        .faq-table { width: 100%; border-collapse: collapse; font-size: 11.5px; }
        .faq-table th { background: #eff6ff; color: #1e3a8a; text-align: right; padding: 6px 8px; border-bottom: 1px solid #bfdbfe; position: sticky; top: 0; }
        .faq-table td { padding: 7px 8px; border-bottom: 1px solid #f1f5f9; vertical-align: top; color: #0f172a; line-height: 1.55; }
        .faq-table tr.faq-q-btn { display: table-row; width: auto; background: #fff; border: none; border-radius: 0; padding: 0; margin: 0; cursor: pointer; }
        .faq-table tr.faq-q-btn:hover td { background: #f8fafc; }
        .faq-topic { display: inline-block; font-size: 10px; font-weight: 700; color: #1d4ed8; background: #eff6ff; padding: 2px 6px; border-radius: 999px; }
        .typing-cursor { display: inline-block; margin-right: 2px; color: #2563eb; animation: blinkCursor 0.8s steps(2, start) infinite; }
        @keyframes blinkCursor { 0%, 100% { opacity: 1; } 50% { opacity: 0; } }
        input { flex: 1; padding: 9px 12px; border: 1px solid #cbd5e1; border-radius: 8px; font-family: inherit; font-size: 13px; }
        .send { background: #1d4ed8; color: #fff; border: none; border-radius: 8px; padding: 0 14px; cursor: pointer; font-family: inherit; font-size: 13px; }
        .send:disabled { opacity: 0.6; cursor: not-allowed; }
      </style>
      <button class="fab ${this.isOpen ? 'is-awake' : ''}" type="button" aria-label="Ø¯Ø³ØªÛŒØ§Ø± Ù‡ÙˆØ´Ù…Ù†Ø¯ Ø³Ø§Ø²Ù…Ø§Ù†ÛŒ" title="Ø¯Ø³ØªÛŒØ§Ø± Ù‡ÙˆØ´Ù…Ù†Ø¯ Ø­Ø¶ÙˆØ±ÛŒÙ†Ùˆ">
        <svg class="bot-svg" viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
          <!-- Antenna -->
          <line x1="24" y1="6" x2="24" y2="11" stroke="#93C5FD" stroke-width="2.4" stroke-linecap="round"/>
          <circle cx="24" cy="5" r="2.6" fill="#38BDF8"/>
          <!-- Side Ear Pods -->
          <rect x="5" y="21" width="4" height="10" rx="2" fill="#60A5FA"/>
          <rect x="39" y="21" width="4" height="10" rx="2" fill="#60A5FA"/>
          <!-- Head -->
          <rect x="9" y="11" width="30" height="26" rx="11" fill="#F8FAFC" stroke="#BFDBFE" stroke-width="1.6"/>
          <!-- Visor Screen -->
          <rect x="13" y="17" width="22" height="13" rx="6" fill="#0F172A"/>
          <!-- Rosy Cheeks -->
          <circle cx="14.5" cy="32" r="2" fill="#93C5FD" opacity="0.7"/>
          <circle cx="33.5" cy="32" r="2" fill="#93C5FD" opacity="0.7"/>
          <!-- Smile -->
          <path d="M21 32.5C22.2 33.8 25.8 33.8 27 32.5" stroke="#3B82F6" stroke-width="1.8" stroke-linecap="round"/>
          <!-- Sleeping Eyes (closed curved lines) -->
          <g class="eyes-sleep">
            <path d="M16.5 23.5C17.5 25 19.5 25 20.5 23.5" stroke="#7DD3FC" stroke-width="2.1" stroke-linecap="round"/>
            <path d="M27.5 23.5C28.5 25 30.5 25 31.5 23.5" stroke="#7DD3FC" stroke-width="2.1" stroke-linecap="round"/>
          </g>
          <!-- Sleep Zzz -->
          <g class="zzz">
            <text x="36" y="12" fill="#BAE6FD" font-size="8" font-weight="700" font-family="sans-serif">z</text>
          </g>
          <!-- Awake Blinking Eyes -->
          <g class="eyes-awake">
            <g class="eye-lid">
              <ellipse cx="18.5" cy="23.5" rx="2.3" ry="3" fill="#38BDF8"/>
              <circle cx="19.2" cy="22.3" r="0.9" fill="#FFFFFF"/>
            </g>
            <g class="eye-lid">
              <ellipse cx="29.5" cy="23.5" rx="2.3" ry="3" fill="#38BDF8"/>
              <circle cx="30.2" cy="22.3" r="0.9" fill="#FFFFFF"/>
            </g>
          </g>
        </svg>
      </button>
      <div class="panel" role="dialog" aria-label="Ù‡Ù…ÛŒØ§Ø± â€” Ø¯Ø³ØªÛŒØ§Ø± Ù‡ÙˆØ´Ù…Ù†Ø¯">
        <div class="header">
          <span>Ù‡Ù…ÛŒØ§Ø± â€” Ø¯Ø³ØªÛŒØ§Ø± Ù‡ÙˆØ´Ù…Ù†Ø¯</span>
          <div class="header-left">
            <span class="badge">${this.appCode}</span>
            <button class="close-btn" type="button" aria-label="Ø¨Ø³ØªÙ†">âœ•</button>
          </div>
        </div>
        <div class="faq-bar">
          <span style="color:#64748b;">Ø¬Ø¯ÙˆÙ„ Ø³ÙˆØ§Ù„Ø§Øª Ù…ØªØ¯Ø§ÙˆÙ„ (${this.faqItems.length})</span>
          <button class="faq-toggle" type="button">${this.showFaqDrawer ? 'Ø¨Ø³ØªÙ† Ø¬Ø¯ÙˆÙ„ Ø³ÙˆØ§Ù„Ø§Øª' : 'ðŸ“‹ Ø¬Ø¯ÙˆÙ„ Ø³ÙˆØ§Ù„Ø§Øª Ù…ØªØ¯Ø§ÙˆÙ„'}</button>
        </div>
        ${this.showFaqDrawer ? `
          <div class="faq-drawer">
            ${this.faqItems.length === 0 ? '<div style="font-size:12px;color:#64748b;">Ø³ÙˆØ§Ù„ÛŒ Ø¨Ø±Ø§ÛŒ Ø§ÛŒÙ† Ø³Ø§Ù…Ø§Ù†Ù‡ Ø«Ø¨Øª Ù†Ø´Ø¯Ù‡ Ø§Ø³Øª.</div>' : `
              <table class="faq-table">
                <thead><tr><th>Ù…ÙˆØ¶ÙˆØ¹</th><th>Ø³ÙˆØ§Ù„</th><th>Ù¾Ø§Ø³Ø®</th></tr></thead>
                <tbody>
                  ${this.faqItems.map((f) => {
                    const topic = this.faqTopics.find((t) => t.id === f.topicId);
                    return `<tr class="faq-q-btn" data-faq-id="${f.id}" title="Ú©Ù„ÛŒÚ© Ø¨Ø±Ø§ÛŒ Ø¯Ø±Ø¬ Ø¯Ø± Ú¯ÙØªÚ¯Ùˆ">
                      <td><span class="faq-topic">${topic ? topic.title : 'Ø¹Ù…ÙˆÙ…ÛŒ'}</span></td>
                      <td><b>${f.question}</b></td>
                      <td>${f.answer}</td>
                    </tr>`;
                  }).join('')}
                </tbody>
              </table>
            `}
          </div>
        ` : ''}
        <div class="messages">
          ${this.messages
            .map(
              (m, idx) => `
            <div class="msg ${m.role.toLowerCase()}" data-msg-idx="${idx}">
              <span class="msg-body">${m.text}</span>${m.isTyping ? '<span class="typing-cursor">â–</span>' : ''}
              ${
                !m.isTyping && m.citations && m.citations.length
                  ? `<div class="cites">Ù…Ù†Ø§Ø¨Ø¹: ${m.citations.map((c) => `${c.title}${c.page ? ` (Øµ ${c.page})` : c.section ? ` â€” ${c.section}` : ''}`).join('ØŒ ')}</div>`
                  : ''
              }
              ${
                !m.isTyping && m.navs && m.navs.length
                  ? `<div class="navs">Ù…Ø³ÛŒØ± Ù¾ÛŒØ´Ù†Ù‡Ø§Ø¯ÛŒ: ${m.navs
                      .map((n) => `<button type="button" class="nav-btn" data-route="${n.route}">${n.title}</button>`)
                      .join('')}</div>`
                  : ''
              }
            </div>`,
            )
            .join('')}
          ${this.isLoading ? '<div class="msg assistant">Ø¯Ø± Ø­Ø§Ù„ Ù¾Ø±Ø¯Ø§Ø²Ø´...</div>' : ''}
        </div>
        <form class="footer">
          <input type="text" placeholder="Ù¾Ø±Ø³Ø´ Ø®ÙˆØ¯ Ø±Ø§ Ø¨Ù†ÙˆÛŒØ³ÛŒØ¯..." ${this.isLoading ? 'disabled' : ''} />
          <button class="send" type="submit" ${this.isLoading ? 'disabled' : ''}>Ø§Ø±Ø³Ø§Ù„</button>
        </form>
      </div>
    `;

    const fab = this.root.querySelector('.fab');
    fab?.addEventListener('touchstart', () => {
      fab.classList.add('is-awake');
    }, { passive: true });
    fab?.addEventListener('click', () => {
      this.isOpen = !this.isOpen;
      if (this.isOpen) {
        void this.loadFaqs().then(() => { this.render(); });
        if (!this.hasGreeted && this.messages.length === 0) {
          this.hasGreeted = true;
          this.typewriteMessage(
            'Ø³Ù„Ø§Ù…! Ù…Ù† Â«Ù‡Ù…ÛŒØ§Ø±Â»ØŒ Ø¯Ø³ØªÛŒØ§Ø± Ù‡ÙˆØ´Ù…Ù†Ø¯ Ø³Ø§Ù…Ø§Ù†Ù‡ Ù‡Ø³ØªÙ…. Ø®ÙˆØ´Ø­Ø§Ù„Ù… Ú©Ù‡ Ù‡Ù…Ø±Ø§Ù‡ Ø´Ù…Ø§ Ù‡Ø³ØªÙ…! Ù…ÛŒâ€ŒØªÙˆØ§Ù†ÛŒØ¯ Ø³ÙˆØ§Ù„ Ø®ÙˆØ¯ Ø±Ø§ Ø¨Ù¾Ø±Ø³ÛŒØ¯ ÛŒØ§ Ø§Ø² Ø¬Ø¯ÙˆÙ„ Ø³ÙˆØ§Ù„Ø§Øª Ù…ØªØ¯Ø§ÙˆÙ„ Ù¾Ø§Ø³Ø®â€ŒÙ‡Ø§ÛŒ Ø¢Ù…Ø§Ø¯Ù‡ Ø±Ø§ Ø¨Ø¨ÛŒÙ†ÛŒØ¯.',
          );
          return;
        }
      }
      this.render();
    });

    this.root.querySelector('.faq-toggle')?.addEventListener('click', async () => {
      this.showFaqDrawer = !this.showFaqDrawer;
      if (this.showFaqDrawer && !this.faqsLoaded) {
        await this.loadFaqs();
      }
      this.render();
    });

    this.root.querySelectorAll('.faq-q-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-faq-id');
        const faq = this.faqItems.find((f) => f.id === id);
        if (faq) {
          this.showFaqDrawer = false;
          this.messages.push({ role: 'USER', text: faq.question });
          const topic = this.faqTopics.find((t) => t.id === faq.topicId);
          this.typewriteMessage(faq.answer, [
            { title: `Ø³ÙˆØ§Ù„Ø§Øª Ù…ØªØ¯Ø§ÙˆÙ„ (${topic?.title || 'Ø¹Ù…ÙˆÙ…ÛŒ'})`, section: faq.question },
          ]);
        }
      });
    });

    this.root.querySelector('.close-btn')?.addEventListener('click', () => {
      this.isOpen = false;
      this.render();
    });

    const form = this.root.querySelector('form');
    const input = this.root.querySelector('input');
    form?.addEventListener('submit', (e) => {
      e.preventDefault();
      if (input?.value) {
        const val = input.value;
        input.value = '';
        void this.sendMessage(val);
      }
    });

    this.root.querySelectorAll('.nav-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const route = btn.getAttribute('data-route');
        if (route) {
          window.dispatchEvent(new CustomEvent('enterprise-ai:navigate', { detail: { route } }));
        }
      });
    });

    const msgContainer = this.root.querySelector('.messages');
    if (msgContainer) {
      msgContainer.scrollTop = msgContainer.scrollHeight;
    }
  }
}

if (!customElements.get('enterprise-ai-assistant')) {
  customElements.define('enterprise-ai-assistant', EnterpriseAiAssistantElement);
}

