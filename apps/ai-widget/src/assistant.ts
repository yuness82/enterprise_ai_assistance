/**
 * Enterprise Central AI Assistant — Reusable Shadow DOM Web Component
 * Usage:
 *   <script type="module" src="https://ai.internal.local/widget/assistant.js"></script>
 *   <enterprise-ai-assistant application-code="LOAN" api-base="/api/v1"></enterprise-ai-assistant>
 */
export class EnterpriseAiAssistantElement extends HTMLElement {
  private root: ShadowRoot;
  private isOpen = false;
  private tourActive = false;
  private tourStep = 0;
  private tourSteps: Array<{ title: string; body: string }> = [
    { title: '۱. دستیار هوشمند سازمانی', body: 'در این پنجره می‌توانید پرسش‌های خود را به زبان فارسی درباره فرآیندها، بخشنامه‌ها و منوهای سامانه بپرسید.' },
    { title: '۲. پاسخ مستند و مسیرها', body: 'پاسخ‌ها همراه با منبع معتبر و دکمه هدایت مستقیم به منوی مورد نظر نمایش داده می‌شوند.' },
    { title: '۳. تایپ زنده و سریع', body: 'پاسخ‌ها به صورت لحظه‌ای تایپ می‌شوند. برای شروع، سوال خود را در کادر پایین بنویسید.' },
  ];
  private token: string | null = null;
  private conversationId: string | null = null;
  private messages: Array<{
    role: 'USER' | 'ASSISTANT';
    text: string;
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
      throw new Error('دسترسی عمومی برای این سامانه فعال نیست یا نیاز به ورود دارید.');
    }
    const data = (await resp.json()) as { token: string };
    this.token = data.token;
    return this.token;
  }

  private async sendMessage(text: string) {
    if (!text.trim()) return;
    this.messages.push({ role: 'USER', text });
    const assistantMsg: {
      role: 'USER' | 'ASSISTANT';
      text: string;
      citations?: Array<{ title: string; page?: number; section?: string }>;
      navs?: Array<{ title: string; route: string; fullUrl?: string }>;
    } = { role: 'ASSISTANT', text: '' };
    this.messages.push(assistantMsg);
    this.render();

    const messagesEl = this.root.querySelector('.messages');
    const allBubbles = this.root.querySelectorAll('.msg.assistant .msg-text');
    const activeBubble = allBubbles[allBubbles.length - 1] as HTMLElement | undefined;
    if (activeBubble) {
      activeBubble.classList.add('typing');
    }

    try {
      const authToken = await this.ensureSession();
      const resp = await fetch(`${this.apiBase}/chat/stream`, {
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

      if (!resp.ok || !resp.body) {
        throw new Error(`خطا در ارتباط با دستیار (${resp.status})`);
      }

      const reader = resp.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const frames = buffer.split('\n\n');
        buffer = frames.pop() ?? '';

        for (const frame of frames) {
          const eventMatch = frame.match(/^event:\s*(.+)$/m);
          const dataMatch = frame.match(/^data:\s*(.+)$/m);
          if (!dataMatch) continue;
          const eventName = eventMatch ? eventMatch[1].trim() : 'message';
          const payload = JSON.parse(dataMatch[1]);

          if (eventName === 'delta' && payload.delta) {
            assistantMsg.text += payload.delta;
            if (activeBubble) {
              activeBubble.textContent = assistantMsg.text;
              if (messagesEl) messagesEl.scrollTop = messagesEl.scrollHeight;
            }
          } else if (eventName === 'done') {
            this.conversationId = payload.conversationId;
            assistantMsg.citations = payload.citations;
            assistantMsg.navs = payload.navigationSuggestions;
          }
        }
      }
    } catch (err) {
      assistantMsg.text = err instanceof Error ? err.message : 'خطای غیرمنتظره رخ داد.';
    }
    this.render();
  }

  private render() {
    this.root.innerHTML = `
      <style>
        :host { all: initial; font-family: Vazirmatn, Tahoma, sans-serif; direction: rtl; }
        .fab {
          position: fixed; bottom: 24px; left: 24px; z-index: 99999;
          width: 58px; height: 58px; border-radius: 50%; border: none; cursor: pointer;
          background: linear-gradient(135deg, #1d4ed8, #0f172a); color: #fff;
          font-size: 22px; box-shadow: 0 10px 25px rgba(15,23,42,0.3);
        }
        .panel {
          position: fixed; bottom: 92px; left: 24px; z-index: 99999;
          width: min(390px, calc(100vw - 32px)); height: 520px;
          background: #ffffff; border-radius: 16px; border: 1px solid #e2e8f0;
          box-shadow: 0 20px 45px rgba(15,23,42,0.22); display: ${this.isOpen ? 'flex' : 'none'};
          flex-direction: column; overflow: hidden;
        }
        .header {
          background: #0f172a; color: #f8fafc; padding: 14px 16px;
          display: flex; justify-content: space-between; align-items: center; font-size: 14px; font-weight: 600;
        }
        .badge { background: #1e40af; padding: 2px 8px; border-radius: 999px; font-size: 11px; }
        .messages { flex: 1; padding: 14px; overflow-y: auto; background: #f8fafc; display: flex; flex-direction: column; gap: 10px; }
        .msg { max-width: 85%; padding: 10px 12px; border-radius: 12px; font-size: 13px; line-height: 1.6; }
        .msg.user { align-self: flex-start; background: #1d4ed8; color: #fff; }
        .msg.assistant { align-self: flex-end; background: #fff; color: #0f172a; border: 1px solid #e2e8f0; }
        .msg-text.typing::after { content: '▊'; display: inline-block; margin-right: 4px; animation: blink 0.8s infinite; color: #2563eb; }
        @keyframes blink { 0%, 100% { opacity: 1; } 50% { opacity: 0; } }
        .cites, .navs { margin-top: 8px; padding-top: 6px; border-top: 1px dashed #cbd5e1; font-size: 11px; }
        .nav-btn {
          display: inline-block; margin: 3px 0 0 4px; padding: 4px 8px; border-radius: 6px;
          background: #eff6ff; color: #1d4ed8; text-decoration: none; border: 1px solid #bfdbfe; cursor: pointer;
        }
        .footer { display: flex; gap: 8px; padding: 10px; background: #fff; border-top: 1px solid #e2e8f0; }
        input { flex: 1; padding: 9px 12px; border: 1px solid #cbd5e1; border-radius: 8px; font-family: inherit; font-size: 13px; }
        .send { background: #1d4ed8; color: #fff; border: none; border-radius: 8px; padding: 0 14px; cursor: pointer; font-family: inherit; }
      </style>
      <button class="fab" aria-label="دستیار هوشمند سازمانی">🤖</button>
      <div class="panel" role="dialog" aria-label="دستیار هوشمند">
        <div class="header">
          <span>دستیار هوشمند سازمانی</span>
          <div style="display:flex;gap:6px;align-items:center;">
            <button class="tour-btn" type="button" title="راهنمای تعاملی" style="background:#334155;color:#fff;border:none;border-radius:6px;padding:3px 8px;font-size:11px;cursor:pointer;">؟ راهنما</button>
            <span class="badge">${this.appCode}</span>
          </div>
        </div>
        ${
          this.tourActive
            ? `<div style="background:#eff6ff;border-bottom:1px solid #bfdbfe;padding:10px 14px;font-size:12px;color:#1e3a8a;">
                <b>${this.tourSteps[this.tourStep].title}</b>
                <div style="margin:4px 0 8px;">${this.tourSteps[this.tourStep].body}</div>
                <div style="display:flex;gap:6px;">
                  ${this.tourStep > 0 ? '<button class="tour-prev" type="button" style="padding:3px 8px;border-radius:6px;border:1px solid #93c5fd;background:#fff;cursor:pointer;">قبلی</button>' : ''}
                  ${this.tourStep < this.tourSteps.length - 1 ? '<button class="tour-next" type="button" style="padding:3px 8px;border-radius:6px;border:none;background:#1d4ed8;color:#fff;cursor:pointer;">بعدی</button>' : '<button class="tour-close" type="button" style="padding:3px 8px;border-radius:6px;border:none;background:#15803d;color:#fff;cursor:pointer;">پایان</button>'}
                  <button class="tour-close" type="button" style="padding:3px 8px;border-radius:6px;border:none;background:#64748b;color:#fff;cursor:pointer;">بستن</button>
                </div>
              </div>`
            : ''
        }
        <div class="messages">
          ${this.messages.length === 0 ? '<div class="msg assistant">سلام! سوال خود را درباره فرآیندها، اسناد یا مسیرهای این سامانه بپرسید.</div>' : ''}
          ${this.messages
            .map(
              (m) => `
            <div class="msg ${m.role.toLowerCase()}">
              <div class="msg-text">${m.text}</div>
              ${
                m.citations && m.citations.length
                  ? `<div class="cites">منابع: ${m.citations.map((c) => `${c.title} (ص ${c.page ?? 1})`).join('، ')}</div>`
                  : ''
              }
              ${
                m.navs && m.navs.length
                  ? `<div class="navs">مسیر پیشنهادی: ${m.navs
                      .map((n) => `<button class="nav-btn" data-route="${n.route}">${n.title}</button>`)
                      .join('')}</div>`
                  : ''
              }
            </div>`,
            )
            .join('')}
        </div>
        <form class="footer">
          <input type="text" placeholder="پرسش خود را بنویسید..." />
          <button class="send" type="submit">ارسال</button>
        </form>
      </div>
    `;

    this.root.querySelector('.fab')?.addEventListener('click', () => {
      this.isOpen = !this.isOpen;
      this.render();
    });
    this.root.querySelector('.tour-btn')?.addEventListener('click', () => {
      this.tourActive = !this.tourActive;
      this.tourStep = 0;
      this.render();
    });
    this.root.querySelector('.tour-next')?.addEventListener('click', () => {
      this.tourStep = Math.min(this.tourSteps.length - 1, this.tourStep + 1);
      this.render();
    });
    this.root.querySelector('.tour-prev')?.addEventListener('click', () => {
      this.tourStep = Math.max(0, this.tourStep - 1);
      this.render();
    });
    this.root.querySelectorAll('.tour-close').forEach((b) =>
      b.addEventListener('click', () => {
        this.tourActive = false;
        this.render();
      }),
    );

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
  }
}

if (!customElements.get('enterprise-ai-assistant')) {
  customElements.define('enterprise-ai-assistant', EnterpriseAiAssistantElement);
}
