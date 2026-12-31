const API = '/api/v1';
const savedDbForm = (() => {
  try {
    return JSON.parse(localStorage.getItem('ai_admin_setup_db') || 'null') || {};
  } catch {
    return {};
  }
})();
function escapeAttr(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
function toEnglishDigits(str) {
  const fa = '۰۱۲۳۴۵۶۷۸۹';
  const ar = '٠١٢٣٤٥٦٧٨٩';
  return String(str ?? '').replace(/[۰-۹٠-٩]/g, (ch) => {
    const fi = fa.indexOf(ch);
    if (fi >= 0) return String(fi);
    const ai = ar.indexOf(ch);
    return ai >= 0 ? String(ai) : ch;
  });
}
function jalaliToGregorian(jy, jm, jd) {
  jy = Number(jy); jm = Number(jm); jd = Number(jd);
  let gy = jy <= 979 ? 621 : 1600;
  jy -= jy <= 979 ? 0 : 979;
  let days = 365 * jy + Math.floor(jy / 33) * 8 + Math.floor(((jy % 33) + 3) / 4) + 78 + jd + (jm < 7 ? (jm - 1) * 31 : (jm - 7) * 30 + 186);
  gy += 400 * Math.floor(days / 146097);
  days %= 146097;
  if (days > 36524) {
    gy += 100 * Math.floor(--days / 36524);
    days %= 36524;
    if (days >= 365) days++;
  }
  gy += 4 * Math.floor(days / 1461);
  days %= 1461;
  gy += Math.floor((days - 1) / 365);
  if (days > 365) days = (days - 1) % 365;
  let gd = days + 1;
  const salA = [0, 31, (gy % 4 === 0 && gy % 100 !== 0) || gy % 400 === 0 ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  let gm = 1;
  for (; gm <= 12 && gd > salA[gm]; gm++) gd -= salA[gm];
  return new Date(gy, gm - 1, gd);
}
function parseJalaliToTs(str, endOfDay) {
  const clean = toEnglishDigits(str).trim().replace(/-/g, '/');
  const m = clean.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
  if (!m) return null;
  const d = jalaliToGregorian(Number(m[1]), Number(m[2]), Number(m[3]));
  if (Number.isNaN(d.getTime())) return null;
  if (endOfDay) d.setHours(23, 59, 59, 999);
  else d.setHours(0, 0, 0, 0);
  return d.getTime();
}
function formatJalaliDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  try {
    return new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).format(d);
  } catch {
    return d.toLocaleString('fa-IR');
  }
}
const AUDIT_ACTION_FA = {
  DB_MIGRATION_DRY_RUN: 'پیش‌نمایش مهاجرت پایگاه‌داده',
  DB_INITIALIZED: 'راه‌اندازی و مهاجرت پایگاه‌داده',
  BOOTSTRAP_SUPER_ADMIN: 'ایجاد مدیر ارشد اولیه',
  USER_LOGIN: 'ورود کاربر به سامانه',
  USER_CREATED: 'ایجاد کاربر جدید',
  PUBLIC_SESSION_CREATED: 'ایجاد نشست مهمان (عمومی)',
  DOCUMENT_UPLOADED: 'بارگذاری سند جدید',
  DOCUMENT_PUBLISHED: 'انتشار سند',
  TOOL_REGISTERED: 'ثبت ابزار جدید',
  TOOL_EXECUTED: 'اجرای ابزار',
  UNSAFE_TOOL_INPUT_BLOCKED: 'مسدودسازی ورودی خطرناک ابزار',
  WORKFLOW_PREPARED: 'آماده‌سازی فرآیند گردش‌کار',
  WORKFLOW_AWAITING_APPROVAL: 'در انتظار تایید انسانی فرآیند',
  WORKFLOW_APPROVED: 'تایید انسانی فرآیند',
  WORKFLOW_EXECUTED: 'اجرای موفق فرآیند',
  WORKFLOW_FAILED: 'خطا در اجرای فرآیند',
  WORKFLOW_REJECTED: 'رد شدن فرآیند',
  WORKFLOW_CANCELLED: 'لغو فرآیند',
  RAM_POLICY_UPDATED: 'به‌روزرسانی سیاست حافظه رم',
  MODEL_HOT_RELOAD: 'بارگذاری/تغییر داغ مدل',
  CONVERSATION_DELETED: 'حذف مکالمه',
  CONVERSATIONS_PURGED: 'پاک‌سازی مکالمات',
  RETENTION_CLEANUP: 'پاک‌سازی خودکار نگهداری',
  BACKUP_CREATED: 'ایجاد نسخه پشتیبان رمزنگاری‌شده',
  BACKUP_RESTORED: 'بازیابی نسخه پشتیبان',
};
const RESOURCE_TYPE_FA = {
  DATABASE: 'پایگاه‌داده',
  AUTH: 'احراز هویت',
  IAM: 'مدیریت کاربران و دسترسی',
  DOCUMENT: 'اسناد سازمانی',
  TOOL_REGISTRY: 'رجیستری ابزارها',
  WORKFLOW: 'موتور گردش‌کار',
  CONVERSATION: 'تاریخچه مکالمات',
  AI_PLATFORM: 'زیرساخت هوش مصنوعی',
  BACKUP: 'پشتیبان‌گیری و بازیابی',
  SYSTEM: 'سیستم',
};
function translateAuditAction(action) {
  return AUDIT_ACTION_FA[action] || action || '—';
}
function translateResourceType(rt) {
  return RESOURCE_TYPE_FA[rt] || rt || '—';
}
function translateAuditStatus(st) {
  if (st === 'SUCCESS') return { label: 'موفق', cls: 'badge-ok' };
  if (st === 'DENIED') return { label: 'مسدود / غیرمجاز', cls: 'badge-warn' };
  if (st === 'ERROR') return { label: 'خطا', cls: 'badge-err' };
  return { label: st || 'نامشخص', cls: 'badge-info' };
}
const gridStates = {};
function getGridState(key) {
  if (!gridStates[key]) {
    gridStates[key] = { page: 1, pageSize: 10, search: '', dateFrom: '', dateTo: '' };
  }
  return gridStates[key];
}
function paginateGrid(items, key, dateGetter, searchGetter) {
  const gs = getGridState(key);
  const q = toEnglishDigits(gs.search).trim().toLowerCase();
  const fromTs = parseJalaliToTs(gs.dateFrom, false);
  const toTs = parseJalaliToTs(gs.dateTo, true);
  const filtered = (items || []).filter((item) => {
    if (q) {
      const hay = toEnglishDigits(searchGetter ? searchGetter(item) : JSON.stringify(item)).toLowerCase();
      if (!hay.includes(q)) return false;
    }
    if ((fromTs !== null || toTs !== null) && dateGetter) {
      const rawDate = dateGetter(item);
      const ts = rawDate ? new Date(rawDate).getTime() : NaN;
      if (Number.isNaN(ts)) return false;
      if (fromTs !== null && ts < fromTs) return false;
      if (toTs !== null && ts > toTs) return false;
    }
    return true;
  });
  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / gs.pageSize));
  if (gs.page > totalPages) gs.page = totalPages;
  if (gs.page < 1) gs.page = 1;
  const start = (gs.page - 1) * gs.pageSize;
  const rows = filtered.slice(start, start + gs.pageSize);
  return { rows, total, page: gs.page, pageSize: gs.pageSize, totalPages, start };
}
function renderGridToolbar(key, opts = {}) {
  const gs = getGridState(key);
  return `
    <div class="filter-bar">
      <div class="f-item">
        <label>جستجو</label>
        <input value="${escapeAttr(gs.search)}" placeholder="${escapeAttr(opts.searchPlaceholder || 'جستجو در جدول...')}" oninput="updateGridFilter('${key}', 'search', this.value)" />
      </div>
      ${opts.withDate ? `
      <div class="f-item" style="max-width:170px;">
        <label>از تاریخ (شمسی)</label>
        <input value="${escapeAttr(gs.dateFrom)}" placeholder="مثلاً 1405/10/01" oninput="updateGridFilter('${key}', 'dateFrom', this.value)" />
      </div>
      <div class="f-item" style="max-width:170px;">
        <label>تا تاریخ (شمسی)</label>
        <input value="${escapeAttr(gs.dateTo)}" placeholder="مثلاً 1405/10/30" oninput="updateGridFilter('${key}', 'dateTo', this.value)" />
      </div>` : ''}
      <div>
        <button class="btn secondary sm" type="button" onclick="resetGridFilter('${key}')">پاک کردن فیلتر</button>
      </div>
    </div>`;
}
function renderGridPager(key, pg) {
  return `
    <div class="pager">
      <div>نمایش ${pg.total === 0 ? 0 : pg.start + 1} تا ${Math.min(pg.start + pg.pageSize, pg.total)} از ${pg.total} رکورد</div>
      <div class="pager-controls">
        <select style="width:auto;padding:4px 8px;font-size:12px;" onchange="setGridPageSize('${key}', this.value)">
          ${[10, 20, 50].map((s) => `<option value="${s}" ${pg.pageSize === s ? 'selected' : ''}>${s} ردیف</option>`).join('')}
        </select>
        <button class="btn secondary sm" type="button" ${pg.page <= 1 ? 'disabled' : ''} onclick="setGridPage('${key}', ${pg.page - 1})">قبلی</button>
        <span>صفحه ${pg.page} از ${pg.totalPages}</span>
        <button class="btn secondary sm" type="button" ${pg.page >= pg.totalPages ? 'disabled' : ''} onclick="setGridPage('${key}', ${pg.page + 1})">بعدی</button>
      </div>
    </div>`;
}
window.updateGridFilter = (key, field, val) => {
  const gs = getGridState(key);
  gs[field] = val;
  gs.page = 1;
  render();
};
window.resetGridFilter = (key) => {
  gridStates[key] = { page: 1, pageSize: 10, search: '', dateFrom: '', dateTo: '' };
  render();
};
window.setGridPage = (key, p) => {
  const gs = getGridState(key);
  gs.page = Number(p) || 1;
  render();
};
window.setGridPageSize = (key, sz) => {
  const gs = getGridState(key);
  gs.pageSize = Number(sz) || 10;
  gs.page = 1;
  render();
};
let state = {
  token: localStorage.getItem('ai_admin_token') || '',
  tab: 'dashboard',
  setup: null,
  wizMode: localStorage.getItem('ai_admin_setup_mode') || 'STANDALONE',
  dbForm: {
    engine: savedDbForm.engine || 'POSTGRES',
    host: savedDbForm.host || 'postgres',
    port: savedDbForm.port || 5432,
    database: savedDbForm.database || 'ai_assistant',
    username: savedDbForm.username || 'ai_admin',
    password: '',
  },
  adminForm: {
    username: 'superadmin',
    fullName: 'مدیر ارشد سیستم',
    password: '',
  },
  statusMsg: '',
  errorMsg: '',
  dashboard: {},
  users: [],
  apps: [],
  menus: [],
  docs: [],
  publicPolicy: null,
  ragConfig: {},
  modelConfig: {},
  auditLogs: [],
  convStats: null,
  convList: [],
  convTotal: 0,
  convDetail: null,
  convHealth: null,
  convRetention: null,
  convSubTab: 'overview',
  mongoDash: null,
  mongoRules: [],
  mongoAccounts: [],
  storageCfg: null,
  storageBrowse: null,
  migrationPlan: null,
  backupDash: null,
  backupDbs: [],
  backupDests: [],
  backupsList: [],
  backupSchedules: [],
  orgsList: [],
  ramTelemetry: null,
  modelsList: [],
  kgGraph: { nodes: [], edges: [] },
  agentsList: [],
  toolsList: [],
  workflowsList: [],
  govItems: [],
  obsMetrics: null,
  tourActive: false,
  tourStep: 0,
  tourDef: null,
  ssoApi: { baseUrl: 'https://oauth.aanet.ir', tokenValidation: '/auth/introspect', jwks: '/.well-known/jwks.json' },
  ssoDb: {
    engine: 'POSTGRES',
    host: 'postgres18',
    port: 5432,
    database: 'oauth',
    username: 'postgres',
    password: '',
    schemas: [],
    activeSchema: 'public',
    tables: [],
    sysTable: '',
    sysCols: [],
    sysPreview: [],
    sysMap: { codeCol: '', nameCol: '', urlCol: '' },
    menuTable: '',
    menuCols: [],
    menuPreview: [],
    menuMap: { appCol: '', codeCol: '', titleCol: '', routeCol: '' },
  },
  ssoSyncHistory: [],
  faqTopics: [],
  faqItems: [],
  editingTopic: null,
  editingFaq: null,
  editingApp: null,
  editingMenu: null,
  extProvider: {
    provider: 'OLLAMA',
    endpointUrl: 'http://127.0.0.1:11434',
    apiKey: '',
    discovered: [],
    reachable: null,
    error: '',
  },
  embed: {
    appCode: 'HOZOORINO',
    apiBase: `${window.location.origin}/api/v1`,
    testResult: null,
  },
};

async function api(path, opts = {}) {
  const headers = { ...(opts.headers || {}) };
  if (!(opts.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
  }
  if (state.token) headers['Authorization'] = `Bearer ${state.token}`;
  const res = await fetch(`${API}${path}`, { ...opts, headers });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && !path.startsWith('/auth/')) {
    state.token = '';
    localStorage.removeItem('ai_admin_token');
  }
  if (!res.ok) throw new Error(data.message || `HTTP ${res.status}`);
  return data;
}

const AI_BRAND_SVG = `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
  <path d="M5 6.5C5 4.843 6.343 3.5 8 3.5H16C17.657 3.5 19 4.843 19 6.5V13.5C19 15.157 17.657 16.5 16 16.5H10.5L6.5 20V16.5H8C6.343 16.5 5 15.157 5 13.5V6.5Z" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round"/>
  <path d="M12 6.8L13.1 9.4L15.7 10.5L13.1 11.6L12 14.2L10.9 11.6L8.3 10.5L10.9 9.4L12 6.8Z" fill="currentColor"/>
</svg>`;

function getAppNameMap() {
  const map = new Map([
    ['HOZOORINO', 'حضورینو'],
    ['GLOBAL', 'عمومی (همه سامانه‌ها)'],
  ]);
  for (const a of state.apps || []) {
    if (a?.code && a?.name) map.set(a.code, a.name);
  }
  return map;
}

function formatAppLabel(code) {
  if (!code) return '—';
  const name = getAppNameMap().get(code);
  return name ? `${name} (${code})` : code;
}

function getAppOptions() {
  return ['HOZOORINO', 'GLOBAL', ...(state.apps || []).map((a) => a.code)].filter(
    (v, i, arr) => v && arr.indexOf(v) === i,
  );
}

async function init() {
  try {
    state.setup = await api('/setup/status');
    if (!state.setup.setupCompleted) {
      state.tab = 'setup';
    } else if (state.token) {
      await loadTabData(state.tab);
    }
  } catch (e) {
    state.errorMsg = e.message;
  }
  render();
}

async function loadTabData(tab) {
  state.errorMsg = '';
  try {
    if (tab === 'dashboard') state.dashboard = await api('/admin/dashboard');
    if (tab === 'iam') state.users = await api('/iam/users');
    if (tab === 'registry') {
      state.apps = await api('/registry/applications');
      state.menus = await api('/registry/menus');
    }
    if (tab === 'public') state.publicPolicy = await api('/public-access/policy');
    if (tab === 'documents') state.docs = await api('/documents');
    if (tab === 'sso') {
      const apiCfg = await api('/sso/api-config').catch(() => ({}));
      if (apiCfg?.configured) {
        state.ssoApi = {
          baseUrl: apiCfg.baseUrl || state.ssoApi.baseUrl,
          tokenValidation: apiCfg.endpoints?.tokenValidation || state.ssoApi.tokenValidation,
          jwks: apiCfg.endpoints?.jwks || state.ssoApi.jwks,
        };
      }
      state.ssoSyncHistory = await api('/sso/sync/history').catch(() => []);
    }
    if (tab === 'rag') {
      state.ragConfig = await api('/admin/rag-config');
      state.modelConfig = await api('/admin/model-config');
    }
    if (tab === 'conversations') {
      state.convStats = await api('/conversations/admin/dashboard');
      const res = await api('/conversations/admin/search?page=1&limit=20');
      state.convList = res.items || [];
      state.convTotal = res.total || 0;
      state.convHealth = await api('/conversations/admin/health');
      state.convRetention = await api('/conversations/admin/retention-policy');
      state.auditLogs = await api('/admin/audit-logs');
    }
    if (tab === 'mongo-security') {
      state.mongoDash = await api('/security/mongodb/dashboard');
      state.mongoRules = await api('/security/mongodb/network-rules');
      state.mongoAccounts = await api('/security/mongodb/accounts');
    }
    if (tab === 'doc-storage') {
      state.storageCfg = await api('/storage/config');
      state.storageBrowse = await api('/storage/browse');
    }
    if (tab === 'backup-restore') {
      state.backupDash = await api('/backups/dashboard');
      state.backupDbs = await api('/backups/databases');
      state.backupDests = await api('/backups/destinations');
      state.backupsList = await api('/backups');
      state.backupSchedules = await api('/backups/schedules');
    }
    if (tab === 'orgs') {
      state.orgsList = await api('/organizations');
    }
    if (tab === 'resources') {
      state.ramTelemetry = await api('/ai-platform/resources/telemetry');
      state.modelsList = await api('/ai-platform/models');
    }
    if (tab === 'agents-kg') {
      state.kgGraph = await api('/knowledge-graph');
      state.agentsList = await api('/agents');
      state.toolsList = await api('/tools');
      state.workflowsList = await api('/workflows');
      state.modelsList = await api('/ai-platform/models').catch(() => state.modelsList || []);
    }
    if (tab === 'governance') {
      state.govItems = await api('/governance/items');
      state.obsMetrics = await api('/observability/metrics');
    }
    if (tab === 'audit') state.auditLogs = await api('/admin/audit-logs');
    if (tab === 'faq-topics' || tab === 'faq-items' || tab === 'embed-guide') {
      state.faqTopics = await api('/faq/topics');
      state.faqItems = await api('/faq/items');
      state.apps = await api('/registry/applications').catch(() => state.apps);
    }
  } catch (e) {
    state.errorMsg = e.message;
  }
  render();
}

function renderSetupWizard() {
  return `
    <div class="auth-shell">
      <div class="card wizard-card">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:14px;flex-wrap:wrap;">
          <div style="display:flex;align-items:center;gap:12px;">
            <div class="brand-icon">${AI_BRAND_SVG}</div>
            <div>
              <h2 style="margin:0;font-size:18px;">راه‌اندازی اولیه پلتفرم دستیار هوشمند سازمانی</h2>
              <span style="font-size:12px;color:#64748b;">پیکربندی آفلاین هسته هویتی، پایگاه‌داده عملیاتی و مدیر ارشد سیستم</span>
            </div>
          </div>
          <div style="display:flex;align-items:center;gap:8px;">
            <span class="badge badge-info">نسخه سازمانی ۱.۰</span>
            <button class="btn secondary sm" type="button" onclick="startWizardTour()">؟ راهنمای تعاملی</button>
          </div>
        </div>
        <div class="wizard-progress">
          <div class="wizard-pill"><span>۱</span> مدل هویتی (${state.wizMode === 'STANDALONE' ? 'مستقل' : 'متصل به SSO'})</div>
          <div class="wizard-pill"><span>۲</span> پایگاه‌داده (${state.dbForm.engine})</div>
          <div class="wizard-pill ${state.setup?.hasSuperAdmin ? 'done' : ''}"><span>۳</span> مدیر ارشد اولیه</div>
        </div>
        ${state.statusMsg ? `<div class="alert ok">${state.statusMsg}</div>` : ''}
        ${state.errorMsg ? `<div class="alert err">${state.errorMsg}</div>` : ''}

        <div class="step-box" data-tour="setup-step-1">
          <h3 style="font-size:14px;"><span class="step-badge">۱</span>انتخاب حالت احراز هویت</h3>
          <label>مدل هویتی سازمان</label>
          <select id="wiz-mode">
            <option value="STANDALONE" ${state.wizMode === 'STANDALONE' ? 'selected' : ''}>حالت مستقل (Standalone بدون نیاز به SSO)</option>
            <option value="SSO_INTEGRATED" ${state.wizMode === 'SSO_INTEGRATED' ? 'selected' : ''}>متصل به SSO سازمانی</option>
          </select>
          <button class="btn" onclick="saveIdentityMode()">ثبت حالت هویتی</button>
        </div>

        <div class="step-box" data-tour="setup-step-2">
          <h3 style="font-size:14px;"><span class="step-badge">۲</span>تنظیم پایگاه‌داده عملیاتی</h3>
          <div class="grid">
            <div><label>موتور دیتابیس</label>
              <select id="db-engine">
                <option value="POSTGRES" ${state.dbForm.engine === 'POSTGRES' ? 'selected' : ''}>PostgreSQL</option>
                <option value="MSSQL" ${state.dbForm.engine === 'MSSQL' ? 'selected' : ''}>Microsoft SQL Server</option>
                <option value="ORACLE" ${state.dbForm.engine === 'ORACLE' ? 'selected' : ''}>Oracle Database</option>
                <option value="MYSQL" ${state.dbForm.engine === 'MYSQL' ? 'selected' : ''}>MySQL</option>
              </select>
            </div>
            <div><label>میزبان (Host)</label><input id="db-host" value="${escapeAttr(state.dbForm.host)}" /></div>
            <div><label>پورت</label><input id="db-port" value="${escapeAttr(state.dbForm.port)}" type="number" /></div>
            <div><label>نام دیتابیس</label><input id="db-name" value="${escapeAttr(state.dbForm.database)}" /></div>
            <div><label>نام کاربری</label><input id="db-user" value="${escapeAttr(state.dbForm.username)}" /></div>
            <div><label>رمز عبور</label><input id="db-pass" type="password" value="${escapeAttr(state.dbForm.password)}" placeholder="••••••••" /></div>
          </div>
          <button class="btn secondary" onclick="testDb()">تست اتصال به سرور</button>
          <button class="btn secondary" onclick="initDb(true)">پیش‌نمایش مهاجرت (Dry-Run)</button>
          <button class="btn" onclick="initDb(false)">ساخت پایگاه‌داده و جداول</button>
        </div>

        <div class="step-box" data-tour="setup-step-3">
          <h3 style="font-size:14px;"><span class="step-badge">۳</span>ایجاد مدیر ارشد اولیه (Super Admin)</h3>
          <div class="grid">
            <div><label>نام کاربری</label><input id="adm-user" value="${escapeAttr(state.adminForm.username)}" /></div>
            <div><label>نام کامل</label><input id="adm-name" value="${escapeAttr(state.adminForm.fullName)}" /></div>
            <div><label>رمز عبور قوی (حداقل ۱۰ کاراکتر)</label><input id="adm-pass" type="password" value="${escapeAttr(state.adminForm.password)}" placeholder="حداقل ۱۰ کاراکتر" /></div>
          </div>
          <button class="btn" onclick="bootstrapAdmin()">تکمیل راه‌اندازی و ایجاد مدیر ارشد</button>
        </div>
      </div>
    </div>
  `;
}

function renderLogin() {
  return `
    <div class="auth-shell">
      <div class="card login-card">
        <div style="text-align:center;margin-bottom:18px;">
          <div class="brand-icon" style="margin:0 auto 10px;">${AI_BRAND_SVG}</div>
          <h2 style="margin:0;">ورود به پنل مدیریت دستیار هوشمند</h2>
          <span style="font-size:12px;color:#64748b;">مدیریت متمرکز، امنیت، اسناد و پایش سازمانی</span>
        </div>
        ${state.statusMsg ? `<div class="alert ok">${state.statusMsg}</div>` : ''}
        ${state.errorMsg ? `<div class="alert err">${state.errorMsg}</div>` : ''}
        <label>نام کاربری</label><input id="login-user" placeholder="superadmin" />
        <label>رمز عبور</label><input id="login-pass" type="password" placeholder="••••••••" />
        <button class="btn" style="width:100%;margin-top:16px;" onclick="doLogin()">ورود به سامانه</button>
      </div>
    </div>
  `;
}

function navIcon(name) {
  const paths = {
    dashboard: '<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>',
    orgs: '<path d="M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18Z"/><path d="M6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2"/><path d="M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2"/><path d="M10 6h4"/><path d="M10 10h4"/><path d="M10 14h4"/><path d="M10 18h4"/>',
    iam: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    sso: '<rect width="18" height="11" x="3" y="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
    registry: '<rect width="7" height="7" x="3" y="3" rx="1"/><rect width="7" height="7" x="14" y="3" rx="1"/><rect width="7" height="7" x="14" y="14" rx="1"/><rect width="7" height="7" x="3" y="14" rx="1"/>',
    public: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
    documents: '<path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><polyline points="14 2 14 8 20 8"/>',
    conversations: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
    resources: '<path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z"/>',
    'agents-kg': '<rect width="16" height="12" x="4" y="8" rx="2"/><path d="M12 2v6"/><circle cx="12" cy="2" r="1"/><path d="M9 14h.01"/><path d="M15 14h.01"/>',
    governance: '<path d="m12 3 7 4v5c0 5-3.5 7.5-7 9-3.5-1.5-7-4-7-9V7l7-4z"/><path d="m9 12 2 2 4-4"/>',
    'mongo-security': '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10"/>',
    'doc-storage': '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14a9 3 0 0 0 18 0V5"/><path d="M3 12a9 3 0 0 0 18 0"/>',
    'backup-restore': '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" x2="12" y1="3" y2="15"/>',
    rag: '<path d="M12 2a4 4 0 0 0-4 4v2H6a2 2 0 0 0-2 2v4a2 2 0 0 0 2 2h2v2a4 4 0 0 0 8 0v-2h2a2 2 0 0 0 2-2v-4a2 2 0 0 0-2-2h-2V6a4 4 0 0 0-4-4Z"/>',
    'faq-topics': '<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>',
    'faq-items': '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" x2="12.01" y1="17" y2="17"/>',
    'embed-guide': '<polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>',
    audit: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M16 13H8"/><path d="M16 17H8"/><path d="M10 9H8"/>',
  };
  return `<svg class="svg-ic" viewBox="0 0 24 24">${paths[name] || paths.dashboard}</svg>`;
}

function renderBody() {
  if (state.tab === 'dashboard') {
    const d = state.dashboard;
    const identityLabel = d.identityMode === 'STANDALONE' ? 'مستقل (Standalone)' : d.identityMode === 'SSO_INTEGRATED' ? 'متصل به SSO' : (d.identityMode || '-');
    return `
      <div class="card" data-tour="dashboard-kpis">
        <h3>${navIcon('dashboard')} نمای کلی پلتفرم دستیار هوشمند سازمانی</h3>
        <div class="grid">
          <div class="stat"><span>حالت هویتی</span><b>${identityLabel}</b></div>
          <div class="stat"><span>موتور پایگاه‌داده</span><b>${d.databaseEngine || '-'}</b></div>
          <div class="stat"><span>کاربران ثبت‌شده</span><b>${d.usersCount ?? 0}</b></div>
          <div class="stat"><span>سامانه‌های متصل</span><b>${d.applicationsCount ?? 0}</b></div>
          <div class="stat"><span>اسناد سازمانی</span><b>${d.documentsCount ?? 0}</b></div>
          <div class="stat"><span>دسترسی عمومی (مهمان)</span><b><span class="badge ${d.publicAccessEnabled ? 'badge-ok' : 'badge-warn'}">${d.publicAccessEnabled ? 'فعال' : 'غیرفعال'}</span></b></div>
        </div>
      </div>

      <div class="card">
        <h3>${navIcon('registry')} دسترسی سریع به بخش‌های کلیدی</h3>
        <div class="quick-grid">
          <button class="quick-card" onclick="switchTab('iam')">
            <div class="quick-card__icon">${navIcon('iam')}</div>
            <div><div class="quick-card__title">کاربران، نقش‌ها و دسترسی</div><div class="quick-card__desc">مدیریت کاربران، نقش‌های سازمانی و مجوزهای دسترسی</div></div>
          </button>
          <button class="quick-card" onclick="switchTab('registry')">
            <div class="quick-card__icon">${navIcon('registry')}</div>
            <div><div class="quick-card__title">سامانه‌ها و منوها</div><div class="quick-card__desc">ثبت و همگام‌سازی سامانه‌ها و مسیرهای ناوبری هوشمند</div></div>
          </button>
          <button class="quick-card" onclick="switchTab('documents')">
            <div class="quick-card__icon">${navIcon('documents')}</div>
            <div><div class="quick-card__title">مدیریت اسناد و دانش</div><div class="quick-card__desc">بارگذاری، OCR، تایید، طبقه‌بندی و انتشار اسناد</div></div>
          </button>
          <button class="quick-card" onclick="switchTab('conversations')">
            <div class="quick-card__icon">${navIcon('conversations')}</div>
            <div><div class="quick-card__title">تاریخچه مکالمات (MongoDB)</div><div class="quick-card__desc">جستجو، بازبینی، سیاست نگهداری و پاک‌سازی مکالمات</div></div>
          </button>
          <button class="quick-card" onclick="switchTab('resources')">
            <div class="quick-card__icon">${navIcon('resources')}</div>
            <div><div class="quick-card__title">مدیریت رم و AI Gateway</div><div class="quick-card__desc">تنظیم آستانه حافظه، پروفایل منابع و Hot Reload مدل‌ها</div></div>
          </button>
          <button class="quick-card" onclick="switchTab('backup-restore')">
            <div class="quick-card__icon">${navIcon('backup-restore')}</div>
            <div><div class="quick-card__title">پشتیبان‌گیری و بازیابی</div><div class="quick-card__desc">تهیه نسخه پشتیبان رمزنگاری‌شده و بازیابی کنترل‌شده</div></div>
          </button>
        </div>
      </div>`;
  }
  if (state.tab === 'iam') {
    const pg = paginateGrid(state.users, 'iam', null, (u) => `${u.username} ${u.fullName} ${(u.roles || []).join(' ')}`);
    return `
      <div class="card">
        <h3>مدیریت کاربران داخلی (Standalone IAM)</h3>
        <div class="grid">
          <div><label>نام کاربری</label><input id="u-name" /></div>
          <div><label>نام کامل</label><input id="u-full" /></div>
          <div><label>رمز عبور</label><input id="u-pass" type="password" /></div>
        </div>
        <button class="btn" onclick="createUser()">ایجاد کاربر جدید</button>
        ${renderGridToolbar('iam', { searchPlaceholder: 'جستجوی نام کاربری یا نام کامل...' })}
        <div class="table-wrap"><table><thead><tr><th>ردیف</th><th>نام کاربری</th><th>نام</th><th>نقش‌ها</th><th>وضعیت</th></tr></thead>
        <tbody>${pg.rows.map((u, i) => `<tr><td><span class="row-num">${pg.start + i + 1}</span></td><td>${u.username}</td><td>${u.fullName}</td><td>${(u.roles||[]).join('، ')}</td><td><span class="badge ${u.isActive ? 'badge-ok' : 'badge-err'}">${u.isActive ? 'فعال' : 'غیرفعال'}</span></td></tr>`).join('') || '<tr><td colspan="5">موردی یافت نشد</td></tr>'}</tbody></table></div>
        ${renderGridPager('iam', pg)}
      </div>`;
  }
  if (state.tab === 'registry') {
    const ea = state.editingApp;
    const em = state.editingMenu;
    const appsPg = paginateGrid(state.apps, 'apps', null, (a) => `${a.code} ${a.name} ${a.baseUrl}`);
    const menusPg = paginateGrid(state.menus, 'menus', null, (m) => `${m.applicationCode} ${m.title} ${m.route}`);
    return `
      <div class="card" style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;background:linear-gradient(135deg,#eff6ff,#f8fafc);border-color:#bfdbfe;">
        <div>
          <strong>همگام‌سازی خودکار با پایگاه‌داده (SSO / OAuth)</strong>
          <div style="font-size:12px;color:var(--muted);">می‌توانید سامانه‌ها و منوها را مستقیم از جداول دیتابیس ایمپورت و سپس در همین صفحه ویرایش یا حذف کنید.</div>
        </div>
        <button class="btn" onclick="switchTab('sso')">🔗 اتصال به دیتابیس و ایمپورت خودکار</button>
      </div>
      <div class="card">
        <h3>${ea ? `ویرایش سامانه (${ea.code})` : 'ثبت سامانه‌های سازمانی'}</h3>
        <div class="grid">
          <div><label>کد سامانه (مثل LOAN)</label><input id="app-code" value="${escapeAttr(ea?.code || '')}" ${ea ? 'disabled' : ''} /></div>
          <div><label>نام سامانه</label><input id="app-name" value="${escapeAttr(ea?.name || '')}" /></div>
          <div><label>آدرس پایه (URL)</label><input id="app-url" value="${escapeAttr(ea?.baseUrl || 'https://loan.internal.local')}" /></div>
        </div>
        <button class="btn" onclick="createApp()">${ea ? 'ذخیره تغییرات سامانه' : 'ثبت سامانه'}</button>
        ${ea ? `<button class="btn secondary" onclick="cancelEditApp()">انصراف</button>` : ''}
        ${renderGridToolbar('apps', { searchPlaceholder: 'جستجوی کد یا نام سامانه...' })}
        <div class="table-wrap"><table><thead><tr><th>ردیف</th><th>کد</th><th>نام</th><th>آدرس</th><th>دسترسی عمومی</th><th>عملیات</th></tr></thead>
        <tbody>${appsPg.rows.map((a, i) => `<tr><td><span class="row-num">${appsPg.start + i + 1}</span></td><td><code>${a.code}</code></td><td>${escapeAttr(a.name)}</td><td><code>${escapeAttr(a.baseUrl)}</code></td><td><span class="badge ${a.publicAccessEnabled ? 'badge-ok' : 'badge-warn'}">${a.publicAccessEnabled ? 'فعال' : 'غیرفعال'}</span></td><td style="white-space:nowrap;"><button class="btn secondary sm" onclick="editApp('${escapeAttr(a.code)}')">ویرایش</button> <button class="btn danger sm" onclick="deleteApp('${escapeAttr(a.code)}')">حذف</button></td></tr>`).join('') || '<tr><td colspan="6">موردی یافت نشد</td></tr>'}</tbody></table></div>
        ${renderGridPager('apps', appsPg)}
      </div>
      <div class="card">
        <h3>${em ? `ویرایش منو (${escapeAttr(em.title)})` : 'مدیریت منوها و مسیرها'}</h3>
        <div class="grid">
          <div><label>کد سامانه</label><input id="m-app" value="${escapeAttr(em?.applicationCode || 'LOAN')}" /></div>
          <div><label>کد منو</label><input id="m-code" value="${escapeAttr(em?.code || '')}" /></div>
          <div><label>عنوان منو</label><input id="m-title" value="${escapeAttr(em?.title || '')}" /></div>
          <div><label>مسیر (Route)</label><input id="m-route" value="${escapeAttr(em?.route || '')}" /></div>
        </div>
        <button class="btn" onclick="createMenu()">${em ? 'ذخیره تغییرات منو' : 'ثبت منو'}</button>
        ${em ? `<button class="btn secondary" onclick="cancelEditMenu()">انصراف</button>` : ''}
        ${renderGridToolbar('menus', { searchPlaceholder: 'جستجوی عنوان یا مسیر منو...' })}
        <div class="table-wrap"><table><thead><tr><th>ردیف</th><th>سامانه</th><th>عنوان</th><th>مسیر</th><th>عمومی</th><th>عملیات</th></tr></thead>
        <tbody>${menusPg.rows.map((m, i) => `<tr><td><span class="row-num">${menusPg.start + i + 1}</span></td><td><code>${escapeAttr(m.applicationCode)}</code></td><td>${escapeAttr(m.title)}</td><td><code>${escapeAttr(m.route)}</code></td><td>${m.isPublic ? 'بله' : 'خیر'}</td><td style="white-space:nowrap;"><button class="btn secondary sm" onclick="editMenu('${escapeAttr(m.id)}')">ویرایش</button> <button class="btn danger sm" onclick="deleteMenu('${escapeAttr(m.id)}')">حذف</button></td></tr>`).join('') || '<tr><td colspan="6">موردی یافت نشد</td></tr>'}</tbody></table></div>
        ${renderGridPager('menus', menusPg)}
      </div>`;
  }
  if (state.tab === 'public') {
    const p = state.publicPolicy?.policy || {};
    const apps = state.publicPolicy?.applications || [];
    return `
      <div class="card">
        <h3>مدیریت دسترسی عمومی / مهمان (PUBLIC / GUEST)</h3>
        <div class="warn-box">هشدار امنیتی: فعال‌سازی دسترسی عمومی تنها باید برای منابع و منوهای غیرمحرمانه انجام شود. اطلاعات پرسنلی و محرمانه هرگز در دسترس نقش PUBLIC قرار نمی‌گیرد.</div>
        <label>وضعیت سراسری دسترسی عمومی: <b>${p.globalEnabled ? 'فعال' : 'غیرفعال'}</b></label>
        <button class="btn ${p.globalEnabled ? 'danger' : ''}" onclick="toggleGlobalPublic(${!p.globalEnabled})">${p.globalEnabled ? 'غیرفعال‌سازی دسترسی عمومی' : 'فعال‌سازی دسترسی عمومی'}</button>
        <table><thead><tr><th>سامانه</th><th>وضعیت عمومی</th><th>عملیات</th></tr></thead>
        <tbody>${apps.map((a) => `<tr><td>${a.code} - ${a.name}</td><td>${a.publicAccessEnabled ? 'فعال' : 'غیرفعال'}</td><td><button class="btn secondary" onclick="toggleAppPublic('${a.code}', ${!a.publicAccessEnabled})">${a.publicAccessEnabled ? 'غیرفعال' : 'فعال'}</button></td></tr>`).join('')}</tbody></table>
      </div>`;
  }
  if (state.tab === 'documents') {
    const docsPg = paginateGrid(state.docs, 'docs', (d) => d.createdAt, (d) => `${d.title} ${d.applicationCode} ${d.classification} ${d.status}`);
    return `
      <div class="card">
        <h3>مدیریت اسناد سازمانی</h3>
        <div class="grid">
          <div><label>عنوان سند</label><input id="d-title" /></div>
          <div><label>کد سامانه</label><input id="d-app" value="LOAN" /></div>
          <div><label>سطح طبقه‌بندی</label>
            <select id="d-class"><option value="INTERNAL">داخلی (INTERNAL)</option><option value="PUBLIC">عمومی (PUBLIC)</option><option value="CONFIDENTIAL">محرمانه (CONFIDENTIAL)</option></select>
          </div>
          <div><label>فایل سند</label><input id="d-file" type="file" /></div>
        </div>
        <button class="btn" onclick="uploadDoc()">بارگذاری سند</button>
        ${renderGridToolbar('docs', { withDate: true, searchPlaceholder: 'جستجوی عنوان یا سامانه...' })}
        <div class="table-wrap"><table><thead><tr><th>ردیف</th><th>عنوان</th><th>سامانه</th><th>طبقه‌بندی</th><th>وضعیت</th><th>تاریخ ثبت (شمسی)</th><th>عمومی</th><th>عملیات</th></tr></thead>
        <tbody>${docsPg.rows.map((d, i) => `<tr><td><span class="row-num">${docsPg.start + i + 1}</span></td><td>${d.title}</td><td><code>${d.applicationCode}</code></td><td>${d.classification === 'PUBLIC' ? 'عمومی' : d.classification === 'CONFIDENTIAL' ? 'محرمانه' : 'داخلی'}</td><td>${d.status === 'PUBLISHED' ? '<span class="badge badge-ok">منتشرشده</span>' : '<span class="badge badge-warn">پیش‌نویس</span>'}</td><td>${formatJalaliDateTime(d.createdAt)}</td><td>${d.isPublic ? 'بله' : 'خیر'}</td><td><button class="btn secondary sm" onclick="publishDoc('${d.id}', ${d.classification === 'PUBLIC'})">انتشار</button></td></tr>`).join('') || '<tr><td colspan="8">سندی یافت نشد</td></tr>'}</tbody></table></div>
        ${renderGridPager('docs', docsPg)}
      </div>`;
  }
  if (state.tab === 'sso') {
    const sd = state.ssoDb;
    const renderColOpts = (cols, selected) =>
      `<option value="">-- انتخاب ستون --</option>` +
      cols.map((c) => `<option value="${escapeAttr(c.name)}" ${selected === c.name ? 'selected' : ''}>${c.name} (${c.dataType})</option>`).join('');
    const renderTableOpts = (tables, selected) =>
      `<option value="">-- انتخاب جدول --</option>` +
      tables.map((t) => `<option value="${escapeAttr(t.name)}" ${selected === t.name ? 'selected' : ''}>${t.name}</option>`).join('');
    const renderPreviewTable = (rows) => {
      if (!rows || !rows.length) return '';
      const keys = Object.keys(rows[0]).slice(0, 7);
      return `<div class="table-wrap"><table><thead><tr><th>ردیف</th>${keys.map((k) => `<th><code>${k}</code></th>`).join('')}</tr></thead>
        <tbody>${rows.map((r, i) => `<tr><td><span class="row-num">${i + 1}</span></td>${keys.map((k) => `<td>${escapeAttr(String(r[k] ?? ''))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
    };
    return `
      <div class="card">
        <h3>پیکربندی SSO API (احراز هویت OIDC)</h3>
        <div class="grid">
          <div><label>آدرس پایه SSO API</label><input id="sso-url" value="${escapeAttr(state.ssoApi.baseUrl)}" placeholder="https://oauth.aanet.ir" /></div>
          <div><label>مسیر اعتبارسنجی توکن</label><input id="sso-val" value="${escapeAttr(state.ssoApi.tokenValidation)}" placeholder="/auth/introspect" /></div>
          <div><label>مسیر JWKS</label><input id="sso-jwks" value="${escapeAttr(state.ssoApi.jwks)}" placeholder="/.well-known/jwks.json" /></div>
        </div>
        <button class="btn" onclick="saveSsoApi()">ذخیره پیکربندی SSO API</button>
      </div>

      <div class="card">
        <h3>اتصال به پایگاه‌داده SSO و ایمپورت بصری سامانه‌ها و منوها (برای راهنمای چت)</h3>
        <div class="grid">
          <div><label>موتور دیتابیس</label>
            <select id="ssodb-engine">
              <option value="POSTGRES" ${sd.engine === 'POSTGRES' ? 'selected' : ''}>PostgreSQL</option>
              <option value="MSSQL" ${sd.engine === 'MSSQL' ? 'selected' : ''}>SQL Server</option>
              <option value="ORACLE" ${sd.engine === 'ORACLE' ? 'selected' : ''}>Oracle</option>
              <option value="MYSQL" ${sd.engine === 'MYSQL' ? 'selected' : ''}>MySQL</option>
            </select>
          </div>
          <div><label>میزبان (Host)</label><input id="ssodb-host" value="${escapeAttr(sd.host)}" /></div>
          <div><label>پورت</label><input id="ssodb-port" type="number" value="${escapeAttr(sd.port)}" /></div>
          <div><label>نام دیتابیس (مثل oauth)</label><input id="ssodb-name" value="${escapeAttr(sd.database)}" /></div>
          <div><label>نام کاربری (Read-Only)</label><input id="ssodb-user" value="${escapeAttr(sd.username)}" /></div>
          <div><label>رمز عبور</label><input id="ssodb-pass" type="password" value="${escapeAttr(sd.password)}" placeholder="••••••••" /></div>
        </div>
        <div style="margin-top:8px;">
          <button class="btn secondary" onclick="testSsoDb()">تست اتصال</button>
          <button class="btn" onclick="discoverSsoDb()">بارگذاری اسکیما و جداول</button>
        </div>

        ${sd.tables.length ? `
        <div class="step-box" style="margin-top:16px;">
          <h4>۱) انتخاب جدول سامانه‌ها و نگاشت ستون‌ها</h4>
          <div class="grid">
            <div><label>اسکیما</label>
              <select id="ssodb-schema" onchange="discoverSsoDb(this.value)">
                ${sd.schemas.map((s) => `<option value="${escapeAttr(s)}" ${sd.activeSchema === s ? 'selected' : ''}>${s}</option>`).join('')}
              </select>
            </div>
            <div><label>جدول سامانه‌ها (مثلاً tb_system)</label>
              <select id="ssodb-systable">${renderTableOpts(sd.tables, sd.sysTable)}</select>
            </div>
            <div style="display:flex;align-items:flex-end;">
              <button class="btn secondary sm" type="button" onclick="inspectSsoTable('sys')">پیش‌نمایش و بارگذاری ستون‌ها</button>
            </div>
          </div>
          ${sd.sysCols.length ? `
          <div class="grid" style="margin-top:10px;">
            <div><label>ستون کد/شناسه سامانه</label><select id="sys-col-code">${renderColOpts(sd.sysCols, sd.sysMap.codeCol)}</select></div>
            <div><label>ستون نام سامانه</label><select id="sys-col-name">${renderColOpts(sd.sysCols, sd.sysMap.nameCol)}</select></div>
            <div><label>ستون نشانی (URL - اختیاری)</label><select id="sys-col-url">${renderColOpts(sd.sysCols, sd.sysMap.urlCol)}</select></div>
          </div>
          ${renderPreviewTable(sd.sysPreview)}
          ` : ''}
        </div>

        <div class="step-box">
          <h4>۲) انتخاب جدول منوها و نگاشت ستون‌ها</h4>
          <div class="grid">
            <div><label>جدول منوها (مثلاً tb_system_menu)</label>
              <select id="ssodb-menutable">${renderTableOpts(sd.tables, sd.menuTable)}</select>
            </div>
            <div style="display:flex;align-items:flex-end;">
              <button class="btn secondary sm" type="button" onclick="inspectSsoTable('menu')">پیش‌نمایش و بارگذاری ستون‌ها</button>
            </div>
          </div>
          ${sd.menuCols.length ? `
          <div class="grid" style="margin-top:10px;">
            <div><label>ستون عنوان منو (فارسی)</label><select id="menu-col-title">${renderColOpts(sd.menuCols, sd.menuMap.titleCol)}</select></div>
            <div><label>ستون مسیر صفحه (Route / Link)</label><select id="menu-col-route">${renderColOpts(sd.menuCols, sd.menuMap.routeCol)}</select></div>
            <div><label>ستون شناسه/کد سامانه</label><select id="menu-col-app">${renderColOpts(sd.menuCols, sd.menuMap.appCol)}</select></div>
            <div><label>ستون کد منو (اختیاری)</label><select id="menu-col-code">${renderColOpts(sd.menuCols, sd.menuMap.codeCol)}</select></div>
          </div>
          ${renderPreviewTable(sd.menuPreview)}
          ` : ''}
        </div>

        <div style="margin-top:14px;">
          <button class="btn" onclick="importSsoDb()">ایمپورت سامانه‌ها و منوها به دستیار هوشمند</button>
        </div>
        ` : ''}

        ${state.ssoSyncHistory.length ? `
        <h4 style="margin-top:18px;">تاریخچه همگام‌سازی و ایمپورت</h4>
        <div class="table-wrap"><table><thead><tr><th>ردیف</th><th>زمان (شمسی)</th><th>منبع / اسکیما</th><th>تعداد رکوردهای ایمپورت‌شده</th><th>وضعیت</th></tr></thead>
        <tbody>${state.ssoSyncHistory.map((h, i) => `<tr><td><span class="row-num">${i + 1}</span></td><td>${formatJalaliDateTime(h.syncedAt || h.timestamp)}</td><td><code>${escapeAttr(h.source || h.schema || 'public')}</code></td><td>${h.records ?? ((h.importedApps || 0) + (h.importedMenus || 0))}</td><td><span class="badge badge-ok">موفق</span></td></tr>`).join('')}</tbody></table></div>
        ` : ''}
      </div>`;
  }
  if (state.tab === 'rag') {
    return `
      <div class="card">
        <h3>تنظیمات موتور RAG و مدل بومی</h3>
        <div class="grid">
          <div><label>مدل LLM فعال (GGUF)</label><input id="rag-llm" value="${state.modelConfig.activeLlmModel || ''}" /></div>
          <div><label>تعداد نتایج بازیابی (Top-K)</label><input id="rag-topk" type="number" value="${state.ragConfig.topK || 6}" /></div>
          <div><label>وزن جستجوی برداری</label><input id="rag-dw" type="number" step="0.05" value="${state.ragConfig.denseWeight || 0.65}" /></div>
        </div>
        <button class="btn" onclick="saveRag()">ذخیره تنظیمات RAG</button>
      </div>`;
  }
  if (state.tab === 'conversations') {
    const cs = state.convStats || {};
    const ch = state.convHealth || {};
    const cr = state.convRetention || {};
    const convLogs = (state.auditLogs || []).filter((l) => (l.resourceType || '').includes('CONVERSATION') || (l.action || '').includes('CONVERSATION') || (l.action || '').includes('RETENTION'));
    return `
      <div class="card">
        <h3>مدیریت مکالمات و تاریخچه چت (MongoDB)</h3>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px;">
          <button class="btn ${state.convSubTab==='overview'?'':'secondary'}" onclick="setConvSubTab('overview')">داشبورد و سلامت MongoDB</button>
          <button class="btn ${state.convSubTab==='search'?'':'secondary'}" onclick="setConvSubTab('search')">همه مکالمات / جستجو / تاریخچه</button>
          <button class="btn ${state.convSubTab==='retention'?'':'secondary'}" onclick="setConvSubTab('retention')">سیاست نگهداری و پاک‌سازی</button>
          <button class="btn ${state.convSubTab==='purge'?'danger':'secondary'}" onclick="setConvSubTab('purge')">حذف کاربر / پاک‌سازی سراسری</button>
        </div>

        ${state.convSubTab === 'overview' ? `
          <div class="grid">
            <div class="stat"><span>کل مکالمات</span><b>${cs.totalConversations ?? 0}</b></div>
            <div class="stat"><span>کل پیام‌ها</span><b>${cs.totalMessages ?? 0}</b></div>
            <div class="stat"><span>مکالمات فعال</span><b>${cs.activeConversations ?? 0}</b></div>
            <div class="stat"><span>کاربران احراز هویت شده</span><b>${cs.authenticatedUsersCount ?? 0}</b></div>
            <div class="stat"><span>نشست‌های عمومی (مهمان)</span><b>${cs.anonymousSessionsCount ?? 0}</b></div>
            <div class="stat"><span>وضعیت MongoDB</span><b>${ch.status || cs.storageEngine || '-'}</b></div>
            <div class="stat"><span>حجم تخمینی (بایت)</span><b>${cs.estimatedStorageBytes ?? 0}</b></div>
          </div>
          <h4 style="margin-top:16px;">گزارش ممیزی مکالمات</h4>
          <table><thead><tr><th>زمان</th><th>عامل</th><th>عملیات</th><th>شناسه</th><th>وضعیت</th></tr></thead>
          <tbody>${convLogs.slice(0, 15).map((l) => `<tr><td>${l.timestamp}</td><td>${l.actorId}</td><td>${l.action}</td><td>${l.resourceId || '-'}</td><td>${l.status}</td></tr>`).join('')}</tbody></table>
        ` : ''}

        ${state.convSubTab === 'search' ? `
          <div class="grid">
            <div><label>جستجو در عنوان/متن</label><input id="cs-q" /></div>
            <div><label>کد سامانه</label><input id="cs-app" placeholder="LOAN" /></div>
            <div><label>شناسه کاربر</label><input id="cs-uid" /></div>
            <div><label>نوع هویت</label>
              <select id="cs-ptype"><option value="">همه</option><option value="SSO_AUTHENTICATED">SSO</option><option value="LOCAL_AUTHENTICATED">Local</option><option value="ANONYMOUS_PUBLIC">Public</option></select>
            </div>
          </div>
          <button class="btn" onclick="searchConvs()">جستجو</button>
          <table><thead><tr><th>شناسه</th><th>کاربر</th><th>نوع</th><th>سامانه</th><th>عنوان</th><th>پیام‌ها</th><th>عملیات</th></tr></thead>
          <tbody>${state.convList.map((c) => `<tr>
            <td>${c.conversationId.slice(0,8)}...</td>
            <td>${c.username || c.sessionId || '-'}</td>
            <td>${c.principalType}</td>
            <td>${c.applicationCode}</td>
            <td>${c.title}</td>
            <td>${(c.messages||[]).length}</td>
            <td>
              <button class="btn secondary" onclick="viewConvDetail('${c.conversationId}')">جزئیات</button>
              <button class="btn danger" onclick="deleteOneConv('${c.conversationId}', ${(c.messages||[]).length})">حذف</button>
            </td>
          </tr>`).join('')}</tbody></table>
          ${state.convDetail ? `
            <div class="card" style="margin-top:16px;background:#f8fafc;">
              <h4>جزئیات مکالمه: ${state.convDetail.conversationId} (${state.convDetail.principalType})</h4>
              ${(state.convDetail.messages || []).map((m) => `
                <div style="padding:8px 12px;margin:6px 0;border-radius:8px;background:${m.role==='USER'?'#dbeafe':'#fff'};border:1px solid #cbd5e1;">
                  <b>${m.role === 'USER' ? 'کاربر' : 'دستیار'}:</b> ${m.content}
                  <div style="font-size:11px;color:#64748b;margin-top:4px;">زمان: ${m.timestamp} ${m.modelId ? `| مدل: ${m.modelId}` : ''} ${m.responseDurationMs ? `| تاخیر: ${m.responseDurationMs}ms` : ''}</div>
                </div>
              `).join('')}
            </div>
          ` : ''}
        ` : ''}

        ${state.convSubTab === 'retention' ? `
          <div class="grid">
            <div><label>نگهداری سراسری (روز)</label><input id="ret-global" type="number" value="${cr.globalRetentionDays ?? 90}" /></div>
            <div><label>نگهداری مکالمات عمومی (روز)</label><input id="ret-public" type="number" value="${cr.publicRetentionDays ?? 30}" /></div>
            <div><label>نگهداری نسخه‌های پشتیبان (روز)</label><input id="ret-backup" type="number" value="${cr.backupRetentionDays ?? 30}" /></div>
          </div>
          <button class="btn" onclick="saveRetention()">ذخیره سیاست نگهداری</button>
          <button class="btn secondary" onclick="runRetentionNow()">اجرای پاک‌سازی دوره‌ای اکنون</button>
        ` : ''}

        ${state.convSubTab === 'purge' ? `
          <div class="warn-box">هشدار: حذف مکالمات از MongoDB دائمی است، اما نسخه‌های پشتیبان قبلی بر اساس سیاست نگهداری پشتیبان (${cr.backupRetentionDays ?? 30} روز) باقی می‌مانند.</div>
          <h4>حذف تاریخچه یک کاربر</h4>
          <input id="del-uid" placeholder="شناسه کاربر یا نشست" />
          <button class="btn danger" onclick="deleteUserConvs()">حذف تمام مکالمات این کاربر</button>
          <h4 style="margin-top:20px;">پاک‌سازی سراسری کل مکالمات سیستم (ویژه مدیر ارشد)</h4>
          <input id="purge-phrase" placeholder="عبارت DELETE_ALL_CONVERSATIONS را وارد کنید" />
          <button class="btn danger" onclick="purgeAllConvs()">پاک‌سازی کل مکالمات سیستم</button>
        ` : ''}
      </div>`;
  }
  if (state.tab === 'mongo-security') {
    const md = state.mongoDash || { connection: {}, warnings: [], recentEvents: [] };
    const c = md.connection || {};
    return `
      <div class="card">
        <h3>مدیریت امنیت و دسترسی شبکه MongoDB</h3>
        <div class="grid">
          <div class="stat"><span>وضعیت اتصال</span><b>${c.lastStatus || '-'}</b></div>
          <div class="stat"><span>رمزنگاری TLS</span><b>${c.tlsEnabled ? 'فعال' : 'غیرفعال'}</b></div>
          <div class="stat"><span>تلاش‌های مسدودشده</span><b>${md.failedConnectionAttempts ?? 0}</b></div>
          <div class="stat"><span>قوانین شبکه</span><b>${md.networkRulesCount ?? 0}</b></div>
        </div>
        ${(md.warnings || []).map((w) => `<div class="warn-box">${w}</div>`).join('')}
        <div class="grid" style="margin-top:12px;">
          <div><label>میزبان</label><input id="mg-host" value="${c.host || ''}" /></div>
          <div><label>پورت</label><input id="mg-port" type="number" value="${c.port || 27017}" /></div>
          <div><label>محدودیت نرخ (در دقیقه)</label><input id="mg-rate" type="number" value="${c.rateLimitPerMin || 120}" /></div>
          <div><label>وضعیت TLS</label><select id="mg-tls"><option value="false" ${!c.tlsEnabled?'selected':''}>غیرفعال</option><option value="true" ${c.tlsEnabled?'selected':''}>فعال</option></select></div>
        </div>
        <button class="btn" onclick="saveMongoSec()">ذخیره تنظیمات امنیتی</button>
        <button class="btn secondary" onclick="testMongoSec()">تست اتصال واقعی</button>
      </div>
      <div class="card">
        <h4>فهرست IP / CIDR مجاز و مسدود</h4>
        <div class="grid">
          <div><label>رنج IP یا CIDR</label><input id="nr-cidr" placeholder="10.20.0.0/16" /></div>
          <div><label>نوع</label><select id="nr-act"><option value="ALLOW">ALLOW (مجاز)</option><option value="DENY">DENY (مسدود)</option></select></div>
          <div><label>توضیحات</label><input id="nr-desc" /></div>
        </div>
        <button class="btn" onclick="addNetRule()">افزودن قانون شبکه</button>
        <table><thead><tr><th>CIDR</th><th>عملیات</th><th>توضیحات</th><th>حذف</th></tr></thead>
        <tbody>${state.mongoRules.map((r) => `<tr><td>${r.cidr}</td><td>${r.action}</td><td>${r.description}</td><td><button class="btn danger" onclick="delNetRule('${r.id}')">حذف</button></td></tr>`).join('')}</tbody></table>
      </div>
      <div class="card">
        <h4>حساب‌های کاربری مبتنی بر نقش MongoDB (بدون استفاده از Root)</h4>
        <table><thead><tr><th>نام کاربری</th><th>نقش</th><th>دیتابیس</th><th>وضعیت</th></tr></thead>
        <tbody>${state.mongoAccounts.map((a) => `<tr><td>${a.username}</td><td>${a.roleType}</td><td>${a.database}</td><td>${a.isActive ? 'فعال' : 'غیرفعال'}</td></tr>`).join('')}</tbody></table>
      </div>`;
  }
  if (state.tab === 'doc-storage') {
    const sc = state.storageCfg?.config || {};
    const sb = state.storageBrowse || { entries: [], approvedRoots: [] };
    return `
      <div class="card">
        <h3>مدیریت فضای ذخیره‌سازی اسناد سازمانی</h3>
        <p style="font-size:12px;color:#64748b;">مسیر فعلی اسناد: <b>${sc.basePath || '-'}</b> | فضای آزاد: <b>${Math.round(((state.storageCfg?.disk?.freeBytes||0)/(1024*1024*1024))*100)/100} GB</b></p>
        <h4>مرورگر بصری پوشه‌های مجاز سرور</h4>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
          ${(sb.approvedRoots || []).map((r) => `<button class="btn secondary" onclick="browseDir('${r.replace(/\\/g,'\\\\')}')">ریشه: ${r}</button>`).join('')}
        </div>
        <p style="font-size:12px;">مسیر جاری: <code>${sb.currentPath || ''}</code></p>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          ${(sb.entries || []).map((e) => `<button class="btn secondary" onclick="browseDir('${e.path.replace(/\\/g,'\\\\')}')">📁 ${e.name}</button>`).join('')}
        </div>
        <div class="grid" style="margin-top:12px;">
          <div><label>ساخت پوشه جدید در مسیر جاری</label><input id="st-newdir" placeholder="docs-nas-01" /></div>
        </div>
        <button class="btn" onclick="mkdirStorage()">ایجاد پوشه</button>
        <button class="btn secondary" onclick="testStorageRw()">تست خواندن/نوشتن</button>
        <button class="btn" onclick="planStorageMig()">پیش‌نمایش انتقال اسناد به مسیر جاری</button>
        ${state.migrationPlan ? `
          <div class="warn-box">
            برنامه انتقال: ${state.migrationPlan.fileCount} فایل (${state.migrationPlan.totalBytes} بایت) از <code>${state.migrationPlan.sourcePath}</code> به <code>${state.migrationPlan.targetPath}</code>.
            <button class="btn danger" onclick="execStorageMig('${state.migrationPlan.targetPath.replace(/\\/g,'\\\\')}')">تایید و اجرای انتقال با بررسی Checksum</button>
          </div>
        ` : ''}
      </div>`;
  }
  if (state.tab === 'backup-restore') {
    const bd = state.backupDash || {};
    return `
      <div class="card">
        <h3>مدیریت متمرکز پشتیبان‌گیری و بازیابی پایگاه‌های داده</h3>
        <div class="grid">
          <div class="stat"><span>پایگاه‌های ثبت‌شده</span><b>${bd.totalDatabases ?? 0}</b></div>
          <div class="stat"><span>پشتیبان‌های معتبر</span><b>${bd.successfulBackups ?? 0}</b></div>
          <div class="stat"><span>زمان‌بندی‌های فعال</span><b>${bd.activeSchedules ?? 0}</b></div>
          <div class="stat"><span>نسخه کلید رمزنگاری</span><b>v${bd.activeKeyVersion ?? 1}</b></div>
        </div>
        <button class="btn secondary" onclick="rotateBackupKey()">چرخش کلید رمزنگاری پشتیبان</button>
      </div>
      <div class="card">
        <h4>پایگاه‌های داده ثبت‌شده و پشتیبان‌گیری فوری</h4>
        <table><thead><tr><th>نام</th><th>نوع</th><th>میزبان</th><th>آخرین پشتیبان معتبر</th><th>عملیات</th></tr></thead>
        <tbody>${state.backupDbs.map((d) => `<tr><td>${d.name}</td><td>${d.type}</td><td>${d.host}:${d.port}</td><td>${d.lastSuccessfulBackupAt || 'ندارد'}</td><td><button class="btn" onclick="backupNow('${d.id}')">ایجاد پشتیبان فوری</button></td></tr>`).join('')}</tbody></table>
      </div>
      <div class="card">
        <h4>فهرست نسخه‌های پشتیبان و بازیابی کنترل‌شده</h4>
        <table><thead><tr><th>شناسه</th><th>دیتابیس</th><th>حجم (بایت)</th><th>وضعیت</th><th>رمزنگاری</th><th>عملیات</th></tr></thead>
        <tbody>${state.backupsList.map((b) => `<tr>
          <td>${b.id}</td><td>${b.databaseName}</td><td>${b.sizeBytes}</td><td>${b.status}</td><td>${b.encrypted?'AES-256-GCM':'خیر'}</td>
          <td>
            <button class="btn secondary" onclick="verifyBak('${b.id}')">بررسی صحت</button>
            <button class="btn danger" onclick="restoreBak('${b.id}')">بازیابی</button>
          </td>
        </tr>`).join('')}</tbody></table>
      </div>`;
  }
  if (state.tab === 'orgs') {
    return `
      <div class="card">
        <h3>مدیریت سازمان‌ها و ایزوله‌سازی مستاجرین (Multi-Tenant)</h3>
        <div class="grid">
          <div><label>کد سازمان</label><input id="org-code" placeholder="BANK_CENTRAL" /></div>
          <div><label>نام سازمان</label><input id="org-name" placeholder="بانک مرکزی" /></div>
        </div>
        <button class="btn" onclick="createOrg()">ثبت سازمان جدید</button>
        <table><thead><tr><th>شناسه</th><th>کد</th><th>نام</th><th>حالت هویتی</th><th>وضعیت</th></tr></thead>
        <tbody>${state.orgsList.map((o) => `<tr><td>${o.id}</td><td>${o.code}</td><td>${o.name}</td><td>${o.authMode}</td><td><span class="badge ${o.isActive?'badge-ok':'badge-err'}">${o.isActive?'فعال':'غیرفعال'}</span></td></tr>`).join('')}</tbody></table>
      </div>`;
  }
  if (state.tab === 'resources') {
    const rt = state.ramTelemetry || { policy: {}, warnings: [] };
    const p = rt.policy || {};
    return `
      <div class="card">
        <h3>مدیریت رم قابل پیکربندی و منابع سخت‌افزاری</h3>
        <div class="grid">
          <div class="stat"><span>رم کل سرور</span><b>${rt.hostTotalRamGb ?? '-'} GB</b></div>
          <div class="stat"><span>رم آزاد فعلی</span><b>${rt.hostAvailableRamGb ?? '-'} GB</b></div>
          <div class="stat"><span>هسته‌های CPU</span><b>${rt.cpuCores ?? '-'}</b></div>
          <div class="stat"><span>پروفایل فعال</span><b>${p.profileName || '-'}</b></div>
        </div>
        ${(rt.warnings || []).map((w) => `<div class="warn-box">${w}</div>`).join('')}
        <div style="margin:10px 0;">
          <button class="btn secondary" onclick="applyRamProfile('LOW_RESOURCE')">پروفایل کم‌مصرف</button>
          <button class="btn secondary" onclick="applyRamProfile('BALANCED')">پروفایل متعادل</button>
          <button class="btn secondary" onclick="applyRamProfile('HIGH_THROUGHPUT')">پروفایل پرظرفیت</button>
        </div>
        <div class="grid">
          <div><label>حداقل رم الزامی (GB)</label><input id="ram-minreq" type="number" value="${p.minimum_required_ram_gb ?? 64}" /></div>
          <div><label>حداقل رم آزاد (GB)</label><input id="ram-minavail" type="number" value="${p.minimum_available_ram_gb ?? 16}" /></div>
          <div><label>رزرو سیستم‌عامل (GB)</label><input id="ram-res" type="number" value="${p.reserved_system_ram_gb ?? 12}" /></div>
          <div><label>سقف رم هر مدل (GB)</label><input id="ram-maxmdl" type="number" value="${p.maximum_model_ram_gb ?? 36}" /></div>
          <div><label>حداکثر استنتاج هم‌زمان</label><input id="ram-conc" type="number" value="${p.maximum_concurrent_inference ?? 4}" /></div>
        </div>
        <button class="btn" onclick="saveRamPolicy()">ذخیره سیاست رم</button>
      </div>
      <div class="card">
        <h4>🔌 اتصال به سرویس مدل خارجی (Ollama / LM Studio / API اینترنتی)</h4>
        <div class="grid">
          <div><label>نوع سرویس</label>
            <select id="ext-provider" onchange="onExtProviderChange(this.value)">
              <option value="OLLAMA" ${state.extProvider.provider === 'OLLAMA' ? 'selected' : ''}>Ollama (محلی/شبکه)</option>
              <option value="LM_STUDIO" ${state.extProvider.provider === 'LM_STUDIO' ? 'selected' : ''}>LM Studio (محلی/شبکه)</option>
              <option value="OPENAI_COMPATIBLE" ${state.extProvider.provider === 'OPENAI_COMPATIBLE' ? 'selected' : ''}>API اینترنتی / OpenAI-Compatible</option>
            </select>
          </div>
          <div><label>نشانی سرویس (Endpoint URL)</label><input id="ext-url" dir="ltr" value="${escapeAttr(state.extProvider.endpointUrl)}" placeholder="http://127.0.0.1:11434" /></div>
          <div><label>کلید API (اختیاری - برای API اینترنتی)</label><input id="ext-key" type="password" dir="ltr" value="${escapeAttr(state.extProvider.apiKey)}" placeholder="sk-..." /></div>
        </div>
        <button class="btn" onclick="discoverExternalModels()">🔍 دریافت مدل‌های در دسترس</button>
        ${state.extProvider.error ? `<div class="warn-box" style="margin-top:10px;">خطا در اتصال: ${escapeAttr(state.extProvider.error)}</div>` : ''}
        ${state.extProvider.discovered.length ? `
          <div style="margin-top:12px;">
            <strong>مدل‌های یافت‌شده در ${escapeAttr(state.extProvider.provider)}:</strong>
            <div style="display:flex;flex-wrap:wrap;gap:10px;margin:8px 0;">
              ${state.extProvider.discovered.map((m, idx) => `
                <label style="display:inline-flex;align-items:center;gap:6px;padding:6px 10px;border:1px solid var(--border);border-radius:8px;background:var(--surface-soft);cursor:pointer;">
                  <input type="checkbox" class="ext-model-chk" value="${escapeAttr(m.id)}" checked />
                  <span>${escapeAttr(m.name)}${m.details ? ` <small>(${escapeAttr(m.details)})</small>` : ''}</span>
                </label>
              `).join('')}
            </div>
            <button class="btn" onclick="importExternalModels()">➕ افزودن مدل‌های انتخاب‌شده به لیست مدل‌های عامل‌ها</button>
          </div>
        ` : ''}
      </div>
      <div class="card">
        <h4>مدل‌های AI و بارگذاری بدون توقف (Hot Reload)</h4>
        <table><thead><tr><th>نام مدل</th><th>ارائه‌دهنده</th><th>نقش</th><th>رم تخمینی</th><th>وضعیت</th><th>عملیات</th></tr></thead>
        <tbody>${state.modelsList.map((m) => `<tr><td>${escapeAttr(m.name)}</td><td>${escapeAttr(m.provider)}</td><td>${escapeAttr(m.role)}</td><td>${m.estimatedRamGb} GB</td><td>${escapeAttr(m.healthState)}</td><td><button class="btn sm" onclick="hotReloadModel('${m.id}')">فعال‌سازی (Hot Reload)</button></td></tr>`).join('')}</tbody></table>
      </div>`;
  }
  if (state.tab === 'agents-kg') {
    const models = state.modelsList || [];
    const extCount = models.filter((m) => ['OLLAMA', 'LM_STUDIO', 'OPENAI_COMPATIBLE'].includes(m.provider)).length;
    return `
      <div class="card">
        <h3>عامل‌های هوشمند، ابزارها (Tool/MCP) و گراف دانش</h3>
        <div class="grid">
          <div class="stat"><span>تعداد عامل‌ها</span><b>${state.agentsList.length}</b></div>
          <div class="stat"><span>ابزارهای ثبت‌شده</span><b>${state.toolsList.length}</b></div>
          <div class="stat"><span>گره‌های گراف دانش</span><b>${state.kgGraph.nodes.length}</b></div>
          <div class="stat"><span>فرآیندهای گردش‌کار</span><b>${state.workflowsList.length}</b></div>
        </div>
        ${extCount === 0 ? `<div style="margin:10px 0;padding:10px 14px;border-radius:10px;background:#eff6ff;border:1px solid #bfdbfe;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;font-size:13px;">
          <span>مدل‌های پیش‌فرض در لیست قابل انتخاب هستند. برای افزودن مدل‌های <b>Ollama</b>، <b>LM Studio</b> یا <b>API اینترنتی</b>، ابتدا سرویس را در بخش مدیریت AI متصل کنید.</span>
          <button class="btn secondary sm" onclick="switchTab('resources')">⚙️ تنظیمات Ollama / LM Studio / API</button>
        </div>` : ''}
        <h4>عامل‌های ثبت‌شده</h4>
        <table><thead><tr><th>نام</th><th>دسته</th><th>مدل انتخابی</th><th>وضعیت</th></tr></thead>
        <tbody>${state.agentsList.map((a) => {
          const hasAssigned = models.some((m) => m.id === a.assignedModelId || m.name === a.assignedModelId);
          return `<tr>
            <td>${escapeAttr(a.name)}</td>
            <td>${escapeAttr(a.category)}</td>
            <td>
              <select onchange="assignAgentModel('${escapeAttr(a.id)}', this.value)" style="min-width:240px;">
                ${!hasAssigned && a.assignedModelId ? `<option value="${escapeAttr(a.assignedModelId)}" selected>${escapeAttr(a.assignedModelId)} (پیش‌فرض)</option>` : ''}
                ${models.map((m) => `<option value="${escapeAttr(m.id)}" ${(a.assignedModelId === m.id || a.assignedModelId === m.name) ? 'selected' : ''}>${escapeAttr(m.name)} (${escapeAttr(m.provider)})</option>`).join('')}
              </select>
            </td>
            <td>${a.enabled?'فعال':'غیرفعال'}</td>
          </tr>`;
        }).join('')}</tbody></table>
        <h4 style="margin-top:16px;">ابزارها و اتصال‌دهنده‌های MCP</h4>
        <table><thead><tr><th>نام ابزار</th><th>نوع اتصال</th><th>سطح دسترسی</th><th>نیازمند تایید</th></tr></thead>
        <tbody>${state.toolsList.map((t) => `<tr><td>${t.name}</td><td>${t.transport}</td><td>${t.accessType}</td><td>${t.requiresApproval?'بله':'خیر'}</td></tr>`).join('')}</tbody></table>
      </div>`;
  }
  if (state.tab === 'governance') {
    const om = state.obsMetrics || {};
    return `
      <div class="card">
        <h3>حاکمیت هوش مصنوعی، ارزیابی و رصد (Observability)</h3>
        <div class="grid">
          <div class="stat"><span>کل ردگیری‌ها (Traces)</span><b>${om.totalTraces ?? 0}</b></div>
          <div class="stat"><span>میانگین تاخیر</span><b>${om.avgLatencyMs ?? 0} ms</b></div>
          <div class="stat"><span>تلاش‌های مسدودشده</span><b>${om.blockedCount ?? 0}</b></div>
          <div class="stat"><span>دارایی‌های حاکمیتی</span><b>${state.govItems.length}</b></div>
        </div>
      </div>`;
  }
  if (state.tab === 'faq-topics') {
    const et = state.editingTopic;
    const appOpts = getAppOptions();
    const pg = paginateGrid(state.faqTopics, 'faq-topics', (t) => t.updatedAt, (t) => `${formatAppLabel(t.applicationCode)} ${t.title} ${t.description}`);
    return `
      <div class="card">
        <h3>${et ? 'ویرایش موضوع' : 'ثبت موضوع جدید برای هر سامانه'}</h3>
        <div class="grid">
          <div><label>سامانه</label>
            <select id="ft-app">
              ${appOpts.map((c) => `<option value="${escapeAttr(c)}" ${(et?.applicationCode || 'HOZOORINO') === c ? 'selected' : ''}>${escapeAttr(formatAppLabel(c))}</option>`).join('')}
            </select>
          </div>
          <div><label>عنوان موضوع</label><input id="ft-title" value="${escapeAttr(et?.title || '')}" placeholder="مثلاً: تردد و حضور و غیاب" /></div>
          <div><label>توضیحات (اختیاری)</label><input id="ft-desc" value="${escapeAttr(et?.description || '')}" placeholder="توضیح کوتاه درباره این موضوع..." /></div>
          <div><label>وضعیت</label>
            <select id="ft-active">
              <option value="true" ${et?.isActive !== false ? 'selected' : ''}>فعال</option>
              <option value="false" ${et?.isActive === false ? 'selected' : ''}>غیرفعال</option>
            </select>
          </div>
        </div>
        <button class="btn" onclick="saveFaqTopic()">${et ? 'ذخیره تغییرات موضوع' : 'ثبت موضوع جدید'}</button>
        ${et ? `<button class="btn secondary" onclick="cancelEditFaqTopic()">انصراف از ویرایش</button>` : ''}

        ${renderGridToolbar('faq-topics', { searchPlaceholder: 'جستجو بر اساس نام یا کد سامانه یا عنوان موضوع...' })}
        <div class="table-wrap"><table><thead><tr><th>ردیف</th><th>سامانه</th><th>عنوان موضوع</th><th>توضیحات</th><th>وضعیت</th><th>آخرین بروزرسانی</th><th>عملیات</th></tr></thead>
        <tbody>${pg.rows.map((t, i) => `<tr>
          <td><span class="row-num">${pg.start + i + 1}</span></td>
          <td><span class="badge badge-info">${escapeAttr(formatAppLabel(t.applicationCode))}</span></td>
          <td><b>${escapeAttr(t.title)}</b></td>
          <td>${escapeAttr(t.description || '—')}</td>
          <td><span class="badge ${t.isActive ? 'badge-ok' : 'badge-warn'}">${t.isActive ? 'فعال' : 'غیرفعال'}</span></td>
          <td>${formatJalaliDateTime(t.updatedAt)}</td>
          <td style="white-space:nowrap;">
            <button class="btn secondary sm" onclick="editFaqTopic('${t.id}')">ویرایش</button>
            <button class="btn secondary sm" onclick="toggleFaqTopic('${t.id}')">${t.isActive ? 'غیرفعال' : 'فعال'}</button>
            <button class="btn danger sm" onclick="deleteFaqTopic('${t.id}')">حذف</button>
          </td>
        </tr>`).join('') || '<tr><td colspan="7">موضوعی ثبت نشده است</td></tr>'}</tbody></table></div>
        ${renderGridPager('faq-topics', pg)}
      </div>`;
  }
  if (state.tab === 'faq-items') {
    const ef = state.editingFaq;
    const appOpts = getAppOptions();
    const selectedApp = ef?.applicationCode || 'HOZOORINO';
    const topicOpts = (state.faqTopics || []).filter((t) => t.applicationCode === selectedApp || t.applicationCode === 'GLOBAL' || !selectedApp);
    const topicTitleById = new Map((state.faqTopics || []).map((t) => [t.id, t.title]));
    const pg = paginateGrid(state.faqItems, 'faq-items', (q) => q.updatedAt, (q) => `${formatAppLabel(q.applicationCode)} ${topicTitleById.get(q.topicId) || ''} ${q.question} ${q.answer} ${(q.keywords || []).join(' ')}`);
    return `
      <div class="card">
        <h3>${ef ? 'ویرایش سوال متداول' : 'ثبت سوال و جواب متداول جدید'}</h3>
        <div class="grid">
          <div><label>سامانه</label>
            <select id="fi-app" onchange="onFaqAppChange()">
              ${appOpts.map((c) => `<option value="${escapeAttr(c)}" ${selectedApp === c ? 'selected' : ''}>${escapeAttr(formatAppLabel(c))}</option>`).join('')}
            </select>
          </div>
          <div><label>موضوع</label>
            <select id="fi-topic">
              <option value="">-- بدون موضوع خاص --</option>
              ${topicOpts.map((t) => `<option value="${escapeAttr(t.id)}" ${ef?.topicId === t.id ? 'selected' : ''}>${escapeAttr(t.title)} — ${escapeAttr(formatAppLabel(t.applicationCode))}</option>`).join('')}
            </select>
          </div>
          <div><label>کلیدواژه‌ها (با ویرگول جدا کنید)</label><input id="fi-keywords" value="${escapeAttr((ef?.keywords || []).join('، '))}" placeholder="تردد، ورود، خروج" /></div>
          <div><label>وضعیت</label>
            <select id="fi-active">
              <option value="true" ${ef?.isActive !== false ? 'selected' : ''}>فعال</option>
              <option value="false" ${ef?.isActive === false ? 'selected' : ''}>غیرفعال</option>
            </select>
          </div>
        </div>
        <label>متن سوال</label>
        <input id="fi-question" value="${escapeAttr(ef?.question || '')}" placeholder="مثلاً: چگونه ترددهای خود را ثبت کنم؟" />
        <label>پاسخ کامل</label>
        <textarea id="fi-answer" rows="3" placeholder="پاسخ دقیق برای نمایش به کاربر و استفاده توسط چت‌بات...">${escapeAttr(ef?.answer || '')}</textarea>
        <button class="btn" onclick="saveFaqItem()">${ef ? 'ذخیره تغییرات سوال' : 'ثبت سوال متداول'}</button>
        ${ef ? `<button class="btn secondary" onclick="cancelEditFaqItem()">انصراف از ویرایش</button>` : ''}

        ${renderGridToolbar('faq-items', { searchPlaceholder: 'جستجو در نام/کد سامانه، سوالات، پاسخ‌ها یا کلیدواژه‌ها...' })}
        <div class="table-wrap"><table><thead><tr><th>ردیف</th><th>سامانه</th><th>موضوع</th><th>سوال</th><th>پاسخ</th><th>وضعیت</th><th>عملیات</th></tr></thead>
        <tbody>${pg.rows.map((q, i) => `<tr>
          <td><span class="row-num">${pg.start + i + 1}</span></td>
          <td><span class="badge badge-info">${escapeAttr(formatAppLabel(q.applicationCode))}</span></td>
          <td>${escapeAttr(topicTitleById.get(q.topicId) || 'عمومی')}</td>
          <td><b>${escapeAttr(q.question)}</b></td>
          <td style="max-width:300px;">${escapeAttr(q.answer)}</td>
          <td><span class="badge ${q.isActive ? 'badge-ok' : 'badge-warn'}">${q.isActive ? 'فعال' : 'غیرفعال'}</span></td>
          <td style="white-space:nowrap;">
            <button class="btn secondary sm" onclick="editFaqItem('${q.id}')">ویرایش</button>
            <button class="btn secondary sm" onclick="toggleFaqItem('${q.id}')">${q.isActive ? 'غیرفعال' : 'فعال'}</button>
            <button class="btn danger sm" onclick="deleteFaqItem('${q.id}')">حذف</button>
          </td>
        </tr>`).join('') || '<tr><td colspan="7">سوال متداولی ثبت نشده است</td></tr>'}</tbody></table></div>
        ${renderGridPager('faq-items', pg)}
      </div>`;
  }
  if (state.tab === 'embed-guide') {
    const appOpts = getAppOptions();
    const em = state.embed;
    const widgetUrl = `${window.location.origin}/ai-widget/hamyar-widget.js`;
    const htmlSnippet = `<!-- دستیار هوشمند همیار (دارای استایل یکپارچه و ایزوله Shadow DOM) -->\n<script src="${widgetUrl}" defer></script>\n<enterprise-ai-assistant\n  application-code="${em.appCode}"\n  api-base="${em.apiBase}"\n></enterprise-ai-assistant>`;
    const authSnippet = `// در صورت ورود کاربر با JWT، توکن را به ویجت همیار اطلاع دهید:\nwindow.dispatchEvent(new CustomEvent('enterprise-ai:token-updated', {\n  detail: { token: userJwtToken }\n}));\n\n// گوش دادن به هدایت منوهای پیشنهادی توسط همیار:\nwindow.addEventListener('enterprise-ai:navigate', (e) => {\n  console.log('Navigate to:', e.detail.route);\n});`;
    const tr = em.testResult;
    return `
      <div class="card">
        <h3>🔌 راهنما و اسکریپت اتصال فرانت‌اند (ویجت همیار)</h3>
        <p style="font-size:13px;color:var(--muted);margin-top:4px;">
          ویجت <b>«همیار»</b> به‌صورت Web Component با فناوری <b>Shadow DOM</b> پیاده‌سازی شده است؛ بنابراین در هر سامانه (HTML ساده، Angular، React، Vue) نصب شود، بدون تداخل با استایل‌های سامانه میزبان، دقیقاً یک ظاهر یکپارچه و استاندارد خواهد داشت.
        </p>
        <div class="grid">
          <div><label>انتخاب سامانه هدف</label>
            <select id="em-app" onchange="onEmbedChanged()">
              ${appOpts.map((c) => `<option value="${escapeAttr(c)}" ${em.appCode === c ? 'selected' : ''}>${escapeAttr(formatAppLabel(c))}</option>`).join('')}
            </select>
          </div>
          <div><label>نشانی پایه API (api-base)</label>
            <input id="em-apibase" dir="ltr" value="${escapeAttr(em.apiBase)}" onchange="onEmbedChanged()" />
          </div>
        </div>
        <div style="margin:12px 0 6px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
          <strong>۱. کد اتصال در HTML / صفحه اصلی سامانه:</strong>
          <div style="display:flex;gap:8px;">
            <button class="btn secondary sm" onclick="copyEmbedSnippet()">📋 کپی اسکریپت</button>
            <button class="btn sm" onclick="testWidgetEmbed()">🧪 تست زنده اسکریپت و API</button>
          </div>
        </div>
        <textarea id="em-snippet" rows="5" dir="ltr" readonly style="font-family:monospace;background:#0f172a;color:#e2e8f0;">${escapeAttr(htmlSnippet)}</textarea>
        ${tr ? `
          <div style="margin-top:10px;padding:10px 14px;border-radius:10px;background:${tr.ok ? '#ecfdf5' : '#fef2f2'};border:1px solid ${tr.ok ? '#a7f3d0' : '#fecaca'};font-size:13px;">
            <b>نتیجه تست زنده:</b>
            <ul style="margin:6px 0 0 18px;padding:0;">
              <li>فایل اسکریپت ویجت (<code>hamyar-widget.js</code>): <b>${tr.scriptOk ? 'موفق (HTTP 200)' : 'خطا'}</b></li>
              <li>جدول سوالات متداول سامانه (<code>/faq/public</code>): <b>${tr.faqOk ? `موفق (${tr.faqCount} سوال فعال)` : 'خطا'}</b></li>
              <li>نشست عمومی ویجت (<code>/auth/public/session</code>): <b>${tr.sessionOk ? 'موفق (توکن صادر شد)' : 'غیرفعال یا خطا'}</b></li>
            </ul>
          </div>
        ` : ''}
        <div style="margin-top:14px;">
          <strong>۲. رویدادهای اختیاری برای اتصال توکن کاربر و ناوبری منو (SPA / Angular):</strong>
          <textarea rows="7" dir="ltr" readonly style="font-family:monospace;background:#f8fafc;color:#0f172a;margin-top:6px;">${escapeAttr(authSnippet)}</textarea>
        </div>
      </div>`;
  }
  if (state.tab === 'audit') {
    const auditPg = paginateGrid(
      state.auditLogs,
      'audit',
      (l) => l.timestamp,
      (l) => `${l.actorId} ${l.action} ${translateAuditAction(l.action)} ${l.resourceType} ${translateResourceType(l.resourceType)} ${l.status}`
    );
    return `
      <div class="card" data-tour="audit-table">
        <h3>گزارش ممیزی و رخدادهای امنیتی (Audit Logs)</h3>
        ${renderGridToolbar('audit', { withDate: true, searchPlaceholder: 'جستجو بر اساس کاربر، عملیات یا منبع...' })}
        <div class="table-wrap"><table><thead><tr><th>ردیف</th><th>زمان (شمسی)</th><th>کاربر / نقش</th><th>عملیات</th><th>منبع</th><th>وضعیت</th></tr></thead>
        <tbody>${auditPg.rows.map((l, i) => {
          const st = translateAuditStatus(l.status);
          return `<tr>
            <td><span class="row-num">${auditPg.start + i + 1}</span></td>
            <td style="white-space:nowrap;">${formatJalaliDateTime(l.timestamp)}</td>
            <td>${l.actorId} <small style="color:#64748b;">(${l.actorType === 'SYSTEM_SERVICE' ? 'سرویس سیستم' : l.actorType === 'LOCAL_AUTHENTICATED' ? 'کاربر داخلی' : l.actorType === 'ANONYMOUS_PUBLIC' ? 'مهمان عمومی' : l.actorType})</small></td>
            <td><div>${translateAuditAction(l.action)}</div><code>${l.action}</code></td>
            <td>${translateResourceType(l.resourceType)}</td>
            <td><span class="badge ${st.cls}">${st.label}</span></td>
          </tr>`;
        }).join('') || '<tr><td colspan="6">رخدادی یافت نشد</td></tr>'}</tbody></table></div>
        ${renderGridPager('audit', auditPg)}
      </div>`;
  }
  return '';
}

function renderTourOverlay() {
  if (!state.tourActive || !state.tourDef || !state.tourDef.steps?.length) return '';
  const step = state.tourDef.steps[state.tourStep] || state.tourDef.steps[0];
  const total = state.tourDef.steps.length;
  return `
    <div class="tour-backdrop" onclick="closeAdminTour()"></div>
    <div id="tour-spotlight" class="tour-spotlight"></div>
    <div id="tour-popover" class="tour-popover" dir="rtl" onclick="event.stopPropagation()">
      <div class="tour-popover__head">
        <span class="tour-popover__step">گام ${state.tourStep + 1} از ${total}</span>
        <button class="btn secondary sm" type="button" onclick="closeAdminTour()">✕ خروج</button>
      </div>
      <h4>${step.title}</h4>
      <p>${step.body}</p>
      <div class="tour-popover__actions">
        <div style="display:flex;gap:6px;">
          <button class="btn secondary sm" type="button" ${state.tourStep <= 0 ? 'disabled' : ''} onclick="prevAdminTour()">قبلی</button>
          <button class="btn sm" type="button" onclick="nextAdminTour()">${state.tourStep < total - 1 ? 'مرحله بعدی' : 'اتمام راهنما'}</button>
        </div>
        <button class="btn secondary sm" type="button" onclick="restartAdminTour()">شروع مجدد</button>
      </div>
    </div>`;
}
function positionTourSpotlight() {
  if (!state.tourActive || !state.tourDef) return;
  const step = state.tourDef.steps[state.tourStep];
  const spot = document.getElementById('tour-spotlight');
  const pop = document.getElementById('tour-popover');
  if (!spot || !pop) return;
  const target = step?.selector ? document.querySelector(step.selector) : null;
  if (target) {
    target.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
    const rect = target.getBoundingClientRect();
    const pad = 6;
    spot.style.display = 'block';
    spot.style.top = `${Math.max(4, rect.top - pad)}px`;
    spot.style.left = `${Math.max(4, rect.left - pad)}px`;
    spot.style.width = `${Math.min(window.innerWidth - 8, rect.width + pad * 2)}px`;
    spot.style.height = `${Math.min(window.innerHeight - 8, rect.height + pad * 2)}px`;

    const popW = Math.min(390, window.innerWidth - 24);
    const spaceBelow = window.innerHeight - rect.bottom;
    const popTop = spaceBelow > 230 ? rect.bottom + 14 : Math.max(16, rect.top - 220);
    const popLeft = Math.min(Math.max(12, rect.left), window.innerWidth - popW - 12);
    pop.style.top = `${popTop}px`;
    pop.style.left = `${popLeft}px`;
  } else {
    spot.style.display = 'none';
    pop.style.top = '50%';
    pop.style.left = '50%';
    pop.style.transform = 'translate(-50%, -50%)';
  }
}

function render() {
  const root = document.getElementById('app');
  if (state.setup && !state.setup.setupCompleted) {
    root.innerHTML = renderSetupWizard() + renderTourOverlay();
    if (state.tourActive) requestAnimationFrame(positionTourSpotlight);
    return;
  }
  if (!state.token) {
    root.innerHTML = renderLogin();
    return;
  }
  const navGroups = [
    {
      title: 'هسته و هویت',
      items: [
        ['dashboard', 'نمای کلی'],
        ['orgs', 'سازمان‌ها (Multi-Tenant)'],
        ['iam', 'کاربران و نقش‌ها'],
        ['sso', 'تنظیمات SSO'],
      ],
    },
    {
      title: 'سامانه‌ها و دانش',
      items: [
        ['registry', 'سامانه‌ها و منوها'],
        ['public', 'دسترسی عمومی (مهمان)'],
        ['documents', 'مدیریت اسناد'],
        ['faq-topics', 'موضوعات (FAQ)'],
        ['faq-items', 'سوالات متداول'],
        ['embed-guide', 'اتصال و اسکریپت فرانت‌اند'],
      ],
    },
    {
      title: 'هوش مصنوعی و گفتگو',
      items: [
        ['conversations', 'مدیریت مکالمات و چت'],
        ['resources', 'مدیریت رم و AI Gateway'],
        ['agents-kg', 'عامل‌ها، ابزارها و گراف دانش'],
        ['rag', 'تنظیمات RAG و مدل‌ها'],
        ['governance', 'حاکمیت، ارزیابی و رصد'],
      ],
    },
    {
      title: 'امنیت، فضا و پایش',
      items: [
        ['mongo-security', 'امنیت و شبکه MongoDB'],
        ['doc-storage', 'فضای ذخیره‌سازی اسناد'],
        ['backup-restore', 'پشتیبان‌گیری و بازیابی'],
        ['audit', 'گزارش‌های ممیزی'],
      ],
    },
  ];
  const allTabs = navGroups.flatMap((g) => g.items);
  const activeTab = allTabs.find(([id]) => id === state.tab);
  const navQuery = (state.navSearch || '').trim();
  root.innerHTML = `
    <div class="layout">
      <aside data-tour="sidebar">
        <div class="brand">
          <div class="brand-icon">${AI_BRAND_SVG}</div>
          <div>
            <div class="brand-title">دستیار هوشمند سازمانی</div>
            <div class="brand-sub">کنسول مدیریت مرکزی (آفلاین)</div>
          </div>
        </div>
        <input class="nav-search" type="search" placeholder="جستجو در منوها..." value="${escapeAttr(navQuery)}" oninput="filterSidebar(this.value)" />
        ${navGroups
          .map((grp) => {
            const filtered = grp.items.filter(([, label]) => !navQuery || label.includes(navQuery));
            if (!filtered.length) return '';
            return `
              <div class="nav-group-label">${grp.title}</div>
              ${filtered
                .map(
                  ([id, label]) =>
                    `<button data-tour="nav-${id}" class="${state.tab === id ? 'active' : ''}" onclick="switchTab('${id}')">${navIcon(id)}<span>${label}</span></button>`,
                )
                .join('')}
            `;
          })
          .join('')}
        <button style="margin-top:auto;color:#fca5a5;border-top:1px solid rgba(255,255,255,0.08);padding-top:12px;" onclick="logout()">خروج از حساب</button>
      </aside>
      <div class="content-wrap">
        <header class="topbar" data-tour="topbar">
          <div class="topbar-title">${activeTab ? navIcon(activeTab[0]) : ''} <span>${activeTab ? activeTab[1] : 'داشبورد'}</span></div>
          <div class="topbar-meta">
            <span class="badge badge-ok"><span class="pulse-dot"></span> آفلاین و ایمن</span>
            <button class="btn secondary sm" onclick="startAdminTour()">؟ راهنمای تعاملی</button>
            <button class="btn secondary sm" onclick="loadTabData('${state.tab}')">بروزرسانی</button>
          </div>
        </header>
        <main>
          ${state.statusMsg ? `<div class="alert ok">${state.statusMsg}</div>` : ''}
          ${state.errorMsg ? `<div class="alert err">${state.errorMsg}</div>` : ''}
          ${renderBody()}
        </main>
      </div>
    </div>
    ${renderTourOverlay()}`;
  if (state.tourActive) {
    requestAnimationFrame(positionTourSpotlight);
  }
}

window.filterSidebar = (val) => {
  state.navSearch = val;
  render();
  const el = document.querySelector('.nav-search');
  if (el) {
    el.focus();
    el.setSelectionRange(val.length, val.length);
  }
};

window.switchTab = (t) => { state.tab = t; state.statusMsg = ''; loadTabData(t); };
window.logout = () => { localStorage.removeItem('ai_admin_token'); state.token = ''; render(); };
window.doLogin = async () => {
  try {
    const res = await api('/auth/local/login', {
      method: 'POST',
      body: JSON.stringify({
        username: document.getElementById('login-user').value,
        password: document.getElementById('login-pass').value,
      }),
    });
    state.token = res.accessToken;
    localStorage.setItem('ai_admin_token', state.token);
    await loadTabData('dashboard');
  } catch (e) { state.errorMsg = e.message; render(); }
};
function syncWizardFormsFromDom() {
  const wizModeEl = document.getElementById('wiz-mode');
  if (wizModeEl) {
    state.wizMode = wizModeEl.value;
    localStorage.setItem('ai_admin_setup_mode', state.wizMode);
  }
  const dbEngineEl = document.getElementById('db-engine');
  if (dbEngineEl) {
    state.dbForm = {
      engine: dbEngineEl.value,
      host: document.getElementById('db-host').value,
      port: Number(document.getElementById('db-port').value) || 5432,
      database: document.getElementById('db-name').value,
      username: document.getElementById('db-user').value,
      password: document.getElementById('db-pass').value,
    };
    const { password, ...nonSecret } = state.dbForm;
    localStorage.setItem('ai_admin_setup_db', JSON.stringify(nonSecret));
  }
  const admUserEl = document.getElementById('adm-user');
  if (admUserEl) {
    state.adminForm = {
      username: admUserEl.value,
      fullName: document.getElementById('adm-name').value,
      password: document.getElementById('adm-pass').value,
    };
  }
}
window.saveIdentityMode = async () => {
  syncWizardFormsFromDom();
  state.statusMsg = ''; state.errorMsg = '';
  try {
    await api('/setup/identity-mode', { method: 'POST', body: JSON.stringify({ mode: state.wizMode }) });
    state.statusMsg = 'حالت هویتی ثبت شد.'; render();
  } catch (e) { state.errorMsg = e.message; render(); }
};
function dbPayload() {
  syncWizardFormsFromDom();
  return { ...state.dbForm };
}
window.testDb = async () => {
  const payload = dbPayload();
  state.statusMsg = ''; state.errorMsg = '';
  try {
    const r = await api('/setup/database/test', { method: 'POST', body: JSON.stringify(payload) });
    if (r.success) {
      state.statusMsg = r.message || `اتصال موفق به سرور و پایگاه‌داده (${r.latencyMs}ms)`;
    } else {
      state.errorMsg = `خطا: ${r.error}`;
    }
    render();
  } catch (e) { state.errorMsg = e.message; render(); }
};
window.initDb = async (dryRun) => {
  const payload = dbPayload();
  state.statusMsg = ''; state.errorMsg = '';
  try {
    const r = await api('/setup/database/initialize', { method: 'POST', body: JSON.stringify({ config: payload, dryRun }) });
    state.statusMsg = dryRun ? `پیش‌نمایش: ${r.plan.length} جدول بررسی شد.` : `مهاجرت انجام شد (${r.appliedCount} جدول).`; render();
  } catch (e) { state.errorMsg = e.message; render(); }
};
window.bootstrapAdmin = async () => {
  syncWizardFormsFromDom();
  state.statusMsg = ''; state.errorMsg = '';
  try {
    await api('/setup/bootstrap-admin', {
      method: 'POST',
      body: JSON.stringify({ ...state.adminForm }),
    });
    localStorage.removeItem('ai_admin_setup_db');
    localStorage.removeItem('ai_admin_setup_mode');
    state.setup.setupCompleted = true; state.statusMsg = 'راه‌اندازی تکمیل شد. اکنون وارد شوید.'; render();
  } catch (e) { state.errorMsg = e.message; render(); }
};
window.createUser = async () => {
  try {
    await api('/iam/users', { method: 'POST', body: JSON.stringify({ username: document.getElementById('u-name').value, fullName: document.getElementById('u-full').value, password: document.getElementById('u-pass').value }) });
    state.statusMsg = 'کاربر ایجاد شد.'; await loadTabData('iam');
  } catch (e) { state.errorMsg = e.message; render(); }
};
window.createApp = async () => {
  try {
    if (state.editingApp) {
      await api(`/registry/applications/${encodeURIComponent(state.editingApp.code)}`, {
        method: 'PATCH',
        body: JSON.stringify({ name: document.getElementById('app-name').value, baseUrl: document.getElementById('app-url').value }),
      });
      state.editingApp = null;
      state.statusMsg = 'سامانه ویرایش شد.';
    } else {
      await api('/registry/applications', {
        method: 'POST',
        body: JSON.stringify({ code: document.getElementById('app-code').value, name: document.getElementById('app-name').value, baseUrl: document.getElementById('app-url').value }),
      });
      state.statusMsg = 'سامانه ثبت شد.';
    }
    await loadTabData('registry');
  } catch (e) { state.errorMsg = e.message; render(); }
};
window.editApp = (code) => { state.editingApp = state.apps.find((a) => a.code === code) || null; render(); };
window.cancelEditApp = () => { state.editingApp = null; render(); };
window.deleteApp = async (code) => {
  if (!confirm(`سامانه ${code} و منوهای آن حذف شود؟`)) return;
  await api(`/registry/applications/${encodeURIComponent(code)}`, { method: 'DELETE' });
  state.statusMsg = 'سامانه حذف شد.';
  await loadTabData('registry');
};
window.createMenu = async () => {
  try {
    const payload = {
      applicationCode: document.getElementById('m-app').value,
      code: document.getElementById('m-code').value,
      title: document.getElementById('m-title').value,
      route: document.getElementById('m-route').value,
    };
    if (state.editingMenu) {
      await api(`/registry/menus/${encodeURIComponent(state.editingMenu.id)}`, { method: 'PATCH', body: JSON.stringify(payload) });
      state.editingMenu = null;
      state.statusMsg = 'منو ویرایش شد.';
    } else {
      await api('/registry/menus', { method: 'POST', body: JSON.stringify(payload) });
      state.statusMsg = 'منو ثبت شد.';
    }
    await loadTabData('registry');
  } catch (e) { state.errorMsg = e.message; render(); }
};
window.editMenu = (id) => { state.editingMenu = state.menus.find((m) => m.id === id) || null; render(); };
window.cancelEditMenu = () => { state.editingMenu = null; render(); };
window.deleteMenu = async (id) => {
  if (!confirm('این منو حذف شود؟')) return;
  await api(`/registry/menus/${encodeURIComponent(id)}`, { method: 'DELETE' });
  state.statusMsg = 'منو حذف شد.';
  await loadTabData('registry');
};
window.toggleGlobalPublic = async (enabled) => {
  if (enabled && !confirm('آیا از فعال‌سازی دسترسی عمومی (مهمان) مطمئن هستید؟')) return;
  await api('/public-access/policy', { method: 'PUT', body: JSON.stringify({ globalEnabled: enabled }) });
  await loadTabData('public');
};
window.toggleAppPublic = async (code, enabled) => {
  if (enabled && !confirm(`آیا دسترسی عمومی برای سامانه ${code} فعال شود؟`)) return;
  await api(`/public-access/applications/${code}`, { method: 'PUT', body: JSON.stringify({ publicAccessEnabled: enabled }) });
  await loadTabData('public');
};
window.uploadDoc = async () => {
  const fd = new FormData();
  fd.append('title', document.getElementById('d-title').value);
  fd.append('applicationCode', document.getElementById('d-app').value);
  fd.append('classification', document.getElementById('d-class').value);
  const f = document.getElementById('d-file').files[0];
  if (f) fd.append('file', f);
  await api('/documents/upload', { method: 'POST', body: fd });
  state.statusMsg = 'سند بارگذاری شد.'; await loadTabData('documents');
};
window.publishDoc = async (id, isPublic) => {
  if (isPublic && !confirm('این سند به صورت عمومی در دسترس مهمانان قرار می‌گیرد. تایید می‌کنید؟')) return;
  await api(`/documents/${id}/publish`, { method: 'POST', body: JSON.stringify({ isPublic, confirmPublicExposure: isPublic }) });
  await loadTabData('documents');
};
window.saveSsoApi = async () => {
  state.ssoApi = {
    baseUrl: document.getElementById('sso-url').value,
    tokenValidation: document.getElementById('sso-val').value,
    jwks: document.getElementById('sso-jwks').value,
  };
  await api('/sso/api-config', { method: 'PUT', body: JSON.stringify({ baseUrl: state.ssoApi.baseUrl, authMethod: 'OIDC', endpoints: { tokenValidation: state.ssoApi.tokenValidation, jwks: state.ssoApi.jwks } }) });
  state.statusMsg = 'تنظیمات SSO API ذخیره شد.'; render();
};
function syncSsoDbFromDom() {
  const eng = document.getElementById('ssodb-engine');
  if (eng) {
    state.ssoDb.engine = eng.value;
    state.ssoDb.host = document.getElementById('ssodb-host').value;
    state.ssoDb.port = Number(document.getElementById('ssodb-port').value) || 5432;
    state.ssoDb.database = document.getElementById('ssodb-name').value;
    state.ssoDb.username = document.getElementById('ssodb-user').value;
    state.ssoDb.password = document.getElementById('ssodb-pass').value;
  }
  const sysT = document.getElementById('ssodb-systable');
  if (sysT) state.ssoDb.sysTable = sysT.value;
  const menuT = document.getElementById('ssodb-menutable');
  if (menuT) state.ssoDb.menuTable = menuT.value;
  const scCode = document.getElementById('sys-col-code');
  if (scCode) state.ssoDb.sysMap = { codeCol: scCode.value, nameCol: document.getElementById('sys-col-name').value, urlCol: document.getElementById('sys-col-url').value };
  const mcTitle = document.getElementById('menu-col-title');
  if (mcTitle) state.ssoDb.menuMap = { titleCol: mcTitle.value, routeCol: document.getElementById('menu-col-route').value, appCol: document.getElementById('menu-col-app').value, codeCol: document.getElementById('menu-col-code').value };
  return {
    engine: state.ssoDb.engine,
    host: state.ssoDb.host,
    port: state.ssoDb.port,
    database: state.ssoDb.database,
    username: state.ssoDb.username,
    password: state.ssoDb.password,
  };
}
window.testSsoDb = async () => {
  state.statusMsg = ''; state.errorMsg = '';
  try {
    const r = await api('/sso/db-config/test', { method: 'POST', body: JSON.stringify(syncSsoDbFromDom()) });
    if (r.success) state.statusMsg = `اتصال به دیتابیس SSO برقرار شد (${r.latencyMs}ms)`;
    else state.errorMsg = `خطا: ${r.error}`;
  } catch (e) { state.errorMsg = e.message; }
  render();
};
window.discoverSsoDb = async (schemaOverride) => {
  state.statusMsg = ''; state.errorMsg = '';
  const cfg = syncSsoDbFromDom();
  try {
    const res = await api('/sso/db-config/discover', { method: 'POST', body: JSON.stringify({ ...cfg, schema: schemaOverride || state.ssoDb.activeSchema }) });
    state.ssoDb.schemas = res.schemas || [];
    state.ssoDb.activeSchema = res.activeSchema || 'public';
    state.ssoDb.tables = res.tables || [];
    if (!state.ssoDb.sysTable && state.ssoDb.tables.some((t) => t.name === 'tb_system')) state.ssoDb.sysTable = 'tb_system';
    if (!state.ssoDb.menuTable && state.ssoDb.tables.some((t) => t.name === 'tb_system_menu')) state.ssoDb.menuTable = 'tb_system_menu';
    state.statusMsg = `${state.ssoDb.tables.length} جدول در اسکیمای ${state.ssoDb.activeSchema} یافت شد.`;
  } catch (e) { state.errorMsg = e.message; }
  render();
};
window.inspectSsoTable = async (kind) => {
  state.statusMsg = ''; state.errorMsg = '';
  const cfg = syncSsoDbFromDom();
  const table = kind === 'sys' ? state.ssoDb.sysTable : state.ssoDb.menuTable;
  if (!table) { state.errorMsg = 'لطفاً ابتدا یک جدول انتخاب کنید.'; render(); return; }
  try {
    const res = await api('/sso/db-config/columns', { method: 'POST', body: JSON.stringify({ ...cfg, schema: state.ssoDb.activeSchema, table }) });
    const cols = res.columns || [];
    const pick = (candidates) => candidates.find((c) => cols.some((col) => col.name === c)) || '';
    if (kind === 'sys') {
      state.ssoDb.sysCols = cols;
      state.ssoDb.sysPreview = res.previewRows || [];
      state.ssoDb.sysMap = {
        codeCol: pick(['system_id', 'code', 'id']),
        nameCol: pick(['system_name', 'name', 'title']),
        urlCol: pick(['system_root_url', 'system_home_url', 'base_url', 'url']),
      };
    } else {
      state.ssoDb.menuCols = cols;
      state.ssoDb.menuPreview = res.previewRows || [];
      state.ssoDb.menuMap = {
        titleCol: pick(['title', 'menu_title', 'name']),
        routeCol: pick(['link', 'route', 'url', 'path']),
        appCol: pick(['system_id', 'application_code', 'app_code']),
        codeCol: pick(['english_name', 'code', 'id']),
      };
    }
    state.statusMsg = `ستون‌ها و پیش‌نمایش جدول «${table}» بارگذاری شد.`;
  } catch (e) { state.errorMsg = e.message; }
  render();
};
window.importSsoDb = async () => {
  state.statusMsg = ''; state.errorMsg = '';
  const cfg = syncSsoDbFromDom();
  try {
    const res = await api('/sso/db-config/import', {
      method: 'POST',
      body: JSON.stringify({
        config: cfg,
        schema: state.ssoDb.activeSchema,
        systemsMapping: state.ssoDb.sysTable ? { table: state.ssoDb.sysTable, ...state.ssoDb.sysMap } : undefined,
        menusMapping: state.ssoDb.menuTable ? { table: state.ssoDb.menuTable, ...state.ssoDb.menuMap } : undefined,
      }),
    });
    state.ssoSyncHistory = await api('/sso/sync/history').catch(() => state.ssoSyncHistory);
    state.statusMsg = `ایمپورت با موفقیت انجام شد: ${res.importedApps} سامانه و ${res.importedMenus} منو به دستیار هوشمند اضافه شدند.`;
  } catch (e) { state.errorMsg = e.message; }
  render();
};
window.saveRag = async () => {
  await api('/admin/rag-config', { method: 'PUT', body: JSON.stringify({ topK: Number(document.getElementById('rag-topk').value), denseWeight: Number(document.getElementById('rag-dw').value) }) });
  state.statusMsg = 'تنظیمات RAG ذخیره شد.'; render();
};

window.setConvSubTab = (st) => { state.convSubTab = st; state.convDetail = null; render(); };
window.searchConvs = async () => {
  const params = new URLSearchParams();
  const q = document.getElementById('cs-q')?.value;
  const app = document.getElementById('cs-app')?.value;
  const uid = document.getElementById('cs-uid')?.value;
  const pt = document.getElementById('cs-ptype')?.value;
  if (q) params.set('q', q);
  if (app) params.set('applicationCode', app);
  if (uid) params.set('userId', uid);
  if (pt) params.set('principalType', pt);
  const res = await api(`/conversations/admin/search?${params.toString()}`);
  state.convList = res.items || [];
  state.convTotal = res.total || 0;
  render();
};
window.viewConvDetail = async (id) => {
  state.convDetail = await api(`/conversations/admin/${id}`);
  render();
};
window.deleteOneConv = async (id, msgCount) => {
  if (!confirm(`آیا از حذف مکالمه ${id} با ${msgCount} پیام مطمئن هستید؟`)) return;
  await api(`/conversations/admin/${id}`, { method: 'DELETE' });
  state.statusMsg = 'مکالمه حذف شد.';
  await loadTabData('conversations');
};
window.deleteUserConvs = async () => {
  const uid = document.getElementById('del-uid').value;
  if (!uid || !confirm(`آیا تمام مکالمات کاربر ${uid} حذف شود؟`)) return;
  const r = await api(`/conversations/admin/users/${uid}`, { method: 'DELETE', body: JSON.stringify({ confirm: true }) });
  state.statusMsg = `${r.deletedConversations} مکالمه کاربر حذف شد.`;
  await loadTabData('conversations');
};
window.purgeAllConvs = async () => {
  const phrase = document.getElementById('purge-phrase').value;
  if (!confirm('هشدار نهایی: تمام مکالمات سیستم حذف خواهند شد. ادامه می‌دهید؟')) return;
  try {
    const r = await api('/conversations/admin/purge-all', { method: 'POST', body: JSON.stringify({ confirmPurge: true, confirmationPhrase: phrase }) });
    state.statusMsg = `پاک‌سازی انجام شد (${r.deletedConversations} مکالمه). ${r.backupNote}`;
    await loadTabData('conversations');
  } catch (e) { state.errorMsg = e.message; render(); }
};
window.saveRetention = async () => {
  await api('/conversations/admin/retention-policy', {
    method: 'PUT',
    body: JSON.stringify({
      globalRetentionDays: Number(document.getElementById('ret-global').value),
      publicRetentionDays: Number(document.getElementById('ret-public').value),
      backupRetentionDays: Number(document.getElementById('ret-backup').value),
    }),
  });
  state.statusMsg = 'سیاست نگهداری ذخیره شد.'; await loadTabData('conversations');
};
window.runRetentionNow = async () => {
  const r = await api('/conversations/admin/retention-cleanup', { method: 'POST' });
  state.statusMsg = `پاک‌سازی دوره‌ای انجام شد (${r.deletedCount} مکالمه منقضی حذف شد).`;
  await loadTabData('conversations');
};

window.saveMongoSec = async () => {
  await api('/security/mongodb/config', {
    method: 'PUT',
    body: JSON.stringify({
      host: document.getElementById('mg-host').value,
      port: Number(document.getElementById('mg-port').value),
      rateLimitPerMin: Number(document.getElementById('mg-rate').value),
      tlsEnabled: document.getElementById('mg-tls').value === 'true',
    }),
  });
  state.statusMsg = 'تنظیمات امنیتی MongoDB ذخیره شد.'; await loadTabData('mongo-security');
};
window.testMongoSec = async () => {
  const r = await api('/security/mongodb/test-connection', { method: 'POST' });
  state.statusMsg = `${r.message} (${r.latencyMs}ms)`; render();
};
window.addNetRule = async () => {
  await api('/security/mongodb/network-rules', {
    method: 'POST',
    body: JSON.stringify({
      cidr: document.getElementById('nr-cidr').value,
      action: document.getElementById('nr-act').value,
      description: document.getElementById('nr-desc').value,
    }),
  });
  await loadTabData('mongo-security');
};
window.delNetRule = async (id) => { await api(`/security/mongodb/network-rules/${id}`, { method: 'DELETE' }); await loadTabData('mongo-security'); };

window.browseDir = async (p) => { state.storageBrowse = await api(`/storage/browse?path=${encodeURIComponent(p)}`); render(); };
window.mkdirStorage = async () => {
  await api('/storage/mkdir', { method: 'POST', body: JSON.stringify({ parentPath: state.storageBrowse.currentPath, folderName: document.getElementById('st-newdir').value }) });
  await browseDir(state.storageBrowse.currentPath);
};
window.testStorageRw = async () => {
  const r = await api('/storage/test-access', { method: 'POST', body: JSON.stringify({ path: state.storageBrowse.currentPath }) });
  state.statusMsg = r.writable ? 'دسترسی خواندن و نوشتن تایید شد.' : `خطا: ${r.error}`; render();
};
window.planStorageMig = async () => {
  state.migrationPlan = await api('/storage/migrate/plan', { method: 'POST', body: JSON.stringify({ newBasePath: state.storageBrowse.currentPath }) });
  render();
};
window.execStorageMig = async (p) => {
  if (!confirm('آیا انتقال فایل‌ها با بررسی Checksum اجرا شود؟')) return;
  const r = await api('/storage/migrate/execute', { method: 'POST', body: JSON.stringify({ newBasePath: p, confirm: true }) });
  state.statusMsg = `انتقال تکمیل شد (${r.verifiedFiles} فایل تایید شد).`; state.migrationPlan = null; await loadTabData('doc-storage');
};

window.backupNow = async (databaseId) => {
  const r = await api('/backups/create-now', { method: 'POST', body: JSON.stringify({ databaseId, compressed: true, encrypted: true }) });
  state.statusMsg = `پشتیبان ${r.id} ایجاد و تایید شد (${r.sizeBytes} بایت).`; await loadTabData('backup-restore');
};
window.verifyBak = async (id) => {
  const r = await api(`/backups/${id}/verify`, { method: 'POST' });
  state.statusMsg = r.reason; await loadTabData('backup-restore');
};
window.restoreBak = async (id) => {
  if (!confirm('هشدار: بازیابی نسخه پشتیبان داده‌های فعلی را جایگزین می‌کند. ابتدا نسخه ایمنی گرفته می‌شود. ادامه می‌دهید؟')) return;
  try {
    const r = await api('/backups/restore', { method: 'POST', body: JSON.stringify({ backupId: id, confirmRestore: true }) });
    state.statusMsg = `بازیابی با موفقیت انجام شد (نسخه ایمنی پیش از بازیابی: ${r.preRestoreBackupId}).`;
    await loadTabData('backup-restore');
  } catch (e) { state.errorMsg = e.message; render(); }
};
window.rotateBackupKey = async () => {
  const r = await api('/backups/rotate-key', { method: 'POST' });
  state.statusMsg = `کلید رمزنگاری به نسخه v${r.activeKeyVersion} چرخش یافت.`; await loadTabData('backup-restore');
};

window.createOrg = async () => {
  await api('/organizations', { method: 'POST', body: JSON.stringify({ code: document.getElementById('org-code').value, name: document.getElementById('org-name').value }) });
  state.statusMsg = 'سازمان جدید ایجاد شد.'; await loadTabData('orgs');
};
window.applyRamProfile = async (name) => {
  await api(`/ai-platform/resources/profile/${name}`, { method: 'POST' });
  state.statusMsg = `پروفایل ${name} اعمال شد.`; await loadTabData('resources');
};
window.saveRamPolicy = async () => {
  const r = await api('/ai-platform/resources/policy', {
    method: 'PUT',
    body: JSON.stringify({
      minimum_required_ram_gb: Number(document.getElementById('ram-minreq').value),
      minimum_available_ram_gb: Number(document.getElementById('ram-minavail').value),
      reserved_system_ram_gb: Number(document.getElementById('ram-res').value),
      maximum_model_ram_gb: Number(document.getElementById('ram-maxmdl').value),
      maximum_concurrent_inference: Number(document.getElementById('ram-conc').value),
    }),
  });
  state.statusMsg = r.safetyWarnings?.length ? r.safetyWarnings.join(' | ') : 'سیاست رم ذخیره شد.';
  await loadTabData('resources');
};
window.hotReloadModel = async (id) => {
  try {
    await api(`/ai-platform/models/${id}/hot-reload`, { method: 'POST', body: JSON.stringify({}) });
    state.statusMsg = 'مدل با موفقیت فعال (Hot Reload) شد.'; await loadTabData('resources');
  } catch (e) { state.errorMsg = e.message; render(); }
};
window.onExtProviderChange = (provider) => {
  state.extProvider.provider = provider;
  if (provider === 'OLLAMA') state.extProvider.endpointUrl = 'http://127.0.0.1:11434';
  else if (provider === 'LM_STUDIO') state.extProvider.endpointUrl = 'http://127.0.0.1:1234';
  else state.extProvider.endpointUrl = 'https://api.openai.com/v1';
  state.extProvider.discovered = [];
  state.extProvider.error = '';
  render();
};
window.discoverExternalModels = async () => {
  state.errorMsg = '';
  state.extProvider.provider = document.getElementById('ext-provider').value;
  state.extProvider.endpointUrl = document.getElementById('ext-url').value.trim();
  state.extProvider.apiKey = document.getElementById('ext-key').value.trim();
  try {
    const res = await api('/ai-platform/providers/discover', {
      method: 'POST',
      body: JSON.stringify({
        provider: state.extProvider.provider,
        endpointUrl: state.extProvider.endpointUrl,
        apiKey: state.extProvider.apiKey || undefined,
      }),
    });
    state.extProvider.reachable = res.reachable;
    state.extProvider.discovered = res.models || [];
    state.extProvider.error = res.reachable ? '' : (res.error || 'سرویس در دسترس نیست');
    if (res.reachable && state.extProvider.discovered.length === 0) {
      state.extProvider.error = 'اتصال برقرار شد ولی هیچ مدلی در این سرویس یافت نشد.';
    }
    if (res.reachable && state.extProvider.discovered.length > 0) {
      state.statusMsg = `${state.extProvider.discovered.length} مدل در دسترس از ${state.extProvider.provider} دریافت شد.`;
    }
  } catch (e) {
    state.extProvider.error = e.message;
  }
  render();
};
window.importExternalModels = async () => {
  const checked = Array.from(document.querySelectorAll('.ext-model-chk:checked')).map((el) => el.value);
  if (!checked.length) {
    state.errorMsg = 'حداقل یک مدل را انتخاب کنید.'; render(); return;
  }
  try {
    const res = await api('/ai-platform/providers/import-models', {
      method: 'POST',
      body: JSON.stringify({
        provider: state.extProvider.provider,
        endpointUrl: state.extProvider.endpointUrl,
        apiKey: state.extProvider.apiKey || undefined,
        modelNames: checked,
        role: 'AGENT',
      }),
    });
    state.statusMsg = `${res.imported} مدل با موفقیت اضافه شد و اکنون در صفحه عامل‌ها قابل انتخاب است.`;
    await loadTabData('resources');
  } catch (e) { state.errorMsg = e.message; render(); }
};
window.assignAgentModel = async (agentId, modelId) => {
  try {
    await api(`/agents/${encodeURIComponent(agentId)}/model`, {
      method: 'PATCH',
      body: JSON.stringify({ modelId }),
    });
    state.statusMsg = 'مدل عامل با موفقیت به‌روزرسانی شد.';
    await loadTabData('agents-kg');
  } catch (e) { state.errorMsg = e.message; render(); }
};
window.onEmbedChanged = () => {
  state.embed.appCode = document.getElementById('em-app').value;
  state.embed.apiBase = document.getElementById('em-apibase').value.trim();
  state.embed.testResult = null;
  render();
};
window.copyEmbedSnippet = async () => {
  const txt = document.getElementById('em-snippet')?.value || '';
  try {
    await navigator.clipboard.writeText(txt);
    state.statusMsg = 'اسکریپت اتصال در کلیپ‌بورد کپی شد.';
  } catch {
    state.statusMsg = 'کد را از کادر بالا انتخاب و کپی کنید.';
  }
  render();
};
window.testWidgetEmbed = async () => {
  state.embed.appCode = document.getElementById('em-app').value;
  state.embed.apiBase = document.getElementById('em-apibase').value.trim().replace(/\/$/, '');
  const base = state.embed.apiBase;
  const widgetUrl = `${window.location.origin}/ai-widget/hamyar-widget.js`;
  let scriptOk = false, faqOk = false, faqCount = 0, sessionOk = false;
  try {
    const r1 = await fetch(widgetUrl);
    scriptOk = r1.ok;
  } catch {}
  try {
    const r2 = await fetch(`${base}/faq/public?applicationCode=${encodeURIComponent(state.embed.appCode)}`);
    if (r2.ok) {
      const d2 = await r2.json();
      faqOk = true;
      faqCount = (d2.items || []).length;
    }
  } catch {}
  try {
    const r3 = await fetch(`${base}/auth/public/session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ applicationCode: state.embed.appCode }),
    });
    sessionOk = r3.ok;
  } catch {}
  state.embed.testResult = { ok: scriptOk && faqOk && sessionOk, scriptOk, faqOk, faqCount, sessionOk };
  render();
};
const INTERACTIVE_ADMIN_STEPS = [
  {
    selector: '[data-tour="sidebar"]',
    tab: 'dashboard',
    title: 'منوی ناوبری کنسول مدیریت',
    body: 'از این منو می‌توانید به تمامی بخش‌های مدیریتی شامل سازمان‌ها، کاربران، تنظیمات SSO، اسناد، مکالمات، مدیریت رم، عامل‌های هوشمند و گزارش‌های ممیزی دسترسی داشته باشید.',
  },
  {
    selector: '[data-tour="dashboard-kpis"]',
    tab: 'dashboard',
    title: 'نمای کلی و شاخص‌های سامانه',
    body: 'در این بخش وضعیت فعلی مدل هویتی، موتور پایگاه‌داده، تعداد کاربران، سامانه‌های متصل، اسناد بارگذاری‌شده و وضعیت دسترسی عمومی نمایش داده می‌شود.',
  },
  {
    selector: '[data-tour="nav-iam"]',
    tab: 'iam',
    title: 'مدیریت کاربران و نقش‌ها',
    body: 'در این بخش کاربران داخلی و نقش‌های دسترسی تعریف می‌شوند. تمامی جداول دارای ستون ردیف، جستجو و صفحه‌بندی هستند.',
  },
  {
    selector: '[data-tour="nav-documents"]',
    tab: 'documents',
    title: 'پایگاه دانش و مدیریت اسناد',
    body: 'اسناد سازمانی (PDF، Word، Excel، تصویر و ...) را در این بخش بارگذاری کنید، سطح طبقه‌بندی (داخلی، محرمانه یا عمومی) را تعیین کرده و با فیلتر تاریخ شمسی جستجو کنید.',
  },
  {
    selector: '[data-tour="nav-resources"]',
    tab: 'resources',
    title: 'مدیریت رم (RAM) و AI Gateway',
    body: 'حداقل رم مورد نیاز، پروفایل‌های مصرف منابع (کم‌مصرف، متعادل، پرقدرت) و جابه‌جایی داغ مدل‌های زبانی در این بخش بدون نیاز به ویرایش دستی فایل‌ها انجام می‌شود.',
  },
  {
    selector: '[data-tour="nav-agents-kg"]',
    tab: 'agents-kg',
    title: 'عامل‌های هوشمند، ابزارها و گردش‌کار',
    body: 'وضعیت عامل‌های تخصصی، ابزارهای متصل (REST/DB/MCP) و فرآیندهای نیازمند تایید انسانی (Human-in-the-Loop) در این بخش مدیریت می‌شوند.',
  },
  {
    selector: '[data-tour="nav-audit"]',
    tab: 'audit',
    title: 'گزارش‌های ممیزی و فیلتر تاریخ شمسی',
    body: 'تمامی رخدادهای امنیتی و عملیاتی با حفظ کد استاندارد انگلیسی در لاگ و نمایش کامل فارسی و تاریخ شمسی همراه با صفحه‌بندی و فیلتر بازه زمانی در اینجا قابل بررسی هستند.',
  },
];
const INTERACTIVE_WIZARD_STEPS = [
  {
    selector: '[data-tour="setup-step-1"]',
    title: 'گام ۱: انتخاب مدل هویتی',
    body: 'حالت مستقل (Standalone) برای مدیریت کاربران درون همین پنل و حالت متصل به SSO برای اتصال به سامانه احراز هویت متمرکز سازمان استفاده می‌شود.',
  },
  {
    selector: '[data-tour="setup-step-2"]',
    title: 'گام ۲: اتصال و ساخت پایگاه‌داده',
    body: 'مشخصات سرور پایگاه‌داده را وارد کنید. دکمه «تست اتصال به سرور» ارتباط با سرور را بررسی می‌کند و دکمه «ساخت پایگاه‌داده و جداول» دیتابیس را در صورت نبودن ساخته و جداول را ایجاد می‌نماید.',
  },
  {
    selector: '[data-tour="setup-step-3"]',
    title: 'گام ۳: ایجاد مدیر ارشد اولیه',
    body: 'حساب مدیر ارشد سیستم را با یک رمز عبور قوی (حداقل ۱۰ کاراکتر) بسازید تا راه‌اندازی تکمیل و وارد داشبورد مدیریت شوید.',
  },
];
window.startWizardTour = () => {
  state.tourDef = { steps: INTERACTIVE_WIZARD_STEPS };
  state.tourStep = 0;
  state.tourActive = true;
  render();
};
window.startAdminTour = async () => {
  let backendSteps = [];
  try {
    const res = await api('/onboarding/tours/admin-console');
    backendSteps = res?.steps || [];
  } catch {
    backendSteps = [];
  }
  state.tourDef = {
    steps: INTERACTIVE_ADMIN_STEPS.map((s, idx) => ({
      ...s,
      body: backendSteps[idx]?.body ? `${s.body} (${backendSteps[idx].body})` : s.body,
    })),
  };
  state.tourStep = 0;
  state.tourActive = true;
  localStorage.setItem('ai_admin_tour_step', '0');
  api('/onboarding/state/admin-console', { method: 'POST', body: JSON.stringify({ status: 'IN_PROGRESS', currentStep: 0 }) }).catch(() => undefined);
  render();
};
window.nextAdminTour = async () => {
  if (state.tourStep < state.tourDef.steps.length - 1) {
    state.tourStep += 1;
    localStorage.setItem('ai_admin_tour_step', String(state.tourStep));
    const targetTab = state.tourDef.steps[state.tourStep]?.tab;
    if (targetTab && state.tab !== targetTab) {
      await loadTabData(targetTab);
    }
    api('/onboarding/state/admin-console', { method: 'POST', body: JSON.stringify({ status: 'IN_PROGRESS', currentStep: state.tourStep }) }).catch(() => undefined);
    render();
  } else {
    state.tourActive = false;
    localStorage.setItem('ai_admin_tour_done', 'true');
    api('/onboarding/state/admin-console', { method: 'POST', body: JSON.stringify({ status: 'COMPLETED', currentStep: state.tourStep }) }).catch(() => undefined);
    render();
  }
};
window.prevAdminTour = async () => {
  if (state.tourStep > 0) {
    state.tourStep -= 1;
    localStorage.setItem('ai_admin_tour_step', String(state.tourStep));
    const targetTab = state.tourDef.steps[state.tourStep]?.tab;
    if (targetTab && state.tab !== targetTab) {
      await loadTabData(targetTab);
    }
    render();
  }
};
window.restartAdminTour = async () => {
  state.tourStep = 0;
  localStorage.setItem('ai_admin_tour_step', '0');
  const targetTab = state.tourDef?.steps?.[0]?.tab;
  if (targetTab && state.tab !== targetTab) {
    await loadTabData(targetTab);
  }
  render();
};
window.closeAdminTour = async () => {
  state.tourActive = false;
  if (state.token) {
    api('/onboarding/state/admin-console', { method: 'POST', body: JSON.stringify({ status: 'DISMISSED', currentStep: state.tourStep }) }).catch(() => undefined);
  }
  render();
};

window.saveFaqTopic = async () => {
  state.statusMsg = ''; state.errorMsg = '';
  const payload = {
    applicationCode: document.getElementById('ft-app').value,
    title: document.getElementById('ft-title').value,
    description: document.getElementById('ft-desc').value,
    isActive: document.getElementById('ft-active').value === 'true',
  };
  try {
    if (state.editingTopic) {
      await api(`/faq/topics/${state.editingTopic.id}`, { method: 'PUT', body: JSON.stringify(payload) });
      state.editingTopic = null;
      state.statusMsg = 'موضوع با موفقیت ویرایش شد.';
    } else {
      await api('/faq/topics', { method: 'POST', body: JSON.stringify(payload) });
      state.statusMsg = 'موضوع جدید ثبت شد.';
    }
    await loadTabData('faq-topics');
  } catch (e) { state.errorMsg = e.message; render(); }
};
window.editFaqTopic = (id) => { state.editingTopic = state.faqTopics.find((t) => t.id === id) || null; render(); };
window.cancelEditFaqTopic = () => { state.editingTopic = null; render(); };
window.toggleFaqTopic = async (id) => { await api(`/faq/topics/${id}/toggle`, { method: 'PATCH' }); await loadTabData('faq-topics'); };
window.deleteFaqTopic = async (id) => { if (!confirm('این موضوع حذف شود؟')) return; await api(`/faq/topics/${id}`, { method: 'DELETE' }); await loadTabData('faq-topics'); };

window.onFaqAppChange = () => {
  const app = document.getElementById('fi-app')?.value;
  if (state.editingFaq) state.editingFaq.applicationCode = app;
  const topicSel = document.getElementById('fi-topic');
  if (topicSel) {
    const opts = (state.faqTopics || []).filter((t) => t.applicationCode === app || t.applicationCode === 'GLOBAL');
    topicSel.innerHTML = `<option value="">-- بدون موضوع خاص --</option>` + opts.map((t) => `<option value="${escapeAttr(t.id)}">${escapeAttr(t.title)} (${t.applicationCode})</option>`).join('');
  }
};
window.saveFaqItem = async () => {
  state.statusMsg = ''; state.errorMsg = '';
  const kwRaw = document.getElementById('fi-keywords').value || '';
  const payload = {
    applicationCode: document.getElementById('fi-app').value,
    topicId: document.getElementById('fi-topic').value,
    question: document.getElementById('fi-question').value,
    answer: document.getElementById('fi-answer').value,
    keywords: kwRaw.split(/[،,]+/).map((s) => s.trim()).filter(Boolean),
    isActive: document.getElementById('fi-active').value === 'true',
  };
  try {
    if (state.editingFaq) {
      await api(`/faq/items/${state.editingFaq.id}`, { method: 'PUT', body: JSON.stringify(payload) });
      state.editingFaq = null;
      state.statusMsg = 'سوال متداول با موفقیت ویرایش شد.';
    } else {
      await api('/faq/items', { method: 'POST', body: JSON.stringify(payload) });
      state.statusMsg = 'سوال متداول جدید ثبت شد.';
    }
    await loadTabData('faq-items');
  } catch (e) { state.errorMsg = e.message; render(); }
};
window.editFaqItem = (id) => { state.editingFaq = state.faqItems.find((q) => q.id === id) || null; render(); };
window.cancelEditFaqItem = () => { state.editingFaq = null; render(); };
window.toggleFaqItem = async (id) => { await api(`/faq/items/${id}/toggle`, { method: 'PATCH' }); await loadTabData('faq-items'); };
window.deleteFaqItem = async (id) => { if (!confirm('این سوال متداول حذف شود؟')) return; await api(`/faq/items/${id}`, { method: 'DELETE' }); await loadTabData('faq-items'); };

init();
