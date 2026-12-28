/* ============================================================================
   Venue dashboard - Worker shell (ships in the FC Member Dashboard Kit)

   You are the AI running this build. This file is YOURS to finish; the owner
   never sees it. The shell already does the hard plumbing:

     - serves the dashboard page
     - a metrics API with a fixed contract the page already understands
     - an OAuth2 begin/callback flow with token storage
     - automatic access-token refresh, INCLUDING rotating refresh tokens
       (Xero rotates the refresh token on every refresh - the store persists
       the new one every time; never cache tokens outside the store)
     - plain-English connection status for the Connections screen
     - the no-API rungs built in: POST /api/ingest (file/export data in),
       an email() handler stub for emailed reports, a scheduled() cron hook,
       and a KV day-store the export-fed adapters read from

   What you fill in: the three ADAPTERS (accounting / pos / rostering), each
   marked with  >>> ADAPTER ...  blocks. Wire them against the provider's
   CURRENT documentation, per capability-matrix.md and playbook.md.

   Rules that bind every adapter (kpi-spec.md is the law):
     - accounting supplies EVERY money figure, always ex GST/sales tax
     - pos supplies ONE number: completed transaction count (no voids/refunds)
     - rostering supplies rostered cost only (projected wage %)
     - read-only scopes/permissions everywhere
     - secrets ONLY via Worker secrets (wrangler secret put NAME) - never in
       this file, never in the repo, never echoed to the owner

   Bindings expected (wrangler.toml): TOKENS (KV). Secrets: see each adapter.
============================================================================ */

import dashboardHtml from './dashboard.html';
import rosterHtml from './roster.html';
import refundsHtml from './refunds.html';
import forecastFile from './forecast.js';
import onboardHtml from './onboard.html';
import staffHtml from './staff.html';
import hubHtml from './hub.html';
import tfnHtml from './tfn.html';
import startHtml from './start.html';
import posterHtml from './poster.html';
import kitchenHtml from './kitchen.html';
import brandAssets from './brand.js';
import cateringHtml from './catering.html';
import cateringAdminHtml from './catering-admin.html';
/* pdf-lib 1.17.1 (MIT), vendored as text and served to the browser at
   /vendor/pdf-lib.mjs: the signed contract PDF is put together on the signer's
   device (13 Nov 2026), because the free plan allows only ~10 ms of Worker CPU */
import pdfLibJs from './vendor/pdf-lib.min.js.txt';
import inductionHtml from './induction.html';
import sdsHtml from './public/sds/index.html';
import indContent from './induction-content.js';
import foodcertHtml from './foodcert.html';
import giHtml from './gi.html';
import artistsHtml from './artists.html';
import tshirtsHtml from './tshirts.html';
import contractHoursHtml from './contract-hours.html';

/* ----------------------------------------------------------------------------
   Provider adapters - THE PART YOU BUILD.
   Flip `configured: true` per source as you wire it. Until then the
   dashboard honestly shows "not configured" (never a fake zero).
---------------------------------------------------------------------------- */
/* OPTIONAL no-API hooks any adapter may add (the fallback-ladder rungs):
     mode: 'export'           - source is fed by exports, not a live API
     parseExport(env, h, raw) - raw = { text, contentType }: parse the tool's
                                exported CSV/report into day rows:
                                  pos:        [{ date:'YYYY-MM-DD', count }]
                                  accounting: [{ date, revenue, cogs, wagesSuper, overheads }]
                                  rostering:  [{ date, cost }]
                                Adding parseExport makes the dashboard's
                                Connections screen offer a file-upload panel
                                for this source (the guided-upload rung).
     scheduledPull(env, h)    - cron hook (uncomment [triggers] in
                                wrangler.toml): fetch the tool's own export
                                (its report scheduler's output, a saved export
                                URL) and h.saveIngestedRows(rows).
   In export mode, implement fetchRange/fetchMonthly via h.readIngested /
   h.monthlyIngested instead of provider calls. Emailed reports: complete the
   email() handler at the bottom (needs the owner's domain on their Cloudflare
   with Email Routing pointed at this Worker). Ingest auth: the INGEST_TOKEN
   secret; if the owner uploads by hand, that same value is their upload code. */
const ADAPTERS = {

  /* >>> ADAPTER 1: ACCOUNTING (connect this FIRST - it feeds most of the board)
     Contract:
       auth: 'oauth' with the oauth{} block filled, or 'token' for a pasted key
       status(env, h)        -> { connected, org, sandbox, lastSync }
       fetchRange(env, h, q) -> { revenue, cogs, wagesSuper, overheads }
                                 (numbers, ex GST/sales tax, for q.from..q.to
                                  inclusive, dates in the venue's books)
       fetchMonthly(env, h, q)-> { months:['YYYY-MM',...], revenue:[...],
                                   cogs:[...], wagesSuper:[...], overheads:[...] }
                                 (align arrays to months; null where no data)
     Map the owner's P&L faithfully: Revenue/Income section (trading income
     only - Other Income excluded), Cost of Sales section, wage + super
     accounts, Operating Expenses less wages/super. Do not re-categorise
     their books. See kpi-spec.md.
     Example (Xero): oauth with tokenAuth:'basic' (the token endpoint wants
     HTTP Basic client auth), scopes 'offline_access
     accounting.reports.profitandloss.read', P&L report endpoint, org name
     from the connections endpoint, sandbox = tenant name contains
     'Demo Company'. Secrets: ACCOUNTING_CLIENT_ID, ACCOUNTING_CLIENT_SECRET.
  */
  /* WIRED: Xero (14 Oct 2026). P&L report read-only.
     OWNER DECISION 28 Oct 2026: the same Xero connection may also ADD new
     employees (payroll.employees) and read pay settings / add a super fund by
     USI (payroll.settings), for the new starter form (/join). That is the only
     thing it writes; the books and pay runs are never touched. */
  accounting: {
    configured: true,
    auth: 'oauth',
    oauth: {
      authorizeUrl: 'https://login.xero.com/identity/connect/authorize',
      tokenUrl: 'https://identity.xero.com/connect/token',
      /* 27 Nov 2026 (owner): + payroll.payruns.read payroll.payslip.read, READ-ONLY, so
         the dashboard can match each pay run to the week that was worked. */
      scopes: 'offline_access accounting.reports.profitandloss.read payroll.employees payroll.settings payroll.payruns.read payroll.payslip.read',
      clientIdSecret: 'ACCOUNTING_CLIENT_ID',
      clientSecretSecret: 'ACCOUNTING_CLIENT_SECRET',
      tokenAuth: 'basic'
    },
    async status(env, h) {
      const tokens = await h.getTokens();
      if (!tokens || !tokens.access_token) return { connected: false };
      const t = await xeroTenant(env, h);
      return { connected: true, org: t.name, sandbox: /demo company/i.test(t.name || '') };
    },
    async fetchRange(env, h, q) {
      const t = await xeroTenant(env, h);
      /* Before LABOUR_CUTOVER labour comes from Xero (pre rule); a range that
         crosses it is read as two segments and added together. */
      const tot = { revenue: 0, cogs: 0, rent: 0, labourPre: 0, labourInterim: 0, overheads: 0 };
      for (const sg of splitAtCutover(q.from, q.to)) {
        const rep = await xeroPnl(h, t.id, { fromDate: sg.from, toDate: sg.to });
        const f = segFigures(parseXeroPnl(rep, 1)[0], sg.pre);
        for (const k of Object.keys(tot)) tot[k] += f[k];
      }
      const c = { revenue: tot.revenue / 100, cogs: tot.cogs / 100, wagesSuper: tot.labourInterim / 100, labourXeroPre: tot.labourPre / 100 };
      let overheads = (tot.overheads - tot.rent + rentShareCents(daysInclusive(q.from, q.to))) / 100;
      /* OWNER DECISION 14 Oct 2026: most overhead bills land in the last week of the
         month, so for ranges shorter than a whole month, overheads = average daily
         overheads of the previous 3 full months x days in the range. Whole months
         and longer use the actual books (with rent spread evenly). */
      if (!isWholeMonths(q.from, q.to)) {
        const avg = await xeroAvgDailyOverheads(h, t.id, q.from);
        if (avg != null) overheads = Math.round(avg * daysInclusive(q.from, q.to) * 100) / 100;
      }
      return { revenue: c.revenue, cogs: c.cogs, wagesSuper: c.wagesSuper, labourXeroPre: c.labourXeroPre, overheads: overheads };
    },
    async fetchMonthly(env, h, q) {
      const t = await xeroTenant(env, h);
      const months = monthList(q.fromMonth, q.toMonth);
      const out = { months: months, revenue: [], cogs: [], wagesSuper: [], labourXeroPre: [], overheads: [] };
      const byMonth = {};
      /* Xero caps comparative periods at 12 per call: walk back from the newest
         month in chunks of up to 12 months. Columns come newest first. */
      let end = months.length - 1;
      while (end >= 0) {
        const n = Math.min(12, end + 1);
        const endMonth = months[end];
        const [y, m] = endMonth.split('-').map(Number);
        const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
        const params = { fromDate: endMonth + '-01', toDate: endMonth + '-' + String(last).padStart(2, '0') };
        if (n > 1) { params.periods = String(n - 1); params.timeframe = 'MONTH'; }
        const rep = await xeroPnl(h, t.id, params);
        const cols = parseXeroPnl(rep, n);
        for (let i = 0; i < n; i++) {
          const mo = months[end - i];
          const [yy, mm] = mo.split('-').map(Number);
          const dim = new Date(Date.UTC(yy, mm, 0)).getUTCDate();
          const first = mo + '-01', lastD = mo + '-' + String(dim).padStart(2, '0');
          let f;
          if (lastD < LABOUR_CUTOVER) f = segFigures(cols[i], true);
          else if (first >= LABOUR_CUTOVER) f = segFigures(cols[i], false);
          else {
            /* the cutover month: read the two parts separately */
            f = { revenue: 0, cogs: 0, rent: 0, labourPre: 0, labourInterim: 0, overheads: 0 };
            for (const sg of splitAtCutover(first, lastD)) {
              const r2 = await xeroPnl(h, t.id, { fromDate: sg.from, toDate: sg.to });
              const g = segFigures(parseXeroPnl(r2, 1)[0], sg.pre);
              for (const k of Object.keys(f)) f[k] += g[k];
            }
          }
          byMonth[mo] = {
            revenue: f.revenue / 100, cogs: f.cogs / 100, wagesSuper: f.labourInterim / 100, labourXeroPre: f.labourPre / 100,
            overheads: (f.overheads - f.rent + rentShareCents(dim)) / 100
          };
        }
        end -= n;
      }
      months.forEach((mo) => {
        const c = byMonth[mo];
        out.revenue.push(c ? c.revenue : null);
        out.cogs.push(c ? c.cogs : null);
        out.wagesSuper.push(c ? c.wagesSuper : null);
        out.labourXeroPre.push(c ? c.labourXeroPre : null);
        out.overheads.push(c ? c.overheads : null);
      });
      return out;
    }
  },

  /* Google (hello@bainz.au Workspace, 28 Oct 2026): onboarding only.
     drive.file = only files and folders this app creates, nothing else in the
     Drive; gmail.send = send the new starter their link from hello@bainz.au
     (cannot read the inbox). Secrets: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET.
     Not part of the dashboard metrics (never in the source loops). */
  drive: {
    configured: true,
    auth: 'oauth',
    oauth: {
      authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
      tokenUrl: 'https://oauth2.googleapis.com/token',
      scopes: 'https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/gmail.send',
      authParams: { access_type: 'offline', prompt: 'consent' },
      clientIdSecret: 'GOOGLE_CLIENT_ID',
      clientSecretSecret: 'GOOGLE_CLIENT_SECRET',
      tokenAuth: 'post'
    }
  },

  /* >>> ADAPTER 2: POS
     Contract:
       status(env, h)        -> { connected, org, sandbox, lastSync }
       fetchRange(env, h, q) -> { count }   (completed transactions only;
                                  exclude voided/cancelled; refunds never
                                  reduce the count; q.rollover shifts the
                                  trading-day boundary by that many hours)
       fetchMonthly(env, h, q)-> { months:[...], count:[...] }
     NEVER return a dollar figure from the POS.
     Example (Square): pasted production personal access token (secret
     POS_API_TOKEN); sandbox sign = token only answers on
     connect.squareupsandbox.com.
  */
  /* WIRED: Square (14 Oct 2026). Read-only; counts completed, paid orders only
     (no dollar figures). Square has no aggregate count endpoint, so daily counts
     are cached in KV month blobs and back-filled by the cron (wrangler.toml). */
  pos: {
    configured: true,
    auth: 'token',
    oauth: {},
    async status(env, h) {
      if (!env.POS_API_TOKEN) return { connected: false };
      const locs = await sqLocations(env);
      const biz = locs[0] && (locs[0].business_name || locs[0].name);
      const names = locs.map((l) => l.name).join(', ');
      return { connected: true, org: biz + (names && names !== biz ? ' · ' + names : ''), sandbox: false };
    },
    async fetchRange(env, h, q) {
      await sqSaveCfg(env, q.tz, q.rollover);
      const r = await sqCountRange(env, q.from, q.to, q.tz, q.rollover);
      return r == null ? null : { count: r.count, sales: r.sales };
    },
    async fetchMonthly(env, h, q) {
      const months = monthList(q.fromMonth, q.toMonth);
      const out = { months: months, count: [], sales: [] };
      for (const mo of months) {
        const r = await sqCountMonth(env, mo, q.tz, q.rollover);
        out.count.push(r ? r.count : null);
        out.sales.push(r ? r.sales : null);
      }
      return out;
    },
    async scheduledPull(env, h) { await sqBackfill(env); }
  },

  /* >>> ADAPTER 3: ROSTERING (optional - only if the owner has one)
     Contract:
       status(env, h)        -> { connected, org, sandbox, lastSync }
       fetchRange(env, h, q) -> { cost }    (rostered labour cost for the
                                  period; powers the PROJECTED wage % only)
     If this source is gated or absent, leave configured:false - the actual
     Wage % from accounting already covers the board (fallback ladder).
     Example (Deputy): pasted permanent token (secret ROSTERING_API_TOKEN).
  */
  /* WIRED: Connecteam (14 Oct 2026). Read-only: timesheet totals (totalPay per
     pay item - owner set pay rates to include super). OWNER DECISION: this is the
     MAIN labour figure (hours actually worked), not a projection - see apiMetrics. */
  rostering: {
    configured: true,
    auth: 'token',
    oauth: {},
    async status(env, h) {
      if (!env.ROSTERING_API_TOKEN) return { connected: false };
      const clocks = await ctClocks(env);
      const live = clocks.filter((c) => !c.isArchived).map((c) => c.name);
      return { connected: true, org: 'Time clocks: ' + (live.join(', ') || '(none)'), sandbox: false };
    },
    async fetchRange(env, h, q) {
      if (q.to < LABOUR_CUTOVER) return { cost: 0, kitchen: 0, foh: 0 };
      const from = q.from < LABOUR_CUTOVER ? LABOUR_CUTOVER : q.from;
      const r = await ctCostRange(env, from, q.to, { calls: 4 });
      return r == null ? null : { cost: r.cost, kitchen: r.kitchen, foh: r.foh };
    },
    async fetchMonthly(env, h, q) {
      const months = monthList(q.fromMonth, q.toMonth);
      const out = { months: months, cost: [] };
      for (const mo of months) { const v = await ctMonthCached(env, mo); out.cost.push(v ? v.cost : null); }
      return out;
    },
    async scheduledPull(env, h) { await ctBackfill(env); }
  }
};

/* ----------------------------------------------------------------------------
   Xero helpers (accounting adapter)
---------------------------------------------------------------------------- */

/* Which Operating Expenses lines count as wages + super.
   Keyword match PROPOSES; the owner CONFIRMS at reconciliation. If the owner's
   confirmed list differs, put the exact account names in WAGE_ACCOUNTS (it then
   replaces the keyword match entirely). Account names only - nothing secret. */
const WAGE_ACCOUNTS = [];
const WAGE_KEYWORDS = /wage|salar|superannuation|\bsuper\b|payroll|annual leave|long service|workcover|workers comp/i;

/* OWNER'S VIEW (owner decision, 14 Oct 2026 - deviates from kit kpi-spec and is
   labelled as such on the dashboard; the kit-definition "books view" stays on
   /check/xero for reconciliation):
     - Floor + kitchen labour = FLOOR_WAGES + the part of SUPER not belonging to
       Operational Wages. Once Connecteam is connected, labour comes from
       Connecteam timesheets instead (super already included there) and these
       Xero lines are not used for labour at all.
     - Overheads = Operating Expenses - all wage/super lines
                   + Operational Wages x (1 + OPS_SUPER_RATE)
     - Profit still ties to the Xero P&L (labour + overheads = opex). */
const OWNER_VIEW = {
  floorWages: ['Wages and Salaries'],
  superLine: 'Superannuation',
  opsWages: 'Operational Wages',
  opsSuperRate: 0.12,
  /* Rent spread evenly (owner, 14 Oct 2026): the actual rent bill is removed from
     overheads and replaced by an even daily share of monthly x 12 / 364
     (= monthly x 12 / 52 per week), so the monthly bill never spikes one week. */
  rentLine: /\brent\b/i,
  rentMonthly: 6258.75
};
/* Connecteam replaced Deputy on 21 Sep 2026; before that, labour comes from Xero. */
const LABOUR_CUTOVER = '2026-09-21';
/* Split a date range at the cutover: [{from, to, pre}] */
function splitAtCutover(from, to) {
  if (to < LABOUR_CUTOVER) return [{ from, to, pre: true }];
  if (from >= LABOUR_CUTOVER) return [{ from, to, pre: false }];
  return [{ from, to: addDay(LABOUR_CUTOVER, -1), pre: true }, { from: LABOUR_CUTOVER, to, pre: false }];
}
/* Owner's-view figures for one parsed P&L column covering a whole segment. */
function segFigures(c, pre) {
  const cents = (x) => Math.round(x * 100);
  return {
    revenue: cents(c.revenue), cogs: cents(c.cogs), rent: c.rentCents,
    labourPre: pre ? c.pre.labourCents : 0,
    labourInterim: pre ? c.pre.labourCents : cents(c.wagesSuper),
    overheads: pre ? c.pre.overheadsCents : cents(c.overheads)
  };
}
function rentShareCents(days) { return Math.round(OWNER_VIEW.rentMonthly * 12 / 364 * days * 100); }
function isWholeMonths(from, to) {
  if (from.slice(8) !== '01') return false;
  const d = new Date(to + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + 1);
  return d.getUTCDate() === 1;
}
/* Average daily overheads (owner's view, rent spread evenly) over the 3 full
   calendar months before the month containing `from`. One Xero call. */
async function xeroAvgDailyOverheads(h, tenantId, from) {
  const f = new Date(from.slice(0, 7) + '-01T12:00:00Z');
  const last = new Date(Date.UTC(f.getUTCFullYear(), f.getUTCMonth(), 0));      /* end of previous month */
  const lastMo = last.toISOString().slice(0, 7);
  const rep = await xeroPnl(h, tenantId, { fromDate: lastMo + '-01', toDate: last.toISOString().slice(0, 10), periods: '2', timeframe: 'MONTH' });
  const cols = parseXeroPnl(rep, 3);
  let cents = 0, days = 0;
  for (let i = 0; i < 3; i++) {
    const m = new Date(Date.UTC(last.getUTCFullYear(), last.getUTCMonth() - i + 1, 0));
    const dim = m.getUTCDate();
    cents += Math.round(cols[i].overheads * 100) - cols[i].rentCents + rentShareCents(dim);
    days += dim;
  }
  return days ? cents / 100 / days : null;
}
function daysInclusive(from, to) { return Math.round((Date.parse(to + 'T12:00:00Z') - Date.parse(from + 'T12:00:00Z')) / 86400000) + 1; }

function isWageLine(label) {
  const l = String(label || '').trim().toLowerCase();
  if (WAGE_ACCOUNTS.length) return WAGE_ACCOUNTS.some((a) => a.trim().toLowerCase() === l);
  return WAGE_KEYWORDS.test(l);
}

/* Classify a P&L section by its title. Order matters ("Less Cost of Sales"
   contains "sales"). Other Income is never revenue. */
function xeroSectionKind(title) {
  const t = String(title || '').toLowerCase();
  if (!t) return 'other';
  if (/other income/.test(t)) return 'otherIncome';
  if (/cost of sales|cost of goods|direct cost/.test(t)) return 'cogs';
  if (/operating expense/.test(t)) return 'opex';
  if (/expense/.test(t) && !/other/.test(t)) return 'opex';
  if (/income|revenue|sales/.test(t)) return 'revenue';
  return 'other';
}

function xeroAmount(v) {
  if (v == null || v === '') return 0;
  const n = parseFloat(String(v).replace(/,/g, ''));
  return isFinite(n) ? Math.round(n * 100) : 0;   /* cents, to avoid float drift */
}

/* Parse a (multi-period) P&L into per-column figures in dollars.
   Column 0 = the requested period (or newest month), then older months. */
function parseXeroPnl(report, nCols) {
  const rep = report && report.Reports && report.Reports[0];
  if (!rep || !Array.isArray(rep.Rows)) throw Object.assign(new Error('bad P&L'), { status: 500 });
  const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
  const cols = [];
  for (let i = 0; i < nCols; i++) cols.push({ revenue: 0, cogs: 0, opex: 0, wages: 0, floor: 0, sup: 0, ops: 0, rent: 0 });
  for (const sec of rep.Rows) {
    if (sec.RowType !== 'Section' || !Array.isArray(sec.Rows)) continue;
    const kind = xeroSectionKind(sec.Title);
    if (kind === 'other' || kind === 'otherIncome') continue;
    const summary = sec.Rows.find((r) => r.RowType === 'SummaryRow');
    const lines = sec.Rows.filter((r) => r.RowType === 'Row');
    for (let i = 0; i < nCols; i++) {
      let total;
      if (summary && summary.Cells && summary.Cells[i + 1]) total = xeroAmount(summary.Cells[i + 1].Value);
      else total = lines.reduce((s, r) => s + xeroAmount(r.Cells && r.Cells[i + 1] && r.Cells[i + 1].Value), 0);
      cols[i][kind] += total;
      if (kind === 'opex') {
        for (const r of lines) {
          const label = r.Cells && r.Cells[0] && r.Cells[0].Value;
          const amt = xeroAmount(r.Cells[i + 1] && r.Cells[i + 1].Value);
          if (isWageLine(label)) cols[i].wages += amt;
          if (OWNER_VIEW.floorWages.some((n) => same(n, label))) cols[i].floor += amt;
          if (same(OWNER_VIEW.superLine, label)) cols[i].sup += amt;
          if (same(OWNER_VIEW.opsWages, label)) cols[i].ops += amt;
          if (OWNER_VIEW.rentLine.test(String(label || ''))) cols[i].rent += amt;
        }
      }
    }
  }
  return cols.map((c) => {
    /* owner's view (cents): operational super estimated at the agreed rate */
    const opsSuper = Math.round(c.ops * OWNER_VIEW.opsSuperRate);
    const labour = c.floor + c.sup - opsSuper;
    const overheads = c.opex - c.floor - c.sup - c.ops + c.ops + opsSuper;
    return {
      revenue: c.revenue / 100,
      cogs: c.cogs / 100,
      wagesSuper: labour / 100,
      overheads: overheads / 100,
      books: { wagesSuper: c.wages / 100, overheads: (c.opex - c.wages) / 100 },
      rentCents: c.rent,
      /* pre-cutover rule (before Connecteam): labour = floor wages + ALL super;
         Operational Wages stays in overheads with no extra 12% */
      pre: { labourCents: c.floor + c.sup, overheadsCents: c.opex - c.floor - c.sup },
      lines: { floor: c.floor / 100, super: c.sup / 100, ops: c.ops / 100, opsSuper: opsSuper / 100, opex: c.opex / 100, rent: c.rent / 100 }
    };
  });
}

async function xeroPnl(h, tenantId, params) {
  /* standardLayout: read the standard sections, not a custom layout; accrual
     basis (Xero's default P&L). Amounts on the P&L are always ex-GST. */
  const p = new URLSearchParams({ standardLayout: 'true', paymentsOnly: 'false', ...params });
  return h.fetchJson('https://api.xero.com/api.xro/2.0/Reports/ProfitAndLoss?' + p.toString(), {
    headers: { 'Xero-Tenant-Id': tenantId, 'Accept': 'application/json' }
  });
}

/* The connected organisation. Cached in KV per authorisation; refreshed after
   every new Allow (tokens.obtained_at changes). */
async function xeroTenant(env, h) {
  const tokens = await h.getTokens();
  const cachedRaw = await env.TOKENS.get('xero:tenant');
  if (cachedRaw) {
    try {
      const c = JSON.parse(cachedRaw);
      if (c && c.id && tokens && c.forAuth === tokens.obtained_at) return c;
    } catch (e) {}
  }
  const list = await h.fetchJson('https://api.xero.com/connections', { headers: { 'Accept': 'application/json' } });
  const orgs = (Array.isArray(list) ? list : []).filter((c) => (c.tenantType || 'ORGANISATION') === 'ORGANISATION');
  if (!orgs.length) throw Object.assign(new Error('no organisation'), { status: 403 });
  const real = orgs.filter((c) => !/demo company/i.test(c.tenantName || ''));
  const pick = (real.length ? real : orgs).sort((a, b) => String(b.updatedDateUtc || '').localeCompare(String(a.updatedDateUtc || '')))[0];
  const t = { id: pick.tenantId, name: pick.tenantName, all: orgs.map((o) => o.tenantName), forAuth: tokens && tokens.obtained_at };
  await env.TOKENS.put('xero:tenant', JSON.stringify(t));
  return t;
}

/* A plain read-only page listing the P&L lines and how each was counted, so the
   owner can confirm the wages/super list at reconciliation. Session-protected. */
async function xeroCheckPage(env, url) {
  const h = makeHelpers(env, 'accounting');
  const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  let from = url.searchParams.get('from'), to = url.searchParams.get('to');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from || '') || !/^\d{4}-\d{2}-\d{2}$/.test(to || '')) {
    const now = new Date();
    const first = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
    const last = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0));
    from = first.toISOString().slice(0, 10); to = last.toISOString().slice(0, 10);
  }
  let body;
  try {
    const t = await xeroTenant(env, h);
    const rep = await xeroPnl(h, t.id, { fromDate: from, toDate: to });
    const c = parseXeroPnl(rep, 1)[0];
    const rentShare = rentShareCents(daysInclusive(from, to)) / 100;
    c.overheads = (Math.round(c.overheads * 100) - c.rentCents) / 100 + rentShare;
    const money = (n) => '$' + n.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    const names = { revenue: 'Revenue', cogs: 'Cost of goods', opex: 'Operating expenses', otherIncome: 'Not counted (other income)', other: 'Not counted' };
    let rows = '';
    for (const sec of rep.Reports[0].Rows) {
      if (sec.RowType !== 'Section' || !Array.isArray(sec.Rows) || !sec.Title) continue;
      const kind = xeroSectionKind(sec.Title);
      rows += '<tr class="sec"><td colspan="3">' + esc(sec.Title) + ' <span>· ' + esc(names[kind]) + '</span></td></tr>';
      for (const r of sec.Rows) {
        if (r.RowType !== 'Row') continue;
        const label = r.Cells[0] && r.Cells[0].Value;
        const amt = xeroAmount(r.Cells[1] && r.Cells[1].Value) / 100;
        const is = (n) => String(label || '').trim().toLowerCase() === String(n).trim().toLowerCase();
        let tag = '';
        if (kind === 'opex') {
          if (OWNER_VIEW.floorWages.some(is)) tag = '<b class="w">Floor &amp; kitchen wages</b>';
          else if (is(OWNER_VIEW.superLine)) tag = '<b class="w">Super: floor share to wages, ' + Math.round(OWNER_VIEW.opsSuperRate * 100) + '% of Operational Wages to overheads</b>';
          else if (is(OWNER_VIEW.opsWages)) tag = 'Overheads (+' + Math.round(OWNER_VIEW.opsSuperRate * 100) + '% super)';
          else if (OWNER_VIEW.rentLine.test(String(label || ''))) tag = '<b class="w">Rent: replaced by an even daily share</b>';
          else if (isWageLine(label)) tag = '<b class="q">Looks like wages - not set up yet, counted in overheads</b>';
          else tag = 'Overheads';
        } else if (kind === 'cogs' && WAGE_KEYWORDS.test(label || '')) tag = '<b class="q">Looks like wages - check</b>';
        rows += '<tr><td>' + esc(label) + '</td><td class="n">' + money(amt) + '</td><td>' + tag + '</td></tr>';
      }
    }
    const L = c.lines;
    body = '<h1>How your Xero lines are counted</h1><p>' + esc(t.name) + ' · ' + esc(from) + ' to ' + esc(to) + ' · ex-GST · accrual</p>'
      + '<h2>Your view (what the dashboard shows)</h2>'
      + '<div class="sum"><div>Revenue<b>' + money(c.revenue) + '</b></div><div>Cost of goods<b>' + money(c.cogs) + '</b></div>'
      + '<div>Floor &amp; kitchen wages + super<b>' + money(c.wagesSuper) + '</b></div><div>Overheads<b>' + money(c.overheads) + '</b></div>'
      + '<div>Profit<b>' + money(c.revenue - c.cogs - c.wagesSuper - c.overheads) + '</b></div></div>'
      + '<p class="m">Wages = Wages and Salaries ' + money(L.floor) + ' + Superannuation ' + money(L.super) + ' − super on Operational Wages ' + money(L.opsSuper)
      + '. Overheads = operating expenses ' + money(L.opex) + ' − Wages and Salaries − Superannuation + super on Operational Wages − rent billed ' + money(L.rent) + ' + rent spread evenly ' + money(rentShare) + ' (' + daysInclusive(from, to) + ' days × $' + (OWNER_VIEW.rentMonthly * 12 / 364).toFixed(2) + '). Once Connecteam is connected, the wages figure comes from Connecteam timesheets instead.</p>'
      + '<h2>Books view (your Xero P&amp;L as-is)</h2>'
      + '<div class="sum"><div>All wage &amp; super lines<b>' + money(c.books.wagesSuper) + '</b></div><div>Operating expenses less those<b>' + money(c.books.overheads) + '</b></div></div>'
      + '<table>' + rows + '</table>';
  } catch (e) {
    body = '<h1>Not connected yet</h1><p>Connect Xero on the dashboard’s Connections screen first.</p>';
  }
  return htmlResponse('<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Xero lines</title>'
    + '<style>body{margin:0;padding:1.5rem;background:#FDF7EE;font-family:system-ui,sans-serif;color:#2A2420}h1{font-size:22px;margin:0 0 .3rem}p{color:#8C8075;font-size:14px}'
    + '.sum{display:flex;gap:10px;flex-wrap:wrap;margin:1rem 0}.sum div{background:#fffdf9;border:1px solid rgba(13,13,13,.08);border-radius:10px;padding:.6rem .9rem;font-size:12px;color:#8C8075}.sum b{display:block;font-size:18px;color:#0D0D0D}'
    + 'table{border-collapse:collapse;width:100%;max-width:760px;font-size:14px}td{padding:6px 8px;border-bottom:1px solid rgba(13,13,13,.06)}td.n{text-align:right;white-space:nowrap}'
    + 'h2{font-size:16px;margin:1.4rem 0 .2rem}.m{font-size:13px;max-width:760px;line-height:1.6}tr.sec td{font-weight:600;padding-top:14px}tr.sec span{font-weight:400;color:#8C8075}.w{color:#1A5FB4}.q{color:#C04B28}</style></head><body>' + body + '</body></html>');
}

/* ----------------------------------------------------------------------------
   Square helpers (POS adapter) - transaction COUNT only, never dollars
---------------------------------------------------------------------------- */
const SQ_API = 'https://connect.squareup.com/v2';      /* production host only */
const SQ_VERSION = '2026-09-16';
const SQ_HISTORY_MONTHS = 26;      /* how far back the cron back-fills */
const SQ_LOCATION_IDS = [];        /* empty = all active locations (owner-confirmed) */
const SQ_PAGES_PER_RUN = 36;       /* calls per catch-up pass; + Connecteam's 10 stays under the free plan's 50 */

async function sqFetch(env, path, body) {
  const res = await fetch(SQ_API + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'Authorization': 'Bearer ' + env.POS_API_TOKEN, 'Square-Version': SQ_VERSION, 'Content-Type': 'application/json', 'Accept': 'application/json' },
    body: body ? JSON.stringify(body) : undefined
  });
  if (!res.ok) { const e = new Error('Square HTTP ' + res.status); e.status = res.status; throw e; }
  return res.json();
}

async function sqLocations(env) {
  const raw = await env.TOKENS.get('sq:locs');
  if (raw) {
    try { const c = JSON.parse(raw); if (c.at > Date.now() - 86400000 && c.locs.length) return c.locs; } catch (e) {}
  }
  const j = await sqFetch(env, '/locations');
  const locs = (j.locations || []).filter((l) => l.status === 'ACTIVE')
    .map((l) => ({ id: l.id, name: l.name, business_name: l.business_name }));
  if (!locs.length) throw Object.assign(new Error('no locations'), { status: 403 });
  await env.TOKENS.put('sq:locs', JSON.stringify({ at: Date.now(), locs: locs }));
  return locs;
}

/* OWNER DECISION 14 Oct 2026 (deviates from kit: revenue from the POS, labelled).
   Everything is built from Square PAYMENTS - the same thing the Square app's
   Sales Report counts:
   - transactions = completed payments ("Sales" in the Square app); failed and
     cancelled payments excluded; refunds never reduce the count.
   - sales = the order's amounts after discounts, minus GST, minus tips, minus
     GIFT CARD SALES (Square treats a gift card as money held, not a sale - it
     sits under "Deferred sales", outside Net Sales); a split order is shared
     across its payments in proportion to each payment, so it is never counted
     twice. Then REFUNDS are subtracted on the day the refund was made (ex-GST),
     exactly like the "Returns" line in the Square app. Together this equals the
     Square app's "Net Sales". (Fixed 16 Oct 2026: Sep 2026 was $264.72 high =
     $165 gift card sales + $99.82 returns.)
   - fees = Square processing fees on the payments, ex-GST (fee / 1.1), deducted
     from revenue because Square deposits takings net of fees (fees never hit Xero). */
const SQ_FEE_GST_DIVISOR = 1.1;
function sqMoney(m) { return (m && typeof m.amount === 'number') ? m.amount : 0; }
/* Gift card loads/sales on an order (no GST on gift cards). */
function sqOrderGiftCards(o) {
  return (Array.isArray(o.line_items) ? o.line_items : [])
    .filter((li) => li.item_type === 'GIFT_CARD')
    .reduce((s, li) => s + sqMoney(li.total_money), 0);
}
/* The sale as rung up (before any later refund - refunds are counted on their
   own day), ex-GST, ex-tips. Returns [salesExGiftCards, giftCards]. */
function sqOrderSaleExGst(o) {
  const gross = sqMoney(o.total_money) - sqMoney(o.total_tax_money) - sqMoney(o.total_tip_money);
  const gc = sqOrderGiftCards(o);
  return [gross - gc, gc];
}
/* A refund's value ex-GST: from its return order when there is one (itemised
   return), else refund amount / 1.1. Gift card refunds are never revenue. */
function sqRefundExGst(r, ro) {
  if (ro && ro.return_amounts && ro.return_amounts.total_money) {
    const ra = ro.return_amounts;
    let gc = 0;
    for (const ret of (Array.isArray(ro.returns) ? ro.returns : [])) {
      for (const li of (Array.isArray(ret.return_line_items) ? ret.return_line_items : [])) {
        if (li.item_type === 'GIFT_CARD') gc += sqMoney(li.total_money);
      }
    }
    return sqMoney(ra.total_money) - sqMoney(ra.tax_money) - sqMoney(ra.tip_money) - gc;
  }
  return Math.round(sqMoney(r.amount_money) / SQ_FEE_GST_DIVISOR);
}
function sqPaymentFee(p) {
  const f = (Array.isArray(p.processing_fee) ? p.processing_fee : []).reduce((s, x) => s + sqMoney(x.amount_money), 0);
  return Math.round(f / SQ_FEE_GST_DIVISOR);
}

/* --- trading-day maths in the venue's timezone, with rollover --- */
function sqTzKey(tz) {
  /* these zones share identical rules; one cache serves them all */
  return /^Australia\/(Sydney|Melbourne|Hobart|Canberra|ACT|NSW|Victoria)$/.test(tz || '') ? 'Australia/Melbourne' : (tz || 'Australia/Melbourne');
}
function tzParts(ms, tz) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
  const p = {};
  f.formatToParts(new Date(ms)).forEach((x) => { p[x.type] = x.value; });
  if (p.hour === '24') p.hour = '00';
  return p;
}
function tzOffsetMs(ms, tz) {
  const p = tzParts(ms, tz);
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000;
}
function localToUtcMs(dateStr, hour, tz) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d, hour);
  let ms = guess - tzOffsetMs(guess, tz);
  ms = guess - tzOffsetMs(ms, tz);
  return ms;
}
function tradingDay(ms, tz, roll) {
  const p = tzParts(ms - roll * 3600000, tz);
  return p.year + '-' + p.month + '-' + p.day;
}
function addDay(dateStr, n) {
  const d = new Date(dateStr + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/* Totals for trading days d1..d2 (inclusive) straight from Square payments.
   Each payments page (100) costs one call plus one call to fetch its orders.
   order 'ASC': if the call budget runs out, days BEFORE lastDay are complete;
   order 'DESC': days AFTER lastDay are complete.
   byDay[d] = [count, net sales c (after refunds), fee c, gift card sales c, refunds c].
   Refunds are read FIRST for the whole window (usually one or two calls), so
   any partially-finished window still has its refunds complete. */
async function sqCountDays(env, d1, d2, tz, roll, budget, order) {
  const byDay = {};
  for (let d = d1; d <= d2; d = addDay(d, 1)) byDay[d] = [0, 0, 0, 0, 0];
  const startIso = new Date(localToUtcMs(d1, roll, tz)).toISOString();
  const endIso = new Date(localToUtcMs(addDay(d2, 1), roll, tz)).toISOString();
  const orders = {};
  let cursor = null, pages = 0, lastDay = null;

  /* 1) refunds made in the window, booked on the day of the refund */
  do {
    if (pages + 2 > budget) return { byDay, complete: false, lastDay: null, pages };
    const q = new URLSearchParams({ begin_time: startIso, end_time: endIso, sort_order: 'ASC', limit: '100' });
    if (SQ_LOCATION_IDS.length === 1) q.set('location_id', SQ_LOCATION_IDS[0]);
    if (cursor) q.set('cursor', cursor);
    const j = await sqFetch(env, '/refunds?' + q.toString());
    pages++;
    const refs = (j.refunds || []).filter((r) => r.status === 'COMPLETED' && r.created_at
      && (SQ_LOCATION_IDS.length <= 1 || SQ_LOCATION_IDS.includes(r.location_id)));
    const need = Array.from(new Set(refs.filter((r) => r.order_id && !orders[r.order_id]).map((r) => r.order_id)));
    if (need.length) {
      const oj = await sqFetch(env, '/orders/batch-retrieve', { order_ids: need });
      pages++;
      for (const o of (oj.orders || [])) orders[o.id] = o;
    }
    for (const r of refs) {
      const day = tradingDay(Date.parse(r.created_at), tz, roll);
      if (!(day in byDay)) continue;
      const b = byDay[day];
      const v = sqRefundExGst(r, r.order_id && orders[r.order_id]);
      b[1] -= v;
      b[4] += v;
      /* any processing fee Square hands back on a refund comes through negative */
      b[2] += Math.round((Array.isArray(r.processing_fee) ? r.processing_fee : []).reduce((s, x) => s + sqMoney(x.amount_money), 0) / SQ_FEE_GST_DIVISOR);
    }
    cursor = j.cursor || null;
  } while (cursor);

  /* 2) completed payments: count, sales, fees */
  do {
    if (pages + 2 > budget) return { byDay, complete: false, lastDay, pages };
    const q = new URLSearchParams({ begin_time: startIso, end_time: endIso, sort_order: order || 'ASC', limit: '100' });
    if (SQ_LOCATION_IDS.length === 1) q.set('location_id', SQ_LOCATION_IDS[0]);
    if (cursor) q.set('cursor', cursor);
    const j = await sqFetch(env, '/payments?' + q.toString());
    pages++;
    const pays = j.payments || [];
    const need = Array.from(new Set(pays.filter((p) => p.status === 'COMPLETED' && p.order_id && !orders[p.order_id]).map((p) => p.order_id)));
    if (need.length) {
      const oj = await sqFetch(env, '/orders/batch-retrieve', { order_ids: need });
      pages++;
      for (const o of (oj.orders || [])) orders[o.id] = o;
    }
    for (const p of pays) {
      if (!p.created_at) continue;
      if (SQ_LOCATION_IDS.length > 1 && !SQ_LOCATION_IDS.includes(p.location_id)) continue;
      const day = tradingDay(Date.parse(p.created_at), tz, roll);
      lastDay = day;
      if (p.status !== 'COMPLETED' || !(day in byDay)) continue;
      const b = byDay[day];
      b[0] += 1;
      b[2] += sqPaymentFee(p);
      const o = p.order_id && orders[p.order_id];
      if (!o) { b[1] += Math.round(sqMoney(p.amount_money) / SQ_FEE_GST_DIVISOR); continue; }
      const tTotal = (Array.isArray(o.tenders) ? o.tenders : []).reduce((s2, t) => s2 + sqMoney(t.amount_money), 0);
      const pTotal = sqMoney(p.total_money) || (sqMoney(p.amount_money) + sqMoney(p.tip_money));
      const share = tTotal > 0 ? Math.min(1, pTotal / tTotal) : 1;
      const [sale, gc] = sqOrderSaleExGst(o);
      b[1] += Math.round(sale * share);
      b[3] += Math.round(gc * share);
    }
    cursor = j.cursor || null;
  } while (cursor);
  return { byDay, complete: true, lastDay, pages };
}


/* --- KV cache: one blob per month: [[count, sales c, fee c, gift c, refunds c] per day | null], keyed by tz+rollover.
   sq4 = 16 Oct 2026 rules (gift cards out, refunds on their own day); sq3 days are recomputed. --- */
function sqMonthKey(tz, roll, mo) { return 'sq4:' + sqTzKey(tz) + ':' + roll + ':mo:' + mo; }
async function sqReadMonth(env, tz, roll, mo, cache) {
  const k = sqMonthKey(tz, roll, mo);
  if (cache[k]) return cache[k];
  const [y, m] = mo.split('-').map(Number);
  const n = new Date(Date.UTC(y, m, 0)).getUTCDate();
  let arr = null;
  try { const raw = await env.TOKENS.get(k); arr = raw ? JSON.parse(raw) : null; } catch (e) { arr = null; }
  if (!Array.isArray(arr) || arr.length !== n) arr = new Array(n).fill(null);
  cache[k] = arr;
  return arr;
}
/* Store finished days only (never today or later - today is always live). */
async function sqStoreDays(env, tz, roll, days, today, cache) {
  const touched = {};
  for (const [d, v] of days) {
    if (d >= today) continue;
    const mo = d.slice(0, 7);
    const arr = await sqReadMonth(env, tz, roll, mo, cache);
    arr[+d.slice(8) - 1] = v;
    touched[mo] = arr;
  }
  for (const mo of Object.keys(touched)) await env.TOKENS.put(sqMonthKey(tz, roll, mo), JSON.stringify(touched[mo]));
}

/* Count for a date range: cached days + live for today / a few missing days.
   Returns null while older history is still being back-filled (honest "—"). */
async function sqCountRange(env, from, to, tz, roll) {
  const today = tradingDay(Date.now(), tz, roll);
  const cache = {};
  const total = [0, 0, 0, 0, 0];
  const add = (v) => { for (let i = 0; i < 5; i++) total[i] += (v[i] || 0); };
  const result = () => ({ count: total[0], sales: (total[1] - total[2]) / 100, grossExGst: total[1] / 100, fees: total[2] / 100,
    giftCards: total[3] / 100, refunds: total[4] / 100, beforeRefunds: (total[1] + total[4]) / 100 });
  const missing = [];
  for (let d = from; d <= to; d = addDay(d, 1)) {
    if (d > today) break;
    if (d === today) { missing.push(d); continue; }
    const arr = await sqReadMonth(env, tz, roll, d.slice(0, 7), cache);
    const v = arr[+d.slice(8) - 1];
    if (!Array.isArray(v)) missing.push(d); else add(v);
  }
  if (!missing.length) return result();
  if (missing.length > 2) return null;   /* older days come from the cron cache */
  const runs = [];
  for (const d of missing) {
    const last = runs[runs.length - 1];
    if (last && addDay(last[1], 1) === d) last[1] = d; else runs.push([d, d]);
  }
  for (const [a, b] of runs) {
    const r = await sqCountDays(env, a, b, tz, roll, 14, 'ASC');
    if (!r.complete) return null;
    for (const d of Object.keys(r.byDay)) add(r.byDay[d]);
    await sqStoreDays(env, tz, roll, Object.entries(r.byDay), today, cache);
  }
  return result();
}

async function sqCountMonth(env, mo, tz, roll) {
  const today = tradingDay(Date.now(), tz, roll);
  const first = mo + '-01';
  if (first > today) return null;
  const [y, m] = mo.split('-').map(Number);
  const last = mo + '-' + String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0');
  return sqCountRange(env, first, last < today ? last : today, tz, roll);
}

/* The dashboard's timezone/rollover, remembered so the cron fills the right days. */
async function sqSaveCfg(env, tz, roll) {
  const want = JSON.stringify({ tz: tz || 'Australia/Melbourne', roll: +roll || 0 });
  const have = await env.TOKENS.get('sq:cfg');
  if (have !== want) await env.TOKENS.put('sq:cfg', want);
}
async function sqCfg(env) {
  try { const c = JSON.parse(await env.TOKENS.get('sq:cfg')); if (c && c.tz) return c; } catch (e) {}
  return { tz: 'Australia/Melbourne', roll: 0 };
}

/* Cron: fill new days forward, then back-fill history newest-first, within a
   page budget. Progress lives in sq:<tz>:<roll>:state = { newest, oldest }. */
async function sqBackfill(env) {
  if (!env.POS_API_TOKEN) return;
  const cfg = await sqCfg(env);
  const tz = cfg.tz, roll = +cfg.roll || 0;
  const today = tradingDay(Date.now(), tz, roll);
  const yesterday = addDay(today, -1);
  const t = new Date(today + 'T12:00:00Z');
  const start = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() - SQ_HISTORY_MONTHS, 1)).toISOString().slice(0, 10);
  const stateKey = 'sq4:' + sqTzKey(tz) + ':' + roll + ':state';
  let st = { newest: null, oldest: null };
  try { st = JSON.parse(await env.TOKENS.get(stateKey)) || st; } catch (e) {}
  const cache = {};
  let budget = SQ_PAGES_PER_RUN;

  /* forward: days since the last run */
  while (st.newest && st.newest < yesterday && budget > 0) {
    const a = addDay(st.newest, 1);
    let b = addDay(a, 6); if (b > yesterday) b = yesterday;
    const r = await sqCountDays(env, a, b, tz, roll, budget, 'ASC');
    budget -= r.pages;
    const done = Object.entries(r.byDay).filter(([d]) => r.complete || (r.lastDay && d < r.lastDay));
    await sqStoreDays(env, tz, roll, done, today, cache);
    if (!done.length) break;
    st.newest = done[done.length - 1][0];
    await env.TOKENS.put(stateKey, JSON.stringify(st));
  }

  /* backward: history, newest first, 7 days at a time */
  while (budget > 0 && (st.oldest == null || st.oldest > start)) {
    const b = st.oldest ? addDay(st.oldest, -1) : yesterday;
    let a = addDay(b, -6); if (a < start) a = start;
    const r = await sqCountDays(env, a, b, tz, roll, budget, 'DESC');
    budget -= r.pages;
    const done = Object.entries(r.byDay).filter(([d]) => r.complete || (r.lastDay && d > r.lastDay));
    await sqStoreDays(env, tz, roll, done, today, cache);
    if (!done.length) break;
    done.sort((x, y) => (x[0] < y[0] ? -1 : 1));
    st.oldest = done[0][0];
    if (!st.newest) st.newest = done[done.length - 1][0];
    await env.TOKENS.put(stateKey, JSON.stringify(st));
  }
}

/* One on-demand catch-up pass (replaces the cron). Returns { behind } - true while
   Square still has days up to yesterday left to fetch. */
async function sqBehind(env) {
  const cfg = await sqCfg(env);
  const roll = +cfg.roll || 0;
  const yesterday = addDay(tradingDay(Date.now(), cfg.tz, roll), -1);
  let st = null;
  try { st = JSON.parse(await env.TOKENS.get('sq4:' + sqTzKey(cfg.tz) + ':' + roll + ':state')); } catch (e) {}
  return !st || !st.newest || st.newest < yesterday;
}
async function apiCatchup(env) {
  const errors = {};
  for (const source of ['pos', 'rostering']) {
    const a = ADAPTERS[source];
    if (!a || typeof a.scheduledPull !== 'function') continue;
    try {
      await a.scheduledPull(env, makeHelpers(env, source));
      await noteSync(env, source);
    } catch (e) { errors[source] = (e && e.message) || 'failed'; }
  }
  let behind = false;
  try { behind = env.POS_API_TOKEN ? await sqBehind(env) : false; } catch (e) {}
  return json({ behind, errors });
}

/* Check page: the dashboard's Square figures for a date range, laid out like the
   Square app's Sales Report so the owner can compare line by line. Read-only. */
async function squareCheckPage(env, url) {
  const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const cfg = await sqCfg(env);
  const tz = cfg.tz, roll = +cfg.roll || 0;
  const today = tradingDay(Date.now(), tz, roll);
  let from = url.searchParams.get('from'), to = url.searchParams.get('to');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from || '')) from = today.slice(0, 8) + '01';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(to || '')) to = today;
  const money = (n) => '$' + n.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  let body;
  try {
    const r = await sqCountRange(env, from, to, tz, roll);
    if (!r) {
      const st = await env.TOKENS.get('sq4:' + sqTzKey(tz) + ':' + roll + ':state');
      body = '<h1>Still loading</h1><p>The dashboard is still counting your Square history for these dates (it catches up each time you open or refresh the dashboard). Open the dashboard, then try again.</p><p class="m">Progress: ' + esc(st || 'starting') + '</p>';
    } else {
      body = '<h1>Square check</h1><p>' + esc(from) + ' to ' + esc(to) + ' · compare with the Square app\u2019s Sales Report for the same dates</p>'
        + '<table><tr><td>Sales (completed payments)</td><td class="n"><b>' + r.count + '</b></td><td>= "Sales" in Square</td></tr>'
        + '<tr><td>Sales, without GST, tips and gift cards</td><td class="n">' + money(r.beforeRefunds) + '</td><td></td></tr>'
        + '<tr><td>Refunds (on the day refunded)</td><td class="n">\u2212 ' + money(r.refunds) + '</td><td>= "Returns" in Square</td></tr>'
        + '<tr><td>Net sales, without GST and tips</td><td class="n"><b>' + money(r.grossExGst) + '</b></td><td>= "Net Sales" in Square</td></tr>'
        + '<tr><td>Card fees, without GST</td><td class="n">\u2212 ' + money(r.fees) + '</td><td></td></tr>'
        + '<tr class="t"><td>Revenue on the dashboard</td><td class="n"><b>' + money(r.sales) + '</b></td><td></td></tr></table>'
        + '<p class="m">Not counted as revenue: gift card sales ' + money(r.giftCards) + ' (Square lists these under "Deferred sales"). Gift cards are counted when they are spent.</p>';
    }
  } catch (e) {
    body = '<h1>Couldn\u2019t reach Square</h1><p>' + esc(e.message) + '</p>';
  }
  return htmlResponse('<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Square check</title>'
    + '<style>body{margin:0;padding:1.5rem;background:#FDF7EE;font-family:system-ui,sans-serif;color:#2A2420;max-width:760px}h1{font-size:22px;margin:0 0 .3rem}p{font-size:14px;line-height:1.6;color:#8C8075}.m{font-size:12px}'
    + 'table{border-collapse:collapse;width:100%;font-size:15px;margin-top:1rem}td{padding:9px 6px;border-bottom:1px solid rgba(13,13,13,.07)}td.n{text-align:right;white-space:nowrap}td:last-child{color:#8C8075;font-size:13px}tr.t td{border-top:2px solid #2A2420}</style></head><body>' + body + '</body></html>');
}

/* Patagonia staff discount invoice (owner, 4 Nov 2026). READ-ONLY.
   Patagonia staff get 30% off food and beans, at the register (Square discount)
   and online (Square Online coupon). Patagonia pays back HALF of the discount
   given (15% of the 30%): $10 discounted -> invoice $5. This page totals every
   discount whose name contains "patagonia" (register discount and the Square
   Online coupon, both named Patagonia) on paid orders created in the chosen
   dates (Melbourne days; completed, or still open but paid - online orders often
   stay open), minus any of it handed back on returns, and
   lists every other discount used so a differently named online code is easy
   to spot. Amounts are as Square applied them (GST-inclusive prices). */
/* Register discount is named Patagonia; the Square Online coupon (code PATAGONIA)
   shows on orders under its description "Get 30% off every item from the Food
   category" (owner, 4 Nov 2026). */
const PAT_MATCH = /patagonia|30\s*% off every item from the food category/i;
const PAT_SHARE = 0.5;
/* One batch (PAT_PAGES Square pages) per call, so a long range never hits the
   Worker's per-request limits; the page loops in the browser and adds up. */
const PAT_PAGES = 2;
async function apiPatagonia(env, url) {
  const cfg = await sqCfg(env);
  const tz = cfg.tz || 'Australia/Melbourne';
  const from = url.searchParams.get('from'), to = url.searchParams.get('to');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from || '') || !/^\d{4}-\d{2}-\d{2}$/.test(to || '')) return json({ error: 'dates' }, 400);
  let cursor = url.searchParams.get('cursor') || null;
  const locs = await sqLocations(env);
  const start = new Date(localToUtcMs(from, 0, tz)).toISOString();
  const end = new Date(localToUtcMs(addDay(to, 1), 0, tz)).toISOString();
  const out = { names: {}, byMonth: {}, patOrders: 0, patCents: 0, returnCents: 0, scanned: 0, cursor: null };
  for (let pg = 0; pg < PAT_PAGES; pg++) {
    const q = { location_ids: locs.map((l) => l.id), limit: 500, return_entries: false,
      query: { filter: { state_filter: { states: ['COMPLETED', 'OPEN'] }, date_time_filter: { created_at: { start_at: start, end_at: end } } },
               sort: { sort_field: 'CREATED_AT', sort_order: 'ASC' } } };
    if (cursor) q.cursor = cursor;
    const j = await sqFetch(env, '/orders/search', q);
    for (const o of (j.orders || [])) {
      /* online / QR orders often stay OPEN (never marked picked up) - paid counts as complete (owner) */
      if (o.state === 'OPEN' && !(Array.isArray(o.tenders) && o.tenders.length)) continue;
      out.scanned++;
      const mo = String(o.created_at || '').length ? tradingDay(Date.parse(o.created_at), tz, 0).slice(0, 7) : '?';
      let orderPat = 0;
      for (const d of (Array.isArray(o.discounts) ? o.discounts : [])) {
        const nm = String(d.name || '(no name)').trim();
        const c = sqMoney(d.applied_money);
        if (!c) continue;
        const isPat = PAT_MATCH.test(nm);
        const n = out.names[nm] || (out.names[nm] = [0, 0, isPat]);
        n[0]++; n[1] += c;
        if (isPat) orderPat += c;
      }
      for (const ret of (Array.isArray(o.returns) ? o.returns : [])) {
        for (const d of (Array.isArray(ret.return_discounts) ? ret.return_discounts : [])) {
          if (PAT_MATCH.test(String(d.name || ''))) { const c = sqMoney(d.applied_money); out.returnCents += c; out.byMonth[mo] = (out.byMonth[mo] || 0) - c; }
        }
      }
      if (orderPat) { out.patOrders++; out.patCents += orderPat; out.byMonth[mo] = (out.byMonth[mo] || 0) + orderPat; }
    }
    cursor = j.cursor || null;
    if (!cursor) break;
  }
  out.cursor = cursor;
  return json(out);
}
async function patagoniaPage(env, url) {
  const cfg = await sqCfg(env);
  const tz = cfg.tz || 'Australia/Melbourne';
  const today = tradingDay(Date.now(), tz, 0);
  const lastPrev = addDay(today.slice(0, 8) + '01', -1);
  let from = url.searchParams.get('from'), to = url.searchParams.get('to');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from || '')) from = lastPrev.slice(0, 8) + '01';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(to || '')) to = lastPrev;
  if (to < from) { const t = from; from = to; to = t; }
  return htmlResponse('<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Patagonia discount</title>'
    + '<style>body{margin:0;padding:1.5rem;background:#FDF7EE;font-family:system-ui,sans-serif;color:#2A2420;max-width:760px}h1{font-size:22px;margin:0 0 .3rem}h2{font-size:16px;margin:1.6rem 0 .2rem}p{font-size:14px;line-height:1.6;color:#8C8075}.m{font-size:12px}.w{color:#B4471F}'
    + 'form{margin:.6rem 0}input,button{font:inherit;padding:6px 8px;border:1px solid #d8cfc4;border-radius:8px;background:#fff}button{background:#2A2420;color:#fff;border-color:#2A2420}'
    + 'table{border-collapse:collapse;width:100%;font-size:15px;margin-top:.6rem}th{text-align:left;font-size:12px;color:#8C8075;font-weight:600;padding:6px}td{padding:9px 6px;border-bottom:1px solid rgba(13,13,13,.07)}.n{text-align:right;white-space:nowrap}table.big{font-size:17px}tr.t td{border-top:2px solid #2A2420}</style></head><body>'
    + '<h1>Patagonia discount</h1><p>Register discount “Patagonia” + online coupon (“Get 30% off every item from the Food category”)</p>'
    + '<form method="get"><label>From <input type="date" name="from" value="' + from + '"></label> <label>To <input type="date" name="to" value="' + to + '"></label> <button>Show</button></form>'
    + '<div id="out"><p>Reading orders from Square…</p></div>'
    + '<script>(function(){var FROM=' + JSON.stringify(from) + ',TO=' + JSON.stringify(to) + ',SHARE=' + PAT_SHARE + ';'
    + 'var out=document.getElementById("out");'
    + 'function e(s){return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");}'
    + 'function m(c){return (c<0?"−":"")+"$"+(Math.abs(c)/100).toFixed(2).replace(/\\B(?=(\\d{3})+(?!\\d))/g,",");}'
    + 'var T={names:{},byMonth:{},patOrders:0,patCents:0,returnCents:0,scanned:0};'
    + 'function add(r){T.patOrders+=r.patOrders;T.patCents+=r.patCents;T.returnCents+=r.returnCents;T.scanned+=r.scanned;'
    + 'for(var k in r.byMonth)T.byMonth[k]=(T.byMonth[k]||0)+r.byMonth[k];'
    + 'for(var n in r.names){var a=T.names[n]||(T.names[n]=[0,0,r.names[n][2]]);a[0]+=r.names[n][0];a[1]+=r.names[n][1];}}'
    + 'function rows(pat){return Object.keys(T.names).filter(function(k){return !!T.names[k][2]===pat;}).sort(function(a,b){return T.names[b][1]-T.names[a][1];})'
    + '.map(function(k){return "<tr><td>"+e(k)+"</td><td class=\\"n\\">"+T.names[k][0]+"</td><td class=\\"n\\">"+m(T.names[k][1])+"</td></tr>";}).join("");}'
    + 'function show(){var net=T.patCents-T.returnCents,inv=Math.round(net*SHARE),ms=Object.keys(T.byMonth).sort(),h="";'
    + 'h+="<p>"+e(FROM)+" to "+e(TO)+"</p><table class=\\"big\\"><tr><td>Orders with the Patagonia discount</td><td class=\\"n\\">"+T.patOrders+"</td></tr>";'
    + 'h+="<tr><td>Discount given</td><td class=\\"n\\">"+m(T.patCents)+"</td></tr>";'
    + 'if(T.returnCents)h+="<tr><td>Less discount on returned items</td><td class=\\"n\\">− "+m(T.returnCents)+"</td></tr>";'
    + 'h+="<tr class=\\"t\\"><td>Invoice Patagonia (half of the discount, incl. GST)</td><td class=\\"n\\"><b>"+m(inv)+"</b></td></tr></table>";'
    + 'if(ms.length>1)h+="<h2>By month</h2><table><tr><th>Month</th><th class=\\"n\\">Discount given</th><th class=\\"n\\">To invoice</th></tr>"+ms.map(function(k){return "<tr><td>"+e(k)+"</td><td class=\\"n\\">"+m(T.byMonth[k])+"</td><td class=\\"n\\">"+m(Math.round(T.byMonth[k]*SHARE))+"</td></tr>";}).join("")+"</table>";'
    + 'var pr=rows(true),or=rows(false),hd="<tr><th>Discount name</th><th class=\\"n\\">Orders</th><th class=\\"n\\">Amount</th></tr>";'
    + 'h+="<h2>Patagonia codes found</h2>"+(pr?"<table>"+hd+pr+"</table>":"<p>None in these dates.</p>");'
    + 'h+="<h2>Other discounts used</h2><p class=\\"m\\">Not counted towards the Patagonia invoice.</p>"+(or?"<table>"+hd+or+"</table>":"<p>None.</p>");'
    + 'h+="<p class=\\"m\\">"+T.scanned.toLocaleString()+" paid orders checked (register and online). Amounts include GST, as charged at the till.</p>";out.innerHTML=h;}'
    + 'function step(cur,tries){var u="/api/patagonia?from="+FROM+"&to="+TO+(cur?"&cursor="+encodeURIComponent(cur):"");'
    + 'fetch(u,{credentials:"same-origin"}).then(function(r){if(!r.ok)throw new Error(r.status);return r.json();}).then(function(r){add(r);'
    + 'if(r.cursor){out.innerHTML="<p>Reading orders from Square… "+T.scanned.toLocaleString()+" so far</p>";step(r.cursor,0);}else show();})'
    + '.catch(function(err){if(tries<3){setTimeout(function(){step(cur,tries+1);},2000*(tries+1));}else{out.innerHTML="<p class=\\"w\\">Couldn’t finish reading from Square ("+e(err.message)+"). Press Show to try again.</p>";}});}'
    + 'step(null,0);})();</script></body></html>');
}

/* Check page: Square category ordering hours (availability periods), READ-ONLY.
   Step 1 of the "close kitchen early" feature (owner, 29 Oct 2026): confirm the
   hours Square Online / QR / pickup use are the catalog availability periods. */
const SQ_KITCHEN_CATEGORIES = ['sangas and wraps', 'food', 'salad bowls', 'kids food'];   /* owner, 29 Oct 2026 */
/* Busy days report (owner only, read-only; 17 Nov 2026). Compares one trading day
   (focus, default Fri 2 Oct 2026) with every other day in a period, from the
   dashboard's own cached Square daily figures (net sales ex GST/tips/gift cards,
   = "Net Sales" in Square; and completed payments = "Sales" count). Adds an
   hour-by-hour view for the focus day and a few comparison days (live from Square,
   cached in KV), and Michael's Connecteam timesheet days from 21 Sep 2026. */
async function busyDaysPage(env, url) {
  const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const isD = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '');
  const tz = RO_TZ;
  const roll = 0;
  const today = tradingDay(Date.now(), tz, roll);
  let from = url.searchParams.get('from'), to = url.searchParams.get('to'), focus = url.searchParams.get('focus');
  if (!isD(from)) from = '2026-02-16';
  if (!isD(to)) to = '2026-10-04';
  if (!isD(focus)) focus = '2026-10-02';
  if (to >= today) to = addDay(today, -1);
  let hourlyDays = (url.searchParams.get('hours') || '').split(',').filter(isD);
  if (!hourlyDays.length) hourlyDays = [focus, '2026-09-26', '2026-09-27', '2026-09-18', '2026-09-25'];
  if (!hourlyDays.includes(focus)) hourlyDays.unshift(focus);
  hourlyDays = hourlyDays.slice(0, 6);
  const DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const dow = (d) => new Date(d + 'T12:00:00Z').getUTCDay();
  const nice = (d) => { const x = new Date(d + 'T12:00:00Z'); return DOW[x.getUTCDay()].slice(0, 3) + ' ' + x.getUTCDate() + ' ' + ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][x.getUTCMonth()]; };
  const money = (n) => '$' + Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const pct = (a, b) => (b ? Math.round((a / b - 1) * 100) : 0);

  /* 1) daily figures from the cache */
  const cache = {};
  const days = [];
  const missing = [];
  for (let d = from; d <= to; d = addDay(d, 1)) {
    const arr = await sqReadMonth(env, tz, roll, d.slice(0, 7), cache);
    const v = arr[+d.slice(8) - 1];
    if (!Array.isArray(v)) { missing.push(d); continue; }
    days.push({ d, w: dow(d), count: v[0] || 0, sales: (v[1] || 0) / 100 });
  }
  /* a few gaps: fetch them live (also fills the cache) */
  if (missing.length && missing.length <= 6 && env.POS_API_TOKEN) {
    for (const d of missing.slice()) {
      try {
        const r = await sqCountDays(env, d, d, tz, roll, 12, 'ASC');
        if (!r.complete) continue;
        const v = r.byDay[d];
        await sqStoreDays(env, tz, roll, [[d, v]], today, cache);
        days.push({ d, w: dow(d), count: v[0] || 0, sales: (v[1] || 0) / 100 });
        missing.splice(missing.indexOf(d), 1);
      } catch (e) { break; }
    }
    days.sort((a, b) => (a.d < b.d ? -1 : 1));
  }
  const open = days.filter((x) => x.count > 0);   /* closed days (no sales) left out */
  const f = open.find((x) => x.d === focus);

  const stats = (list) => {
    if (!list.length) return null;
    const s = list.map((x) => x.sales).sort((a, b) => a - b);
    const c = list.map((x) => x.count).sort((a, b) => a - b);
    const med = (a) => (a.length % 2 ? a[(a.length - 1) / 2] : (a[a.length / 2 - 1] + a[a.length / 2]) / 2);
    return { n: list.length, avgS: s.reduce((a, b) => a + b, 0) / s.length, medS: med(s), maxS: s[s.length - 1], minS: s[0],
      avgC: c.reduce((a, b) => a + b, 0) / c.length, medC: med(c), maxC: c[c.length - 1] };
  };
  const byW = {};
  for (let w = 0; w < 7; w++) byW[w] = stats(open.filter((x) => x.w === w && x.d !== focus));
  const fridays = open.filter((x) => x.w === 5);
  const weekends = open.filter((x) => (x.w === 6 || x.w === 0));
  const usual = open.filter((x) => [1, 2, 5, 6, 0].includes(x.w));   /* Michael's usual days: Mon, Tue, Fri, Sat, Sun */

  let body = '<h1>Busy days report</h1><p>Square figures from the dashboard: net sales without GST, tips and gift cards (= "Net Sales" in Square), and number of sales (= "Sales" in Square). Period ' + esc(nice(from)) + ' 2026 to ' + esc(nice(to)) + ' 2026, days with no sales left out.</p>';
  if (missing.length) body += '<p class="warn">' + missing.length + ' day(s) not loaded yet (' + esc(missing.slice(0, 5).map(nice).join(', ')) + (missing.length > 5 ? ' …' : '') + '). Open the dashboard and press Refresh, then reload this page.</p>';

  if (!f) {
    body += '<p class="warn">No sales found for ' + esc(nice(focus)) + ' yet.</p>';
  } else {
    const fr = fridays.slice().sort((a, b) => b.sales - a.sales);
    const fRank = fr.findIndex((x) => x.d === focus) + 1;
    const frC = fridays.slice().sort((a, b) => b.count - a.count);
    const fRankC = frC.findIndex((x) => x.d === focus) + 1;
    const wkBusier = weekends.filter((x) => x.sales > f.sales).length;
    const usBusier = usual.filter((x) => x.d !== focus && x.sales > f.sales).length;
    const sat = byW[6], sun = byW[0], fri = byW[5];
    const lines = [];
    lines.push('On Friday 2 October 2026 Bainz Café took ' + money(f.sales) + ' in net sales (ex GST) across ' + f.count + ' sales.');
    if (fri) lines.push('Across the other ' + fri.n + ' Fridays since ' + nice(from).slice(4) + ' the average was ' + money(fri.avgS) + ' and ' + Math.round(fri.avgC) + ' sales; 2 October was ' + (f.sales >= fri.avgS ? pct(f.sales, fri.avgS) + '% above' : -pct(f.sales, fri.avgS) + '% below') + ' an average Friday. By sales it ranked ' + fRank + ' of ' + fridays.length + ' Fridays (by number of sales, ' + fRankC + ' of ' + fridays.length + ').');
    if (sat && sun) lines.push('The average Saturday in the same period took ' + money(sat.avgS) + ' (' + Math.round(sat.avgC) + ' sales) and the average Sunday ' + money(sun.avgS) + ' (' + Math.round(sun.avgC) + ' sales): ' + pct(sat.avgS, f.sales) + '% and ' + pct(sun.avgS, f.sales) + '% busier than 2 October.');
    lines.push(wkBusier + ' of the ' + weekends.length + ' Saturdays and Sundays in this period (' + Math.round(wkBusier / weekends.length * 100) + '%) were busier than 2 October.');
    lines.push('Of all ' + (usual.length - 1) + ' other days on the employee’s usual pattern (Mon, Tue, Fri, Sat, Sun), ' + usBusier + ' were busier than 2 October.');
    body += '<h2>Summary</h2><div class="sum">' + lines.map((l) => '<p>' + esc(l) + '</p>').join('') + '</div>';

    /* weekday table */
    body += '<h2>By day of the week</h2><table><tr><th>Day</th><th class="n">Days</th><th class="n">Avg net sales</th><th class="n">Median</th><th class="n">Busiest</th><th class="n">Avg no. of sales</th></tr>';
    for (const w of [1, 2, 3, 4, 5, 6, 0]) {
      const s = byW[w]; if (!s) continue;
      body += '<tr' + (w === 5 || w === 6 || w === 0 ? ' class="hl"' : '') + '><td>' + DOW[w] + (w === 5 ? ' (not 2 Oct)' : '') + '</td><td class="n">' + s.n + '</td><td class="n">' + money(s.avgS) + '</td><td class="n">' + money(s.medS) + '</td><td class="n">' + money(s.maxS) + '</td><td class="n">' + Math.round(s.avgC) + '</td></tr>';
    }
    body += '<tr class="t"><td><b>Fri 2 Oct</b></td><td class="n">1</td><td class="n"><b>' + money(f.sales) + '</b></td><td></td><td></td><td class="n"><b>' + f.count + '</b></td></tr></table>';

    /* all Fridays */
    body += '<h2>Every Friday, busiest first</h2><table><tr><th>#</th><th>Date</th><th class="n">Net sales</th><th class="n">No. of sales</th></tr>';
    fr.forEach((x, i) => { body += '<tr' + (x.d === focus ? ' class="t"' : '') + '><td>' + (i + 1) + '</td><td>' + esc(nice(x.d)) + '</td><td class="n">' + money(x.sales) + '</td><td class="n">' + x.count + '</td></tr>'; });
    body += '</table>';

    /* weekends */
    const wk = weekends.slice().sort((a, b) => b.sales - a.sales);
    body += '<h2>Every Saturday and Sunday, busiest first</h2><p class="m">Rows below the line were quieter than Fri 2 Oct.</p><table><tr><th>#</th><th>Date</th><th class="n">Net sales</th><th class="n">No. of sales</th></tr>';
    let lined = false;
    wk.forEach((x, i) => {
      const cls = (!lined && x.sales <= f.sales) ? ' class="cut"' : '';
      if (cls) lined = true;
      body += '<tr' + cls + '><td>' + (i + 1) + '</td><td>' + esc(nice(x.d)) + '</td><td class="n">' + money(x.sales) + '</td><td class="n">' + x.count + '</td></tr>';
    });
    body += '</table>';
  }

  /* 2) hour by hour (live from Square, cached) */
  try {
    if (env.POS_API_TOKEN) {
      let calls = 0;
      const hrs = {};
      for (const d of hourlyDays) {
        const key = 'busy:hr:' + d;
        let h = null;
        try { h = JSON.parse(await env.TOKENS.get(key)); } catch (e) {}
        if (!Array.isArray(h) && d < today) {
          h = new Array(24).fill(null).map(() => [0, 0]);
          const startIso = new Date(localToUtcMs(d, 0, tz)).toISOString();
          const endIso = new Date(localToUtcMs(addDay(d, 1), 0, tz)).toISOString();
          let cursor = null, ok = true;
          do {
            if (calls >= 30) { ok = false; break; }
            const q = new URLSearchParams({ begin_time: startIso, end_time: endIso, sort_order: 'ASC', limit: '100' });
            if (SQ_LOCATION_IDS.length === 1) q.set('location_id', SQ_LOCATION_IDS[0]);
            if (cursor) q.set('cursor', cursor);
            const j = await sqFetch(env, '/payments?' + q.toString());
            calls++;
            for (const p of (j.payments || [])) {
              if (p.status !== 'COMPLETED' || !p.created_at) continue;
              if (SQ_LOCATION_IDS.length > 1 && !SQ_LOCATION_IDS.includes(p.location_id)) continue;
              const hr = +tzParts(Date.parse(p.created_at), tz).hour;
              h[hr][0] += 1;
              h[hr][1] += Math.round(sqMoney(p.amount_money) / SQ_FEE_GST_DIVISOR);
            }
            cursor = j.cursor || null;
          } while (cursor);
          if (!ok) h = null; else await env.TOKENS.put(key, JSON.stringify(h));
        }
        if (Array.isArray(h)) hrs[d] = h;
      }
      const shown = hourlyDays.filter((d) => hrs[d]);
      if (shown.length) {
        body += '<h2>Hour by hour</h2><p class="m">Number of sales per hour, from Square (sales in dollars are approximate here: card amount ÷ 1.1, tips excluded). Change days with ?hours=YYYY-MM-DD,YYYY-MM-DD.</p><table><tr><th>Hour</th>' + shown.map((d) => '<th class="n">' + esc(nice(d)) + '</th>').join('') + '</tr>';
        for (let hr = 6; hr <= 15; hr++) {
          body += '<tr><td>' + (hr > 12 ? hr - 12 : hr) + (hr >= 12 ? 'pm' : 'am') + '</td>' + shown.map((d) => '<td class="n' + (d === focus ? ' f' : '') + '">' + hrs[d][hr][0] + '</td>').join('') + '</tr>';
        }
        body += '<tr class="t"><td>Busiest hour</td>' + shown.map((d) => { const h = hrs[d]; let bi = 0; for (let i = 0; i < 24; i++) if (h[i][0] > h[bi][0]) bi = i; return '<td class="n">' + h[bi][0] + ' (' + (bi > 12 ? bi - 12 : bi) + (bi >= 12 ? 'pm' : 'am') + ')</td>'; }).join('') + '</tr></table>';
      }
    }
  } catch (e) { body += '<p class="warn">Hour-by-hour figures couldn’t load: ' + esc(e.message) + '</p>'; }

  /* 3) Michael's days in Connecteam (timesheets start 21 Sep 2026) */
  try {
    if (env.ROSTERING_API_TOKEN) {
      const a = '2026-09-21', b = to < '2026-10-04' ? to : '2026-10-04';
      const clocks = (await ctClocks(env)).filter((c) => !c.isArchived);
      const names = await ctUserNames(env);
      const mine = {};
      for (const c of clocks) {
        const t = await ctFetch(env, '/time-clock/v1/time-clocks/' + c.id + '/timesheet?startDate=' + a + '&endDate=' + b);
        for (const u of ((t.data && t.data.users) || [])) {
          if (!/^michael\b/i.test(String(names[u.userId] || ''))) continue;
          for (const d of (u.dailyRecords || [])) {
            const dk = typeof d.date === 'string' ? d.date.slice(0, 10) : null;
            const h = (d.payItems || []).reduce((s, it) => s + (typeof it.hours === 'number' ? it.hours : 0), 0);
            if (dk && h > 0) mine[dk] = (mine[dk] || 0) + h;
          }
        }
      }
      const ks = Object.keys(mine).sort();
      body += '<h2>Michael’s shifts in Connecteam</h2><p class="m">Timesheet hours ' + esc(nice(a)) + ' to ' + esc(nice(b)) + ' (Connecteam starts 21 Sep 2026; earlier shifts were in Deputy).</p>';
      if (!ks.length) body += '<p>No timesheet hours found for Michael in these dates.</p>';
      else {
        body += '<table><tr><th>Date</th><th class="n">Hours</th><th class="n">Net sales that day</th><th class="n">No. of sales</th></tr>';
        for (const k of ks) { const x = days.find((y) => y.d === k); body += '<tr' + (k === focus ? ' class="t"' : '') + '><td>' + esc(nice(k)) + '</td><td class="n">' + mine[k].toFixed(2) + '</td><td class="n">' + (x ? money(x.sales) : '—') + '</td><td class="n">' + (x ? x.count : '—') + '</td></tr>'; }
        body += '</table>';
      }
    }
  } catch (e) { body += '<p class="warn">Connecteam shifts couldn’t load: ' + esc(e.message) + '</p>'; }

  body += '<p class="m">Read-only report. Change the dates with ?from=YYYY-MM-DD&amp;to=YYYY-MM-DD&amp;focus=YYYY-MM-DD.</p>';
  return htmlResponse('<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Busy days report</title>'
    + '<style>body{margin:0;padding:1.2rem;background:#FDF7EE;font-family:system-ui,sans-serif;color:#2A2420;max-width:820px}h1{font-size:22px;margin:0 0 .3rem}h2{font-size:17px;margin:1.6rem 0 .3rem}p{font-size:14px;line-height:1.55;color:#5a5048}.m{font-size:12px;color:#8C8075}.warn{background:#fde8d8;padding:8px 10px;border-radius:6px}'
    + '.sum{background:#fff;border-radius:10px;padding:.6rem 1rem;border:1px solid rgba(13,13,13,.08)}.sum p{color:#2A2420;font-size:15px}'
    + 'table{border-collapse:collapse;width:100%;font-size:14px;margin-top:.5rem}th{text-align:left;font-size:12px;color:#8C8075;font-weight:600;padding:6px}th.n{text-align:right}td{padding:7px 6px;border-bottom:1px solid rgba(13,13,13,.07)}td.n{text-align:right;white-space:nowrap}td.f{font-weight:700}tr.t td{background:#fff1c9;font-weight:600}tr.hl td:first-child{font-weight:600}tr.cut td{border-top:3px solid #c0392b}</style></head><body>' + body + '</body></html>');
}

function sqIsKitchenCat(name) {
  const n = String(name || '').toLowerCase().replace(/[’']/g, '').replace(/&/g, 'and').replace(/\s+/g, ' ').trim();
  return SQ_KITCHEN_CATEGORIES.includes(n);
}
async function squareHoursCheckPage(env) {
  const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  let body;
  try {
    const cats = [];
    let cursor = '';
    for (let i = 0; i < 20; i++) {
      const j = await sqFetch(env, '/catalog/list?types=CATEGORY' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''));
      for (const o of (j.objects || [])) if (!o.is_deleted) cats.push(o);
      cursor = j.cursor || '';
      if (!cursor) break;
    }
    const ids = [...new Set(cats.flatMap((c) => (c.category_data && c.category_data.availability_period_ids) || []))];
    const periods = {};
    for (let i = 0; i < ids.length; i += 1000) {
      const j = await sqFetch(env, '/catalog/batch-retrieve', { object_ids: ids.slice(i, i + 1000) });
      for (const o of (j.objects || [])) periods[o.id] = o;
    }
    const dayOrder = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];
    const fmt = (t) => String(t || '').slice(0, 5);
    const row = (c) => {
      const d = c.category_data || {};
      const ps = (d.availability_period_ids || []).map((id) => periods[id]).filter(Boolean)
        .map((p) => p.availability_period_data || {})
        .sort((a, b) => dayOrder.indexOf(a.day_of_week) - dayOrder.indexOf(b.day_of_week) || String(a.start_local_time).localeCompare(String(b.start_local_time)));
      const hours = ps.length ? ps.map((p) => esc((p.day_of_week || '?').slice(0, 3)) + ' ' + esc(fmt(p.start_local_time)) + '–' + esc(fmt(p.end_local_time))).join('<br>') : '<span class="m">no hours set (always available)</span>';
      return '<tr' + (sqIsKitchenCat(d.name) ? ' class="k"' : '') + '><td><b>' + esc(d.name) + '</b>' + (sqIsKitchenCat(d.name) ? ' <span class="tag">kitchen</span>' : '')
        + '<div class="m">' + (d.category_type === 'MENU_CATEGORY' ? 'menu section (from Menus)' : d.category_type === 'KITCHEN_CATEGORY' ? 'kitchen ticket group' : 'regular category')
        + ' · online: ' + (d.online_visibility === false ? 'hidden' : 'shown') + (d.parent_category ? ' · inside another category' : '')
        + ' · channels: ' + (d.channels || []).length + (c.present_at_all_locations === false ? ' · some locations only' : '')
        + ' · id …' + esc(String(c.id).slice(-5)) + '</div></td><td>' + hours + '</td></tr>';
    };
    cats.sort((a, b) => (sqIsKitchenCat(b.category_data && b.category_data.name) - sqIsKitchenCat(a.category_data && a.category_data.name)) || String(a.category_data && a.category_data.name).localeCompare(String(b.category_data && b.category_data.name)));
    const found = cats.filter((c) => sqIsKitchenCat(c.category_data && c.category_data.name)).length;
    const raw = cats.filter((c) => sqIsKitchenCat(c.category_data && c.category_data.name)).slice(0, 4).map((c) => ({
      category: c, periods: ((c.category_data && c.category_data.availability_period_ids) || []).map((id) => periods[id]).filter(Boolean)
    }));
    body = '<h1>Square ordering hours</h1><p>What Square has stored as each category’s ordering hours. Compare with the hours you set for Square Online / QR / pickup. Nothing here changes anything in Square.</p>'
      + '<p><b>Kitchen categories found: ' + found + ' of ' + SQ_KITCHEN_CATEGORIES.length + '</b> (looking for: ' + esc(SQ_KITCHEN_CATEGORIES.join(', ')) + ')</p>'
      + '<table><tr><th>Category</th><th>Hours</th></tr>' + cats.map(row).join('') + '</table>'
      + '<details><summary>Technical detail (kitchen categories)</summary><pre>' + esc(JSON.stringify(raw, null, 1)) + '</pre></details>';
  } catch (e) {
    body = '<h1>Couldn’t reach Square</h1><p>' + esc(e.message) + '</p>';
  }
  return htmlResponse('<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Square ordering hours</title>'
    + '<style>body{margin:0;padding:1.5rem;background:#FDF7EE;font-family:system-ui,sans-serif;color:#2A2420;max-width:760px}h1{font-size:22px;margin:0 0 .3rem}p{font-size:14px;line-height:1.6;color:#8C8075}.m{font-size:12px;color:#8C8075}'
    + 'table{border-collapse:collapse;width:100%;font-size:15px;margin-top:1rem}th{text-align:left;font-size:12px;color:#8C8075;padding:6px}td{padding:9px 6px;border-bottom:1px solid rgba(13,13,13,.07);vertical-align:top}tr.k td{background:rgba(232,160,60,.12)}'
    + '.tag{font-size:11px;background:#2A2420;color:#FDF7EE;border-radius:8px;padding:1px 7px}pre{font-size:11px;white-space:pre-wrap;word-break:break-all}details{margin-top:1.5rem;font-size:13px}</style></head><body>' + body + '</body></html>');
}

/* A4 poster for the kitchen QR: the new-starter poster with its words swapped. */
function kitchenPosterHtml() {
  const swaps = [
    ['<title>Bainz Starter Poster</title>', '<title>Bainz Online Ordering QR Poster</title>'],
    ['<a href="/staff">\u2190 New staff</a>', '<a href="/staff">\u2190 New staff</a>'],
    ['<h1>Starting at Bainz?<small>Scan to get your new starter form</small></h1>', '<h1>Online &amp; QR ordering<small>Scan to close or reopen online, QR and pickup ordering</small></h1>'],
    ['<li><div><b>Enter your name and email.</b>Your form arrives from hello@bainz.au.</div></li>', '<li><div><b>Choose what to close.</b>Kitchen only (drinks keep going) or everything.</div></li>'],
    ['<li><div><b>Fill it in before your first shift.</b>It takes about 10 minutes.</div></li>', '<li><div><b>Now, or at a set time.</b>Need it back on? Scan again and tap Reopen.</div></li>'],
    ['<div class="ready"><b>Have these ready</b>Photo ID \u00b7 tax file number \u00b7 bank BSB and account number \u00b7 super fund USI and member number \u00b7 DoFoodSafely certificate \u00b7 current VEVO statement if you\u2019re on a visa</div>', '<div class="ready"><b>Good to know</b>Ordering goes back to normal hours by itself every night, so tomorrow opens as usual. Staff only: please keep this out of customers\u2019 view.</div>'],
    ["fetch('/api/staff/poster')", "fetch('/api/staff/kitchen-poster')"],
    ['</style>', 'h1{font-size:24mm}h1 small{font-size:8mm;margin-top:4mm}</style>']
  ];
  let h = posterHtml;
  for (const [a, b] of swaps) h = h.split(a).join(b);
  return h;
}

/* ----------------------------------------------------------------------------
   KITCHEN CLOSE / REOPEN (owner, 29 Oct 2026). Staff scan a QR (/k/<code>, no
   login) to stop online / QR / pickup ordering early - kitchen categories only
   or everything - now or at a set time today, and to reopen. It works by
   changing TODAY's slot of the category ordering hours (Square catalog
   availability periods). Original period objects are never edited: today gets
   a new period, the category's period list is swapped, and the original list is
   kept in KV (ko:state) and put back on Reopen, on the first visit next day, and
   by the nightly cron ("0 15 * * *" = 2am AEDT / 1am AEST).
   Categories with no hours follow trading hours (owner: 7-3 weekdays, 8-3
   weekends): when closed they get full-day slots on the other six days, so if a
   restore ever failed only today's ordering would be affected.
   This is the ONLY place the dashboard writes to Square.
---------------------------------------------------------------------------- */
const KO_DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const KO_CRON = '0 15 * * *';
function koNow() {
  const p = tzParts(Date.now(), 'Australia/Melbourne');
  const date = p.year + '-' + p.month + '-' + p.day;
  return { date, dow: KO_DAYS[new Date(date + 'T12:00:00Z').getUTCDay()], hm: p.hour + ':' + p.minute };
}
function koHm(t) { return String(t || '').slice(0, 5); }
function koIsRegular(c) { const t = c.category_data && c.category_data.category_type; return !c.is_deleted && (!t || t === 'REGULAR_CATEGORY'); }
async function koSq(env, path, body) {
  const res = await fetch(SQ_API + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'Authorization': 'Bearer ' + env.POS_API_TOKEN, 'Square-Version': SQ_VERSION, 'Content-Type': 'application/json', 'Accept': 'application/json' },
    body: body ? JSON.stringify(body) : undefined
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) {
    const d = (j.errors || []).map((e) => e.detail || e.code).join('; ');
    throw new Error('Square said: ' + (d || ('HTTP ' + res.status)));
  }
  return j;
}
async function koCats(env) {
  const out = [];
  let cursor = '';
  for (let i = 0; i < 20; i++) {
    const j = await koSq(env, '/catalog/list?types=CATEGORY' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''));
    for (const o of (j.objects || [])) if (koIsRegular(o)) out.push(o);
    cursor = j.cursor || '';
    if (!cursor) break;
  }
  return out;
}
async function koPeriods(env, ids) {
  const map = {};
  ids = [...new Set(ids)];
  for (let i = 0; i < ids.length; i += 1000) {
    const j = await koSq(env, '/catalog/batch-retrieve', { object_ids: ids.slice(i, i + 1000) });
    for (const o of (j.objects || [])) if (!o.is_deleted) map[o.id] = o;
  }
  return map;
}
async function koGetState(env) { try { return JSON.parse(await env.TOKENS.get('ko:state') || 'null'); } catch (e) { return null; } }
async function koLog(env, what) {
  let log = [];
  try { log = JSON.parse(await env.TOKENS.get('ko:log') || '[]'); } catch (e) {}
  log.unshift({ at: obMelStamp(new Date()), what });
  await env.TOKENS.put('ko:log', JSON.stringify(log.slice(0, 40)));
}
function koTargets(cats, mode) {
  /* 3 Nov 2026: 'all' used to skip categories with online_visibility false, but
     Square reports that flag as false for Bainz categories that DO show on the
     ordering site, so the filter found nothing ("No online categories found").
     Close everything now means every regular category. */
  return cats.filter((c) => mode === 'all' ? true : sqIsKitchenCat(c.category_data.name));
}
/* Pure: work out the new period objects and category period lists. Exported
   shape is tested in kotest.mjs. */
function koPlan(cats, periods, original, targetIds, today, closeAt) {
  const newObjs = [], updates = [];
  let n = 0;
  const mk = (day, s, e) => {
    const id = '#ko' + (n++);
    newObjs.push({ type: 'AVAILABILITY_PERIOD', id, availability_period_data: { day_of_week: day, start_local_time: s, end_local_time: e } });
    return id;
  };
  const byId = {};
  cats.forEach((c) => { byId[c.id] = c; });
  for (const catId of Object.keys(original)) {
    const c = byId[catId];
    if (!c) continue;
    let ids = original[catId].slice();
    if (targetIds.includes(catId)) {
      const orig = ids.map((id) => periods[id]).filter(Boolean);
      ids = [];
      if (!orig.length) {
        for (const d of KO_DAYS) {
          if (d !== today) ids.push(mk(d, '00:00:00', '23:59:00'));
          else if (closeAt > '00:00') ids.push(mk(d, '00:00:00', closeAt + ':00'));
        }
      } else {
        for (const p of orig) {
          const a = p.availability_period_data || {};
          if (a.day_of_week !== today) { ids.push(p.id); continue; }
          if (koHm(a.start_local_time) >= closeAt) continue;
          if (koHm(a.end_local_time) <= closeAt) { ids.push(p.id); continue; }
          ids.push(mk(today, a.start_local_time, closeAt + ':00'));
        }
      }
    }
    updates.push(Object.assign({}, c, { category_data: Object.assign({}, c.category_data, { availability_period_ids: ids }) }));
  }
  return { newObjs, updates };
}
async function koUpsert(env, objects) {
  const j = await koSq(env, '/catalog/batch-upsert', { idempotency_key: crypto.randomUUID(), batches: [{ objects }] });
  return (j.id_mappings || []).filter((m) => String(m.client_object_id).startsWith('#ko')).map((m) => m.object_id);
}
async function koDelete(env, ids) {
  if (!ids || !ids.length) return;
  try { await koSq(env, '/catalog/batch-delete', { object_ids: ids }); } catch (e) { console.log('ko delete: ' + e.message); }
}
async function koRestore(env, why) {
  const st = await koGetState(env);
  if (!st) return { ok: true, nothing: true };
  const cats = await koCats(env);
  const { updates } = koPlan(cats, {}, st.original, [], '', '');
  if (updates.length) await koUpsert(env, updates);
  await koDelete(env, st.created);
  await env.TOKENS.delete('ko:state');
  await koLog(env, why);
  return { ok: true };
}
async function koApply(env, mode, at) {
  if (!env.POS_API_TOKEN) throw new Error('Square is not connected');
  const now = koNow();
  let st = await koGetState(env);
  if (st && st.date !== now.date) { await koRestore(env, 'Back to normal hours (new day)'); st = null; }
  let closeAt = /^([01]\d|2[0-3]):[0-5]\d$/.test(at || '') ? at : now.hm;
  if (closeAt < now.hm) closeAt = now.hm;
  const cats = await koCats(env);
  const targets = koTargets(cats, mode);
  if (!targets.length) throw new Error(mode === 'all' ? 'No online categories found in Square' : 'Kitchen categories not found in Square');
  const targetIds = targets.map((c) => c.id);
  const original = {};
  if (st) Object.assign(original, st.original);
  for (const c of targets) if (!(c.id in original)) original[c.id] = (c.category_data.availability_period_ids || []).slice();
  const periods = await koPeriods(env, Object.values(original).flat());
  const plan = koPlan(cats, periods, original, targetIds, now.dow, closeAt);
  const created = await koUpsert(env, plan.newObjs.concat(plan.updates));
  if (st) await koDelete(env, st.created);
  const keep = {};
  targetIds.forEach((id) => { if (id in original) keep[id] = original[id]; });
  const setAt = now.hm;
  await env.TOKENS.put('ko:state', JSON.stringify({ date: now.date, mode, closeAt, setAt, original: keep, created }));
  const t12 = (hm) => { const h = +hm.slice(0, 2); return (h % 12 || 12) + (hm.slice(3) === '00' ? '' : ':' + hm.slice(3)) + (h >= 12 ? 'pm' : 'am'); };
  await koLog(env, (mode === 'all' ? 'Everything' : 'Kitchen') + (closeAt === now.hm ? ' closed now' : ' set to close at ' + t12(closeAt)));
  return koStatus(env);
}
async function koStatus(env) {
  const now = koNow();
  let st = await koGetState(env);
  if (st && st.date !== now.date) { try { await koRestore(env, 'Back to normal hours (new day)'); } catch (e) {} st = await koGetState(env); }
  let kitchen = [], found = 0;
  try {
    const cats = await koCats(env);
    const k = koTargets(cats, 'kitchen');
    found = k.length;
    const periods = await koPeriods(env, k.flatMap((c) => c.category_data.availability_period_ids || []));
    const slots = new Set();
    k.forEach((c) => (c.category_data.availability_period_ids || []).forEach((id) => {
      const a = periods[id] && periods[id].availability_period_data;
      if (a && a.day_of_week === now.dow) slots.add(koHm(a.start_local_time) + '–' + koHm(a.end_local_time));
    }));
    kitchen = [...slots].sort();
  } catch (e) { return { ok: false, error: e.message, now: now.hm, state: st }; }
  let log = [];
  try { log = JSON.parse(await env.TOKENS.get('ko:log') || '[]').slice(0, 5); } catch (e) {}
  return { ok: true, now: now.hm, state: st ? { mode: st.mode, closeAt: st.closeAt, setAt: st.setAt } : null, kitchenToday: kitchen, kitchenFound: found, log };
}
/* ----------------------------------------------------------------------------
   KITCHEN SOLD-OUT CLOSE (3 Nov 2026). Live test showed Square Online / QR
   ordering IGNORES API changes to category availability periods (the ko*
   code above), so closing the kitchen now marks every variation in the
   kitchen categories SOLD OUT: inventory tracking switched on and stock set to
   0 at each active location. Reopen puts back each variation's own tracking
   setting (and its previous stock count, if it was already tracked).
   Side effect (told to owner): food also shows sold out on the counter POS.
   "Close everything" is no longer offered - Square's own pause does that
   (POS app: Orders > clock icon > Pause online orders).
   State in KV ks:state {date, closeAt, setAt, done, orig, skipped}; a set time
   is picked up by the KS_TICK cron (every 5 min in the daytime) or the next
   page visit. Nightly KO_CRON reopens.
---------------------------------------------------------------------------- */
const KS_TICK = '*/5 21-23,0-7 * * *';
async function ksGetState(env) { try { return JSON.parse(await env.TOKENS.get('ks:state') || 'null'); } catch (e) { return null; } }
async function ksLocIds(env) { return (await sqLocations(env)).map((l) => l.id); }
async function ksVariations(env) {
  const cats = await koCats(env);
  const catIds = cats.filter((c) => sqIsKitchenCat(c.category_data.name)).map((c) => c.id);
  if (!catIds.length) throw new Error('Kitchen categories not found in Square');
  const vars = [];
  let cursor = '';
  for (let i = 0; i < 20; i++) {
    const body = { category_ids: catIds, limit: 100 };
    if (cursor) body.cursor = cursor;
    const j = await koSq(env, '/catalog/search-catalog-items', body);
    for (const it of (j.items || [])) {
      if (it.is_deleted) continue;
      for (const v of ((it.item_data && it.item_data.variations) || [])) if (!v.is_deleted) vars.push(v);
    }
    cursor = j.cursor || '';
    if (!cursor) break;
  }
  return vars;
}
/* tracking on for a variation at a location? (override wins) */
function ksTracked(v, loc) {
  const d = v.item_variation_data || {};
  const o = (d.location_overrides || []).find((x) => x.location_id === loc);
  return o && typeof o.track_inventory === 'boolean' ? o.track_inventory : !!d.track_inventory;
}
async function ksCounts(env, ids, locs) {
  const out = {};
  for (let i = 0; i < ids.length; i += 500) {
    let cursor = '';
    for (let k = 0; k < 20; k++) {
      const body = { catalog_object_ids: ids.slice(i, i + 500), location_ids: locs, states: ['IN_STOCK'] };
      if (cursor) body.cursor = cursor;
      const j = await koSq(env, '/inventory/counts/batch-retrieve', body);
      for (const c of (j.counts || [])) out[c.catalog_object_id + '|' + c.location_id] = c.quantity;
      cursor = j.cursor || '';
      if (!cursor) break;
    }
  }
  return out;
}
async function ksSetCounts(env, list) {
  const at = new Date().toISOString();
  for (let i = 0; i < list.length; i += 100) {
    const changes = list.slice(i, i + 100).map((x) => ({ type: 'PHYSICAL_COUNT', physical_count: { catalog_object_id: x.id, location_id: x.loc, state: 'IN_STOCK', quantity: String(x.q), occurred_at: at } }));
    await koSq(env, '/inventory/changes/batch-create', { idempotency_key: crypto.randomUUID(), changes, ignore_unchanged_counts: false });
  }
}
async function ksUpsertVars(env, objs) {
  for (let i = 0; i < objs.length; i += 500) {
    await koSq(env, '/catalog/batch-upsert', { idempotency_key: crypto.randomUUID(), batches: [{ objects: objs.slice(i, i + 500) }] });
  }
}
/* read-only Square fields on a location override must not be sent back */
function ksClean(o) { const y = Object.assign({}, o); delete y.sold_out; delete y.sold_out_valid_until; return y; }
/* Pure: the variation objects with tracking switched on everywhere, and the
   original settings needed to put them back. */
function ksPlanClose(vars, locs) {
  const orig = {}, upserts = [], skipped = [];
  for (const v of vars) {
    const d = v.item_variation_data || {};
    if (d.stockable === false) { skipped.push(d.name || v.id); continue; }
    const ov = {};
    (d.location_overrides || []).forEach((o) => { ov[o.location_id] = typeof o.track_inventory === 'boolean' ? o.track_inventory : null; });
    const tracked = {};
    locs.forEach((l) => { tracked[l] = ksTracked(v, l); });
    orig[v.id] = { t: typeof d.track_inventory === 'boolean' ? d.track_inventory : null, ov, tracked, q: {} };
    const needs = !d.track_inventory || (d.location_overrides || []).some((o) => o.track_inventory === false);
    if (needs) {
      const overrides = (d.location_overrides || []).map((o) => ksClean(typeof o.track_inventory === 'boolean' ? Object.assign({}, o, { track_inventory: true }) : o));
      upserts.push(Object.assign({}, v, { item_variation_data: Object.assign({}, d, { track_inventory: true, location_overrides: overrides.length ? overrides : undefined }) }));
    }
  }
  return { orig, upserts, skipped };
}
function ksPlanRestore(vars, orig) {
  const upserts = [];
  for (const v of vars) {
    const o = orig[v.id];
    if (!o) continue;
    const d = v.item_variation_data || {};
    const overrides = (d.location_overrides || []).map((x) => {
      if (!(x.location_id in o.ov)) return ksClean(x);
      const y = ksClean(x);
      if (o.ov[x.location_id] === null) delete y.track_inventory; else y.track_inventory = o.ov[x.location_id];
      return y;
    });
    const nd = Object.assign({}, d, { location_overrides: overrides.length ? overrides : undefined });
    if (o.t === null) delete nd.track_inventory; else nd.track_inventory = o.t;
    const was = Object.assign({}, d, { location_overrides: (d.location_overrides || []).map(ksClean) });
    if (!(d.location_overrides || []).length) delete was.location_overrides;
    if (JSON.stringify(nd) !== JSON.stringify(was)) upserts.push(Object.assign({}, v, { item_variation_data: nd }));
  }
  return upserts;
}
async function ksDoClose(env, st) {
  const locs = await ksLocIds(env);
  const vars = await ksVariations(env);
  if (!vars.length) throw new Error('No items found in the kitchen categories');
  const plan = ksPlanClose(vars, locs);
  const trackedIds = Object.keys(plan.orig).filter((id) => locs.some((l) => plan.orig[id].tracked[l]));
  const counts = trackedIds.length ? await ksCounts(env, trackedIds, locs) : {};
  for (const id of trackedIds) for (const l of locs) if (plan.orig[id].tracked[l]) plan.orig[id].q[l] = counts[id + '|' + l] == null ? null : counts[id + '|' + l];
  /* save the originals BEFORE changing anything, so Reopen always knows */
  st.orig = plan.orig; st.skipped = plan.skipped.length;
  await env.TOKENS.put('ks:state', JSON.stringify(st));
  if (plan.upserts.length) await ksUpsertVars(env, plan.upserts);
  const zero = [];
  Object.keys(plan.orig).forEach((id) => locs.forEach((l) => zero.push({ id, loc: l, q: 0 })));
  await ksSetCounts(env, zero);
  st.done = true;
  await env.TOKENS.put('ks:state', JSON.stringify(st));
  await koLog(env, 'Kitchen items marked sold out (' + Object.keys(plan.orig).length + ' variations)');
}
async function ksRestore(env, why) {
  const st = await ksGetState(env);
  if (!st) return;
  if (st.orig && Object.keys(st.orig).length) {
    const locs = await ksLocIds(env);
    const back = [];
    Object.keys(st.orig).forEach((id) => locs.forEach((l) => { const q = st.orig[id].q && st.orig[id].q[l]; if (q != null) back.push({ id, loc: l, q }); }));
    if (back.length) await ksSetCounts(env, back);
    const vars = await ksVariations(env);
    const ups = ksPlanRestore(vars, st.orig);
    if (ups.length) await ksUpsertVars(env, ups);
  }
  await env.TOKENS.delete('ks:state');
  await koLog(env, why);
}
/* run a due close / a new-day reopen; called by the cron tick and on every visit */
async function ksTick(env) {
  const st = await ksGetState(env);
  if (!st) return;
  const now = koNow();
  if (st.date !== now.date) { await ksRestore(env, 'Kitchen back on (new day)'); return; }
  if (!st.done && st.closeAt <= now.hm) await ksDoClose(env, st);
}
async function ksClose(env, at) {
  if (!env.POS_API_TOKEN) throw new Error('Square is not connected');
  if (await env.TOKENS.get('ko:state')) await koRestore(env, 'Old hours change undone');
  const now = koNow();
  let closeAt = /^([01]\d|2[0-3]):[0-5]\d$/.test(at || '') ? at : now.hm;
  if (closeAt < now.hm) closeAt = now.hm;
  let st = await ksGetState(env);
  if (st && st.date !== now.date) { await ksRestore(env, 'Kitchen back on (new day)'); st = null; }
  if (st && st.done) return ksStatus(env);   /* already closed */
  const t12 = (hm) => { const h = +hm.slice(0, 2); return (h % 12 || 12) + (hm.slice(3) === '00' ? '' : ':' + hm.slice(3)) + (h >= 12 ? 'pm' : 'am'); };
  st = { date: now.date, mode: 'kitchen', closeAt, setAt: now.hm, done: false };
  await env.TOKENS.put('ks:state', JSON.stringify(st));
  if (closeAt <= now.hm) await ksDoClose(env, st);
  else await koLog(env, 'Kitchen set to close at ' + t12(closeAt));
  return ksStatus(env);
}
async function ksStatus(env) {
  const now = koNow();
  try {
    if (await env.TOKENS.get('ko:state')) await koRestore(env, 'Old hours change undone');
    await ksTick(env);
  } catch (e) { return { ok: false, error: e.message, now: now.hm }; }
  const st = await ksGetState(env);
  let log = [];
  try { log = JSON.parse(await env.TOKENS.get('ko:log') || '[]').slice(0, 5); } catch (e) {}
  return { ok: true, now: now.hm, state: st ? { mode: 'kitchen', closeAt: st.closeAt, setAt: st.setAt, done: !!st.done, skipped: st.skipped || 0 } : null, log };
}

async function koCode(env, reset) {
  let c = reset ? null : await env.TOKENS.get('sys:kitchen');
  if (!c) { c = obCode().replace(/[^A-Za-z0-9]/g, '').slice(0, 20); await env.TOKENS.put('sys:kitchen', c); }
  return c;
}
async function koRoute(env, request, path) {
  /* Owner 29 Oct 2026: "doesn't need to be so secret" - the poster uses the fixed
     link /ordering (no key). /k/<code> still works for any older link. */
  let m = /^\/(api\/)?ordering(\/(status|close|reopen))?$/.exec(path);
  if (m) m = [m[0], m[1], 'fixed', m[2], m[3]];
  else m = /^\/(api\/)?k\/([A-Za-z0-9]{8,40})(\/(status|close|reopen))?$/.exec(path);
  if (!m) return new Response('Not found', { status: 404 });
  const valid = m[2] === 'fixed' || m[2] === await env.TOKENS.get('sys:kitchen');
  if (!m[1]) return htmlResponse(kitchenHtml.replace('/*__BOOT__*/null', JSON.stringify({ valid })));
  if (!valid) return json({ ok: false, error: 'This QR code is out of date. Ask the manager for the new one.' }, 410);
  try {
    if (m[4] === 'status' && request.method === 'GET') return json(await ksStatus(env));
    if (request.method !== 'POST') return json({ error: 'not found' }, 404);
    /* simple brake: 40 changes an hour */
    const hk = 'ko:rate:' + new Date().toISOString().slice(0, 13);
    const used = +(await env.TOKENS.get(hk) || 0);
    if (used >= 40) return json({ ok: false, error: 'Too many changes this hour. Try again later.' }, 429);
    await env.TOKENS.put(hk, String(used + 1), { expirationTtl: 7200 });
    if (m[4] === 'reopen') {
      if (await env.TOKENS.get('ko:state')) await koRestore(env, 'Old hours change undone');
      await ksRestore(env, 'Kitchen reopened');
      return json(await ksStatus(env));
    }
    if (m[4] === 'close') {
      let b = {}; try { b = await request.json(); } catch (e) {}
      if (b.mode === 'all') return json({ ok: false, error: 'Use Square’s pause for everything: Square POS app > Orders > clock icon > Pause online orders.' }, 400);
      return json(await ksClose(env, b.at));
    }
  } catch (e) {
    return json({ ok: false, error: e.message }, 500);
  }
  return json({ error: 'not found' }, 404);
}

/* ----------------------------------------------------------------------------
   Connecteam helpers (rostering adapter) - labour cost from timesheets
---------------------------------------------------------------------------- */
const CT_BASES = ['https://api-au.connecteam.com', 'https://api.connecteam.com'];   /* AU account first */
const CT_EXCLUDE_USER_IDS = [];   /* people whose pay is NOT floor/kitchen labour (owner-confirmed) */
/* Kitchen team by name (owner, 14 Oct 2026) - everyone else is front of house.
   Grouped by PERSON because some shifts in Connecteam have no job assigned. */
const CT_KITCHEN_NAMES = ['Michael Kaufman', 'Rebecca', 'Daniel', 'Lakkhana Dissanayake', 'Lakkhana', 'Jack Welter', 'Chiranjibi Dahal', 'Chiran', 'Prem', 'David', 'Rabin', 'Robin', 'Robyn'];   /* David + Rabin added 28 Dec 2026 (owner; Robin, Robyn = spelling safety); Jack Welter added 23 Oct 2026 (new chef); Chiran + Prem added 4 Nov 2026 (owner) - first name matches any surname */
function ctIsKitchen(name) {
  const n = String(name || '').trim().toLowerCase();
  return !!n && CT_KITCHEN_NAMES.some((k) => { k = k.toLowerCase(); return n === k || n.startsWith(k + ' ') || k.startsWith(n + ' '); });
}
const CT_HISTORY_MONTHS = 26;
const CT_CALLS_PER_RUN = 10;

async function ctFetch(env, path) {
  const pref = await env.TOKENS.get('ct:base');
  const bases = pref ? [pref].concat(CT_BASES.filter((b) => b !== pref)) : CT_BASES;
  let lastErr = null;
  for (const base of bases) {
    const res = await fetch(base + path, { headers: { 'X-API-KEY': env.ROSTERING_API_TOKEN, 'Accept': 'application/json' } });
    if (res.ok) {
      if (base !== pref) await env.TOKENS.put('ct:base', base);
      return res.json();
    }
    lastErr = Object.assign(new Error('Connecteam HTTP ' + res.status), { status: res.status });
    if (![401, 403, 404].includes(res.status)) break;
  }
  throw lastErr;
}

async function ctClocks(env) {
  const raw = await env.TOKENS.get('ct:clocks');
  if (raw) { try { const c = JSON.parse(raw); if (c.at > Date.now() - 86400000) return c.clocks; } catch (e) {} }
  const j = await ctFetch(env, '/time-clock/v1/time-clocks');
  const clocks = ((j.data && j.data.timeClocks) || []).map((c) => ({ id: c.id, name: c.name, isArchived: !!c.isArchived }));
  await env.TOKENS.put('ct:clocks', JSON.stringify({ at: Date.now(), clocks: clocks }));
  return clocks;
}

/* userId -> name, cached a day (names decide kitchen vs front of house). */
async function ctUserNames(env) {
  const raw = await env.TOKENS.get('ct:users');
  if (raw) { try { const c = JSON.parse(raw); if (c.at > Date.now() - 86400000) return c.names; } catch (e) {} }
  const names = {};
  for (const q of ['?limit=500&userStatus=all', '?limit=500&userStatus=archived', '?limit=500']) {
    try {
      const uj = await ctFetch(env, '/users/v1/users' + q);
      for (const u of ((uj.data && uj.data.users) || [])) names[u.userId || u.id] = [u.firstName, u.lastName].filter(Boolean).join(' ') || u.email || '';
    } catch (e) {}
  }
  await env.TOKENS.put('ct:users', JSON.stringify({ at: Date.now(), names: names }));
  return names;
}

/* Labour cost straight from Connecteam for a..b (<= 45 days per call, per clock).
   Returns { cost, byUser } or throws { budget: true } when out of calls. */
async function ctLive(env, a, b, budget, wantUsers) {
  const clocks = await ctClocks(env);
  const names = await ctUserNames(env);
  let cost = 0, kitchen = 0;
  const byUser = {};
  for (let s = a; s <= b; s = addDay(s, 45)) {
    let e = addDay(s, 44); if (e > b) e = b;
    for (const c of clocks) {
      if (budget.calls <= 0) throw Object.assign(new Error('budget'), { budget: true });
      budget.calls--;
      const j = await ctFetch(env, '/time-clock/v1/time-clocks/' + c.id + '/timesheet?startDate=' + s + '&endDate=' + e);
      for (const u of ((j.data && j.data.users) || [])) {
        if (CT_EXCLUDE_USER_IDS.includes(u.userId)) continue;
        for (const d of (u.dailyRecords || [])) {
          /* hours with no pay item (no pay rate in Connecteam): show on the check
             page so nobody silently disappears; they add $0 to wages */
          if (wantUsers && !(d.payItems || []).length) {
            const hh = typeof d.dailyTotalWorkHours === 'number' ? d.dailyTotalWorkHours : (typeof d.dailyTotalHours === 'number' ? d.dailyTotalHours : 0);
            if (hh > 0) { byUser[u.userId] = byUser[u.userId] || { pay: 0, hours: 0 }; byUser[u.userId].hours += hh; byUser[u.userId].unpaid = true; }
          }
          for (const it of (d.payItems || [])) {
            const v = typeof it.totalPay === 'number' ? it.totalPay : 0;
            cost += v;
            if (ctIsKitchen(names[u.userId])) kitchen += v;
            if (wantUsers) {
              const k = u.userId;
              byUser[k] = byUser[k] || { pay: 0, hours: 0 };
              byUser[k].pay += v;
              byUser[k].hours += typeof it.hours === 'number' ? it.hours : 0;
            }
          }
        }
      }
    }
  }
  const r2 = (x) => Math.round(x * 100) / 100;
  return { cost: r2(cost), kitchen: r2(kitchen), foh: r2(cost - kitchen), byUser: byUser };
}

/* Month totals cached in KV. Recent months (timesheets still being edited and
   approved) expire after an hour; older months are kept. */
function ctMonthBounds(mo) {
  const [y, m] = mo.split('-').map(Number);
  return [mo + '-01', mo + '-' + String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')];
}
function ctTodayMel() { return tzParts(Date.now(), 'Australia/Melbourne').year + '-' + tzParts(Date.now(), 'Australia/Melbourne').month + '-' + tzParts(Date.now(), 'Australia/Melbourne').day; }
async function ctMonthCached(env, mo) {
  const raw = await env.TOKENS.get('ct2:mo:' + mo);
  if (raw == null) return null;
  try { const v = JSON.parse(raw); return (v && typeof v.cost === 'number') ? v : null; } catch (e) { return null; }
}
async function ctMonth(env, mo, budget) {
  const cached = await ctMonthCached(env, mo);
  if (cached != null) return cached;
  const [a, b] = ctMonthBounds(mo);
  const today = ctTodayMel();
  if (a > today) return null;
  const r = await ctLive(env, a, b < today ? b : today, budget, false);
  const v = { cost: r.cost, kitchen: r.kitchen, foh: r.foh };
  const recent = addDay(b, 60) >= today;
  await env.TOKENS.put('ct2:mo:' + mo, JSON.stringify(v), recent ? { expirationTtl: 3600 } : undefined);
  return v;
}

/* Cost for any date range: whole months from the month cache, partial months live.
   Returns null when it would take more calls than this request can afford
   (the cron fills the month cache, so it appears shortly). */
async function ctCostRange(env, from, to, budget) {
  try {
    const t = { cost: 0, kitchen: 0, foh: 0 };
    let d = from;
    while (d <= to) {
      const mo = d.slice(0, 7);
      const [ma, mb] = ctMonthBounds(mo);
      const segEnd = mb < to ? mb : to;
      const r = (d === ma && segEnd === mb) ? await ctMonth(env, mo, budget) : await ctLive(env, d, segEnd, budget, false);
      if (r) { t.cost += r.cost; t.kitchen += r.kitchen; t.foh += r.foh; }
      d = addDay(segEnd, 1);
    }
    const r2 = (x) => Math.round(x * 100) / 100;
    return { cost: r2(t.cost), kitchen: r2(t.kitchen), foh: r2(t.foh) };
  } catch (e) {
    if (e && e.budget) return null;
    throw e;
  }
}

async function ctBackfill(env) {
  if (!env.ROSTERING_API_TOKEN) return;
  const budget = { calls: CT_CALLS_PER_RUN };
  const today = ctTodayMel();
  const t = new Date(today + 'T12:00:00Z');
  for (let i = 0; i <= CT_HISTORY_MONTHS && budget.calls > 0; i++) {
    const mo = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() - i, 1)).toISOString().slice(0, 7);
    try { await ctMonth(env, mo, budget); } catch (e) { if (e && e.budget) break; throw e; }
  }
}

/* Check page: labour cost per person for a range, so the owner can confirm who
   counts as floor/kitchen labour. Read-only, session-protected. */
async function connecteamCheckPage(env, url) {
  const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const today = ctTodayMel();
  let from = url.searchParams.get('from'), to = url.searchParams.get('to');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from || '')) from = addDay(today, -6);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(to || '')) to = today;
  if (to > addDay(from, 44)) to = addDay(from, 44);
  const money = (n) => '$' + n.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  let body;
  try {
    const all = { calls: 6 };
    const clocks = await ctClocks(env);
    const saved = CT_EXCLUDE_USER_IDS.slice(); CT_EXCLUDE_USER_IDS.length = 0;   /* show everyone */
    let r;
    try { r = await ctLive(env, from, to, all, true); } finally { saved.forEach((x) => CT_EXCLUDE_USER_IDS.push(x)); }
    const names = await ctUserNames(env);
    const ids = Object.keys(r.byUser).sort((a, b) => r.byUser[b].pay - r.byUser[a].pay);
    let rows = '', counted = 0, kitchen = 0, foh = 0;
    const group = (id) => CT_EXCLUDE_USER_IDS.includes(+id) ? 'ex' : (ctIsKitchen(names[id]) ? 'k' : 'f');
    const label = { k: 'Kitchen', f: 'Front of house', ex: 'Not counted (overheads)' };
    for (const g of ['k', 'f', 'ex']) {
      for (const id of ids.filter((i) => group(i) === g)) {
        const x = r.byUser[id];
        if (g !== 'ex') counted += x.pay;
        if (g === 'k') kitchen += x.pay;
        if (g === 'f') foh += x.pay;
        const np = (x.pay === 0 && x.hours > 0) ? ' · <b>no pay rate in Connecteam, not counted in wages</b>' : (x.unpaid ? ' · some hours have no pay rate' : '');
        rows += '<tr><td>' + esc(names[id] || ('Person ' + id)) + '</td><td class="n">' + x.hours.toFixed(2) + ' h</td><td class="n">' + money(x.pay) + '</td><td>' + label[g] + np + '</td></tr>';
      }
    }
    body = '<h1>Connecteam labour check</h1><p>' + esc(from) + ' to ' + esc(to) + ' · time clocks: ' + esc(clocks.filter((c) => !c.isArchived).map((c) => c.name).join(', ')) + '</p>'
      + '<p class="big">' + money(counted) + ' <span>counted as floor &amp; kitchen labour</span></p>'
      + '<p>Kitchen: <b>' + money(kitchen) + '</b> · Front of house: <b>' + money(foh) + '</b></p>'
      + (rows ? '<table><tr class="h"><td>Person</td><td class="n">Hours</td><td class="n">Pay</td><td></td></tr>' + rows + '</table>' : '<p>No timesheet entries with pay for these dates. Check pay rates are set up in Connecteam.</p>');
  } catch (e) {
    body = '<h1>Couldn’t reach Connecteam</h1><p>' + esc(e.message) + '</p>';
  }
  return htmlResponse('<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Connecteam check</title>'
    + '<style>body{margin:0;padding:1.5rem;background:#FDF7EE;font-family:system-ui,sans-serif;color:#2A2420;max-width:760px}h1{font-size:22px;margin:0 0 .3rem}p{font-size:14px;line-height:1.6;color:#8C8075}.big{font-size:26px;font-weight:700;color:#0D0D0D}.big span{font-size:14px;font-weight:400;color:#8C8075}'
    + 'table{border-collapse:collapse;width:100%;font-size:14px;margin-top:1rem}td{padding:8px 6px;border-bottom:1px solid rgba(13,13,13,.07)}td.n{text-align:right;white-space:nowrap}tr.h td{font-weight:600}</style></head><body>' + body + '</body></html>');
}

/* ============================================================================
   Everything below is the shell. You should rarely need to edit it.
============================================================================ */

class NotConfigured extends Error {
  constructor(source) { super('not configured: ' + source); this.source = source; }
}

const PLAIN_ERRORS = {
  401: 'This connection needs reconnecting. Click Reconnect and log in again.',
  403: 'This connection is missing a permission it needs. Your AI will sort out the access.',
  429: 'The tool is asking us to slow down. Wait a few minutes, then refresh.',
  500: 'The tool had a problem at its end. Try refresh in a little while.'
};
function plainError(status) {
  return PLAIN_ERRORS[status] || ('Something went wrong talking to this tool (code ' + status + '). Try refresh; if it persists, tell your AI.');
}

/* ---------------- Token store (KV) with refresh built in ---------------- */

async function getTokens(env, source) {
  const raw = await env.TOKENS.get('tokens:' + source);
  return raw ? JSON.parse(raw) : null;
}
async function saveTokens(env, source, tokens) {
  await env.TOKENS.put('tokens:' + source, JSON.stringify(tokens));
}
async function clearTokens(env, source) {
  await env.TOKENS.delete('tokens:' + source);
}
async function noteSync(env, source) {
  await env.TOKENS.put('lastSync:' + source, new Date().toISOString());
}
async function lastSync(env, source) {
  return await env.TOKENS.get('lastSync:' + source);
}

/* Build the POST to an OAuth token endpoint, honouring the adapter's client-auth
   method. tokenAuth:'basic' -> client id+secret in an HTTP Basic Authorization
   header, NOT in the body (Xero and most OpenID providers expect this); 'post'
   (or unset, for back-compat) -> client_id/client_secret in the form body. */
function tokenRequestInit(cfg, params, env) {
  const id = env[cfg.clientIdSecret] || '';
  const secret = env[cfg.clientSecretSecret] || '';
  const headers = { 'Content-Type': 'application/x-www-form-urlencoded' };
  const body = new URLSearchParams(params);
  if ((cfg.tokenAuth || 'post') === 'basic') {
    headers['Authorization'] = 'Basic ' + btoa(id + ':' + secret);
  } else {
    body.set('client_id', id);
    body.set('client_secret', secret);
  }
  return { method: 'POST', headers: headers, body: body.toString() };
}

/* Returns a valid access token for an OAuth source, refreshing (and
   persisting the ROTATED refresh token) when needed. */
async function getValidAccessToken(env, source) {
  const adapter = ADAPTERS[source];
  const tokens = await getTokens(env, source);
  if (!tokens || !tokens.access_token) { const e = new Error('no tokens'); e.status = 401; throw e; }
  const skewMs = 60 * 1000;
  if (!tokens.expires_at || Date.now() < tokens.expires_at - skewMs) return tokens.access_token;

  /* refresh */
  const cfg = adapter.oauth || {};
  if (!tokens.refresh_token || !cfg.tokenUrl) { const e = new Error('cannot refresh'); e.status = 401; throw e; }
  const res = await fetch(cfg.tokenUrl, tokenRequestInit(cfg, {
    grant_type: 'refresh_token',
    refresh_token: tokens.refresh_token
  }, env));
  if (!res.ok) {
    /* refresh failed: force a reconnect rather than silently serving stale data */
    const e = new Error('refresh failed'); e.status = 401; throw e;
  }
  const fresh = await res.json();
  const updated = {
    ...tokens,
    access_token: fresh.access_token,
    /* CRITICAL: many providers (Xero!) rotate the refresh token - always keep the new one */
    refresh_token: fresh.refresh_token || tokens.refresh_token,
    expires_at: Date.now() + ((fresh.expires_in || 1800) * 1000)
  };
  await saveTokens(env, source, updated);
  return updated.access_token;
}

/* Helpers handed to every adapter call */
function makeHelpers(env, source) {
  return {
    getValidAccessToken: () => getValidAccessToken(env, source),
    getTokens: () => getTokens(env, source),
    saveTokens: (t) => saveTokens(env, source, t),
    noteSync: () => noteSync(env, source),
    saveIngestedRows: (rows) => saveIngestedRows(env, source, rows),
    readIngested: (from, to) => readIngested(env, source, from, to),
    monthlyIngested: (fromMonth, toMonth) => monthlyIngested(env, source, fromMonth, toMonth),
    /* fetch JSON with one automatic refresh-and-retry on 401 (OAuth sources) */
    fetchJson: async (url, init, opts) => {
      const useAuth = !opts || opts.auth !== false;
      const doFetch = async () => {
        const headers = new Headers((init && init.headers) || {});
        if (useAuth && ADAPTERS[source].auth === 'oauth') {
          headers.set('Authorization', 'Bearer ' + await getValidAccessToken(env, source));
        }
        return fetch(url, { ...(init || {}), headers });
      };
      let res = await doFetch();
      if (res.status === 401 && useAuth && ADAPTERS[source].auth === 'oauth') {
        const t = await getTokens(env, source);
        if (t) { t.expires_at = 0; await saveTokens(env, source, t); } /* force refresh */
        res = await doFetch();
      }
      if (!res.ok) { const e = new Error('HTTP ' + res.status); e.status = res.status; throw e; }
      return res.json();
    }
  };
}

/* ---------------- OAuth begin + callback (generic, per-source) ---------- */

function randomState() {
  const a = new Uint8Array(16);
  crypto.getRandomValues(a);
  return Array.from(a).map((b) => b.toString(16).padStart(2, '0')).join('');
}

/* ----------------------------------------------------------------------------
   Surcharge refunds (27 Oct 2026). OWNER DECISION: on Wed 21 Oct 2026 a 20%
   public holiday surcharge was charged in error (not a public holiday). This
   one-off tool refunds the surcharge on every CARD payment for a chosen day.
   It is the ONLY part of the dashboard that changes anything in Square, and it
   only acts when the owner presses "Refund" on /refunds after checking the list.
   - Surcharge per payment, in order of preference:
       1. 'service': the order's surcharge service charge / line item (name has
          "surcharge" or "holiday"), incl. GST - the exact amount charged
       2. 'estimate': (payment - tip) / 6  (20% on top = 1/6 of the final price)
     A split bill gets its share in proportion to each payment (tips excluded).
   - Card payments only; cash can't be refunded through Square.
   - Payments already part-refunded are SKIPPED (staff may have refunded by hand).
   - Each refund's idempotency key is fixed per payment ('hs-' + payment id), so
     a double-tap or re-run can never refund the same payment twice.
   - The plan lives in KV (refund:plan:<date>); amounts come from the plan, never
     from the page. Refunds go in batches of 20 (Cloudflare's 50-call limit).
   Needs PAYMENTS_WRITE on the Square token (a personal access token has it).
---------------------------------------------------------------------------- */
const RF_MATCH = /surcharge|holiday/i;
const RF_BATCH = 20;
function rfKey(date) { return 'refund:plan:' + date; }

async function rfPreview(env, date) {
  const cfg = await sqCfg(env);
  const tz = cfg.tz, roll = +cfg.roll || 0;
  const beginIso = new Date(localToUtcMs(date, roll, tz)).toISOString();
  const endIso = new Date(localToUtcMs(addDay(date, 1), roll, tz)).toISOString();
  const payments = [];
  let cursor = null, calls = 0;
  do {
    const q = new URLSearchParams({ begin_time: beginIso, end_time: endIso, sort_order: 'ASC', limit: '100' });
    if (cursor) q.set('cursor', cursor);
    const j = await sqFetch(env, '/payments?' + q.toString());
    (j.payments || []).forEach((p) => payments.push(p));
    cursor = j.cursor; calls++;
  } while (cursor && calls < 15);
  const done = payments.filter((p) => p.status === 'COMPLETED');
  const card = done.filter((p) => p.source_type === 'CARD' || p.source_type === 'WALLET');

  /* orders, 100 per call */
  const other = done.filter((p) => !(p.source_type === 'CARD' || p.source_type === 'WALLET'));
  const ids = [...new Set(done.map((p) => p.order_id).filter(Boolean))];
  const orders = {};
  for (let i = 0; i < ids.length; i += 100) {
    const j = await sqFetch(env, '/orders/batch-retrieve', { order_ids: ids.slice(i, i + 100) });
    (j.orders || []).forEach((o) => { orders[o.id] = o; });
  }

  const surOf = (p) => {
    const amt = sqMoney(p.amount_money), tip = sqMoney(p.tip_money);
    const o = orders[p.order_id];
    if (o) {
      const sc = (Array.isArray(o.service_charges) ? o.service_charges : []).filter((s) => RF_MATCH.test(s.name || ''));
      const li = (Array.isArray(o.line_items) ? o.line_items : []).filter((x) => RF_MATCH.test(x.name || ''));
      const orderSur = sc.reduce((s, x) => s + sqMoney(x.total_money), 0) + li.reduce((s, x) => s + sqMoney(x.total_money), 0);
      if (orderSur > 0) {
        const orderBase = sqMoney(o.total_money) - sqMoney(o.total_tip_money);
        const share = orderBase > 0 ? Math.min(1, (amt - tip) / orderBase) : 1;
        return { sur: Math.round(orderSur * share), method: 'service', label: (sc[0] || li[0]).name || '' };
      }
    }
    return { sur: Math.round((amt - tip) / 6), method: 'estimate', label: '' };
  };
  /* cash and other payments: listed only (time + what was ordered), never refunded here */
  const itemsOf = (p) => {
    const o = orders[p.order_id] || {};
    return (Array.isArray(o.line_items) ? o.line_items : []).filter((x) => !RF_MATCH.test(x.name || ''))
      .map((x) => ({ name: [x.name, x.variation_name && x.variation_name !== 'Regular' ? x.variation_name : ''].filter(Boolean).join(' \u2013 ') || 'Custom amount',
        qty: x.quantity || '1', mods: (Array.isArray(x.modifiers) ? x.modifiers : []).map((m) => m.name).filter(Boolean), total: sqMoney(x.total_money) }));
  };
  const others = other.map((p) => {
    const items = itemsOf(p);
    const s = surOf(p);
    return { id: p.id, at: p.created_at, amt: sqMoney(p.amount_money), tip: sqMoney(p.tip_money), type: (p.source_type || '').replace(/_/g, ' ').toLowerCase(),
      sur: s.sur, method: s.method, items, refunded: sqMoney(p.refunded_money) };
  });

  const rows = [];
  for (const p of card) {
    const amt = sqMoney(p.amount_money), tip = sqMoney(p.tip_money);
    const already = sqMoney(p.refunded_money);
    let { sur, method, label } = surOf(p);
    sur = Math.max(0, Math.min(sur, amt - already));
    const c = (p.card_details && p.card_details.card) || {};
    rows.push({
      id: p.id, at: p.created_at, amt, tip, sur, method, label, items: itemsOf(p),
      card: (c.card_brand || p.source_type || '').replace(/_/g, ' ') + (c.last_4 ? ' •' + c.last_4 : ''),
      cur: (p.amount_money && p.amount_money.currency) || 'AUD',
      status: already > 0 ? 'skipped' : (sur > 0 ? 'pending' : 'nothing'),
      note: already > 0 ? 'Already refunded $' + (already / 100).toFixed(2) + ' – check by hand' : ''
    });
  }

  /* keep results of any refunds already made for this day */
  let prev = null;
  try { prev = JSON.parse((await env.TOKENS.get(rfKey(date))) || 'null'); } catch (e) {}
  if (prev && prev.rows) {
    const old = {}; prev.rows.forEach((r) => { old[r.id] = r; });
    rows.forEach((r) => { const o = old[r.id]; if (o && (o.status === 'refunded' || o.status === 'error')) Object.assign(r, { status: o.status, note: o.note, refundId: o.refundId, sur: o.sur, tries: o.tries || (o.status === 'error' ? 1 : 0) }); });
  }
  const plan = {
    v: 2, date, tz, built: new Date().toISOString(), rows, others,
    counts: { all: done.length, card: card.length, other: done.length - card.length }
  };
  await env.TOKENS.put(rfKey(date), JSON.stringify(plan), { expirationTtl: 60 * 86400 });
  return plan;
}

/* RETRY (27 Oct 2026): a failed row can be retried. First re-read the payment:
   if Square already shows the refund (e.g. the first try went through but the
   answer was lost), it is marked refunded and NOT sent again. Otherwise it is
   resent with a fresh key per attempt (hs-<id>-r1, -r2...). */
async function rfRefundOne(env, row, date) {
  if (row.tries) {
    const pj = await sqFetch(env, '/payments/' + encodeURIComponent(row.id));
    const got = sqMoney(pj.payment && pj.payment.refunded_money);
    if (got >= row.sur) return { id: '', status: 'already in Square' };
  }
  row.tries = (row.tries || 0) + 1;
  const res = await fetch(SQ_API + '/refunds', {
    method: 'POST',
    headers: { 'Authorization': 'Bearer ' + env.POS_API_TOKEN, 'Square-Version': SQ_VERSION, 'Content-Type': 'application/json', 'Accept': 'application/json' },
    body: JSON.stringify({
      idempotency_key: 'hs-' + row.id + (row.tries > 1 ? '-r' + (row.tries - 1) : ''),
      payment_id: row.id,
      amount_money: { amount: row.sur, currency: row.cur || 'AUD' },
      reason: 'Public holiday surcharge charged in error on ' + date
    })
  });
  let j = {}; try { j = await res.json(); } catch (e) {}
  if (!res.ok) {
    const er = (j.errors && j.errors[0]) || {};
    const e = new Error(er.detail || er.code || ('Square HTTP ' + res.status));
    e.status = res.status; e.code = er.code;
    throw e;
  }
  return j.refund || {};
}

async function rfRun(env, date, selected) {
  let plan; try { plan = JSON.parse((await env.TOKENS.get(rfKey(date))) || 'null'); } catch (e) {}
  if (!plan) return { error: 'no_plan' };
  const want = new Set(Array.isArray(selected) ? selected : []);
  const open = (r) => (r.status === 'pending' || r.status === 'error') && want.has(r.id);
  const todo = plan.rows.filter((r) => open(r) && r.status === 'error').concat(plan.rows.filter((r) => open(r) && r.status === 'pending')).slice(0, RF_BATCH);
  todo.forEach((r) => { if (r.status === 'error') r.tries = Math.max(r.tries || 0, 1); });
  let stop = null;
  for (const r of todo) {
    try {
      const rf = await rfRefundOne(env, r, date);
      r.status = 'refunded'; r.refundId = rf.id || ''; r.note = (rf.status || '').toLowerCase();
    } catch (e) {
      if (e.status === 401 || e.status === 403) { stop = 'permission'; break; }
      if (e.status === 429) { stop = 'busy'; break; }
      r.status = 'error'; r.note = e.message;
    }
  }
  await env.TOKENS.put(rfKey(date), JSON.stringify(plan), { expirationTtl: 60 * 86400 });
  const left = plan.rows.filter((r) => r.status === 'pending' && want.has(r.id)).length;
  return { plan, left, stop };
}

async function rfRoute(env, request, url, path) {
  const date = url.searchParams.get('date') || '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return json({ error: 'date' }, 400);
  if (!env.POS_API_TOKEN) return json({ error: 'square_not_connected' }, 400);
  try {
    if (path === '/api/refunds/plan' && request.method === 'GET') {
      let plan = null; try { plan = JSON.parse((await env.TOKENS.get(rfKey(date))) || 'null'); } catch (e) {}
      return json({ plan });
    }
    if (path === '/api/refunds/preview' && request.method === 'POST') return json({ plan: await rfPreview(env, date) });
    if (path === '/api/refunds/run' && request.method === 'POST') {
      let body = {}; try { body = await request.json(); } catch (e) {}
      const r = await rfRun(env, date, body.ids);
      return json(r, r.error ? 400 : 200);
    }
  } catch (e) {
    return json({ error: (e.status === 401 || e.status === 403) ? 'permission' : (e.message || 'error') }, 500);
  }
  return json({ error: 'not found' }, 404);
}

/* ---------------- Owner login: one passcode + a signed session cookie ----
   The owner sets the dashboard password on the dashboard's own FIRST-RUN screen;
   it is stored PBKDF2-hashed in KV (sys:passcode_hash) - no Cloudflare Variables
   step. (env.DASHBOARD_PASSCODE still works as an override, e.g. when the
   one-click button collected it in its wizard.) The session-signing key is
   generated and stored in KV on first run (env.SESSION_SECRET overrides if set).
   Until a password exists the dashboard shows the SET-PASSWORD screen, never an
   open page; once set, the page and every data route require a valid session. */
const SESSION_TTL = 60 * 60 * 24 * 30;
/* A password exists if the owner set one (first-run -> KV) or the deploy provided
   one as an env override (the one-click button's wizard). */
async function passcodeSet(env) {
  if (env.DASHBOARD_PASSCODE) return true;
  if (env.TOKENS) return !!(await env.TOKENS.get('sys:passcode_hash'));
  return false;
}
/* PBKDF2-SHA256 of a passcode with a hex salt -> base64url (at-rest hashing). */
async function pbkdf2B64(passcode, saltHex) {
  const salt = Uint8Array.from((saltHex.match(/.{2}/g) || []).map((h) => parseInt(h, 16)));
  const km = await crypto.subtle.importKey('raw', new TextEncoder().encode(passcode), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: salt, iterations: 100000, hash: 'SHA-256' }, km, 256);
  return b64url(bits);
}
let _sessionKeyCache = null;
async function getSessionKey(env) {
  if (env.SESSION_SECRET) return env.SESSION_SECRET;
  if (_sessionKeyCache) return _sessionKeyCache;
  if (env.TOKENS) {
    let k = await env.TOKENS.get('sys:session_secret');
    if (!k) {
      const b = new Uint8Array(32);
      crypto.getRandomValues(b);
      k = Array.from(b).map((x) => x.toString(16).padStart(2, '0')).join('');
      await env.TOKENS.put('sys:session_secret', k);
    }
    _sessionKeyCache = k;
    return k;
  }
  return env.DASHBOARD_PASSCODE || 'unset';
}
function b64url(buf) {
  return btoa(String.fromCharCode.apply(null, new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
async function hmacB64(secret, msg) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64url(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(msg)));
}
async function shaB64(s) {
  return b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
}
function timingSafeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
async function makeSession(env, role) {
  const payload = (role || 'v1') + '.' + Math.floor(Date.now() / 1000);
  return payload + '.' + await hmacB64(await getSessionKey(env), payload);
}
async function validSession(env, token, role) {
  if (!token) return false;
  const i = token.lastIndexOf('.');
  if (i < 0) return false;
  const payload = token.slice(0, i);
  if (!payload.startsWith((role || 'v1') + '.')) return false;   /* owner 'v1' vs manager 'r1' */
  if (!timingSafeEqual(token.slice(i + 1), await hmacB64(await getSessionKey(env), payload))) return false;
  const issued = parseInt(payload.split('.')[1], 10);
  return !!issued && (Date.now() / 1000 - issued) <= SESSION_TTL;
}
function getCookie(request, name) {
  const m = (request.headers.get('Cookie') || '').match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
  return m ? decodeURIComponent(m[1]) : null;
}
async function isLoggedIn(request, env) {
  return await validSession(env, getCookie(request, 'vd_session'));
}
function htmlResponse(html) {
  return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer' } });
}
async function apiLogin(env, request) {
  if (!(await passcodeSet(env))) return json({ ok: false, error: 'no_passcode' }, 400);
  let body; try { body = await request.json(); } catch (e) { return json({ ok: false }, 400); }
  const passcode = String((body && body.passcode) || '');
  let okPass = false;
  if (env.DASHBOARD_PASSCODE) {
    okPass = timingSafeEqual(await shaB64(passcode), await shaB64(env.DASHBOARD_PASSCODE));
  } else if (env.TOKENS) {
    const stored = await env.TOKENS.get('sys:passcode_hash');
    if (stored) {
      const dot = stored.indexOf('.');
      okPass = timingSafeEqual(await pbkdf2B64(passcode, stored.slice(0, dot)), stored.slice(dot + 1));
    }
  }
  if (!okPass) return json({ ok: false }, 401);
  const token = await makeSession(env);
  return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Set-Cookie': 'vd_session=' + encodeURIComponent(token) + '; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=' + SESSION_TTL } });
}

/* First-run (or authenticated change): set the dashboard password. Allowed only
   when none is set yet, OR when the caller already holds a valid session - so a
   stranger can never overwrite an existing password. Stored PBKDF2-hashed in KV. */
async function apiSetup(env, request) {
  if (!env.TOKENS) return json({ ok: false, error: 'no_store' }, 400);
  if ((await passcodeSet(env)) && !(await isLoggedIn(request, env))) return json({ ok: false, error: 'exists' }, 403);
  let body; try { body = await request.json(); } catch (e) { return json({ ok: false }, 400); }
  const passcode = String((body && body.passcode) || '');
  if (passcode.length < 6) return json({ ok: false, error: 'too_short' }, 400);
  const saltB = new Uint8Array(16); crypto.getRandomValues(saltB);
  const saltHex = Array.from(saltB).map((x) => x.toString(16).padStart(2, '0')).join('');
  await env.TOKENS.put('sys:passcode_hash', saltHex + '.' + (await pbkdf2B64(passcode, saltHex)));
  const token = await makeSession(env);
  return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Set-Cookie': 'vd_session=' + encodeURIComponent(token) + '; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=' + SESSION_TTL } });
}
function apiLogout() {
  return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Set-Cookie': 'vd_session=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0' } });
}
function loginPage() {
  return '<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Sign in</title>'
    + '<link href="https://fonts.googleapis.com/css2?family=Khand:wght@600;700&family=DM+Sans:wght@300;400;500&display=swap" rel="stylesheet">'
    + '<style>'
    + 'body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#FDF7EE;font-family:"DM Sans",sans-serif;color:#2A2420}'
    + '.box{width:90%;max-width:360px;background:#FFFBF5;border:1px solid rgba(107,26,26,0.12);border-radius:16px;padding:2rem 1.75rem}'
    + 'h1{font-family:"Khand",sans-serif;font-size:30px;font-weight:700;color:#6B1A1A;margin:0 0 0.4rem}'
    + 'p{font-size:14px;color:#8C8075;margin:0 0 1.25rem;line-height:1.6}'
    + 'input{width:100%;font-family:"DM Sans",sans-serif;font-size:15px;padding:12px 14px;border:1px solid rgba(13,13,13,0.14);border-radius:10px;background:#fff;color:#2A2420;box-sizing:border-box}'
    + 'input:focus{outline:none;border-color:#6B1A1A}'
    + 'button{width:100%;margin-top:12px;padding:13px;font-size:15px;font-weight:500;font-family:"DM Sans",sans-serif;color:#FDF7EE;background:#6B1A1A;border:none;border-radius:10px;cursor:pointer}'
    + '.err{color:#C04B28;font-size:13px;margin-top:10px;min-height:16px}'
    + '</style></head><body>'
    + '<div class="box"><h1>Your dashboard</h1><p>Enter the password for this dashboard.</p>'
    + '<form id="f"><input id="p" type="password" autocomplete="current-password" placeholder="Password" autofocus>'
    + '<button type="submit">Sign in</button><div class="err" id="e"></div></form></div>'
    + '<script>'
    + 'var f=document.getElementById("f");'
    + 'f.onsubmit=function(ev){ev.preventDefault();var e=document.getElementById("e");e.textContent="";'
    + 'fetch("/api/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({passcode:document.getElementById("p").value})})'
    + '.then(function(r){if(r.ok){location.reload();}else{e.textContent="That password did not match. Try again.";}})'
    + '.catch(function(){e.textContent="Something went wrong. Try again.";});};'
    + '</script></body></html>';
}

function setupPage() {
  return '<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Set your password</title>'
    + '<link href="https://fonts.googleapis.com/css2?family=Khand:wght@600;700&family=DM+Sans:wght@300;400;500&display=swap" rel="stylesheet">'
    + '<style>'
    + 'body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#FDF7EE;font-family:"DM Sans",sans-serif;color:#2A2420}'
    + '.box{width:90%;max-width:360px;background:#FFFBF5;border:1px solid rgba(107,26,26,0.12);border-radius:16px;padding:2rem 1.75rem}'
    + 'h1{font-family:"Khand",sans-serif;font-size:30px;font-weight:700;color:#6B1A1A;margin:0 0 0.4rem}'
    + 'p{font-size:14px;color:#8C8075;margin:0 0 1.25rem;line-height:1.6}'
    + 'input{width:100%;font-family:"DM Sans",sans-serif;font-size:15px;padding:12px 14px;border:1px solid rgba(13,13,13,0.14);border-radius:10px;background:#fff;color:#2A2420;box-sizing:border-box}'
    + 'input:focus{outline:none;border-color:#6B1A1A}'
    + 'button{width:100%;margin-top:12px;padding:13px;font-size:15px;font-weight:500;font-family:"DM Sans",sans-serif;color:#FDF7EE;background:#6B1A1A;border:none;border-radius:10px;cursor:pointer}'
    + '.err{color:#C04B28;font-size:13px;margin-top:10px;min-height:16px}'
    + '</style></head><body>'
    + '<div class="box"><h1>Set your password</h1><p>Choose a password for your dashboard. You’ll type it each time you open it - pick something only you and your team know, at least 6 characters.</p>'
    + '<form id="f"><input id="p" type="password" autocomplete="new-password" placeholder="New password" autofocus>'
    + '<input id="p2" type="password" autocomplete="new-password" placeholder="Confirm password" style="margin-top:10px">'
    + '<button type="submit">Save and open my dashboard</button><div class="err" id="e"></div></form></div>'
    + '<script>'
    + 'var f=document.getElementById("f");'
    + 'f.onsubmit=function(ev){ev.preventDefault();var e=document.getElementById("e");e.textContent="";'
    + 'var p=document.getElementById("p").value,p2=document.getElementById("p2").value;'
    + 'if(p.length<6){e.textContent="Use at least 6 characters.";return;}'
    + 'if(p!==p2){e.textContent="The two passwords do not match.";return;}'
    + 'fetch("/api/setup",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({passcode:p})})'
    + '.then(function(r){if(r.ok){location.reload();}else{e.textContent="Could not save that. Try again.";}})'
    + '.catch(function(){e.textContent="Something went wrong. Try again.";});};'
    + '</script></body></html>';
}

async function authStart(env, source, url) {
  const adapter = ADAPTERS[source];
  if (adapter && adapter.auth === 'token') {
    /* pasted-token sources have no Allow screen: just go back and re-check status */
    return Response.redirect(url.origin + '/', 302);
  }
  if (!adapter || adapter.auth !== 'oauth' || !adapter.oauth.authorizeUrl) {
    return new Response('This connection is not set up for browser authorisation yet.', { status: 404 });
  }
  const cfg = adapter.oauth;
  const state = randomState();
  await env.TOKENS.put('oauthstate:' + source, state, { expirationTtl: 600 });
  const redirectUri = url.origin + '/auth/' + source + '/callback';
  const p = new URLSearchParams({
    response_type: 'code',
    client_id: env[cfg.clientIdSecret] || '',
    redirect_uri: redirectUri,
    scope: cfg.scopes || '',
    state
  });
  for (const k of Object.keys(cfg.authParams || {})) p.set(k, cfg.authParams[k]);
  return Response.redirect(cfg.authorizeUrl + '?' + p.toString(), 302);
}

async function authCallback(env, source, url) {
  const adapter = ADAPTERS[source];
  const cfg = (adapter && adapter.oauth) || {};
  const code = url.searchParams.get('code');
  const gotState = url.searchParams.get('state');
  const wantState = await env.TOKENS.get('oauthstate:' + source);
  if (!code || !gotState || gotState !== wantState) {
    return new Response('That authorisation didn’t complete cleanly. Go back to the dashboard and click Reconnect to try again.', { status: 400 });
  }
  await env.TOKENS.delete('oauthstate:' + source);
  const redirectUri = url.origin + '/auth/' + source + '/callback';
  const res = await fetch(cfg.tokenUrl, tokenRequestInit(cfg, {
    grant_type: 'authorization_code',
    code,
    redirect_uri: redirectUri
  }, env));
  if (!res.ok) {
    /* Surface the provider's short error code (e.g. invalid_client, invalid_grant)
       so the owner can read it out - it never contains a secret. */
    let code = '';
    try { const b = await res.json(); code = String((b && (b.error || b.Title)) || '').replace(/[^\w .-]/g, '').slice(0, 60); } catch (e) {}
    return new Response('The connection couldn’t be finished (the tool said no: ' + res.status + (code ? ' / ' + code : '') + '). Your AI will check the app settings - the usual cause is a redirect address that doesn’t match exactly.', { status: 502 });
  }
  const t = await res.json();
  await saveTokens(env, source, {
    access_token: t.access_token,
    refresh_token: t.refresh_token || null,
    token_type: t.token_type || 'Bearer',
    expires_at: Date.now() + ((t.expires_in || 1800) * 1000),
    obtained_at: new Date().toISOString(),
    scope: t.scope || cfg.scopes || ''
  });
  if (source === 'drive') return Response.redirect(url.origin + '/staff', 302);
  /* After token storage, adapters' status() should resolve org name etc. */
  return Response.redirect(url.origin + '/', 302);
}

/* ---------------- No-API ingest: KV day-store + endpoint ---------------- */

/* Day rows live at data:<source>:<YYYY-MM-DD> as JSON objects of numeric
   fields. Same-day re-uploads overwrite (idempotent; re-ingesting a corrected
   export is safe and expected). */
async function saveIngestedRows(env, source, rows) {
  if (!Array.isArray(rows)) return 0;
  let saved = 0;
  for (const r of rows) {
    if (!r || !/^\d{4}-\d{2}-\d{2}$/.test(r.date || '')) continue;
    const clean = {};
    for (const [k, v] of Object.entries(r)) {
      if (k !== 'date' && typeof v === 'number' && isFinite(v)) clean[k] = v;
    }
    if (Object.keys(clean).length === 0) continue;
    await env.TOKENS.put('data:' + source + ':' + r.date, JSON.stringify(clean));
    saved++;
  }
  return saved;
}

function eachDate(from, to, cap) {
  const out = [];
  const d = new Date(from + 'T12:00:00Z');
  const end = new Date(to + 'T12:00:00Z');
  while (d.getTime() <= end.getTime() && out.length < (cap || 400)) {
    out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

/* Sum stored day rows across a range. Returns { sums, daysWithData, lastDate }. */
async function readIngested(env, source, from, to) {
  const sums = {};
  let daysWithData = 0, lastDate = null;
  for (const date of eachDate(from, to)) {
    const raw = await env.TOKENS.get('data:' + source + ':' + date);
    if (!raw) continue;
    daysWithData++; lastDate = date;
    try {
      const row = JSON.parse(raw);
      for (const [k, v] of Object.entries(row)) {
        if (typeof v === 'number' && isFinite(v)) sums[k] = (sums[k] || 0) + v;
      }
    } catch (e) { /* skip bad row */ }
  }
  return { sums, daysWithData, lastDate };
}

async function monthlyIngested(env, source, fromMonth, toMonth) {
  const months = monthList(fromMonth, toMonth);
  const out = { months, byMonth: [] };
  for (const mo of months) {
    const [y, m] = mo.split('-').map(Number);
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const r = await readIngested(env, source, mo + '-01', mo + '-' + String(lastDay).padStart(2, '0'));
    out.byMonth.push(r.daysWithData ? r.sums : null);
  }
  return out;
}

/* POST /api/ingest?source=pos|accounting|rostering
   Authorization: Bearer <INGEST_TOKEN>. Body: the exported file's text.
   The source's adapter.parseExport() turns it into day rows. */
async function apiIngest(env, request, url) {
  const source = url.searchParams.get('source');
  if (!['accounting', 'pos', 'rostering'].includes(source)) return json({ error: 'unknown source' }, 400);
  const auth = request.headers.get('Authorization') || '';
  if (!env.INGEST_TOKEN || auth !== 'Bearer ' + env.INGEST_TOKEN) {
    return json({ error: 'not authorised', plain: 'That upload code didn’t match. Check it with your AI and try again.' }, 401);
  }
  const adapter = ADAPTERS[source];
  if (!adapter || typeof adapter.parseExport !== 'function') {
    return json({ error: 'no parser', plain: 'This source isn’t set up for file uploads yet. Your AI adds that when this path is chosen.' }, 501);
  }
  const text = await request.text();
  if (text.length > 2000000) return json({ error: 'too big', plain: 'That file is too large. Export a shorter date range and try again.' }, 413);
  try {
    const rows = await adapter.parseExport(env, makeHelpers(env, source), {
      text, contentType: request.headers.get('Content-Type') || ''
    });
    const saved = await saveIngestedRows(env, source, rows);
    if (!saved) return json({ error: 'nothing parsed', plain: 'No usable rows were found in that file. Check it’s the right report, or show it to your AI.' }, 422);
    await noteSync(env, source);
    return json({ ok: true, days: saved });
  } catch (e) {
    return json({ error: 'parse failed', plain: 'That file couldn’t be read. Check it’s the right report, or show it to your AI.' }, 422);
  }
}

/* ---------------- Metrics API ---------------- */

function parseRange(s) {
  if (!s) return null;
  const m = /^(\d{4}-\d{2}-\d{2}):(\d{4}-\d{2}-\d{2})$/.exec(s);
  return m ? { from: m[1], to: m[2] } : null;
}
function parseMonthRange(s) {
  if (!s) return null;
  const m = /^(\d{4}-\d{2}):(\d{4}-\d{2})$/.exec(s);
  return m ? { fromMonth: m[1], toMonth: m[2] } : null;
}

async function sourceStatus(env, source) {
  const adapter = ADAPTERS[source];
  if (!adapter || !adapter.configured) return { configured: false };
  try {
    const h = makeHelpers(env, source);
    const st = await adapter.status(env, h);
    return {
      configured: true,
      ingest: typeof adapter.parseExport === 'function',
      connected: !!(st && st.connected),
      org: (st && st.org) || null,
      sandbox: !!(st && st.sandbox),
      lastSync: (st && st.lastSync) || (await lastSync(env, source)) || null,
      error: null
    };
  } catch (err) {
    return {
      configured: true,
      ingest: typeof adapter.parseExport === 'function',
      connected: false,
      org: null,
      sandbox: false,
      lastSync: (await lastSync(env, source)) || null,
      error: { code: err.status || 0, plain: plainError(err.status || 500) }
    };
  }
}

async function fetchSlot(env, q) {
  /* One period slot: pull each configured source; null where unavailable. */
  const out = {};
  for (const source of ['accounting', 'pos', 'rostering']) {
    const adapter = ADAPTERS[source];
    if (!adapter || !adapter.configured) { out[source] = null; continue; }
    try {
      const h = makeHelpers(env, source);
      out[source] = await adapter.fetchRange(env, h, q);
      await noteSync(env, source);
    } catch (err) {
      out[source] = null; /* per-source failure never breaks the whole payload */
    }
  }
  return out;
}

/* ----------------------------------------------------------------------------
   WEEK BY WEEK (owner, 11 Nov 2026): each Mon-Sun week on the same definitions
   as the cards - revenue + transactions from Square, cost of goods from Xero (by
   invoice date), labour from Connecteam, overheads = 3-month daily average x 7.
   The page works out the 4-week average from these (totals over totals).
---------------------------------------------------------------------------- */
const WK_CACHE_TTL = 1800;   /* 30 min; Refresh forces fresh */

/* Connecteam pay per day for a..b (inclusive): { 'YYYY-MM-DD': { cost, kitchen } } */
async function ctDaily(env, a, b, budget) {
  const clocks = await ctClocks(env);
  const names = await ctUserNames(env);
  const out = {};
  for (let s = a; s <= b; s = addDay(s, 45)) {
    let e = addDay(s, 44); if (e > b) e = b;
    for (const c of clocks) {
      if (budget.calls <= 0) throw Object.assign(new Error('budget'), { budget: true });
      budget.calls--;
      const j = await ctFetch(env, '/time-clock/v1/time-clocks/' + c.id + '/timesheet?startDate=' + s + '&endDate=' + e);
      for (const u of ((j.data && j.data.users) || [])) {
        if (CT_EXCLUDE_USER_IDS.includes(u.userId)) continue;
        const kit = ctIsKitchen(names[u.userId]);
        for (const d of (u.dailyRecords || [])) {
          const dk = typeof d.date === 'string' ? d.date.slice(0, 10) : null;
          if (!dk) continue;
          let v = 0;
          for (const it of (d.payItems || [])) v += typeof it.totalPay === 'number' ? it.totalPay : 0;
          if (!v) continue;
          out[dk] = out[dk] || { cost: 0, kitchen: 0 };
          out[dk].cost += v;
          if (kit) out[dk].kitchen += v;
        }
      }
    }
  }
  return out;
}

async function apiWeeks(env, url) {
  const tz = url.searchParams.get('tz') || 'Australia/Melbourne';
  const roll = Math.max(0, Math.min(6, parseInt(url.searchParams.get('rollover') || '0', 10) || 0));
  const n = Math.max(4, Math.min(12, parseInt(url.searchParams.get('n') || '8', 10) || 8));
  const today = tradingDay(Date.now(), tz, roll);
  const dow = (new Date(today + 'T12:00:00Z').getUTCDay() + 6) % 7;   /* 0 = Monday */
  const thisMon = addDay(today, -dow);
  const cacheKey = 'wkcache:' + [tz, roll, n, thisMon, today].join('|');
  if (url.searchParams.get('refresh') !== '1') {
    const c = await env.TOKENS.get(cacheKey);
    if (c) return new Response(c, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  }
  /* newest first: this week so far, then n completed weeks */
  const weeks = [{ from: thisMon, to: today, partial: true }];
  for (let i = 1; i <= n; i++) weeks.push({ from: addDay(thisMon, -7 * i), to: addDay(thisMon, -7 * i + 6), partial: false });

  /* Square: from the daily cache (filled by Refresh / catch-up) */
  for (const w of weeks) {
    try {
      const r = await sqCountRange(env, w.from, w.to, tz, roll);
      w.revenue = r ? r.sales : null; w.count = r ? r.count : null;
    } catch (e) { w.revenue = null; w.count = null; }
  }
  /* Xero: cost of goods per week; overheads from the 3-month daily average */
  let xeroOk = true;
  try {
    const h = makeHelpers(env, 'accounting');
    const t = await xeroTenant(env, h);
    const avgByMonth = {};
    for (const w of weeks) {
      const rp = await xeroPnl(h, t.id, { fromDate: w.from, toDate: w.to });
      const c = parseXeroPnl(rp, 1)[0];
      w.cogs = c.cogs;
      const mo = w.from.slice(0, 7);
      if (!(mo in avgByMonth)) avgByMonth[mo] = await xeroAvgDailyOverheads(h, t.id, w.from);
      w.overheads = avgByMonth[mo] == null ? null : Math.round(avgByMonth[mo] * daysInclusive(w.from, w.to) * 100) / 100;
    }
  } catch (e) {
    xeroOk = false;
    for (const w of weeks) { if (w.cogs === undefined) w.cogs = null; if (w.overheads === undefined) w.overheads = null; }
  }
  /* Connecteam: labour per day, summed into weeks */
  let ctOk = true;
  try {
    const oldest = weeks[weeks.length - 1].from;
    const daily = await ctDaily(env, oldest < LABOUR_CUTOVER ? LABOUR_CUTOVER : oldest, today, { calls: 12 });
    for (const w of weeks) {
      if (w.to < LABOUR_CUTOVER) { w.wages = null; w.kitchen = null; continue; }
      let cost = 0, kit = 0;
      for (let d = w.from; d <= w.to; d = addDay(d, 1)) { const v = daily[d]; if (v) { cost += v.cost; kit += v.kitchen; } }
      w.wages = Math.round(cost * 100) / 100; w.kitchen = Math.round(kit * 100) / 100;
      if (w.from < LABOUR_CUTOVER) { w.wages = null; w.kitchen = null; }   /* half Deputy, half Connecteam: leave out */
    }
  } catch (e) {
    ctOk = false;
    for (const w of weeks) { w.wages = null; w.kitchen = null; }
  }
  const body = JSON.stringify({ generatedAt: new Date().toISOString(), today: today, xeroOk: xeroOk, ctOk: ctOk, weeks: weeks });
  try { await env.TOKENS.put(cacheKey, body, { expirationTtl: WK_CACHE_TTL }); } catch (e) {}
  return new Response(body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}

/* ----------------------------------------------------------------------------
   PAID WAGES FROM XERO PAY RUNS (owner, 27 Nov 2026). READ-ONLY.
   Xero's P&L books wages on the day they are paid (Tue/Wed after the week), so
   a P&L week shows the previous week's wages. Pay runs carry the dates they
   cover, so each POSTED pay run is put in the Mon-Sun week its period ENDS in
   (week ending Sun 22 Nov -> the pay run paid ~Wed 25 Nov).
   Owner rules:
   - Operational wages (own Xero account: Linda + husband + marketing) are not
     wages. Only payslips of the people who get them are opened (XP_OP_NAMES);
     the earnings lines whose pay item is operational are taken out.
   - Super has one account for everyone, so each person's super is shared
     between floor and operational in proportion to their wages (estimate).
   - Kitchen vs front of house by person, same list as Connecteam (ctIsKitchen).
   Calls: pay run list 1-3, pay items 1 (cached a day), 1 per pay run + 1 per
   operational payslip; posted pay runs are cached for 60 days, so after the
   first load only new weeks cost anything. A request stops at XP_BUDGET calls
   and says { behind: true }; the page asks again.
---------------------------------------------------------------------------- */
const XP_OP_NAMES = ['Linda', 'Daniel', 'Tyler', 'Hannah'];   /* owner 17 Nov 2026: payslips that include operational wages */
const XP_OP_RATE = /operation/i;   /* pay items named like "Operational Wages"; others on the same account count too */
const XP_BUDGET = 40;

function xpDate(v) {
  if (!v) return null;
  const m = /\/Date\((-?\d+)/.exec(String(v));
  if (m) return new Date(+m[1]).toISOString().slice(0, 10);
  const s = String(v).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
}
function xpNameIn(name, list) {
  const n = String(name || '').trim().toLowerCase();
  return !!n && list.some((k) => { k = k.toLowerCase(); return n === k || n.startsWith(k + ' ') || k.startsWith(n + ' '); });
}
function xpLineAmt(l) {
  if (typeof l.Amount === 'number') return l.Amount;
  if (typeof l.FixedAmount === 'number' && l.FixedAmount) return l.FixedAmount;
  return (+l.RatePerUnit || 0) * (+l.NumberOfUnits || 0);
}
function xpMonday(d) { const dow = (new Date(d + 'T12:00:00Z').getUTCDay() + 6) % 7; return addDay(d, -dow); }
const xpR2 = (x) => Math.round(x * 100) / 100;
function xpAllowed(tokens) { const s = (tokens && tokens.scope) || ''; return /payroll\.payruns/.test(s) && /payroll\.payslip/.test(s); }
function xpSpend(budget, n) {
  if (budget.calls < n) throw Object.assign(new Error('budget'), { budget: true });
  budget.calls -= n;
}

/* Earnings pay items, with which ones are operational. */
async function xpItems(env, tid, budget, fresh) {
  if (!fresh) { const c = await env.TOKENS.get('xp:items'); if (c) return JSON.parse(c); }
  xpSpend(budget, 1);
  const b = await obXpay(env, tid, '/PayItems');
  const rates = ((b.PayItems && b.PayItems.EarningsRates) || []).map((r) => ({ id: r.EarningsRateID, name: r.Name || '', acct: r.AccountCode || '' }));
  const opAccts = new Set(rates.filter((r) => XP_OP_RATE.test(r.name) && r.acct).map((r) => r.acct));
  rates.forEach((r) => { r.op = XP_OP_RATE.test(r.name) || (!!r.acct && opAccts.has(r.acct)); });
  await env.TOKENS.put('xp:items', JSON.stringify(rates), { expirationTtl: 86400 });
  return rates;
}

/* Every pay run (summary). */
async function xpList(env, tid, budget, fresh) {
  if (!fresh) { const c = await env.TOKENS.get('xp:list'); if (c) return JSON.parse(c); }
  const runs = [];
  for (let page = 1; page <= 5; page++) {
    xpSpend(budget, 1);
    const b = await obXpay(env, tid, '/PayRuns?page=' + page);
    const arr = b.PayRuns || [];
    for (const r of arr) runs.push({ id: r.PayRunID, start: xpDate(r.PayRunPeriodStartDate), end: xpDate(r.PayRunPeriodEndDate), paid: xpDate(r.PaymentDate), status: r.PayRunStatus || '', wages: +r.Wages || 0, sup: +r.Super || 0 });
    if (arr.length < 100) break;
  }
  await env.TOKENS.put('xp:list', JSON.stringify(runs), { expirationTtl: 1800 });
  return runs;
}

/* One pay run, person by person. */
async function xpRun(env, tid, run, items, budget) {
  const key = 'xp:run2:' + run.id;
  const c = await env.TOKENS.get(key);
  if (c) {   /* saved runs keep the old split: re-check kitchen against today's list */
    const o = JSON.parse(c);
    for (const p of (o.people || [])) p.kitchen = ctIsKitchen(p.name);
    return o;
  }
  /* need room for the worst case (run + every operational payslip) so a run is never half-read */
  if (budget.calls < 1 + XP_OP_NAMES.length) throw Object.assign(new Error('budget'), { budget: true });
  budget.calls -= 1;
  const b = await obXpay(env, tid, '/PayRuns/' + run.id);
  const pr = (b.PayRuns || [])[0] || {};
  const opIds = new Set(items.filter((r) => r.op).map((r) => r.id));
  const people = [];
  for (const p of (pr.Payslips || [])) {
    const name = [p.FirstName, p.LastName].filter(Boolean).join(' ').trim();
    const wages = +p.Wages || 0, sup = +p.Super || 0;
    let op = 0, opLines = [];
    if (xpNameIn(name, XP_OP_NAMES) || xpNameIn(p.FirstName, XP_OP_NAMES)) {
      budget.calls -= 1;
      const d = await obXpay(env, tid, '/Payslip/' + p.PayslipID);
      const ps = d.Payslip || {};
      for (const l of (ps.EarningsLines || [])) {
        const a = xpLineAmt(l);
        const it = items.find((r) => r.id === l.EarningsRateID);
        opLines.push({ item: it ? it.name : 'Unknown pay item', amt: xpR2(a), op: opIds.has(l.EarningsRateID) });
        if (opIds.has(l.EarningsRateID)) op += a;
      }
    }
    if (op > wages) op = wages;
    const floor = wages - op;
    const supFloor = wages > 0 ? sup * floor / wages : 0;
    people.push({ name, wages: xpR2(wages), sup: xpR2(sup), op: xpR2(op), floor: xpR2(floor), supFloor: xpR2(supFloor), kitchen: ctIsKitchen(name), lines: opLines });
  }
  const out = { id: run.id, start: xpDate(pr.PayRunPeriodStartDate) || run.start, end: xpDate(pr.PayRunPeriodEndDate) || run.end, paid: xpDate(pr.PaymentDate) || run.paid, status: pr.PayRunStatus || run.status, people };
  if (out.status === 'POSTED') await env.TOKENS.put(key, JSON.stringify(out), { expirationTtl: 60 * 86400 });
  return out;
}

/* Paid wages per Mon-Sun week (keyed by Monday) for weeks from..to. */
async function xpWeeks(env, from, to, fresh) {
  const h = makeHelpers(env, 'accounting');
  const tokens = await h.getTokens();
  if (!tokens || !tokens.access_token) return { connected: false, allowed: false };
  if (!xpAllowed(tokens)) return { connected: true, allowed: false };
  const t = await xeroTenant(env, h);
  const budget = { calls: XP_BUDGET };
  const weeks = {};
  let behind = false, items = [], runsOut = [];
  try {
    items = await xpItems(env, t.id, budget, fresh);
    const all = await xpList(env, t.id, budget, fresh);
    const want = all.filter((r) => r.end && r.end >= from && r.end <= to).sort((a, b) => b.end.localeCompare(a.end));
    for (const r of want) {
      const wk = xpMonday(r.end);
      weeks[wk] = weeks[wk] || { wages: 0, sup: 0, kitchen: 0, foh: 0, op: 0, opSup: 0, runs: [], drafts: 0 };
      const W = weeks[wk];
      if (r.status !== 'POSTED') { W.drafts++; continue; }
      let run;
      try { run = await xpRun(env, t.id, r, items, budget); }
      catch (e) { if (e.budget) { behind = true; W.pending = true; continue; } throw e; }
      W.runs.push({ paid: run.paid, start: run.start, end: run.end });
      for (const p of run.people) {
        W.wages += p.floor; W.sup += p.supFloor; W.op += p.op; W.opSup += p.sup - p.supFloor;
        if (p.kitchen) W.kitchen += p.floor + p.supFloor; else W.foh += p.floor + p.supFloor;
      }
      runsOut.push(run.id);
    }
  } catch (e) {
    if (e.budget) behind = true;
    else return { connected: true, allowed: true, error: (e && e.message) || 'Xero didn’t answer', status: e && e.status };
  }
  for (const k of Object.keys(weeks)) {
    const W = weeks[k];
    ['wages', 'sup', 'kitchen', 'foh', 'op', 'opSup'].forEach((f) => { W[f] = xpR2(W[f]); });
    W.total = xpR2(W.wages + W.sup);
    if (W.pending || !W.runs.length) W.total = null;
  }
  return { connected: true, allowed: true, behind, opItems: items.filter((r) => r.op).map((r) => r.name), weeks };
}

async function apiPaid(env, url) {
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  const from = url.searchParams.get('from'), to = url.searchParams.get('to');
  if (!iso.test(from || '') || !iso.test(to || '')) return json({ error: 'bad range' }, 400);
  /* to + 6: a week that ends on Sunday is found by the run's period end */
  return json(await xpWeeks(env, from, addDay(to, 6), url.searchParams.get('refresh') === '1'));
}

/* Owner check page: each pay run, person by person, and how it was counted. */
async function payrunsCheckPage(env, url) {
  const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const money = (n) => (n < 0 ? '−' : '') + '$' + Math.abs(n).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const n = Math.max(1, Math.min(8, parseInt(url.searchParams.get('n') || '3', 10) || 3));
  let body = '';
  try {
    const h = makeHelpers(env, 'accounting');
    const tokens = await h.getTokens();
    if (!tokens || !xpAllowed(tokens)) {
      body = '<h1>Pay runs not allowed yet</h1><p>Xero needs one more click so the dashboard can read pay runs (read-only).</p><p><a class="btn" href="/auth/accounting/start">Reconnect Xero</a></p>';
    } else {
      const t = await xeroTenant(env, h);
      const budget = { calls: XP_BUDGET };
      const items = await xpItems(env, t.id, budget, true);
      const all = (await xpList(env, t.id, budget, true)).filter((r) => r.end).sort((a, b) => b.end.localeCompare(a.end));
      body = '<h1>Xero pay runs check</h1><p>' + esc(t.name) + ' · read-only. Each pay run goes in the week its pay period ends. Operational wages are taken out; super is shared by each person’s wages.</p>'
        + '<p>Pay items counted as <b>operational wages</b>: ' + (items.filter((r) => r.op).map((r) => esc(r.name) + (r.acct ? ' (account ' + esc(r.acct) + ')' : '')).join(', ') || '<b style="color:#C0392B">none found — tell Claude what the operational pay item is called</b>') + '</p>';
      let shown = 0;
      for (const r of all) {
        if (shown >= n) break;
        if (r.status !== 'POSTED') { body += '<h2>Pay period ' + esc(r.start) + ' to ' + esc(r.end) + '</h2><p>' + esc(r.status || 'Draft') + ' — not counted until it’s posted.</p>'; continue; }
        let run;
        try { run = await xpRun(env, t.id, r, items, budget); } catch (e) { if (e.budget) { body += '<p>More pay runs: reload this page.</p>'; break; } throw e; }
        shown++;
        let rows = '', tw = 0, ts = 0, top = 0, tfl = 0, tsf = 0, tk = 0, tf = 0;
        for (const p of run.people.slice().sort((a, b) => (b.kitchen - a.kitchen) || (b.wages - a.wages))) {
          tw += p.wages; ts += p.sup; top += p.op; tfl += p.floor; tsf += p.supFloor;
          if (p.kitchen) tk += p.floor + p.supFloor; else tf += p.floor + p.supFloor;
          const det = p.lines.length ? '<div class="sm">' + p.lines.map((l) => esc(l.item) + ' ' + money(l.amt) + (l.op ? ' <b>(operational)</b>' : '')).join(' · ') + '</div>' : '';
          rows += '<tr><td>' + esc(p.name) + det + '</td><td>' + (p.kitchen ? 'Kitchen' : 'Front') + '</td><td class="n">' + money(p.wages) + '</td><td class="n">' + money(p.sup) + '</td><td class="n">' + (p.op ? money(p.op) : '') + '</td><td class="n"><b>' + money(p.floor + p.supFloor) + '</b></td></tr>';
        }
        body += '<h2>Week ' + esc(r.start) + ' to ' + esc(run.end) + ' · paid ' + esc(run.paid) + '</h2>'
          + '<p class="big">' + money(tfl + tsf) + ' <span>wages + super counted (kitchen ' + money(tk) + ' · front ' + money(tf) + ')</span></p>'
          + '<p>Whole pay run in Xero: wages ' + money(tw) + ' · super ' + money(ts) + ' · operational wages taken out ' + money(top) + ' (+ ' + money(ts - tsf) + ' of its super)</p>'
          + '<table><tr class="h"><td>Person</td><td></td><td class="n">Wages</td><td class="n">Super</td><td class="n">Operational</td><td class="n">Counted</td></tr>' + rows + '</table>';
      }
      body += '<p><a href="?n=' + Math.min(8, n + 3) + '">Show more weeks</a></p>';
    }
  } catch (e) {
    body = '<h1>Couldn’t read pay runs</h1><p>' + esc(e.message) + '</p><p><a class="btn" href="/auth/accounting/start">Reconnect Xero</a></p>';
  }
  return htmlResponse('<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Pay runs check</title>'
    + '<style>body{margin:0;padding:1.5rem;background:#FDF7EE;font-family:system-ui,sans-serif;color:#2A2420;max-width:820px}h1{font-size:22px;margin:0 0 .3rem}h2{font-size:17px;margin:2rem 0 .2rem}p{font-size:14px;line-height:1.6;color:#8C8075}.big{font-size:24px;font-weight:700;color:#0D0D0D;margin:.2rem 0}.big span{font-size:14px;font-weight:400;color:#8C8075}'
    + 'table{border-collapse:collapse;width:100%;font-size:14px;margin-top:.6rem}td{padding:7px 6px;border-bottom:1px solid rgba(13,13,13,.07);vertical-align:top}td.n{text-align:right;white-space:nowrap}tr.h td{font-weight:600}.sm{font-size:12px;color:#8C8075;margin-top:2px}'
    + '.btn{display:inline-block;padding:10px 18px;background:#6B1A1A;color:#fff;border-radius:10px;text-decoration:none}</style></head><body>' + body + '</body></html>');
}

const METRICS_CACHE_TTL = 120; /* seconds: brief cache for live provider data */

async function apiMetrics(env, url) {
  const cur = parseRange(url.searchParams.get('cur'));
  if (!cur) return json({ error: 'bad cur range' }, 400);
  const prev = parseRange(url.searchParams.get('prev'));
  const yoy = parseRange(url.searchParams.get('yoy'));
  const trend = parseMonthRange(url.searchParams.get('trend'));
  const tz = url.searchParams.get('tz') || 'Australia/Sydney';
  const rollover = Math.max(0, Math.min(6, parseInt(url.searchParams.get('rollover') || '0', 10) || 0));

  const base = { tz, rollover };
  const [sAcc, sPos, sRos] = await Promise.all([
    sourceStatus(env, 'accounting'),
    sourceStatus(env, 'pos'),
    sourceStatus(env, 'rostering')
  ]);

  /* The provider calls (periods + trend) are the expensive part and the only
     thing that brushes provider rate limits on quick reopens/refreshes. Cache
     them briefly in KV, keyed by the requested ranges; source status stays live.
     generatedAt is stored with the data so the dashboard's "last synced" reflects
     the real fetch time even when served from cache. ?refresh=1 forces fresh. */
  const cacheKey = 'metricscache:' + [
    url.searchParams.get('cur') || '', url.searchParams.get('prev') || '',
    url.searchParams.get('yoy') || '', url.searchParams.get('trend') || '',
    tz, rollover
  ].join('|');
  const force = url.searchParams.get('refresh') === '1';
  let data = null;
  if (!force && env.TOKENS) {
    const cached = await env.TOKENS.get(cacheKey);
    if (cached) { try { data = JSON.parse(cached); } catch (e) { data = null; } }
  }
  if (!data) {
    const periods = {};
    periods.cur = await fetchSlot(env, { ...base, ...cur });
    periods.prev = prev ? await fetchSlot(env, { ...base, ...prev }) : null;
    periods.yoy = yoy ? await fetchSlot(env, { ...base, ...yoy }) : null;

    let trendOut = null;
    if (trend) {
      trendOut = { months: monthList(trend.fromMonth, trend.toMonth) };
      for (const source of ['accounting', 'pos']) {
        const adapter = ADAPTERS[source];
        if (!adapter || !adapter.configured) { trendOut[source] = null; continue; }
        try {
          const h = makeHelpers(env, source);
          const series = await adapter.fetchMonthly(env, h, { ...base, ...trend });
          trendOut[source] = alignSeries(trendOut.months, series);
        } catch (err) { trendOut[source] = null; }
      }
    }
    /* OWNER DECISION 14 Oct 2026: Revenue = Square sales ex-GST after card fees
       (daily, as it happens). Xero revenue kept as revenueBooks for checking.
       If Square isn't available for a period, Revenue shows "—" (never Xero
       swapped in silently). */
    for (const k of ['cur', 'prev', 'yoy']) {
      const sl = periods[k];
      if (sl && sl.accounting) {
        sl.accounting.revenueBooks = sl.accounting.revenue;
        sl.accounting.revenue = (sl.pos && typeof sl.pos.sales === 'number') ? sl.pos.sales : null;
      }
    }
    /* OWNER DECISION 14 Oct 2026: labour (Wage %) = Connecteam timesheet pay for
       hours actually worked (super included in her Connecteam pay rates). Xero's
       interim labour figure is kept as wagesSuperBooks; never mixed. The rostering
       slot is cleared so the card doesn't also show it as a "projected" figure. */
    if (ADAPTERS.rostering.configured && env.ROSTERING_API_TOKEN) {
      for (const k of ['cur', 'prev', 'yoy']) {
        const sl = periods[k];
        if (sl && sl.accounting) {
          sl.accounting.wagesSuperBooks = sl.accounting.wagesSuper;
          const ros = sl.rostering;
          const xPre = sl.accounting.labourXeroPre || 0;   /* Xero labour before the Connecteam cutover */
          sl.accounting.wagesSuper = (ros && typeof ros.cost === 'number') ? xPre + ros.cost : null;
          /* kitchen / front-of-house split only exists for Connecteam days */
          const splitOk = ros && !xPre && typeof ros.kitchen === 'number';
          sl.accounting.wagesKitchen = splitOk ? ros.kitchen : null;
          sl.accounting.wagesFoh = splitOk ? ros.foh : null;
          sl.rostering = null;
        }
      }
      if (trendOut && trendOut.accounting) {
        trendOut.accounting.wagesSuperBooks = trendOut.accounting.wagesSuper;
        const ct = [];
        const xPre = trendOut.accounting.labourXeroPre || [];
        for (let i = 0; i < trendOut.months.length; i++) {
          const mo = trendOut.months[i];
          const pre = typeof xPre[i] === 'number' ? xPre[i] : null;
          if (mo + '-31' < LABOUR_CUTOVER) { ct.push(pre); continue; }   /* whole month before Connecteam */
          const v = await ctMonthCached(env, mo);
          ct.push(v ? (pre || 0) + v.cost : null);
        }
        trendOut.accounting.wagesSuper = ct;
      }
    }
    if (trendOut && trendOut.accounting) {
      trendOut.accounting.revenueBooks = trendOut.accounting.revenue;
      trendOut.accounting.revenue = (trendOut.pos && trendOut.pos.sales) ? trendOut.pos.sales : trendOut.months.map(() => null);
    }
    data = { generatedAt: new Date().toISOString(), periods: periods, trend: trendOut };
    if (env.TOKENS) {
      try { await env.TOKENS.put(cacheKey, JSON.stringify(data), { expirationTtl: METRICS_CACHE_TTL }); } catch (e) {}
    }
  }

  return json({
    generatedAt: data.generatedAt,
    protected: true,
    sources: { accounting: sAcc, pos: sPos, rostering: sRos },
    periods: data.periods,
    trend: data.trend
  });
}

function monthList(fromMonth, toMonth) {
  const out = [];
  let [y, m] = fromMonth.split('-').map(Number);
  const [ey, em] = toMonth.split('-').map(Number);
  while (y < ey || (y === ey && m <= em)) {
    out.push(y + '-' + String(m).padStart(2, '0'));
    m++; if (m > 12) { m = 1; y++; }
    if (out.length > 60) break;
  }
  return out;
}
/* Adapters return {months:[...], <field>:[...]} - align onto the requested grid. */
function alignSeries(months, series) {
  if (!series || !Array.isArray(series.months)) return null;
  const idx = {};
  series.months.forEach((mo, i) => { idx[mo] = i; });
  const out = {};
  Object.keys(series).forEach((k) => {
    if (k === 'months') return;
    out[k] = months.map((mo) => (mo in idx && series[k] ? (series[k][idx[mo]] ?? null) : null));
  });
  return out;
}

/* ============================================================================
   ROSTERING TOOL (built 21 Oct 2026)
   A separate page (/roster) for the café manager: half-hourly Square sales next
   to who was actually clocked in (Connecteam), so over- and under-rostering is
   easy to see. The staffing rules themselves live in roster.html (owner's rules,
   21 Oct 2026); this part only gathers the numbers, one Mon-Sun week at a time,
   and keeps them in KV so nothing is fetched twice. Nothing runs in the
   background - weeks are fetched only when someone opens the page.

   Per day we keep 15-minute slots from 06:00 to 16:30 (42 slots):
     sales[i] = net sales ex-GST, ex-tips, in cents, rung up in that slot
     foh[i] / kit[i] = average number of front-of-house / kitchen staff clocked
                       in during that slot (2.5 = two people, plus one for half)
   Square sales per payment are (amount ex-tip) / 1.1, then scaled so each day
   matches the dashboard's own Net Sales figure for that day when it has one.
   The manager sees hours and totals, never individual pay.
============================================================================ */
const RO_TZ = 'Australia/Melbourne';
const RO_FIRST_WEEK = '2026-09-21';      /* Connecteam timesheets start here */
const RO_SLOT0_HOUR = 6;                  /* slot 0 starts 06:00 */
const RO_SLOTS = 42;                      /* 15-min slots to 16:30 */
const RO_SLOT_MS = 15 * 60000;
const RO_SQ_MAX_PAGES = 40;               /* free plan allows 50 calls a request */

function roWeekDays(mon) { const a = []; for (let i = 0; i < 7; i++) a.push(addDay(mon, i)); return a; }
function roMs(t) {
  const v = (t && typeof t === 'object') ? (t.timestamp ?? t.time ?? t.value) : t;
  if (typeof v !== 'number' || !isFinite(v) || v <= 0) return null;
  return v < 1e12 ? v * 1000 : v;
}
/* Add the minutes of [a,b) (ms) that fall into each day's slots; returns hours outside the window. */
function roAddSpan(days, field, a, b, sign) {
  if (!(b > a)) return 0;
  let inside = 0;
  for (const d of Object.keys(days)) {
    const base = days[d]._base;
    const arr = days[d][field];
    for (let i = 0; i < RO_SLOTS; i++) {
      const s0 = base + i * RO_SLOT_MS, s1 = s0 + RO_SLOT_MS;
      const ov = Math.min(b, s1) - Math.max(a, s0);
      if (ov > 0) { arr[i] += sign * ov / RO_SLOT_MS; inside += ov; }
    }
  }
  return (b - a - inside) / 3600000;
}

async function roSquareWeek(env, mon, days) {
  if (!env.POS_API_TOKEN) return { ok: false, why: 'Square not connected' };
  const startIso = new Date(localToUtcMs(mon, 0, RO_TZ)).toISOString();
  const endIso = new Date(localToUtcMs(addDay(mon, 7), 0, RO_TZ)).toISOString();
  let cursor = null, pages = 0;
  const est = {};
  do {
    if (pages >= RO_SQ_MAX_PAGES) return { ok: false, why: 'Too many Square sales in one week to fetch in one go' };
    const q = new URLSearchParams({ begin_time: startIso, end_time: endIso, sort_order: 'ASC', limit: '100' });
    if (SQ_LOCATION_IDS.length === 1) q.set('location_id', SQ_LOCATION_IDS[0]);
    if (cursor) q.set('cursor', cursor);
    const j = await sqFetch(env, '/payments?' + q.toString());
    pages++;
    for (const p of (j.payments || [])) {
      if (p.status !== 'COMPLETED' || !p.created_at) continue;
      if (SQ_LOCATION_IDS.length > 1 && !SQ_LOCATION_IDS.includes(p.location_id)) continue;
      const ms = Date.parse(p.created_at);
      const pp = tzParts(ms, RO_TZ);
      const d = pp.year + '-' + pp.month + '-' + pp.day;
      if (!days[d]) continue;
      const c = Math.round(sqMoney(p.amount_money) / SQ_FEE_GST_DIVISOR);
      est[d] = (est[d] || 0) + c;
      const i = Math.floor((ms - days[d]._base) / RO_SLOT_MS);
      if (i >= 0 && i < RO_SLOTS) days[d].sales[i] += c; else days[d].salesOutside += c;
    }
    cursor = j.cursor || null;
  } while (cursor);
  /* line each day up with the dashboard's Net Sales (gift cards out, tips out) when it has that day */
  try {
    const cfg = await sqCfg(env);
    if (sqTzKey(cfg.tz) === RO_TZ && !(+cfg.roll)) {
      const cache = {};
      for (const d of Object.keys(days)) {
        const arr = await sqReadMonth(env, cfg.tz, 0, d.slice(0, 7), cache);
        const v = arr && arr[+d.slice(8) - 1];
        if (!Array.isArray(v) || !est[d]) continue;
        const target = (v[1] || 0) + (v[4] || 0);   /* as rung up, before refunds */
        const f = target / est[d];
        if (f > 0.8 && f < 1.25) {
          days[d].sales = days[d].sales.map((x) => Math.round(x * f));
          days[d].salesOutside = Math.round(days[d].salesOutside * f);
        }
      }
    }
  } catch (e) {}
  return { ok: true, pages };
}

/* Connecteam: who was clocked in when (time activities) + pay and hours per day (timesheet). */
async function roConnecteamWeek(env, mon, days) {
  if (!env.ROSTERING_API_TOKEN) return { ok: false, why: 'Connecteam not connected' };
  const sun = addDay(mon, 6);
  const clocks = (await ctClocks(env)).filter((c) => !c.isArchived);
  const names = await ctUserNames(env);
  const group = (uid) => (ctIsKitchen(names[uid]) ? 'kit' : 'foh');
  const diag = { clocks: clocks.length, users: 0, shifts: 0, breaks: 0, skipped: [], sample: null };
  const pay = { foh: 0, kit: 0, fohH: 0, kitH: 0, byDay: {} };
  /* timesheets first: what Connecteam actually counts as worked (hours per person per day) */
  const worked = {};
  for (const c of clocks) {
    const t = await ctFetch(env, '/time-clock/v1/time-clocks/' + c.id + '/timesheet?startDate=' + mon + '&endDate=' + sun);
    for (const u of ((t.data && t.data.users) || [])) {
      if (CT_EXCLUDE_USER_IDS.includes(u.userId)) continue;
      const g = group(u.userId);
      for (const d of (u.dailyRecords || [])) {
        let p = 0, h = 0;
        for (const it of (d.payItems || [])) {
          p += typeof it.totalPay === 'number' ? it.totalPay : 0;
          h += typeof it.hours === 'number' ? it.hours : 0;
        }
        pay[g] += p; pay[g + 'H'] += h;
        const dk = typeof d.date === 'string' ? d.date.slice(0, 10) : null;
        if (dk && days[dk]) { pay.byDay[dk] = pay.byDay[dk] || { foh: 0, kit: 0 }; pay.byDay[dk][g] += p; }
        if (dk) worked[u.userId + '|' + dk] = (worked[u.userId + '|' + dk] || 0) + h;
      }
    }
  }
  for (const c of clocks) {
    const j = await ctFetch(env, '/time-clock/v1/time-clocks/' + c.id + '/time-activities?startDate=' + mon + '&endDate=' + sun);
    const data = j.data || j;
    const list = data.timeActivitiesByUsers || data.users || data.timeActivities || [];
    if (!diag.sample) diag.sample = Object.keys(data).join(',') + (list[0] ? ' | ' + Object.keys(list[0]).join(',') : '');
    for (const u of list) {
      const uid = u.userId ?? u.id;
      if (CT_EXCLUDE_USER_IDS.includes(uid)) continue;
      diag.users++;
      const g = group(uid);
      /* Breaks only count inside that person's own shifts: each shift becomes the
         on-the-floor pieces (shift minus logged breaks). The staff count, the
         per-person columns and the hours all come from these same pieces, so
         they always agree (fixed 21 Oct 2026). */
      const brs = [];
      for (const br of (u.manualBreaks || u.breaks || [])) {
        const a = roMs(br.start), b = roMs(br.end);
        if (a == null || b == null || !(b > a)) continue;
        diag.breaks++;
        brs.push([a, b]);
      }
      brs.sort((x, y) => x[0] - y[0]);
      const hm = (ms) => { const q = tzParts(ms, RO_TZ); return q.hour + ':' + q.minute; };
      for (const sh of (u.shifts || [])) {
        const a = roMs(sh.start), b = roMs(sh.end);
        if (a == null || b == null || !(b > a)) continue;
        if (sh.isDeleted || sh.deleted || sh.isArchived || /delet|void|reject/i.test(String(sh.status || sh.state || ''))) { diag.skipped.push((names[uid] || uid) + ' (deleted)'); continue; }
        /* Owner, 28 Oct 2026: a clock-in deleted in Connecteam still came back here. Only count
           clock-ins on days where that person has hours on their Connecteam timesheet. */
        const q0 = tzParts(a, RO_TZ), dkey = q0.year + '-' + q0.month + '-' + q0.day;
        if (!(worked[uid + '|' + dkey] > 0)) { diag.skipped.push((names[uid] || uid) + ' ' + dkey); continue; }
        diag.shifts++;
        const pieces = [];
        let cur = a;
        const inBrk = [];
        for (const [x, y] of brs) {
          if (y <= cur || x >= b) continue;
          if (x > cur) pieces.push([cur, x]);
          inBrk.push([Math.max(x, a), Math.min(y, b)]);
          cur = Math.max(cur, y);
          if (cur >= b) break;
        }
        if (cur < b) pieces.push([cur, b]);
        let out = 0, ms = 0;
        for (const [x, y] of pieces) { out += roAddSpan(days, g, x, y, 1); ms += y - x; }
        const d0 = tzParts(a, RO_TZ); const dk = d0.year + '-' + d0.month + '-' + d0.day;
        if (days[dk]) {
          days[dk][g + 'Outside'] += out;
          /* who worked: names and times only, never pay */
          days[dk].people.push({ name: names[uid] || 'Unknown', g: g, in: hm(a), out: hm(b),
            pieces: pieces.map(([x, y]) => [hm(x), hm(y)]), brks: inBrk.map(([x, y]) => [hm(x), hm(y)]),
            brk: Math.round((b - a - ms) / 60000), h: Math.round(ms / 36000) / 100 });
        }
      }
    }
  }
  return { ok: true, diag, pay };
}

async function roBuildWeek(env, mon) {
  const days = {};
  for (const d of roWeekDays(mon)) {
    days[d] = { _base: localToUtcMs(d, RO_SLOT0_HOUR, RO_TZ), sales: new Array(RO_SLOTS).fill(0), salesOutside: 0,
      foh: new Array(RO_SLOTS).fill(0), kit: new Array(RO_SLOTS).fill(0), fohOutside: 0, kitOutside: 0, people: [] };
  }
  const sq = await roSquareWeek(env, mon, days);
  let ct;
  try { ct = await roConnecteamWeek(env, mon, days); } catch (e) { ct = { ok: false, why: 'Connecteam: ' + (e && e.message) }; }
  const r2 = (x) => Math.round(x * 100) / 100;
  const out = roWeekDays(mon).map((d) => {
    const x = days[d];
    const p = ct.ok && ct.pay.byDay[d];
    return { date: d, sales: x.sales, salesOutside: x.salesOutside, foh: x.foh.map(r2), kit: x.kit.map(r2),
      fohOutside: r2(x.fohOutside), kitOutside: r2(x.kitOutside),
      people: x.people.sort((p, q) => (p.in < q.in ? -1 : p.in > q.in ? 1 : 0)), pay: p ? { foh: r2(p.foh), kit: r2(p.kit) } : null };
  });
  return {
    week: mon, days: out, builtAt: new Date().toISOString(),
    square: sq.ok ? { ok: true } : { ok: false, why: sq.why },
    connecteam: ct.ok ? { ok: true, diag: ct.diag } : { ok: false, why: ct.why },
    labour: ct.ok ? { foh: r2(ct.pay.foh), kit: r2(ct.pay.kit), fohH: r2(ct.pay.fohH), kitH: r2(ct.pay.kitH) } : null
  };
}

async function roWeek(env, mon, force) {
  const key = 'ro4:wk:' + mon;   /* ro4 = clock-ins only where the timesheet has hours (deleted clock-ins dropped, 28 Oct 2026) */
  if (!force) {
    const raw = await env.TOKENS.get(key);
    if (raw) { try { return JSON.parse(raw); } catch (e) {} }
  }
  const w = await roBuildWeek(env, mon);
  if (w.square.ok && w.connecteam.ok) {
    /* timesheets get fixed up for a couple of weeks; recent weeks re-fetch after 6 hours */
    const recent = addDay(mon, 21) >= ctTodayMel();
    await env.TOKENS.put(key, JSON.stringify(w), recent ? { expirationTtl: 3600 } : undefined);   /* recent weeks: 1 h, so timesheet edits show up (was 6 h) */
  }
  return w;
}


/* ----------------------------------------------------------------------------
   PLAN A WEEK (21 Oct 2026): the roster scheduled in Connecteam (published and
   draft) for a coming week, costed from each person's own recent timesheet rate
   (weekday / Saturday / Sunday where known). Rates stay on the server; the page
   only gets per-day totals. Forecast (weekly net sales) and budget are kept in KV.
---------------------------------------------------------------------------- */
async function roRates(env) {
  const raw = await env.TOKENS.get('ro:rates');
  if (raw) { try { const c = JSON.parse(raw); if (c.at > Date.now() - 86400000) return c; } catch (e) {} }
  const to = addDay(ctTodayMel(), -1), from = addDay(to, -41);
  const acc = {};   /* uid -> { wd:[pay,h], sat:[..], sun:[..], all:[..] } */
  for (const c of (await ctClocks(env)).filter((x) => !x.isArchived)) {
    const t = await ctFetch(env, '/time-clock/v1/time-clocks/' + c.id + '/timesheet?startDate=' + from + '&endDate=' + to);
    for (const u of ((t.data && t.data.users) || [])) {
      const a = acc[u.userId] = acc[u.userId] || { wd: [0, 0], sat: [0, 0], sun: [0, 0], all: [0, 0] };
      for (const d of (u.dailyRecords || [])) {
        let p = 0, h = 0;
        for (const it of (d.payItems || [])) { p += typeof it.totalPay === 'number' ? it.totalPay : 0; h += typeof it.hours === 'number' ? it.hours : 0; }
        if (!(h > 0)) continue;
        const dow = typeof d.date === 'string' ? new Date(d.date.slice(0, 10) + 'T12:00:00Z').getUTCDay() : -1;
        const k = dow === 6 ? 'sat' : dow === 0 ? 'sun' : 'wd';
        a[k][0] += p; a[k][1] += h; a.all[0] += p; a.all[1] += h;
      }
    }
  }
  const out = { at: Date.now(), users: {} };
  for (const uid of Object.keys(acc)) {
    const a = acc[uid], r = {};
    for (const k of ['wd', 'sat', 'sun', 'all']) if (a[k][1] > 0) r[k] = a[k][0] / a[k][1];
    out.users[uid] = r;
  }
  await env.TOKENS.put('ro:rates', JSON.stringify(out));
  return out;
}
/* Current pay rates straight from Connecteam (GET /pay-rates/v1/pay-rates, needs the
   pay_rates.read scope on the API key). Returns { uid: { def: hourly, res: { jobId: hourly } } }
   using the latest rate effective on or before `onDate`; {} if not available. The response
   layout is read defensively (field names per Connecteam's pay-rates guide). */
function roNum(o, keys) { for (const k of keys) { const v = o && o[k]; if (typeof v === 'number' && isFinite(v)) return v; if (v && typeof v === 'object') { const n = roNum(v, ['amount', 'value', 'rate', 'hourlyRate']); if (n != null) return n; } } return null; }
async function roPayRates(env, from, to) {
  const out = {}, diag = { ok: false, users: 0, sample: '' };
  try {
    for (let off = 0; off < 5000; ) {
      const j = await ctFetch(env, '/pay-rates/v1/pay-rates?startDate=' + from + '&endDate=' + to + '&rateType=hourly&limit=500&offset=' + off);
      const d = j.data || j;
      const list = d.payRatesByUsers || d.payRates || d.users || d.items || (Array.isArray(d) ? d : []);   /* documented: data.payRatesByUsers[].payRate */
      if (!diag.sample) diag.sample = Object.keys(d).join(',') + (list[0] ? ' | ' + Object.keys(list[0]).join(',') : '');
      for (const it of list) {
        const uid = it.userId ?? (it.user && it.user.id);
        if (uid == null) continue;
        const entries = it.payRate ? (Array.isArray(it.payRate) ? it.payRate : [it.payRate]) : Array.isArray(it.payRates) ? it.payRates : Array.isArray(it.rates) ? it.rates : [it];
        let best = null;
        for (const e of entries) {
          const eff = String(e.effectiveDate || e.startDate || '0000-00-00').slice(0, 10);
          if (eff > to) continue;
          if (e.rateType && e.rateType !== 'hourly') continue;
          if (!best || eff >= best.eff) best = { eff, e };
        }
        if (!best) continue;
        const e = best.e, def = roNum(e, ['defaultRate', 'rate', 'amount', 'hourlyRate', 'value']);
        const res = {};
        for (const rr of (e.resourcesRates || e.resourceRates || [])) {
          const id = rr.resourceId ?? rr.jobId ?? rr.id;
          const v = (rr.isUsingDefaultRate || rr.useDefaultRate) ? def : roNum(rr, ['rate', 'amount', 'hourlyRate', 'value']);
          if (id != null && v != null) res[id] = v;
        }
        if ((def != null || Object.keys(res).length) && (!out[uid] || best.eff >= out[uid].eff)) out[uid] = { def, res, eff: best.eff };
      }
      const pg = j.paging || d.paging;
      if (list.length < 500 || !(pg && pg.offset)) break;
      off = pg.offset;
    }
    diag.users = Object.keys(out).length;
    diag.ok = diag.users > 0;
  } catch (e) { diag.error = (e && e.message) || 'failed'; }
  return { rates: out, diag };
}
/* Unpaid break minutes scheduled on a shift (Connecteam only deducts breaks that are on the shift). */
function roShiftUnpaidMin(sh) {
  let m = 0;
  for (const b of (sh.breaks || sh.shiftBreaks || [])) {
    if (b.isPaid === true || b.type === 'paid' || b.paid === true) continue;
    const d = typeof b.duration === 'number' ? b.duration : typeof b.durationMinutes === 'number' ? b.durationMinutes : typeof b.durationInMinutes === 'number' ? b.durationInMinutes : null;
    if (d != null) { m += d > 1000 ? d / 60 : d; continue; }   /* seconds vs minutes */
    const a = roMs(b.startTime ?? b.start), e = roMs(b.endTime ?? b.end);
    if (a != null && e != null && e > a) m += (e - a) / 60000;
  }
  return m;
}
/* Weekend loadings on base pay rates (owner, 21 Oct 2026): casuals - everyone except Tyler and
   Michael - are x1.2 on Saturday and Sunday (levels 1-2); Hattie (level 3) is x1.2 Saturday and
   x1.4 Sunday; Tyler and Michael are on base rate. Public holidays (x2) not applied yet. */
function roWeekendLoading(name, wk) {
  const first = String(name || '').trim().split(/\s+/)[0].toLowerCase();
  if (first === 'tyler' || first === 'michael') return 1;
  if (first === 'hattie' && wk === 'sun') return 1.4;
  return 1.2;
}
async function roScheduled(env, mon, detail) {
  const sj = await ctFetch(env, '/scheduler/v1/schedulers');
  const scheds = ((sj.data && (sj.data.schedulers || sj.data)) || []).filter((x) => x && !x.isArchived);
  const names = await ctUserNames(env);
  const rates = await roRates(env);
  const pr = await roPayRates(env, mon, addDay(mon, 6));
  const startS = Math.floor(localToUtcMs(mon, 0, RO_TZ) / 1000), endS = Math.floor(localToUtcMs(addDay(mon, 7), 0, RO_TZ) / 1000);
  const days = {};
  for (const d of roWeekDays(mon)) days[d] = { date: d, shifts: [], cost: { foh: 0, kit: 0 }, unpriced: 0 };
  const diag = { schedulers: scheds.length, shifts: 0, fromRates: 0, fromHistory: 0, payRates: null, shiftKeys: '', sample: scheds[0] ? Object.keys(scheds[0]).join(',') : Object.keys(sj.data || sj).join(',') };
  /* average rate per group as a fallback for anyone without recent timesheets */
  const grp = { foh: [0, 0], kit: [0, 0] };
  for (const uid of Object.keys(rates.users)) { const r = rates.users[uid].all; if (r) { const g = ctIsKitchen(names[uid]) ? 'kit' : 'foh'; grp[g][0] += r; grp[g][1]++; } }
  const avg = { foh: grp.foh[1] ? grp.foh[0] / grp.foh[1] : 0, kit: grp.kit[1] ? grp.kit[0] / grp.kit[1] : 0 };
  /* Weekend loadings (owner 21 Oct 2026: Connecteam showed $6,549.23 FOH vs $6,258 at base rates).
     Each person's own Saturday / Sunday loading = their average pay per hour on that day ÷ their
     weekday average over the last 6 weeks (timesheets already have Connecteam's pay rules applied).
     People without enough history use the middle loading of their group. */
  const ratios = { foh: { sat: [], sun: [] }, kit: { sat: [], sun: [] } };
  const mult = {};
  for (const uid of Object.keys(rates.users)) {
    const u = rates.users[uid], g = ctIsKitchen(names[uid]) ? 'kit' : 'foh';
    mult[uid] = {};
    for (const k of ['sat', 'sun']) {
      if (u.wd > 0 && u[k] > 0) { const q = u[k] / u.wd; if (q >= 0.95 && q <= 2.6) { mult[uid][k] = q; ratios[g][k].push(q); } }
    }
  }
  const med = (a) => { if (!a.length) return null; const b = a.slice().sort((x, y) => x - y); const m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };
  const gmult = { foh: { sat: med(ratios.foh.sat) || 1, sun: med(ratios.foh.sun) || 1 }, kit: { sat: med(ratios.kit.sat) || med(ratios.foh.sat) || 1, sun: med(ratios.kit.sun) || med(ratios.foh.sun) || 1 } };
  diag.weekendLoading = { foh: gmult.foh, kit: gmult.kit };
  for (const sc of scheds) {
    const sid = sc.schedulerId ?? sc.id;
    for (let off = 0; off < 3000; ) {
      const j = await ctFetch(env, '/scheduler/v1/schedulers/' + sid + '/shifts?startTime=' + startS + '&endTime=' + endS + '&limit=500&offset=' + off);
      const list = (j.data && j.data.shifts) || [];
      for (const sh of list) {
        if (!diag.shiftKeys) diag.shiftKeys = Object.keys(sh).join(',');
        const a = roMs(sh.startTime), b = roMs(sh.endTime);
        if (a == null || b == null || !(b > a)) continue;
        const p0 = tzParts(a, RO_TZ), dk = p0.year + '-' + p0.month + '-' + p0.day;
        if (!days[dk]) continue;
        const users = Array.isArray(sh.assignedUserIds) && sh.assignedUserIds.length ? sh.assignedUserIds : [null];
        for (const uid of users) {
          diag.shifts++;
          const nm = uid == null ? 'Open shift' : (names[uid] || 'Unknown');
          const g = ctIsKitchen(nm) ? 'kit' : 'foh';
          /* match Connecteam: only breaks scheduled on the shift are unpaid (owner saw $6,549 in Connecteam vs $6,419 here, 21 Oct 2026) */
          const brkMin = roShiftUnpaidMin(sh);
          const hrsPaid = (b - a) / 3600000 - brkMin / 60;
          const dow = new Date(dk + 'T12:00:00Z').getUTCDay();
          const cr = uid != null && pr.rates[uid];
          const base = cr ? ((sh.jobId != null && cr.res[sh.jobId] != null) ? cr.res[sh.jobId] : cr.def) : null;
          const wk = dow === 6 ? 'sat' : dow === 0 ? 'sun' : null;
          const load = wk ? roWeekendLoading(nm, wk) : 1;
          const crate = base != null ? base * load : null;
          const r = crate != null ? crate : (uid != null && rates.users[uid] ? (rates.users[uid][dow === 6 ? 'sat' : dow === 0 ? 'sun' : 'wd'] || rates.users[uid].all) : null);
          if (crate != null) diag.fromRates++; else if (r != null) diag.fromHistory++;
          if (r == null) days[dk].unpriced++;
          days[dk].cost[g] += hrsPaid * (r != null ? r : avg[g]);
          if (detail) detail.push({ day: dk, name: nm, g: g, start: tzParts(a, RO_TZ).hour + ':' + tzParts(a, RO_TZ).minute, end: tzParts(b, RO_TZ).hour + ':' + tzParts(b, RO_TZ).minute,
            hours: Math.round(hrsPaid * 100) / 100, brk: Math.round(brkMin), rate: r != null ? r : avg[g], src: crate != null ? 'Connecteam pay rate' + (sh.jobId != null && cr.res[sh.jobId] != null ? ' (job)' : '') + (load !== 1 ? ' \u00d7 ' + load.toFixed(2) + ' ' + wk : '') : (r != null ? 'recent average' : 'group average'),
            cost: Math.round(hrsPaid * (r != null ? r : avg[g]) * 100) / 100, published: sh.isPublished !== false, raw: JSON.stringify(sh).slice(0, 400) });
          const q = tzParts(b, RO_TZ), hm = (x) => x.hour + ':' + x.minute;
          days[dk].shifts.push({ name: nm, g: g, in: hm(p0), out: hm(q), brk: Math.round(brkMin), published: sh.isPublished !== false, open: uid == null || !!sh.isOpenShift });
        }
      }
      if (list.length < 500) break;
      off += 500;
    }
  }
  const out = roWeekDays(mon).map((d) => {
    const x = days[d];
    x.cost = { foh: Math.round(x.cost.foh), kit: Math.round(x.cost.kit) };
    x.shifts.sort((p, q) => (p.in < q.in ? -1 : p.in > q.in ? 1 : 0));
    return x;
  });
  diag.payRates = pr.diag;
  return { week: mon, days: out, diag: diag, builtAt: new Date().toISOString() };
}
/* Forecast vs actual sales (owner, 4 Dec 2026): the last n completed Mon-Sun weeks plus this
   week up to yesterday. Actual = Square "Net Sales" ex GST per day (sq4 cache, v[1], before
   card fees - the same basis as the forecast file). Forecast = a weekly figure typed on the
   Wages page wins, else the forecast file's daily figures. Missing cache days (a few) are
   fetched live from Square. */
async function roForecastActual(env, n, refresh) {
  const cfg = await sqCfg(env);
  const tz = cfg.tz, roll = +cfg.roll || 0;
  const today = tradingDay(Date.now(), tz, roll);
  const dow = (new Date(today + 'T12:00:00Z').getUTCDay() + 6) % 7;
  const thisMon = addDay(today, -dow);
  const first = addDay(thisMon, -7 * n);
  const last = addDay(today, -1);
  const ck = 'fva:' + first + ':' + last;
  if (!refresh) { try { const c = JSON.parse(await env.TOKENS.get(ck)); if (c && c.weeks) return c; } catch (e) {} }
  const cache = {}, actual = {}, missing = [];
  for (let d = first; d <= last; d = addDay(d, 1)) {
    const arr = await sqReadMonth(env, tz, roll, d.slice(0, 7), cache);
    const v = arr[+d.slice(8) - 1];
    if (Array.isArray(v)) actual[d] = (v[1] || 0) / 100; else missing.push(d);
  }
  if (missing.length && missing.length <= 10 && env.POS_API_TOKEN) {
    const runs = [];
    for (const d of missing) { const l = runs[runs.length - 1]; if (l && addDay(l[1], 1) === d) l[1] = d; else runs.push([d, d]); }
    for (const [a, b] of runs) {
      const r = await sqCountDays(env, a, b, tz, roll, 14, 'ASC');
      if (!r.complete) continue;
      for (const [d, v] of Object.entries(r.byDay)) actual[d] = (v[1] || 0) / 100;
      for (let d = a; d <= b; d = addDay(d, 1)) if (actual[d] == null && r.byDay[d] == null) actual[d] = 0;   /* closed / no sales */
      await sqStoreDays(env, tz, roll, Object.entries(r.byDay), today, cache);
    }
  }
  const st = await roSettings(env), file = st.file || { daily: {} };
  const weeks = [];
  for (let w = first; w <= thisMon; w = addDay(w, 7)) {
    const days = [];
    for (let i = 0; i < 7; i++) {
      const d = addDay(w, i);
      if (d > last) break;
      days.push({ date: d, forecast: file.daily[d] != null ? file.daily[d] : null, actual: actual[d] != null ? Math.round(actual[d] * 100) / 100 : null });
    }
    if (!days.length) continue;
    const full = days.length === 7, typed = st.forecast[w];
    const fileOk = days.every((x) => x.forecast != null);
    const fileSum = fileOk ? days.reduce((t, x) => t + x.forecast, 0) : null;
    /* typed weekly figure covers the whole week; for a part week it is used only if no file figures */
    let fc = null, src = null;
    if (typed != null && full) { fc = typed; src = 'typed'; }
    else if (fileSum != null) { fc = fileSum; src = 'file'; }
    else if (typed != null) { fc = typed * days.length / 7; src = 'typed-part'; }
    const actOk = days.every((x) => x.actual != null);
    weeks.push({ week: w, full, days, forecast: fc == null ? null : Math.round(fc * 100) / 100, source: src,
      actual: actOk ? Math.round(days.reduce((t, x) => t + x.actual, 0) * 100) / 100 : null });
  }
  const out = { weeks, today, builtAt: new Date().toISOString() };
  if (weeks.every((w) => w.actual != null)) await env.TOKENS.put(ck, JSON.stringify(out), { expirationTtl: 3600 });
  return out;
}
async function roSettings(env) {
  let st = {};
  try { st = JSON.parse(await env.TOKENS.get('ro:settings')) || {}; } catch (e) {}
  st.forecast = st.forecast || {};
  if (!st.seeded) { st.forecast['2026-10-26'] = 26000; st.seeded = true; }   /* owner, 21 Oct 2026: $26,000 net for w/c 26 Oct */
  st.budget = st.budget || {};
  /* owner, 21 Oct 2026: front-of-house wages as % of net sales - normal weeks 24%, school holidays 21%, summer holidays 20% */
  if (!st.budget.foh) st.budget.foh = { normal: 24, school: 21, summer: 20 };
  if (st.budget.weekCap === undefined) st.budget.weekCap = null;
  st.weekType = st.weekType || {};
  st.file = forecastFile;   /* owner's forecast + wages budget file (read-only, not stored in KV) */
  return st;
}


/* Owner-only check page: every scheduled shift with hours, break, rate and cost, to compare with Connecteam. */
async function rosterCostCheckPage(env, url) {
  const esc = (x) => String(x == null ? '' : x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  let mon = url.searchParams.get('start') || '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(mon)) { const t = ctTodayMel(); mon = addDay(t, -((new Date(t + 'T12:00:00Z').getUTCDay() + 6) % 7) + 7); }
  const det = [];
  let body;
  try {
    const r = await roScheduled(env, mon, det);
    const tot = det.reduce((t, x) => t + x.cost, 0), hrs = det.reduce((t, x) => t + x.hours, 0);
    body = '<h1>Roster cost check</h1><p>Week starting ' + esc(mon) + ' · ' + det.length + ' shifts · ' + hrs.toFixed(2) + ' paid hours · <b>$' + tot.toFixed(2) + '</b></p>'
      + '<p class="m">Weekend loadings: casuals \u00d71.2 Sat and Sun; Hattie \u00d71.4 Sun; Tyler and Michael base rate.<br>Pay rates from Connecteam: ' + esc(JSON.stringify(r.diag.payRates)) + '<br>Shift fields: ' + esc(r.diag.shiftKeys) + '</p>'
      + '<table><tr><th>Day</th><th>Name</th><th>Shift</th><th>Break</th><th>Paid h</th><th>Rate</th><th>From</th><th>Cost</th></tr>'
      + det.map((x) => '<tr><td>' + esc(x.day.slice(5)) + '</td><td>' + esc(x.name) + (x.published ? '' : ' (draft)') + '</td><td>' + esc(x.start + '–' + x.end) + '</td><td>' + (x.brk || '') + '</td><td>' + x.hours.toFixed(2) + '</td><td>$' + Number(x.rate).toFixed(2) + '</td><td>' + esc(x.src) + '</td><td>$' + x.cost.toFixed(2) + '</td></tr>').join('')
      + '</table><details><summary>Raw shift data (first 400 characters each)</summary><pre>' + det.map((x) => esc(x.raw)).join('\n') + '</pre></details>';
  } catch (e) { body = '<h1>Couldn’t read the roster</h1><p>' + esc(e.message) + '</p>'; }
  return htmlResponse('<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Roster cost check</title><style>body{margin:0;padding:1rem;background:#FDF7EE;font-family:system-ui,sans-serif;color:#2A2420}h1{font-size:20px}p{font-size:14px}.m{font-size:12px;color:#8C8075;word-break:break-all}table{border-collapse:collapse;font-size:13px;width:100%}td,th{padding:5px 4px;border-bottom:1px solid rgba(0,0,0,.08);text-align:left;white-space:nowrap}pre{font-size:11px;white-space:pre-wrap;word-break:break-all}</style></head><body>' + body + '</body></html>');
}
/* --- manager password (separate from the owner's dashboard password) --- */
async function roManagerLoggedIn(request, env) {
  return await validSession(env, getCookie(request, 'rs_session'), 'r1');
}
async function roLoginPage(env, team) {
  const set = !!(await env.TOKENS.get('sys:roster_pass_hash'));
  return '<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Bainz rostering</title>'
    + '<link href="https://fonts.googleapis.com/css2?family=Khand:wght@600;700&family=DM+Sans:wght@400;500&display=swap" rel="stylesheet">'
    + '<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#FDF7EE;font-family:"DM Sans",sans-serif;color:#2A2420}'
    + '.box{width:90%;max-width:360px;background:#FFFBF5;border:1px solid rgba(107,26,26,.12);border-radius:16px;padding:2rem 1.75rem}'
    + 'h1{font-family:"Khand",sans-serif;font-size:30px;color:#6B1A1A;margin:0 0 .4rem}p{font-size:14px;color:#8C8075;line-height:1.6;margin:0 0 1.2rem}'
    + 'input{width:100%;font:inherit;font-size:15px;padding:12px 14px;border:1px solid rgba(13,13,13,.14);border-radius:10px;box-sizing:border-box}'
    + 'button{margin-top:12px;width:100%;font:inherit;font-weight:500;font-size:15px;padding:12px;border:0;border-radius:10px;background:#6B1A1A;color:#FDF7EE;cursor:pointer}.err{color:#6B1A1A;font-size:13px;min-height:1.2em;margin-top:8px}</style></head><body><div class="box">'
    + '<h1>' + (team ? 'Bainz team' : 'Bainz rostering') + '</h1>'
    + (set
      ? '<p>' + (team ? 'Enter the manager password for Wages and New staff.' : 'Enter the rostering password.') + '</p><input id="p" type="password" autocomplete="current-password"><button id="b">Sign in</button><div class="err" id="e"></div>'
        + '<script>function go(){fetch("/api/roster/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({passcode:document.getElementById("p").value})}).then(function(r){if(r.ok)location.reload();else document.getElementById("e").textContent="That password didn’t work.";});}'
        + 'document.getElementById("b").onclick=go;document.getElementById("p").onkeydown=function(e){if(e.key==="Enter")go();};</script>'
      : '<p>No manager password has been set yet. Linda sets it on the Wages page while signed in to the dashboard.</p>')
    + '</div></body></html>';
}

async function rosterRoute(env, request, url, path, ownerIn) {
  const managerIn = ownerIn ? false : await roManagerLoggedIn(request, env);
  const allowed = ownerIn || managerIn;
  if (path === '/roster') return htmlResponse(allowed ? rosterHtml : await roLoginPage(env));
  if (path === '/api/roster/login' && request.method === 'POST') {
    const stored = await env.TOKENS.get('sys:roster_pass_hash');
    let body; try { body = await request.json(); } catch (e) { return json({ ok: false }, 400); }
    const pass = String((body && body.passcode) || '');
    const dot = stored ? stored.indexOf('.') : -1;
    if (!stored || !timingSafeEqual(await pbkdf2B64(pass, stored.slice(0, dot)), stored.slice(dot + 1))) return json({ ok: false }, 401);
    const token = await makeSession(env, 'r1');
    return new Response('{"ok":true}', { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Set-Cookie': 'rs_session=' + encodeURIComponent(token) + '; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=' + SESSION_TTL } });
  }
  if (path === '/api/roster/logout' && request.method === 'POST') {
    return new Response('{"ok":true}', { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Set-Cookie': 'rs_session=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0' } });
  }
  if (!allowed) return json({ error: 'auth' }, 401);
  if (path === '/api/roster/me' && request.method === 'GET') {
    return json({ owner: !!ownerIn, managerPasswordSet: !!(await env.TOKENS.get('sys:roster_pass_hash')), firstWeek: RO_FIRST_WEEK, today: ctTodayMel() });
  }
  if (path === '/api/roster/password' && request.method === 'POST') {
    if (!ownerIn) return json({ ok: false }, 403);
    let body; try { body = await request.json(); } catch (e) { return json({ ok: false }, 400); }
    const pass = String((body && body.passcode) || '');
    if (pass.length < 6) return json({ ok: false, error: 'too_short' }, 400);
    const saltB = new Uint8Array(16); crypto.getRandomValues(saltB);
    const saltHex = Array.from(saltB).map((x) => x.toString(16).padStart(2, '0')).join('');
    await env.TOKENS.put('sys:roster_pass_hash', saltHex + '.' + (await pbkdf2B64(pass, saltHex)));
    return json({ ok: true });
  }
  if (path === '/api/roster/settings' && request.method === 'GET') return json(await roSettings(env));
  if (path === '/api/roster/settings' && request.method === 'POST') {
    let body; try { body = await request.json(); } catch (e) { return json({ ok: false }, 400); }
    const st = await roSettings(env);
    const num = (v) => (v === '' || v == null) ? null : (isFinite(+v) && +v >= 0 ? +v : undefined);
    if (body.forecast && typeof body.forecast === 'object') {   /* manager and owner can enter forecasts */
      for (const [wk, v] of Object.entries(body.forecast)) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(wk) || new Date(wk + 'T12:00:00Z').getUTCDay() !== 1) continue;
        const n = num(v); if (n === undefined) continue;
        if (n == null) delete st.forecast[wk]; else st.forecast[wk] = Math.round(n);
      }
    }
    if (body.weekType && typeof body.weekType === 'object') {
      for (const [wk, v] of Object.entries(body.weekType)) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(wk)) continue;
        if (['normal', 'school', 'summer'].includes(v)) st.weekType[wk] = v;
      }
    }
    if (body.budget && ownerIn) {   /* budget: owner only */
      const c = num(body.budget.weekCap);
      if (c !== undefined) st.budget.weekCap = c;
      if (body.budget.foh) for (const k of ['normal', 'school', 'summer']) { const v = num(body.budget.foh[k]); if (v !== undefined && v != null) st.budget.foh[k] = v; }
    }
    const file = st.file; delete st.file;
    await env.TOKENS.put('ro:settings', JSON.stringify(st));
    st.file = file;
    return json(st);
  }
  if (path === '/api/roster/scheduled' && request.method === 'GET') {
    const mon = url.searchParams.get('start') || '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(mon) || new Date(mon + 'T12:00:00Z').getUTCDay() !== 1) return json({ error: 'bad week' }, 400);
    if (!env.ROSTERING_API_TOKEN) return json({ error: 'Connecteam not connected' }, 400);
    try { return json(await roScheduled(env, mon)); }
    catch (e) { return json({ error: 'Connecteam: ' + ((e && e.message) || 'failed') }, 502); }
  }
  if (path === '/api/roster/forecast-actual' && request.method === 'GET') {   /* owner, 4 Dec 2026 */
    const n = Math.max(1, Math.min(12, +url.searchParams.get('weeks') || 5));
    try { return json(await roForecastActual(env, n, url.searchParams.get('refresh') === '1')); }
    catch (e) { return json({ error: (e && e.message) || 'failed' }, 502); }
  }
  if (path === '/api/roster/week' && request.method === 'GET') {
    const mon = url.searchParams.get('start') || '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(mon) || new Date(mon + 'T12:00:00Z').getUTCDay() !== 1 || mon < RO_FIRST_WEEK) return json({ error: 'bad week' }, 400);
    if (addDay(mon, 6) >= ctTodayMel()) return json({ error: 'week not finished' }, 400);
    try {
      return json(await roWeek(env, mon, url.searchParams.get('refresh') === '1'));   /* owner or manager can refresh (28 Oct 2026) */
    } catch (e) {
      return json({ error: (e && e.message) || 'failed' }, 502);
    }
  }
  return json({ error: 'not found' }, 404);
}

/* ----------------------------------------------------------------------------
   New starter onboarding (28 Oct 2026)
   OWNER DECISIONS (Linda, 28 Oct 2026):
   - Each new starter gets their own link (/join/<code>) made on /staff, with
     their role (front of house or kitchen). RSA question shows for FOH only.
   - On submit: a DRAFT-READY employee is created in Xero Payroll AU:
     EMPLOYEE, SALARYANDWAGES (WORKINGHOLIDAYMAKER for 417/462), CASUAL,
     weekly pay calendar, ordinary earnings rate "Weekday rate", regular tax
     scale (foreign / WHM scales where they apply), start date = 14 days
     before the form was sent, classification and employee group empty,
     leave / payslip / pay template left alone. Bank: statement text
     "BAINZ WAGES", remainder account. Super fund matched or added by USI.
   - Holiday group (Victoria) and emergency contact are not in Xero's API:
     Linda sets the holiday group by hand; the emergency contact is in Drive.
   - Everything (record as a Google Doc, signature, ID, visa, certificates)
     goes to Google Drive > "Bainz Staff Records" > "Surname, First name".
     TFN and bank number are masked in Drive when Xero has them; if Xero
     fails they are written in full so Linda can enter them by hand.
   - Nothing sensitive is kept in Cloudflare: KV holds only the link, name,
     role and the Xero / Drive outcome.
---------------------------------------------------------------------------- */
const PAYROLL_API = 'https://api.xero.com/payroll.xro/1.0';
const GAPI = 'https://www.googleapis.com';
const OB_ROOT_NAME = 'Bainz Staff Records';
const OB_LINK_DAYS = 30;
const OB_STATEMENT = 'BAINZ WAGES';
const OB_NOTIFY = 'hello@bainz.au';   /* completion emails go here (owner, 28 Oct 2026) */
/* USI: 3 letters + 4 digits + 2 letters (e.g. HOS0100AU), or the fund's 11-digit ABN + 3 digits */
const OB_USI = /^([A-Za-z]{3}\d{4}[A-Za-z]{2}|\d{14})$/;
const OB_DOCS = {
  fwis: { title: 'Fair Work Information Statement', url: 'https://www.fairwork.gov.au/sites/default/files/migration/724/Fair-Work-Information-Statement.pdf' },
  ceis: { title: 'Casual Employment Information Statement', url: 'https://www.fairwork.gov.au/sites/default/files/migration/724/casual-employment-information-statement.pdf' },
  ohs: { title: 'Bainz OHS induction (in the form)', url: '' },
  true: { title: 'Tax file number declaration: the information given is true and correct', url: '' },
  contract: { title: 'Read the employment agreement and agreed to sign it electronically', url: '' }
};

function obCode() {
  const a = new Uint8Array(18); crypto.getRandomValues(a);
  return btoa(String.fromCharCode.apply(null, a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function obEsc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
function obMelDate(d) { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Melbourne', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d); }
function obMelStamp(d) { return new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Melbourne', dateStyle: 'long', timeStyle: 'short' }).format(d); }
function obTfnValid(t) {
  t = String(t || '').replace(/\D/g, '');
  if (!/^\d{8,9}$/.test(t)) return false;
  const w = t.length === 9 ? [1, 4, 3, 7, 5, 8, 6, 9, 10] : [10, 7, 8, 4, 6, 3, 5, 1];
  return t.split('').reduce((s, d, i) => s + Number(d) * w[i], 0) % 11 === 0;
}

/* fetch with the stored OAuth token for a source, one forced refresh on 401 */
async function obAuthed(env, source, url, init) {
  const go = async () => {
    const h = new Headers((init && init.headers) || {});
    h.set('Authorization', 'Bearer ' + await getValidAccessToken(env, source));
    return fetch(url, { ...(init || {}), headers: h });
  };
  let r = await go();
  if (r.status === 401) {
    const t = await getTokens(env, source);
    if (t) { t.expires_at = 0; await saveTokens(env, source, t); }
    r = await go();
  }
  return r;
}

/* ---- Xero Payroll AU ---- */
function obXeroMsg(b, status) {
  const msgs = [];
  const walk = (o) => {
    if (!o || typeof o !== 'object') return;
    if (Array.isArray(o)) { o.forEach(walk); return; }
    if (Array.isArray(o.ValidationErrors)) o.ValidationErrors.forEach((v) => { if (v && v.Message) msgs.push(String(v.Message)); });
    for (const k of Object.keys(o)) if (k !== 'ValidationErrors') walk(o[k]);
  };
  walk(b);
  if (!msgs.length && b && typeof b.Message === 'string') msgs.push(b.Message);
  if (!msgs.length && b && typeof b.Detail === 'string') msgs.push(b.Detail);
  return ([...new Set(msgs)].join(' · ') || ('Xero said no (' + status + ')')).slice(0, 400);
}
async function obXpay(env, tenantId, path, init) {
  const headers = { 'xero-tenant-id': tenantId, 'Accept': 'application/json' };
  if (init && init.body) headers['Content-Type'] = 'application/json';
  /* 28 Oct 2026: Xero sometimes answers 503/502/504/429 for a moment; retry
     twice (after ~1.5 s and ~4 s) before giving up. */
  let r;
  for (let attempt = 0; attempt < 3; attempt++) {
    r = await obAuthed(env, 'accounting', PAYROLL_API + path, { ...(init || {}), headers });
    if (![429, 502, 503, 504].includes(r.status) || attempt === 2) break;
    await new Promise((res) => setTimeout(res, attempt === 0 ? 1500 : 4000));
  }
  const text = await r.text();
  let b = null; try { b = JSON.parse(text); } catch (e) {}
  if (!r.ok) { const e = new Error(obXeroMsg(b, r.status)); e.status = r.status; throw e; }
  return b || {};
}
function obXDate(ymd) { return ymd + 'T00:00:00'; }

function obTaxDecl(t, tfn) {
  const whm = t.residency === 'WORKINGHOLIDAYMAKER';
  const foreign = t.residency === 'FOREIGNRESIDENT';
  const tax = {
    EmploymentBasis: 'CASUAL',
    TaxScaleType: whm ? 'WORKINGHOLIDAYMAKER' : foreign ? 'FOREIGN' : 'REGULAR',
    TaxFreeThresholdClaimed: !whm && !foreign && !!t.claimTaxFreeThreshold,
    HasLoanOrStudentDebt: !!t.studyTrainingLoan,
    TaxFileNumber: String(tfn).replace(/\D/g, '')
  };
  if (!whm) { tax.ResidencyStatus = foreign ? 'FOREIGNRESIDENT' : 'AUSTRALIANRESIDENT'; tax.AustralianResidentForTaxPurposes = !foreign; }
  return { tax, incomeType: whm ? 'WORKINGHOLIDAYMAKER' : 'SALARYANDWAGES', country: whm ? t.countryOfResidence : '' };
}

/* Follow-up emails for a missing TFN and/or super fund (13 Dec 2026) */
function obFollowSubject(needTfn, needSuper) {
  return needTfn && needSuper ? 'Bainz: send your tax file number and super fund when you have them'
    : needTfn ? 'Bainz: add your tax file number when it arrives' : 'Bainz: send us your super fund details';
}
function obFollowEmail(firstName, link, needTfn, needSuper, kind) {
  const btn = needTfn && needSuper ? 'Add my tax file number and super' : needTfn ? 'Add my tax file number' : 'Add my super fund';
  let body = '';
  if (kind === 'start') {
    body = '<p>Thanks for sending your new starter form.</p>'
      + (needTfn ? '<p><b>Tax file number:</b> as soon as it arrives from the ATO, open the link below and fill in your tax file number declaration. It takes 2 minutes. Please do it <b>within 28 days of starting</b>. Until we have your number, tax law means we have to take tax at the top rate from your pay.</p>' : '')
      + (needSuper ? '<p><b>Super:</b> ' + (needTfn ? 'once you have your tax file number, ' : '') + 'open a super account (free, about 10 minutes on the fund’s website; Hostplus is the industry fund for hospitality) and send us your fund name, USI and member number with the same link, <b>within 14 days</b>' + (needTfn ? ' of getting your tax file number' : '') + '.</p>' : '');
  } else if (kind === 'super14') {
    body = '<p>Thanks for sending your tax file number. Now please open a super account (free, about 10 minutes on the fund’s website; Hostplus is the industry fund for hospitality) and send us your fund details <b>within 14 days</b>, using the same link.</p>';
  } else {
    body = needTfn
      ? '<p>It’s been 28 days since you started and we haven’t received your tax file number yet. Until we have it, tax law means we have to take tax at the top rate from your pay. If it has arrived, please send it now.</p>' + (needSuper ? '<p>Remember to send your super fund details too, within 14 days of getting your tax file number.</p>' : '')
      : '<p>Your 14 days to send us your super fund details are up and we haven’t received them yet. Please open a super account if you haven’t already and send us the details now. It takes 2 minutes.</p>';
  }
  return '<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#6B1A1A;background:#FDF7EE;padding:24px">'
    + '<p style="font-size:22px;font-weight:bold;margin:0 0 16px">Bainz.</p>'
    + '<p>Hi ' + obEsc(firstName || '') + ',</p>' + body
    + '<p style="margin:24px 0"><a href="' + link + '" style="background:#6B1A1A;color:#FDF7EE;padding:12px 22px;border-radius:999px;text-decoration:none;font-weight:bold">' + btn + '</a></p>'
    + '<p style="font-size:13px">Or copy this link: ' + link + '<br>Keep this email. The link is just for you.</p>'
    + (kind === 'reminder' ? '<p>Still waiting on something? Just let Linda know.</p>' : '')
    + '<p>Thanks!<br>Linda<br>Bainz · 4 Baines Crescent, Torquay</p></div>';
}

/* The later TFN declaration (/tfn/<code>) for someone who had applied for one.
   13 Dec 2026: the same link also takes the super fund of an under 18 who had
   none yet. Old links (before this) have no needTfn/needSuper: TFN only. */
async function obTfnSubmit(env, request, code) {
  const link = await env.TOKENS.get('tfnlink:' + code, 'json');
  if (!link) return json({ ok: false, error: 'This link has expired. Ask Linda for a new one.' }, 410);
  if (link.status === 'done') return json({ ok: false, error: 'This has already been sent. Ask Linda if something needs changing.' }, 409);
  const needTfn = link.needTfn !== false, needSuper = !!link.needSuper;
  let form; try { form = await request.formData(); } catch (e) { return json({ ok: false, error: 'The form did not arrive in one piece. Try again.' }, 400); }
  let t; try { t = JSON.parse(String(form.get('data') || '')); } catch (e) { return json({ ok: false, error: 'The form did not arrive in one piece. Try again.' }, 400); }
  const bad = [];
  if (needTfn) {
    if (!obTfnValid(t.tfn)) bad.push('tax file number');
    if (!['AUSTRALIANRESIDENT', 'FOREIGNRESIDENT', 'WORKINGHOLIDAYMAKER'].includes(t.residency)) bad.push('residency');
    if (t.residency === 'WORKINGHOLIDAYMAKER' && !/^[A-Z]{2}$/.test(t.countryOfResidence || '')) bad.push('passport country');
    if (typeof t.claimTaxFreeThreshold !== 'boolean' || typeof t.studyTrainingLoan !== 'boolean') bad.push('tax questions');
    if (!t.declared) bad.push('declaration');
  }
  const su = t.super || {};
  /* With both outstanding they may send the TFN now and the super later (14 days) */
  const superLater = needSuper && needTfn && su.later === true;
  const superNow = needSuper && !superLater;
  if (superNow) {
    su.usi = String(su.usi || '').replace(/\s/g, '').toUpperCase();
    su.fundName = String(su.fundName || '').trim().slice(0, 120);
    su.memberNumber = String(su.memberNumber || '').trim().slice(0, 40);
    if (!su.fundName || !OB_USI.test(su.usi) || !su.memberNumber) bad.push('super fund details');
  }
  if (bad.length) return json({ ok: false, error: 'Please check: ' + bad.join(', ') + '.' }, 400);
  if (superNow) {
    const f = await obUsiLookup(env, su.usi);
    if (f && !f.found) return json({ ok: false, error: 'We couldn’t find super fund USI ' + su.usi + ' in the national list of funds. Check it on your fund’s website or member statement.' }, 400);
    if (f && f.found) su.productName = f.name;
  }
  const at = new Date();
  const res = { xero: false, drive: false, xeroError: '', driveError: '' };
  const notes = [];
  const m = needTfn ? obTaxDecl(t, t.tfn) : null;
  if (link.employeeId) {
    try {
      const x = await xeroTenant(env, makeHelpers(env, 'accounting'));
      const emp = { EmployeeID: link.employeeId };
      if (m) { emp.IncomeType = m.incomeType; emp.TaxDeclaration = m.tax; if (m.country) emp.CountryOfResidence = m.country; }
      if (superNow) {
        const fid = await obFundId(env, x.id, su.usi, notes);
        if (fid) emp.SuperMemberships = [{ SuperFundID: fid, EmployeeNumber: su.memberNumber }];
        else if (!m) throw new Error(notes[0] || 'super fund not accepted');
      }
      await obXpay(env, x.id, '/Employees', { method: 'POST', body: JSON.stringify([emp]) });
      res.xero = !superNow || !!emp.SuperMemberships;
      if (!res.xero) res.xeroError = notes[0] || 'super fund not accepted';
    } catch (e) { res.xeroError = (e && e.message) || 'failed'; }
  } else res.xeroError = 'not linked to a Xero employee';
  try {
    const folder = link.folderId || await obRoot(env);
    let sigDataUrl = '';
    if (needTfn) {
      const sig = form.get('signature');
      if (sig && typeof sig === 'object' && sig.size) {
        await obPutFile(env, folder, link.name + ' - TFN declaration signature.png', sig);
        if (sig.size < 200000) {
          const bytes = new Uint8Array(await sig.arrayBuffer()); let bin = '';
          for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
          sigDataUrl = 'data:image/png;base64,' + btoa(bin);
        }
      }
    }
    const row = (k, v) => '<tr><td style="padding:4px 12px 4px 0;color:#8C4A44">' + obEsc(k) + '</td><td>' + obEsc(v) + '</td></tr>';
    let html = '<html><head><meta charset="utf-8"></head><body style="font-family:Arial,sans-serif;font-size:11pt;color:#2A1512">';
    if (needTfn) {
      const tfnShown = res.xero ? '••• ••• ' + String(t.tfn).replace(/\D/g, '').slice(-3) + ' (full number is in Xero)' : String(t.tfn).replace(/\D/g, '');
      const resTxt = { AUSTRALIANRESIDENT: 'Australian resident for tax purposes', FOREIGNRESIDENT: 'Foreign resident', WORKINGHOLIDAYMAKER: 'Working holiday maker (passport country ' + (t.countryOfResidence || '') + ')' }[t.residency];
      html += '<h1 style="color:#6B1A1A;font-size:18pt">Tax file number declaration: ' + obEsc(link.name) + '</h1>'
        + '<p>Jenik Hospitality Pty Ltd trading as Bainz · ABN 16 683 661 314<br>Submitted ' + obEsc(obMelStamp(at)) + ' (Melbourne time). Follows their new starter form of ' + obEsc(obMelStamp(new Date(link.created))) + ', where they said they were waiting for a TFN.</p>'
        + '<table>' + row('Tax file number', tfnShown) + row('Residency', resTxt)
        + row('Claims tax-free threshold from Bainz', m.tax.TaxFreeThresholdClaimed ? 'Yes' : 'No')
        + row('Study or training loan', t.studyTrainingLoan ? 'Yes' : 'No')
        + row('Updated in Xero', res.xero ? 'Yes' : 'NO: enter by hand (' + res.xeroError + ')') + '</table>'
        + '<p>I declare that the information I have given is true and correct.</p>'
        + (sigDataUrl ? '<p><img src="' + sigDataUrl + '" width="300" alt="signature"></p>' : '')
        + '<p>Signed by ' + obEsc(link.name) + ' on ' + obEsc(obMelStamp(at)) + '.</p>';
    }
    if (needSuper) {
      html += '<h2 style="color:#6B1A1A;font-size:15pt">Super fund: ' + obEsc(link.name) + '</h2>'
        + (superLater ? '<p>Not yet. They don’t have a super fund yet and will send it within 14 days (by ' + obEsc(obMelStamp(new Date(at.getTime() + 14 * 86400000)).replace(/ at .*/, '')) + ').</p>'
          : '<p>Sent ' + obEsc(obMelStamp(at)) + ' (Melbourne time).</p><table>' + row('Fund', su.fundName) + row('USI', su.usi + (su.productName ? ' (checked: ' + su.productName + ')' : '')) + row('Member number', su.memberNumber)
            + row('Added in Xero', res.xero ? 'Yes' : 'NO: add by hand (' + res.xeroError + ')') + '</table>');
    }
    html += '</body></html>';
    const docName = needTfn ? link.name + ' - Tax file number declaration' : link.name + ' - Super fund details';
    await obPutDoc(env, folder, docName, html);
    res.drive = true;
  } catch (e) { res.driveError = (e && e.message) || 'failed'; }
  if (!res.xero && !res.drive) return json({ ok: false, error: 'Your details couldn’t be sent just now. Please try again in a few minutes, or tell Linda.' }, 502);
  let pend = (await env.TOKENS.get('tfn:pending', 'json')) || [];
  if (superLater) {
    /* TFN in; super still to come within 14 days of now. Same link stays open. */
    const tl = { ...link, needTfn: false, needSuper: true, tfnDoneAt: at.toISOString() };
    await env.TOKENS.put('tfnlink:' + code, JSON.stringify(tl), { expirationTtl: 60 * 86400 });
    const due = new Date(at.getTime() + 14 * 86400000);
    let found = false;
    pend = pend.map((p) => {
      if (p.id !== link.subId) return p;
      found = true;
      return { ...p, needTfn: false, needSuper: true, dueAt: due.toISOString(), ownerAt: new Date(due.getTime() + 2 * 86400000).toISOString(), reminded: [] };
    });
    if (!found) pend.push({ id: link.subId, name: link.name, firstName: link.firstName, email: link.email, submittedAt: link.created, needTfn: false, needSuper: true,
      dueAt: due.toISOString(), ownerAt: new Date(due.getTime() + 2 * 86400000).toISOString(), tfnUrl: new URL(request.url).origin + '/tfn/' + code, reminded: [] });
    try { if (link.email) await obSendMail(env, link.email, 'Bainz: now send us your super fund details', obFollowEmail(link.firstName, new URL(request.url).origin + '/tfn/' + code, false, true, 'super14')); } catch (e) {}
  } else {
    await env.TOKENS.put('tfnlink:' + code, JSON.stringify({ ...link, status: 'done', doneAt: at.toISOString() }), { expirationTtl: 90 * 86400 });
    pend = pend.filter((p) => p.id !== link.subId);
  }
  await env.TOKENS.put('tfn:pending', JSON.stringify(pend));
  const what = needTfn && superNow ? 'their tax file number and super fund' : needTfn ? 'their tax file number' : 'their super fund';
  try {
    await obSendMail(env, OB_NOTIFY, link.name + ' sent ' + what + (res.xero ? '' : ' (needs a look)'),
      '<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#6B1A1A;background:#FDF7EE;padding:24px">'
      + '<p style="font-size:20px;font-weight:bold;margin:0 0 12px">' + obEsc(link.name) + ' sent ' + what + '</p>'
      + '<p><b>Xero:</b> ' + (res.xero ? 'updated' + (needTfn ? ' with their tax file number and tax answers' : '') + (superNow ? (needTfn ? ' and' : '') + ' with their super fund (' + obEsc(su.fundName) + ')' : '') + '. Check their employee record once' + (superNow ? ', and that the super line in their pay template points to the fund' : '') + '.' : 'NOT updated (' + obEsc(res.xeroError) + '). The details are in their Drive folder, so enter them by hand.') + '<br>'
      + '<b>Drive:</b> ' + (res.drive ? 'saved in their folder.' : 'NOT saved (' + obEsc(res.driveError) + ').') + '</p>'
      + (superLater ? '<p>They don’t have a super fund yet. They’ve been asked to send it within 14 days; you’ll be told if they don’t.</p>' : '<p>They’ve been taken off the waiting list, so no more reminders will go out for them.</p>')
      + notes.map((n) => '<p>' + obEsc(n) + '</p>').join('') + '</div>');
  } catch (e) {}
  return json({ ok: true, superLater });
}

/* Current staff (5 Nov 2026): what Xero holds, for prefilling their form.
   Bank and super are shown masked only; the tax file number is never sent. */
async function obXeroSummary(env, employeeId) {
  const t = await xeroTenant(env, makeHelpers(env, 'accounting'));
  const r = await obXpay(env, t.id, '/Employees/' + encodeURIComponent(employeeId));
  const e = (r.Employees || [])[0];
  if (!e) return null;
  let fundName = '';
  const sm = (e.SuperMemberships || [])[0];
  if (sm && sm.SuperFundID) {
    try {
      const f = await obXpay(env, t.id, '/SuperFunds/' + encodeURIComponent(sm.SuperFundID));
      fundName = (((f.SuperFunds || [])[0]) || {}).Name || '';
    } catch (x) {}
  }
  const ba = (e.BankAccounts || []).find((b) => b.Remainder) || (e.BankAccounts || [])[0];
  const h = e.HomeAddress || {};
  return {
    firstName: e.FirstName || '', lastName: e.LastName || '', dateOfBirth: obXDateToYmd(e.DateOfBirth),
    email: e.Email || '', mobile: e.Mobile || e.Phone || '',
    address: { line1: h.AddressLine1 || '', city: h.City || '', region: h.Region || '', postalCode: h.PostalCode || '' },
    super: sm ? { fund: fundName, memberEnds: String(sm.EmployeeNumber || '').slice(-3) } : null,
    bank: ba ? { name: ba.AccountName || '', ends: String(ba.AccountNumber || '').slice(-3), count: (e.BankAccounts || []).length } : null,
    hasTfn: !!(e.TaxDeclaration && e.TaxDeclaration.TaxFileNumber)
  };
}

/* Find (or add) a regulated super fund by USI; returns its SuperFundID or '' */
async function obFundId(env, tenantId, usi, notes) {
  usi = String(usi || '').replace(/\s/g, '').toUpperCase();
  if (!usi) return '';
  const funds = await obXpay(env, tenantId, '/SuperFunds');
  let fund = (funds.SuperFunds || []).find((f) => String(f.USI || '').replace(/\s/g, '').toUpperCase() === usi);
  if (!fund) {
    try {
      const r = await obXpay(env, tenantId, '/SuperFunds', { method: 'POST', body: JSON.stringify([{ Type: 'REGULATED', USI: usi }]) });
      fund = (r.SuperFunds || [])[0];
    } catch (e) { notes.push('Super fund USI ' + usi + ' was not accepted (' + e.message + '): update their super by hand'); }
  }
  return (fund && fund.SuperFundID) || '';
}

/* Current staff: send only what changed to their existing Xero employee */
async function obUpdateInXero(env, employeeId, d) {
  const t = await xeroTenant(env, makeHelpers(env, 'accounting'));
  const r = await obXpay(env, t.id, '/Employees/' + encodeURIComponent(employeeId));
  const cur = (r.Employees || [])[0];
  if (!cur) throw new Error('their Xero employee wasn\u2019t found');
  const emp = { EmployeeID: employeeId };
  const changed = [], notes = [];
  const p = d.personal, h = cur.HomeAddress || {};
  const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
  if (!same(h.AddressLine1, p.address.line1) || !same(h.City, p.address.city) || !same(h.Region, p.address.region) || !same(h.PostalCode, p.address.postalCode)) {
    emp.HomeAddress = { AddressLine1: p.address.line1, City: p.address.city, Region: p.address.region, PostalCode: p.address.postalCode, Country: 'AUSTRALIA' };
    changed.push('address');
  }
  if (!same(String(cur.Mobile || '').replace(/[\s()-]/g, ''), p.phone)) { emp.Mobile = p.phone; changed.push('mobile'); }
  if (!same(cur.Email, p.email)) { emp.Email = p.email; changed.push('email'); }
  if (!same(cur.FirstName, p.firstName) || !same(cur.LastName, p.lastName)) notes.push('Their name on the form (' + p.firstName + ' ' + p.lastName + ') differs from Xero (' + (cur.FirstName || '') + ' ' + (cur.LastName || '') + '). Names weren\u2019t changed automatically: update Xero by hand if it\u2019s right.');
  if (cur.DateOfBirth && obXDateToYmd(cur.DateOfBirth) !== p.dateOfBirth) notes.push('Their date of birth on the form (' + p.dateOfBirth + ') differs from Xero (' + obXDateToYmd(cur.DateOfBirth) + '). It wasn\u2019t changed automatically.');
  const u = d.updates || {};
  if (u.tax) {
    const m = obTaxDecl(d.tax, d.tax.tfn);
    /* keep their real employment basis (part-time / full-time staff exist) */
    m.tax.EmploymentBasis = (cur.TaxDeclaration && cur.TaxDeclaration.EmploymentBasis) || 'CASUAL';
    emp.TaxDeclaration = m.tax; emp.IncomeType = m.incomeType;
    if (m.country) emp.CountryOfResidence = m.country;
    changed.push('tax declaration');
  }
  if (u.bank) {
    emp.BankAccounts = [{ StatementText: OB_STATEMENT, AccountName: d.bank.accountName, BSB: d.bank.bsb, AccountNumber: d.bank.accountNumber, Remainder: true }];
    if ((cur.BankAccounts || []).length > 1) notes.push('They had more than one bank account in Xero. It\u2019s now just the one they gave, taking all their pay.');
    changed.push('bank account');
  }
  let newMembership = null, oldMemberships = cur.SuperMemberships || [];
  if (u.super) {
    const fid = await obFundId(env, t.id, d.super.usi, notes);
    if (fid) {
      const sameFund = oldMemberships.find((x) => x.SuperFundID === fid);
      newMembership = sameFund ? { SuperMembershipID: sameFund.SuperMembershipID, SuperFundID: fid, EmployeeNumber: d.super.memberNumber } : { SuperFundID: fid, EmployeeNumber: d.super.memberNumber };
      emp.SuperMemberships = [newMembership];
      changed.push('super');
    }
  }
  if (!changed.length) return { changed, notes };
  try {
    await obXpay(env, t.id, '/Employees', { method: 'POST', body: JSON.stringify([emp]) });
  } catch (e) {
    /* Xero may refuse to drop an old fund that their pay template still uses:
       keep the old memberships, add the new one, and say so. */
    if (newMembership && !newMembership.SuperMembershipID && oldMemberships.length) {
      emp.SuperMemberships = oldMemberships.map((x) => ({ SuperMembershipID: x.SuperMembershipID, SuperFundID: x.SuperFundID, EmployeeNumber: x.EmployeeNumber })).concat([newMembership]);
      await obXpay(env, t.id, '/Employees', { method: 'POST', body: JSON.stringify([emp]) });
      notes.push('Their new super fund was added, but the old one is still listed in Xero: remove it and update the super line in their pay template.');
    } else throw e;
  }
  if (newMembership && !newMembership.SuperMembershipID && !notes.some((n) => /old one is still listed/.test(n))) notes.push('Super fund changed: check the super line in their pay template points to the new fund.');
  return { changed, notes };
}

async function obCreateInXero(env, d, submittedAt) {
  const t = await xeroTenant(env, makeHelpers(env, 'accounting'));
  const [cals, items, funds] = await Promise.all([
    obXpay(env, t.id, '/PayrollCalendars'),
    obXpay(env, t.id, '/PayItems'),
    obXpay(env, t.id, '/SuperFunds')
  ]);
  const notes = [];
  /* OWNER DECISION 28 Oct 2026: the pay calendar is "Weekly - Jenik Hospitality"
     (the org also has two older calendars just called "Weekly"). */
  const weekly = (cals.PayrollCalendars || []).filter((c) => c.CalendarType === 'WEEKLY');
  const cal = weekly.find((c) => /jenik|bainz/i.test(c.Name || '')) || weekly[0];
  if (!cal) notes.push('No weekly pay calendar found: set the pay calendar by hand');
  const rates = ((items.PayItems && items.PayItems.EarningsRates) || []);
  const rate = rates.find((r) => /^weekday/i.test(r.Name || '')) || rates.find((r) => /weekday/i.test(r.Name || ''));
  if (!rate) notes.push('No earnings rate called "Weekday rate": set the ordinary earnings rate by hand');

  const usi = String(d.super.usi || '').replace(/\s/g, '').toUpperCase();
  let fund = (funds.SuperFunds || []).find((f) => String(f.USI || '').replace(/\s/g, '').toUpperCase() === usi);
  if (!fund && usi) {
    try {
      const r = await obXpay(env, t.id, '/SuperFunds', { method: 'POST', body: JSON.stringify([{ Type: 'REGULATED', USI: usi }]) });
      fund = (r.SuperFunds || [])[0];
    } catch (e) { notes.push('Super fund USI ' + usi + ' was not accepted (' + e.message + '): add the super membership by hand'); }
  }

  const res = d.tax.residency;
  const whm = res === 'WORKINGHOLIDAYMAKER';
  const foreign = res === 'FOREIGNRESIDENT';
  const tax = {
    EmploymentBasis: 'CASUAL',
    TaxScaleType: whm ? 'WORKINGHOLIDAYMAKER' : foreign ? 'FOREIGN' : 'REGULAR',
    TaxFreeThresholdClaimed: !whm && !foreign && !!d.tax.claimTaxFreeThreshold,
    HasLoanOrStudentDebt: !!d.tax.studyTrainingLoan
  };
  if (!whm) { tax.ResidencyStatus = foreign ? 'FOREIGNRESIDENT' : 'AUSTRALIANRESIDENT'; tax.AustralianResidentForTaxPurposes = !foreign; }
  if (d.tax.tfnMode === 'provided') tax.TaxFileNumber = String(d.tax.tfn).replace(/\D/g, '');
  else tax.TFNExemptionType = { applied: 'PENDING', under18: 'UNDER18', pension: 'PENSIONER' }[d.tax.tfnMode] || 'NOTQUOTED';

  const start = obMelDate(new Date(submittedAt.getTime() - 14 * 86400000));
  const p = d.personal;
  const emp = {
    FirstName: p.firstName, LastName: p.lastName,
    DateOfBirth: obXDate(p.dateOfBirth),
    StartDate: obXDate(start),
    Email: p.email, Mobile: p.phone,
    HomeAddress: { AddressLine1: p.address.line1, City: p.address.city, Region: p.address.region, PostalCode: p.address.postalCode, Country: 'AUSTRALIA' },
    EmploymentType: 'EMPLOYEE',
    IncomeType: whm ? 'WORKINGHOLIDAYMAKER' : 'SALARYANDWAGES',
    TaxDeclaration: tax,
    BankAccounts: [{ StatementText: OB_STATEMENT, AccountName: d.bank.accountName, BSB: d.bank.bsb, AccountNumber: d.bank.accountNumber, Remainder: true }]
  };
  if (p.gender && /^[MFIN]$/.test(p.gender)) emp.Gender = p.gender;
  if (d.role === 'kitchen') emp.JobTitle = 'Kitchen';
  if (whm && d.tax.countryOfResidence) emp.CountryOfResidence = d.tax.countryOfResidence;
  if (cal) emp.PayrollCalendarID = cal.PayrollCalendarID;
  if (rate) emp.OrdinaryEarningsRateID = rate.EarningsRateID;
  if (fund && fund.SuperFundID) emp.SuperMemberships = [{ SuperFundID: fund.SuperFundID, EmployeeNumber: d.super.memberNumber }];

  const r = await obXpay(env, t.id, '/Employees', { method: 'POST', body: JSON.stringify([emp]) });
  const e = (r.Employees || [])[0];
  if (!e || !e.EmployeeID) throw new Error('Xero did not send back the new employee');
  notes.push('Set by hand in Xero: holiday group Victoria, classification, pay template');
  return { employeeId: e.EmployeeID, startDate: start, notes };
}

/* ---- Google Drive (drive.file scope) ---- */
async function obG(env, url, init) {
  const r = await obAuthed(env, 'drive', url, init);
  let b = null; try { b = await r.json(); } catch (e) {}
  if (!r.ok) {
    const e = new Error('Google Drive said no (' + r.status + ')' + (b && b.error && b.error.message ? ': ' + b.error.message : ''));
    e.status = r.status; throw e;
  }
  return b || {};
}
async function obFolder(env, name, parent) {
  return obG(env, GAPI + '/drive/v3/files?fields=id,webViewLink', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(parent ? { name, mimeType: 'application/vnd.google-apps.folder', parents: [parent] } : { name, mimeType: 'application/vnd.google-apps.folder' })
  });
}
async function obRoot(env) {
  const id = await env.TOKENS.get('drive:root');
  if (id) {
    try { const f = await obG(env, GAPI + '/drive/v3/files/' + id + '?fields=id,trashed'); if (!f.trashed) return id; } catch (e) {}
  }
  const f = await obFolder(env, OB_ROOT_NAME);
  await env.TOKENS.put('drive:root', f.id);
  return f.id;
}
/* binary files: create the entry, then stream the bytes in (no copying in the Worker) */
async function obPutFile(env, parent, name, file) {
  const type = file.type || 'application/octet-stream';
  const meta = await obG(env, GAPI + '/drive/v3/files?fields=id', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, parents: [parent], mimeType: type })
  });
  await obG(env, GAPI + '/upload/drive/v3/files/' + meta.id + '?uploadType=media&fields=id', {
    method: 'PATCH', headers: { 'Content-Type': type }, body: file
  });
  return meta.id;
}
/* the record: HTML converted to a Google Doc in one small multipart upload */
/* OWNER DECISION 13 Nov 2026: records are saved as PDF (not editable). Google
   turns the HTML into a Doc, we export that Doc as a PDF, save the PDF and
   delete the Doc. If the PDF step fails the Doc is kept, so nothing is lost. */
async function obPutDoc(env, parent, name, html) {
  const f = await obPutGDoc(env, parent, name, html);
  try {
    const r = await obAuthed(env, 'drive', GAPI + '/drive/v3/files/' + f.id + '/export?mimeType=' + encodeURIComponent('application/pdf'));
    if (!r.ok) throw new Error('export ' + r.status);
    const pdf = await r.arrayBuffer();
    const id = await obPutFile(env, parent, name + '.pdf', new Blob([pdf], { type: 'application/pdf' }));
    try { await obAuthed(env, 'drive', GAPI + '/drive/v3/files/' + f.id, { method: 'DELETE' }); } catch (e) {}
    return { id, webViewLink: 'https://drive.google.com/file/d/' + id + '/view', pdf: true };
  } catch (e) { return f; }
}
async function obPutGDoc(env, parent, name, html) {
  const b = 'bainz' + obCode().replace(/[^A-Za-z0-9]/g, '');
  const body = '--' + b + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n'
    + JSON.stringify({ name, parents: [parent], mimeType: 'application/vnd.google-apps.document' })
    + '\r\n--' + b + '\r\nContent-Type: text/html; charset=UTF-8\r\n\r\n' + html + '\r\n--' + b + '--';
  const f = await obG(env, GAPI + '/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink', {
    method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + b }, body
  });
  return f;
}

/* the section 41 statement exactly as onboard.html shows it (keep the two the same) */
const OB_S41 = 'Under section 41 of the Workplace Injury Rehabilitation and Compensation Act 2013 (Vic), if you fail to disclose, or make a false disclosure about, a pre-existing injury or disease that you know about and could reasonably foresee could be affected by the duties described above, you will not be entitled to compensation under that Act for any recurrence, aggravation, acceleration, exacerbation or deterioration of that injury or disease arising out of or in the course of your employment with Bainz.';
const OB_S41_ACK = 'I\u2019ve read the duties and the statement above, and my answer is true and complete';
const OB_MEDIA = { agreed: 'Agreed (condition of working at Bainz), including use of photos and videos taken while employed after they leave' };
function obRecordHtml(d, ctx) {
  const masked = ctx.xeroOk;
  d.tax = d.tax || {}; d.bank = d.bank || { bsb: '', accountNumber: '' }; d.super = d.super || {};
  const tfnText = d.tax.tfnMode === 'provided'
    ? (masked ? '••• ••• ' + String(d.tax.tfn).slice(-3) + ' (full number is in Xero)' : String(d.tax.tfn))
    : ({ applied: 'Not given: has applied for one or is waiting for it (under 18; must be given within 28 days)', under18: 'Not given: under 18 exemption', pension: 'Not given: pension or benefit exemption' }[d.tax.tfnMode]);
  const accText = masked ? '••••' + String(d.bank.accountNumber).slice(-3) + ' (full number is in Xero)' : String(d.bank.accountNumber);
  const resText = { AUSTRALIANRESIDENT: 'Australian resident for tax purposes', FOREIGNRESIDENT: 'Foreign resident', WORKINGHOLIDAYMAKER: 'Working holiday maker' + (d.tax.countryOfResidence ? ' (passport country ' + d.tax.countryOfResidence + ')' : '') }[d.tax.residency];
  const wr = { citizen: 'Australian citizen', pr: 'Permanent resident (incl. NZ citizen)', visa: 'Visa holder' }[d.workRights.status] || '';
  const g = { M: 'Male', F: 'Female', I: 'Non-binary / gender diverse', N: 'Not stated' }[d.personal.gender] || 'Not stated';
  const row = (k, v) => '<tr><td style="padding:4px 12px 4px 0;color:#8C4A44;vertical-align:top">' + obEsc(k) + '</td><td style="padding:4px 0">' + obEsc(v) + '</td></tr>';
  const sec = (t, rows) => '<h2 style="color:#6B1A1A;font-size:14pt;margin:18pt 0 6pt">' + obEsc(t) + '</h2><table>' + rows.join('') + '</table>';
  const p = d.personal;
  return '<html><head><meta charset="utf-8"></head><body style="font-family:Arial,sans-serif;font-size:11pt;color:#2A1512">'
    + '<h1 style="color:#6B1A1A;font-size:20pt">Onboarding record: ' + obEsc(p.firstName + ' ' + p.lastName) + '</h1>'
    + '<p>Jenik Hospitality Pty Ltd trading as Bainz · ABN 16 683 661 314<br>Submitted ' + obEsc(obMelStamp(ctx.submittedAt)) + ' (Melbourne time) through the Bainz ' + (d.existing ? 'staff records' : 'new starter') + ' form.</p>'
    + (d.existing ? sec('Current employee', [
      row('Form type', d.contractMode ? 'Contract signing and records update for a current employee (no tax, super or bank).' : 'Records update for a current employee.'),
      ...(d.contractMode ? [] : [row('Chose to update', ['tax', 'super', 'bank'].filter((k) => (d.updates || {})[k]).map((k) => ({ tax: 'tax declaration', super: 'super', bank: 'bank account' })[k]).join(', ') || 'Nothing (tax, super and bank stay as they are in Xero)')]),
      row('Xero', ctx.xeroSkipped ? 'Not changed (this link wasn\u2019t connected to their Xero employee)' : ctx.xeroOk ? ((ctx.xeroChanged || []).length ? 'Updated: ' + ctx.xeroChanged.join(', ') : 'Nothing needed changing') : 'NOT updated (' + (ctx.xeroError || '') + '). Update Xero by hand from this record.')
    ]) : sec('Xero', [
      row('Employee created', ctx.xeroOk ? 'Yes' : 'NO: enter this person by hand'),
      ctx.xeroOk ? row('Start date set in Xero', ctx.startDate) : row('Xero error', ctx.xeroError || ''),
      row('Still to do by hand', 'Holiday group Victoria, classification, pay template, emergency contact (if wanted in Xero)')
    ]))
    + (d.existing ? sec('Employment', [row('Role', (d.role === 'kitchen' ? 'Kitchen only (no alcohol service)' : 'Front of house and/or kitchen'))]) : sec('Employment', [row('Role', (d.role === 'kitchen' ? 'Kitchen only (no alcohol service)' : 'Front of house and/or kitchen')), row('Basis', 'Casual employee'), row('Pay', 'Weekly, salary and wages'), row('Award', 'Restaurant Industry Award 2020 (MA000119)')]))
    + sec('Personal details', [
      row('Name', p.firstName + ' ' + p.lastName), row('Date of birth', p.dateOfBirth), row('Gender', g),
      row('Address', [p.address.line1, p.address.city, p.address.region, p.address.postalCode].join(', ')),
      row('Mobile', p.phone), row('Email', p.email)
    ])
    + sec('Health declaration (WIRC Act 2013 s41) - confidential', [
      row('Duties shown to them', (d.health && d.health.duties || []).join('; ')),
      row('Pre-existing injury or condition that could be affected', d.health && d.health.disclosed ? 'YES' : 'No'),
      ...(d.health && d.health.disclosed ? [row('Details', d.health.detail), row('Help they asked for', d.health.help || 'None given')] : []),
      row('Emergency medical note', (d.health && d.health.emergencyNote) || 'None given'),
      row('Section 41 statement', 'Shown in full (below) and acknowledged before submitting (' + obMelStamp(ctx.submittedAt) + ')' + (d.existing ? '. They were already employed by Bainz when they filled in this form.' : ''))
    ])
    + '<p style="font-size:10pt;margin:6pt 0 0"><b>Statement shown to them:</b> ' + obEsc(OB_S41) + '</p>'
    + '<p style="font-size:10pt;margin:4pt 0 0"><b>They ticked:</b> ' + obEsc(OB_S41_ACK) + '</p>'
    + sec('Emergency contact', [row('Name', d.emergencyContact.name), row('Relationship', d.emergencyContact.relationship), row('Phone', d.emergencyContact.phone), row('Email', d.emergencyContact.email || 'Not given')])
    + ((d.existing && !(d.updates || {}).tax) ? '' : sec('Tax file number declaration', [
      row('Tax file number', tfnText), row('Residency', resText),
      row('Claims tax-free threshold from Bainz', d.tax.claimTaxFreeThreshold ? 'Yes' : 'No'),
      row('Study or training loan', d.tax.studyTrainingLoan ? 'Yes' : 'No'),
      row('Tax scale', d.tax.residency === 'WORKINGHOLIDAYMAKER' ? 'Working holiday maker' : d.tax.residency === 'FOREIGNRESIDENT' ? 'Foreign resident' : 'Regular')
    ]))
    + ((d.existing && !(d.updates || {}).super) ? '' : d.super.pending ? sec('Super', [row('Fund', 'Not yet: under 18, no super fund yet. Must send their fund details within 14 days of getting their tax file number (they were emailed a link).')]) : sec('Super', [row('Fund', d.super.fundName), row('USI', d.super.usi + (d.super.productName ? ' (checked: ' + d.super.productName + ')' : '')), row('Member number', d.super.memberNumber)]))
    + ((d.existing && !(d.updates || {}).bank) ? '' : sec('Bank', [row('Account name', d.bank.accountName), row('BSB', d.bank.bsb.slice(0, 3) + '-' + d.bank.bsb.slice(3)), row('Account number', accText), row('Statement text', OB_STATEMENT)]))
    + (d.ageCheck && d.ageCheck.under18 ? sec('Age (under 18)', [
      row('Date of birth', p.dateOfBirth),
      row('Their photo ID shows date of birth', d.ageCheck.idShowsDob ? 'Yes' : 'No'),
      ...(d.ageCheck.parent ? [
        row('Confirmed by', d.ageCheck.parent.name + ' (' + d.ageCheck.parent.relationship + ')'),
        row('Parent or guardian phone', d.ageCheck.parent.phone), row('Parent or guardian email', d.ageCheck.parent.email || 'Not given'),
        row('Declaration', 'Confirmed the date of birth is correct and that they are aware the young person is starting work at Bainz. Signed on screen ' + obMelStamp(ctx.submittedAt) + '. Their ID and signature are in this folder.')
      ] : [])
    ]) : '')
    + sec('Photos and social media', [
      row('Consent', OB_MEDIA[(d.media || {}).choice] || 'Not answered'),
      ...((d.media || {}).parentAgrees !== null && (d.media || {}).parentAgrees !== undefined ? [row('Parent or guardian agrees (under 18)', d.media.parentAgrees ? 'Yes' : 'No')] : []),
      row('Safety or personal reason not to appear online', (d.media || {}).concern || 'None given'),
      row('Given', obMelStamp(ctx.submittedAt) + '. They can withdraw it any time by emailing hello@bainz.au.')
    ])
    + sec('Right to work', [
      row('Status', wr + (d.workRights.visaSubclass ? ', subclass ' + d.workRights.visaSubclass : '') + (d.workRights.visaExpiry ? ', expires ' + d.workRights.visaExpiry : '')),
      row('VEVO', d.workRights.status === 'visa' ? 'Their VEVO statement is in this folder. Check the work conditions and expiry before the first shift.' : 'Not needed'),
      row('Files in this folder', (ctx.files || []).join(', ') || 'None')
    ])
    + sec('RSA', [row('RSA', d.rsa === 'have' ? 'Has a current Victorian RSA (bring certificate to first shift)' : d.rsa === 'kitchen' ? 'Will only work in the kitchen and not serve alcohol, so no RSA needed' : 'Does not hold one yet; agrees to hold a current Victorian RSA as a condition of employment and to complete the course when asked')])
    + (ctx.contract ? sec('Employment agreement', [
      row('Agreement', ctx.contract.title),
      row('Signed for Bainz', ctx.contract.owner + ', ' + ctx.contract.ownerAt),
      row('Signed by employee', p.firstName + ' ' + p.lastName + ', ' + obMelStamp(ctx.submittedAt)),
      row('Signed copy', (ctx.contract.file || '') + ' (in this folder), reference ' + ctx.contract.ref)
    ]) : '')
    + sec('Documents given and acknowledged', (d.acknowledged || []).map((k) => {
      const doc = OB_DOCS[k]; if (!doc) return '';
      const title = (k === 'true' && d.existing) ? 'The information given is true and correct' : doc.title;
      return row('✓ ' + title, doc.url || 'Acknowledged ' + obMelStamp(ctx.submittedAt));
    }))
    + '<h2 style="color:#6B1A1A;font-size:14pt;margin:18pt 0 6pt">Declaration and signature</h2>'
    + '<p>I declare that the information I have given is true and correct.</p>'
    + (ctx.sigDataUrl ? '<p><img src="' + ctx.sigDataUrl + '" width="300" alt="signature"></p>' : '')
    + '<p>Signed by ' + obEsc(p.firstName + ' ' + p.lastName) + ' on ' + obEsc(obMelStamp(ctx.submittedAt)) + '. The signature image is also saved in this folder.</p>'
    + '<p style="color:#8C4A44;font-size:9pt">Device: ' + obEsc(ctx.ua || '') + '</p>'
    + '<p style="color:#8C4A44;font-size:9pt">Keep for 7 years after employment ends (Fair Work record keeping).</p>'
    + '</body></html>';
}

/* ---------------- Contracts to sign (13 Nov 2026) ----------------
   OWNER REQUEST 13 Nov 2026 (Rebecca, casual -> full-time Senior Chef):
   - Owner uploads the contract PDF on /staff, signs it there first (finger
     signature), and the staff member gets a personal link (mode 'contract').
   - That link is the current-staff records form WITHOUT tax, super and bank:
     details, emergency contact, health declaration, ID + visa (VEVO), photos and
     social media, safety induction, then the contract: open it, tick read +
     agree, sign.
   - On send: their browser adds a footer to every page and a signing record
     page (both signatures, names, times, IP, device, the original's SHA-256) with
     pdf-lib (the free plan's ~10 ms CPU can't do it in the Worker). The Worker
     checks the original's fingerprint before handing it out, keeps the original
     beside the signed copy in Drive, and emails the signed copy to them and to
     hello@bainz.au.
   KV: join:<code> { mode:'contract', contract:{ title, fileId, folderId, sha256,
   pages, bytes }, owner:{ name, sig (PNG base64), signedAt, ip, ua } }. */
const OB_CONTRACT_MAX = 10 * 1024 * 1024;
function obContractRef(code) { return 'BZ-' + String(code).replace(/[^A-Za-z0-9]/g, '').slice(0, 8).toUpperCase(); }
async function obSha256(bytes) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return [...h].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function obB64Bytes(u8) {
  let bin = ''; for (let i = 0; i < u8.length; i += 8192) bin += String.fromCharCode.apply(null, u8.subarray(i, i + 8192));
  return btoa(bin);
}
/* base64 in 76-character lines for email (done once, reused for both emails: CPU is tight) */
function obB64Lines(u8) {
  const s = obB64Bytes(u8); const out = [];
  for (let i = 0; i < s.length; i += 76) out.push(s.slice(i, i + 76));
  return out.join('\r\n');
}
/* find (or make) the person's folder "First Last" under Bainz Staff Records */
async function obPersonFolder(env, name) {
  const root = await obRoot(env);
  const q = encodeURIComponent("'" + root + "' in parents and name = '" + name.replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "' and mimeType = 'application/vnd.google-apps.folder' and trashed = false");
  try {
    const r = await obG(env, GAPI + '/drive/v3/files?q=' + q + '&fields=files(id,webViewLink)&pageSize=1');
    if (r.files && r.files[0]) return r.files[0];
  } catch (e) {}
  return obFolder(env, name, root);
}
async function obDriveBytes(env, fileId) {
  const r = await obAuthed(env, 'drive', GAPI + '/drive/v3/files/' + encodeURIComponent(fileId) + '?alt=media');
  if (!r.ok) throw new Error('Google Drive said no (' + r.status + ') when opening the contract');
  return new Uint8Array(await r.arrayBuffer());
}
/* email with attachments, through Gmail's upload endpoint (up to 35 MB) */
async function obSendMailFiles(env, to, subject, html, files) {
  const b = 'bz' + obCode().replace(/[^A-Za-z0-9]/g, '');
  const parts = ['To: ' + to, 'Subject: ' + obMimeWord(subject), 'MIME-Version: 1.0', 'Content-Type: multipart/mixed; boundary="' + b + '"', '',
    '--' + b, 'Content-Type: text/html; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', obStd64(html).replace(/(.{76})/g, '$1\r\n')];
  for (const f of files) {
    const fn = f.name.replace(/[\u2013\u2014]/g, '-').replace(/[^\x20-\x7E]/g, '').replace(/"/g, '');
    parts.push('--' + b, 'Content-Type: ' + f.type + '; name="' + fn + '"', 'Content-Disposition: attachment; filename="' + fn + '"', 'Content-Transfer-Encoding: base64', '', f.b64 || obB64Lines(f.bytes));
  }
  parts.push('--' + b + '--', '');
  const r = await obAuthed(env, 'drive', 'https://gmail.googleapis.com/upload/gmail/v1/users/me/messages/send?uploadType=media', {
    method: 'POST', headers: { 'Content-Type': 'message/rfc822' }, body: parts.join('\r\n')
  });
  if (!r.ok) { let m = ''; try { m = (await r.json()).error.message; } catch (e) {} throw new Error('Gmail said no (' + r.status + ')' + (m ? ': ' + m : '')); }
}
/* POST /api/staff/contract (owner only): upload + owner signature -> personal link */
async function obMakeContract(env, request, origin) {
  let form; try { form = await request.formData(); } catch (e) { return { ok: false, error: 'The upload didn’t arrive in one piece. Try again.' }; }
  const g = (k) => String(form.get(k) || '').trim();
  const firstName = g('firstName').slice(0, 40), lastName = g('lastName').slice(0, 40), email = g('email').slice(0, 120);
  const title = (g('title') || 'Employment Agreement').slice(0, 120), ownerName = (g('ownerName') || 'Linda Gorfolova, Director').slice(0, 80);
  if (!firstName || !lastName) return { ok: false, error: 'Add their first and last name.' };
  if (!obEmailOk(email)) return { ok: false, error: 'Add their email address so the contract can be sent.' };
  const file = form.get('file'), sig = form.get('ownerSig');
  if (!file || typeof file !== 'object' || !file.size) return { ok: false, error: 'Choose the contract PDF.' };
  if (file.size > OB_CONTRACT_MAX) return { ok: false, error: 'That PDF is over 10 MB. Export it again without large pictures.' };
  if (!sig || typeof sig !== 'object' || !sig.size || sig.size > 400000) return { ok: false, error: 'Sign in the box first.' };
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (String.fromCharCode(...bytes.subarray(0, 5)) !== '%PDF-') return { ok: false, error: 'That file isn’t a PDF. Download the contract as a PDF and choose that.' };
  /* the page count comes from the owner's browser (it opened the PDF with pdf-lib) */
  const pages = Math.max(0, Math.min(999, parseInt(g('pages'), 10) || 0));
  const sigBytes = new Uint8Array(await sig.arrayBuffer());
  if (sigBytes[0] !== 0x89 || sigBytes[1] !== 0x50 || sigBytes[2] !== 0x4E || sigBytes[3] !== 0x47) return { ok: false, error: 'The signature didn\u2019t come through. Clear it and sign again.' };
  const name = firstName + ' ' + lastName;
  let folder, fileId;
  try {
    folder = await obPersonFolder(env, name);
    fileId = await obPutFile(env, folder.id, name + ' - ' + title + ' (sent for signing).pdf', new Blob([bytes], { type: 'application/pdf' }));
    await obPutFile(env, folder.id, name + ' - ' + title + ' - employer signature.png', new Blob([sigBytes], { type: 'image/png' }));
  } catch (e) { return { ok: false, error: 'Google Drive didn’t save the contract (' + ((e && e.message) || 'failed') + '). Check Drive is connected above.' }; }
  const code = obCode();
  const rec = { firstName, lastName, email, role: 'all', mode: 'contract', xeroId: g('xeroId').slice(0, 40), via: 'contract', created: new Date().toISOString(), status: 'open',
    contract: { title, fileId, folderId: folder.id, folderUrl: folder.webViewLink || ('https://drive.google.com/drive/folders/' + folder.id), sha256: await obSha256(bytes), pages, bytes: bytes.length },
    owner: { name: ownerName, sig: obB64Bytes(sigBytes), signedAt: new Date().toISOString(), ip: request.headers.get('CF-Connecting-IP') || '', ua: (request.headers.get('User-Agent') || '').slice(0, 160) } };
  await env.TOKENS.put('join:' + code, JSON.stringify(rec), { expirationTtl: OB_LINK_DAYS * 86400 });
  const list = ((await env.TOKENS.get('staff:links', 'json')) || []).filter((l) => Date.now() - Date.parse(l.created) < OB_LINK_DAYS * 86400000);
  list.unshift({ code, created: rec.created });
  await env.TOKENS.put('staff:links', JSON.stringify(list.slice(0, 50)));
  const link = origin + '/join/' + code;
  let emailed = false, emailError = '';
  try {
    await obSendMail(env, email, 'Bainz: your ' + title + ' to read and sign',
      '<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#6B1A1A;background:#FDF7EE;padding:24px">'
      + '<p style="font-size:22px;font-weight:bold;margin:0 0 16px">Bainz.</p>'
      + '<p>Hi ' + obEsc(firstName) + ',</p>'
      + '<p>Your ' + obEsc(title) + ' is ready. I’ve signed it, and it’s your turn. The link below takes about 10 minutes: check your details, add your emergency contact, answer a quick health question, upload your ID and visa (VEVO) if you have one, read our safety induction, then read and sign the contract.</p>'
      + '<p>You don’t need your tax, super or bank details. Those stay as they are.</p>'
      + '<p style="margin:24px 0"><a href="' + link + '" style="background:#6B1A1A;color:#FDF7EE;padding:12px 22px;border-radius:999px;text-decoration:none;font-weight:bold">Read and sign my contract</a></p>'
      + '<p style="font-size:13px">Or copy this link: ' + link + '<br>The link is just for you and expires in ' + OB_LINK_DAYS + ' days. When you’ve signed, you’ll get the signed copy by email.</p>'
      + '<p>Thanks!<br>Linda<br>Bainz · 4 Baines Crescent, Torquay</p></div>');
    emailed = true;
  } catch (e) { emailError = (e && e.message) || 'failed'; }
  return { ok: true, url: link, emailed, emailError, pages };
}

function obUnder18(dob) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob || '')) return false;
  const [y, m, dd] = dob.split('-').map(Number);
  const [ty, tm, td] = obMelDate(new Date()).split('-').map(Number);
  return ty - y - ((tm < m || (tm === m && td < dd)) ? 1 : 0) < 18;
}
function obValidate(d, existing) {
  const bad = [];
  const p = d && d.personal || {};
  const u18 = obUnder18(p.dateOfBirth);
  if (!p.firstName || !p.lastName) bad.push('name');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.dateOfBirth || '')) bad.push('date of birth');
  else {
    /* OWNER DECISION 28 Oct 2026: no one under 15 (Melbourne date) */
    const [y, m, dd] = p.dateOfBirth.split('-').map(Number);
    const [ty, tm, td] = obMelDate(new Date()).split('-').map(Number);
    const age = ty - y - ((tm < m || (tm === m && td < dd)) ? 1 : 0);
    if (age < 15) bad.push('age (Bainz employs people aged 15 and over only)');
  }
  if (!p.address || !p.address.line1 || !/^\d{4}$/.test(p.address.postalCode || '')) bad.push('address');
  if (!p.email || !p.phone) bad.push('contact');
  const h = d.health || {};
  if (typeof h.disclosed !== 'boolean' || !h.acknowledged || (h.disclosed && !String(h.detail || '').trim())) bad.push('health declaration');
  const ec = d.emergencyContact || {};
  if (!ec.name || !ec.relationship || !ec.phone) bad.push('emergency contact');
  const t = d.tax || {};
  /* Current staff only send the parts they chose to update (5 Nov 2026) */
  const u = existing ? (d.updates || {}) : { tax: true, super: true, bank: true };
  if (u.tax) {
  if (t.tfnMode === 'provided' && !obTfnValid(t.tfn)) bad.push('tax file number');
  /* OWNER DECISION 13 Dec 2026: only under 18s may start while waiting for their TFN */
  if (!(existing ? ['provided'] : u18 ? ['provided', 'applied'] : ['provided']).includes(t.tfnMode)) bad.push(!existing && t.tfnMode === 'applied' ? 'tax file number (18 and over must give it)' : 'tax file number');
  if (!['AUSTRALIANRESIDENT', 'FOREIGNRESIDENT', 'WORKINGHOLIDAYMAKER'].includes(t.residency)) bad.push('residency');
  if (t.residency === 'WORKINGHOLIDAYMAKER' && !/^[A-Z]{2}$/.test(t.countryOfResidence || '')) bad.push('passport country');
  }
  const s = d.super || {};
  /* OWNER DECISION 13 Dec 2026: under 18s may start without a super fund; they send it within 14 days of getting their TFN */
  if (u.super && s.pending) { if (existing || !u18) bad.push('super (18 and over must give their fund)'); }
  else if (u.super && (!s.fundName || !OB_USI.test(String(s.usi || '').replace(/\s/g, '')) || !s.memberNumber)) bad.push('super');
  const b = d.bank || {};
  if (u.bank && (!b.accountName || !/^\d{6}$/.test(b.bsb || '') || !/^\d{5,9}$/.test(b.accountNumber || ''))) bad.push('bank');
  if (!['citizen', 'pr', 'visa'].includes((d.workRights || {}).status)) bad.push('work rights');
  /* Under 18 and ID without a date of birth: a parent or guardian confirms it */
  const ac = d.ageCheck || {};
  if (p.dateOfBirth && /^\d{4}-\d{2}-\d{2}$/.test(p.dateOfBirth)) {
    const [y, m, dd] = p.dateOfBirth.split('-').map(Number);
    const [ty, tm, td] = obMelDate(new Date()).split('-').map(Number);
    const age = ty - y - ((tm < m || (tm === m && td < dd)) ? 1 : 0);
    if (age < 18 && ac.idShowsDob !== true) {
      const pa = ac.parent || {};
      if (!pa.name || !pa.relationship || !pa.phone || !pa.confirmed) bad.push('parent or guardian confirmation');
    }
  }
  if ((d.media || {}).choice !== 'agreed') bad.push('photos and social media');
  if ((d.ageCheck || {}).under18 && !(d.media || {}).parentAgrees) bad.push('parent or guardian agreement for photos');
  const need = d.contractMode ? ['fwis', 'ohs', 'true', 'contract'] : ['fwis', 'ceis', 'ohs', 'true'];
  if (!need.every((k) => (d.acknowledged || []).includes(k))) bad.push('acknowledgements');
  if (d.contractMode && !(d.contract && d.contract.read && d.contract.agreed)) bad.push('contract (tick that you\u2019ve read it and agree)');
  return bad;
}

const OB_FILES = [['idFile', 'Photo ID'], ['parentIdFile', 'Parent or guardian ID'], ['vevoFile', 'VEVO statement'], ['foodFile', 'Food handler certificate'], ['doctorFile', 'Medical clearance']];

async function obSubmit(env, request, code) {
  const link = await env.TOKENS.get('join:' + code, 'json');
  if (!link) return json({ ok: false, error: 'This link has expired. Ask Linda for a new one.' }, 410);
  if (link.status === 'done') return json({ ok: false, error: 'This form has already been sent. Ask Linda if something needs changing.' }, 409);
  let form; try { form = await request.formData(); } catch (e) { return json({ ok: false, error: 'The form did not arrive in one piece. Try again.' }, 400); }
  let d; try { d = JSON.parse(String(form.get('data') || '')); } catch (e) { return json({ ok: false, error: 'The form did not arrive in one piece. Try again.' }, 400); }
  /* OWNER DECISION 28 Oct 2026: one form for everyone; "kitchen only" comes from their RSA answer */
  d.role = d.rsa === 'kitchen' ? 'kitchen' : 'all';
  /* Current staff (updated 5 Nov 2026): same form; tax, super and bank only if
     they chose to update them; changes go to their existing Xero employee. */
  const contractMode = link.mode === 'contract';
  const existing = link.mode === 'existing' || contractMode;
  d.existing = existing;
  d.contractMode = contractMode;
  /* Contract links (13 Nov 2026): no tax, super or bank at all */
  if (contractMode) d.updates = {};
  if (existing) {
    const u = d.updates || {};
    d.updates = { tax: !!u.tax, super: !!u.super, bank: !!u.bank };
    if (!d.updates.tax) d.tax = {};
    if (!d.updates.super) d.super = {};
    if (!d.updates.bank) d.bank = {};
  }
  const bad = obValidate(d, existing);
  if (bad.length) return json({ ok: false, error: 'Please check: ' + bad.join(', ') + '.' }, 400);
  if ((!existing || d.updates.super) && !d.super.pending) {
    const fund = await obUsiLookup(env, d.super.usi);
    if (fund && !fund.found) return json({ ok: false, error: 'We couldn’t find super fund USI ' + d.super.usi + ' in the national list of funds. Check it on your fund’s website or member statement.' }, 400);
    if (fund && fund.found) d.super.productName = fund.name;
  }

  const submittedAt = new Date();
  const name = d.personal.firstName + ' ' + d.personal.lastName;
  const out = { id: obCode().slice(0, 12), code, name, email: link.email || d.personal.email || '', xeroLinkId: link.xeroId || '', role: d.role, media: (d.media || {}).concern ? 'concern' : '', existing, submittedAt: submittedAt.toISOString(), xero: { ok: false }, drive: { ok: false } };

  out.contractMode = contractMode;
  /* 0. Contract (13 Nov 2026): make the signed copy first. If it can't be made,
     nothing is saved and the link stays open so they can send again. */
  let signedPdf = null;
  if (contractMode) {
    try {
      const sig = form.get('signature');
      if (!sig || typeof sig !== 'object' || !sig.size || sig.size > 400000) return json({ ok: false, error: 'Please sign in the box at the end.' }, 400);
      /* the signed copy is put together in their browser (see "Contracts to sign" above) */
      const sp = form.get('signedPdf');
      if (!sp || typeof sp !== 'object' || sp.size < 1000 || sp.size > 2 * OB_CONTRACT_MAX) throw new Error('the signed copy didn\u2019t arrive');
      signedPdf = new Uint8Array(await sp.arrayBuffer());
      if (String.fromCharCode(...signedPdf.subarray(0, 5)) !== '%PDF-') throw new Error('the signed copy isn\u2019t a PDF');
      out.contract = { ref: obContractRef(code), title: link.contract.title, sha256: link.contract.sha256, signedSha256: await obSha256(signedPdf) };
    } catch (e) {
      try { await obSendMail(env, OB_NOTIFY, 'Contract: ' + name + ' couldn\u2019t sign', '<p style="font-family:Arial,sans-serif">' + obEsc(name) + ' pressed Send but the signed contract couldn\u2019t be made: ' + obEsc((e && e.message) || 'failed') + '. Their link is still open.</p>'); } catch (e2) {}
      return json({ ok: false, error: 'Your contract couldn\u2019t be signed just now. Please try again in a few minutes, or tell Linda.' }, 502);
    }
  }

  /* 1. Xero */
  if (contractMode && !link.xeroId) out.xero = { ok: true, skipped: true, changed: [], notes: [] };
  else if (existing) {
    if (!link.xeroId) out.xero = { ok: false, error: 'this link isn\u2019t connected to their Xero employee', changed: [] };
    else try {
      const x = await obUpdateInXero(env, link.xeroId, d);
      out.xero = { ok: true, employeeId: link.xeroId, changed: x.changed, notes: x.notes, skipped: !x.changed.length };
    } catch (e) { out.xero = { ok: false, error: (e && e.message) || 'failed', changed: [] }; }
  }
  else try {
    const x = await obCreateInXero(env, d, submittedAt);
    out.xero = { ok: true, employeeId: x.employeeId, startDate: x.startDate, notes: x.notes };
  } catch (e) {
    out.xero = { ok: false, error: (e && e.message) || 'failed' };
  }

  /* 2. Drive */
  try {
    const root = await obRoot(env);
    /* OWNER DECISION 28 Oct 2026: one folder per person named "First Last",
       and every file inside starts with their name: "First Last - Photo ID.jpg" */
    const folder = contractMode && link.contract.folderId ? { id: link.contract.folderId, webViewLink: link.contract.folderUrl } : await obFolder(env, name, root);
    const saved = [];
    if (signedPdf) {
      const fname = name + ' - ' + link.contract.title + ' (signed).pdf';
      out.contract.fileId = await obPutFile(env, folder.id, fname, new Blob([signedPdf], { type: 'application/pdf' }));
      out.contract.fileName = fname;
      saved.push(fname);
    }
    const sig = form.get('signature');
    let sigDataUrl = '';
    if (sig && typeof sig === 'object' && sig.size) {
      await obPutFile(env, folder.id, name + ' - Signature.png', sig);
      saved.push(name + ' - Signature.png');
      if (sig.size < 200000) {
        const bytes = new Uint8Array(await sig.arrayBuffer());
        let bin = ''; for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
        sigDataUrl = 'data:image/png;base64,' + btoa(bin);
      }
    }
    const psig = form.get('parentSignature');
    if (psig && typeof psig === 'object' && psig.size) {
      await obPutFile(env, folder.id, name + ' - Parent or guardian signature.png', psig);
      saved.push(name + ' - Parent or guardian signature.png');
    }
    for (const [field, label] of OB_FILES) {
      const f = form.get(field);
      if (f && typeof f === 'object' && f.size) {
        const ext = ((String(f.name || '').match(/\.[A-Za-z0-9]{2,5}$/) || [''])[0] || (f.type === 'application/pdf' ? '.pdf' : '.jpg')).toLowerCase();
        await obPutFile(env, folder.id, name + ' - ' + label + ext, f);
        saved.push(name + ' - ' + label + ext);
      }
    }
    await obPutDoc(env, folder.id, name + ' - Onboarding record', obRecordHtml(d, {
      submittedAt, xeroOk: out.xero.ok, xeroSkipped: !!out.xero.skipped, xeroError: out.xero.error, startDate: out.xero.startDate, xeroChanged: out.xero.changed,
      files: saved, sigDataUrl, ua: (request.headers.get('User-Agent') || '').slice(0, 160),
      contract: contractMode ? { title: link.contract.title, ref: out.contract.ref, owner: link.owner.name, ownerAt: obMelStamp(new Date(link.owner.signedAt)), file: out.contract.fileName } : null
    }));
    out.drive = { ok: true, folderUrl: folder.webViewLink || ('https://drive.google.com/drive/folders/' + folder.id) };
    /* Xero failed: keep the exact details beside the record so "Try Xero again"
       on /staff can finish the job without retyping (deleted once it works). */
    if (!existing && !out.xero.ok) {
      try {
        const retry = { v: 1, personal: d.personal, tax: d.tax, super: d.super, bank: d.bank, role: d.role, submittedAt: out.submittedAt };
        out.drive.retryFileId = await obPutFile(env, folder.id, name + ' - Xero retry data.json', new Blob([JSON.stringify(retry)], { type: 'application/json' }));
      } catch (e) {}
    }
  } catch (e) {
    out.drive = { ok: false, error: (e && e.message) || 'failed' };
  }

  if (existing && !out.drive.ok) {
    return json({ ok: false, error: 'Your details couldn’t be saved just now. Please try again in a few minutes, or tell Linda.' }, 502);
  }
  /* Contract: both parties get the signed copy by email */
  if (signedPdf) {
    const fname = name + ' - ' + link.contract.title + ' (signed).pdf';
    const files = [{ name: fname, type: 'application/pdf', b64: obB64Lines(signedPdf) }];
    const to = link.email || d.personal.email;
    try {
      await obSendMailFiles(env, to, 'Your signed ' + link.contract.title,
        '<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#6B1A1A;background:#FDF7EE;padding:24px">'
        + '<p style="font-size:22px;font-weight:bold;margin:0 0 16px">Bainz.</p><p>Hi ' + obEsc(d.personal.firstName) + ',</p>'
        + '<p>Thanks for signing. Your copy of the ' + obEsc(link.contract.title) + ', signed by you and by ' + obEsc(link.owner.name) + ', is attached. Please keep it somewhere safe.</p>'
        + '<p>Thanks!<br>Linda<br>Bainz \u00b7 4 Baines Crescent, Torquay</p></div>', files);
      out.contract.emailedTo = to;
    } catch (e) { out.contract.emailError = (e && e.message) || 'failed'; }
    try {
      await obSendMailFiles(env, OB_NOTIFY, 'Signed: ' + name + ' - ' + link.contract.title,
        '<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#6B1A1A;background:#FDF7EE;padding:24px">'
        + '<p>' + obEsc(name) + ' signed the ' + obEsc(link.contract.title) + ' on ' + obEsc(obMelStamp(submittedAt)) + '. The copy signed by both of you is attached (ref ' + obEsc(out.contract.ref) + ') and saved in <a href="' + obEsc(out.drive.folderUrl) + '" style="color:#6B1A1A">their Drive folder</a>.</p>'
        + (out.contract.emailError ? '<p><b>Their copy didn\u2019t email (' + obEsc(out.contract.emailError) + '). Forward this one to ' + obEsc(to) + '.</b></p>' : '<p>Their copy was emailed to ' + obEsc(to) + '.</p>')
        + '</div>', files);
    } catch (e) { /* it's in Drive either way */ }
  }
  if (!out.xero.ok && !out.drive.ok) {
    /* nothing landed anywhere: keep the link open so they can send again */
    return json({ ok: false, error: 'Your details couldn’t be sent just now. Please try again in a few minutes, or tell Linda.' }, 502);
  }
  await env.TOKENS.put('sub:' + out.id, JSON.stringify(out));
  /* Tax file number applied for and/or (under 18, 13 Dec 2026) no super fund yet:
     one personal link to send what's missing; it updates Xero and Drive. */
  const needTfn = !existing && !!(d.tax && d.tax.tfnMode === 'applied');
  const needSuper = !existing && !!(d.super && d.super.pending);
  if (needTfn || needSuper) {
    let tfnUrl = '';
    /* OWNER DECISION 28 Oct 2026: email them a personal link to a full TFN
       declaration for when the number arrives; it updates Xero and Drive.
       The link lasts 60 days (90 when super is also outstanding). */
    try {
      const tcode = obCode();
      const folderId = out.drive.ok ? ((out.drive.folderUrl || '').match(/folders\/([A-Za-z0-9_-]+)/) || [])[1] || '' : '';
      await env.TOKENS.put('tfnlink:' + tcode, JSON.stringify({ subId: out.id, name, firstName: d.personal.firstName, email: d.personal.email,
        employeeId: out.xero.employeeId || '', folderId, created: out.submittedAt, status: 'open', needTfn, needSuper }), { expirationTtl: (needSuper ? 90 : 60) * 86400 });
      const tlink = new URL(request.url).origin + '/tfn/' + tcode;
      tfnUrl = tlink;
      await obSendMail(env, d.personal.email, obFollowSubject(needTfn, needSuper), obFollowEmail(d.personal.firstName, tlink, needTfn, needSuper, 'start'));
    } catch (e) { /* the form is saved either way; Linda still gets the notice */ }
    const pend = (await env.TOKENS.get('tfn:pending', 'json')) || [];
    const due = (needTfn ? 28 : 14) * 86400000;
    pend.push({ id: out.id, name, firstName: d.personal.firstName, email: d.personal.email, phone: d.personal.phone, submittedAt: out.submittedAt,
      needTfn, needSuper,
      dueAt: new Date(submittedAt.getTime() + due).toISOString(),
      ownerAt: new Date(submittedAt.getTime() + due + 2 * 86400000).toISOString(), tfnUrl, reminded: [] });
    await env.TOKENS.put('tfn:pending', JSON.stringify(pend.slice(-100)));
  }
  const idx = (await env.TOKENS.get('staff:index', 'json')) || [];
  idx.unshift(out.id);
  await env.TOKENS.put('staff:index', JSON.stringify(idx.slice(0, 300)));
  await env.TOKENS.put('join:' + code, JSON.stringify({ ...link, status: 'done', subId: out.id }), { expirationTtl: 90 * 86400 });
  try { await obNotifyOwner(env, out, d, new URL(request.url).origin); } catch (e) { /* the form is saved either way */ }
  return json({ ok: true });
}

/* USI check against Xero's catalogue of regulated super funds (cached 7 days).
   Returns { found:true, name, abn } / { found:false } / null when Xero can't be asked. */
async function obUsiLookup(env, usi) {
  usi = String(usi || '').replace(/\s/g, '').toUpperCase();
  if (!OB_USI.test(usi)) return { found: false };
  const key = 'usi:' + usi;
  const cached = await env.TOKENS.get(key, 'json');
  if (cached) return cached;
  try {
    const t = await xeroTenant(env, makeHelpers(env, 'accounting'));
    const r = await obXpay(env, t.id, '/SuperfundProducts?USI=' + encodeURIComponent(usi));
    const pr = (r.SuperFundProducts || []).find((x) => String(x.USI || '').toUpperCase() === usi) || (r.SuperFundProducts || [])[0];
    const out = pr ? { found: true, name: pr.ProductName || '', abn: pr.ABN || '' } : { found: false };
    await env.TOKENS.put(key, JSON.stringify(out), { expirationTtl: 7 * 86400 });
    return out;
  } catch (e) { return null; }
}

async function obJoinRoute(env, request, url, path) {
  const u = /^\/api\/join\/([A-Za-z0-9_-]{16,40})\/usi$/.exec(path);
  if (u && request.method === 'GET') {
    const link = await env.TOKENS.get('join:' + u[1], 'json');
    if (!link || link.status === 'done') return json({ error: 'link' }, 410);
    const r = await obUsiLookup(env, url.searchParams.get('usi'));
    return json(r || { unknown: true });
  }
  /* the contract PDF for a contract link (13 Nov 2026), streamed from Drive */
  const c = /^\/api\/join\/([A-Za-z0-9_-]{16,40})\/contract$/.exec(path);
  if (c && request.method === 'GET') {
    const link = await env.TOKENS.get('join:' + c[1], 'json');
    if (!link || link.status === 'done' || link.mode !== 'contract') return new Response('This link has expired.', { status: 410 });
    try {
      const bytes = await obDriveBytes(env, link.contract.fileId);
      /* never hand out a contract that differs from the one the owner signed */
      if (await obSha256(bytes) !== link.contract.sha256) return new Response('This contract has changed since Linda signed it. Ask her for a new link.', { status: 409 });
      return new Response(bytes, { headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': 'inline; filename="' + (link.contract.title || 'Contract').replace(/[^A-Za-z0-9 ._-]/g, '') + '.pdf"', 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex' } });
    } catch (e) { return new Response('The contract couldn\u2019t be opened just now. Try again in a minute.', { status: 502 }); }
  }
  /* server time, IP and device for the signing record, just before they sign */
  const st = /^\/api\/join\/([A-Za-z0-9_-]{16,40})\/stamp$/.exec(path);
  if (st && request.method === 'GET') {
    const link = await env.TOKENS.get('join:' + st[1], 'json');
    if (!link || link.status === 'done' || link.mode !== 'contract') return json({ error: 'link' }, 410);
    const now = new Date();
    return json({ when: obMelStamp(now), iso: now.toISOString(), ip: request.headers.get('CF-Connecting-IP') || '', ua: (request.headers.get('User-Agent') || '').slice(0, 160) });
  }
  const m = /^\/(api\/)?join\/([A-Za-z0-9_-]{16,40})$/.exec(path);
  if (!m) return new Response('Not found', { status: 404 });
  const code = m[2];
  if (m[1]) {
    if (request.method !== 'POST') return json({ error: 'not found' }, 404);
    return obSubmit(env, request, code);
  }
  const link = await env.TOKENS.get('join:' + code, 'json');
  let state = 'open';
  if (!link) state = 'expired';
  else if (link.status === 'done') state = 'done';
  let xero = null;
  if (state === 'open' && (link.mode === 'existing' || link.mode === 'contract') && link.xeroId) {
    try { xero = await obXeroSummary(env, link.xeroId); } catch (e) { xero = null; }
  }
  const boot = JSON.stringify({ state, role: (link && link.role) || 'foh', mode: (link && link.mode) || 'new', firstName: (link && link.firstName) || '', lastName: (link && link.lastName) || '', email: (link && link.email) || '', xero,
    contract: link && link.mode === 'contract' && state === 'open' ? { title: link.contract.title, pages: link.contract.pages, sha256: link.contract.sha256, ref: obContractRef(code),
      owner: link.owner.name, ownerAt: obMelStamp(new Date(link.owner.signedAt)), ownerIp: link.owner.ip || '', ownerUa: link.owner.ua || '', ownerSig: link.owner.sig } : null }).replace(/</g, '\\u003c');
  return htmlResponse(onboardHtml.replace('/*__BOOT__*/null', boot));
}

async function obStaffStatus(env) {
  const x = await getTokens(env, 'accounting');
  const g = await getTokens(env, 'drive');
  const idx = (await env.TOKENS.get('staff:index', 'json')) || [];
  const subs = [];
  for (const id of idx.slice(0, 40)) { const s = await env.TOKENS.get('sub:' + id, 'json'); if (s) subs.push(s); }
  const open = (await env.TOKENS.get('staff:links', 'json')) || [];
  const links = [];
  for (const l of open) {
    const v = await env.TOKENS.get('join:' + l.code, 'json');
    if (v && v.status !== 'done') links.push({ code: l.code, firstName: v.firstName, lastName: v.lastName || '', email: v.email || '', role: v.role, mode: v.mode || 'new', xeroId: v.xeroId || '', contractTitle: (v.contract && v.contract.title) || '', connecteam: v.connecteam || null, created: v.created });
  }
  return {
    xero: { connected: !!(x && x.access_token), payroll: !!(x && /payroll\.employees/.test(x.scope || '')) },
    drive: { connected: !!(g && g.refresh_token), mail: !!(g && g.refresh_token && /gmail\.send/.test(g.scope || '')), keysSet: !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) },
    links, subs,
    inductions: ((await env.TOKENS.get('ind:index', 'json')) || []).slice(0, 40),
    tfnPending: ((await env.TOKENS.get('tfn:pending', 'json')) || []).map((p) => ({ id: p.id, name: p.name, submittedAt: p.submittedAt, dueAt: p.dueAt, needTfn: p.needTfn !== false, needSuper: !!p.needSuper }))
  };
}

/* Gmail: one plain HTML email from the connected hello@bainz.au account */
function obB64Url(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = ''; for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function obStd64(s) { const b = obB64Url(s).replace(/-/g, '+').replace(/_/g, '/'); return b + '='.repeat((4 - b.length % 4) % 4); }
function obMimeWord(s) { return '=?UTF-8?B?' + obStd64(s) + '?='; }
async function obSendMail(env, to, subject, html) {
  const raw = [
    'To: ' + to,
    'Subject: ' + obMimeWord(subject),
    'MIME-Version: 1.0',
    'Content-Type: text/html; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    obStd64(html).replace(/(.{76})/g, '$1\r\n')
  ].join('\r\n');
  await obG(env, 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ raw: obB64Url(raw) })
  });
}

async function obSendInvite(env, to, firstName, link, role, existing) {
  const hi = firstName ? 'Hi ' + obEsc(firstName) + ',' : 'Hi,';
  if (existing) return obSendMail(env, to, 'Bainz: please update your staff details',
    '<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#6B1A1A;background:#FDF7EE;padding:24px">'
    + '<p style="font-size:22px;font-weight:bold;margin:0 0 16px">Bainz.</p>'
    + '<p>' + hi + '</p>'
    + '<p>We\u2019re bringing everyone\u2019s staff records up to date. Please fill in this form when you get a moment. It takes about 10 minutes: check your contact details, add your emergency contact, answer a quick health question, upload a photo of your ID and your certificates, and read and sign our safety induction.</p>'
    + '<p>For your tax, super and bank details, just tick <b>No change needed</b> if they\u2019re still right. If something has changed, update it in the form and we\u2019ll update payroll for you.</p>'
    + '<p style="margin:24px 0"><a href="' + link + '" style="background:#6B1A1A;color:#FDF7EE;padding:12px 22px;border-radius:999px;text-decoration:none;font-weight:bold">Update my details</a></p>'
    + '<p style="font-size:13px">Or copy this link: ' + link + '<br>The link is just for you and expires in ' + OB_LINK_DAYS + ' days.</p>'
    + '<p>Thanks!<br>Linda<br>Bainz \u00b7 4 Baines Crescent, Torquay</p></div>');
  const html = '<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#6B1A1A;background:#FDF7EE;padding:24px">'
    + '<p style="font-size:22px;font-weight:bold;margin:0 0 16px">Welcome to Bainz.</p>'
    + '<p>' + hi + '</p>'
    + '<p>Before your first shift, please fill in your new starter form. It takes about 10 minutes and covers your details, tax file number declaration, super, bank account and a short safety induction.</p>'
    + '<p>Have these handy: your tax file number, your bank BSB and account number, your super fund name, USI and member number, and a photo of your driver\u2019s licence or passport' + ' (and your RSA if you have one)' + '.</p>'
    + '<p style="margin:24px 0"><a href="' + link + '" style="background:#6B1A1A;color:#FDF7EE;padding:12px 22px;border-radius:999px;text-decoration:none;font-weight:bold">Open my form</a></p>'
    + '<p style="font-size:13px">Or copy this link: ' + link + '<br>The link is just for you and expires in ' + OB_LINK_DAYS + ' days.</p>'
    + '<p>See you soon,<br>Linda<br>Bainz \u00b7 4 Baines Crescent, Torquay</p></div>';
  const raw = [
    'To: ' + to,
    'Subject: ' + obMimeWord('Welcome to Bainz: your new starter form'),
    'MIME-Version: 1.0',
    'Content-Type: text/html; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    obStd64(html).replace(/(.{76})/g, '$1\r\n')
  ].join('\r\n');
  await obG(env, 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ raw: obB64Url(raw) })
  });
}

/* Owner-only: what Xero actually saved for an employee (TFN and bank masked) */
async function obEmployeeCheck(env, id) {
  const t = await xeroTenant(env, makeHelpers(env, 'accounting'));
  const r = await obXpay(env, t.id, '/Employees/' + encodeURIComponent(id));
  const e = (r.Employees || [])[0] || {};
  const mask = (o) => {
    if (Array.isArray(o)) return o.map(mask);
    if (o && typeof o === 'object') {
      const c = {};
      for (const k of Object.keys(o)) {
        if (/^(TaxFileNumber|AccountNumber|BSB)$/.test(k) && o[k]) c[k] = '•••' + String(o[k]).slice(-2);
        else c[k] = mask(o[k]);
      }
      return c;
    }
    return o;
  };
  const [cals, items] = await Promise.all([obXpay(env, t.id, '/PayrollCalendars'), obXpay(env, t.id, '/PayItems')]);
  return {
    employee: mask(e),
    calendars: (cals.PayrollCalendars || []).map((c) => ({ id: c.PayrollCalendarID, name: c.Name, type: c.CalendarType })),
    earningsRates: ((items.PayItems && items.PayItems.EarningsRates) || []).map((x) => ({ id: x.EarningsRateID, name: x.Name, type: x.EarningsType, rateType: x.RateType }))
  };
}

async function obNotifyOwner(env, out, d, origin) {
  const g = await getTokens(env, 'drive');
  if (!g || !/gmail\.send/.test(g.scope || '')) return;
  const todo = [];
  if (out.contractMode) {
    todo.push(out.contract && out.contract.fileId ? 'Signed ' + out.contract.title + ' (ref ' + out.contract.ref + ') is in their Drive folder' + (out.contract.emailedTo ? ' and was emailed to ' + out.contract.emailedTo + '.' : '. Their copy didn\u2019t email: forward it to them.') : 'The signed contract didn\u2019t save to Drive. Check their folder.');
    todo.push('In Xero: update their employment to match the agreement (employment basis, salary, pay template, leave).');
  }
  if (out.xero.skipped) { /* contract link not tied to Xero: nothing to report */ }
  else if (out.existing) {
    if (out.xero.ok) todo.push((out.xero.changed || []).length ? 'Xero updated with their new ' + out.xero.changed.join(', ') + '.' : 'No changes needed in Xero.');
    else todo.push('Xero wasn\u2019t updated (' + out.xero.error + '). If they changed anything, update Xero by hand from their record in Drive.');
    for (const n of (out.xero.notes || [])) todo.push(n);
  }
  else if (out.xero.ok) {
    todo.push('In Xero: set the holiday group to Victoria, the classification and the pay template.');
    for (const n of (out.xero.notes || [])) if (!/^Set by hand/.test(n)) todo.push(n);
  } else todo.push('Xero didn\u2019t take it (' + out.xero.error + '). Open New staff and tap Try Xero again. If that still fails, add them by hand using the record in Drive.');
  if (d.workRights && d.workRights.status === 'visa') todo.push('Visa holder (subclass ' + (d.workRights.visaSubclass || '?') + '): check their VEVO statement in Drive (work conditions, expiry) before their first shift.');
  if (!out.existing && d.super && d.super.pending) todo.push('Under 18 with no super fund yet: Xero has no super fund for them. They\u2019ve been emailed a link to send their fund details within 14 days of getting their tax file number (it updates Xero and Drive). You\u2019ll be emailed if they don\u2019t. If it isn\u2019t in by the next super payment, pay into the stapled or default fund.');
  if (!out.existing && d.tax && d.tax.tfnMode === 'applied') todo.push('They\u2019ve applied for a tax file number. They\u2019ve been emailed a link to send it with a signed declaration when it arrives (it updates Xero and Drive). They get a reminder on day 28, and you\u2019ll be told on day 30 if it still hasn\u2019t come.');
  if (d.ageCheck && d.ageCheck.under18) todo.push(d.ageCheck.parent
    ? 'Under 18: ' + d.ageCheck.parent.name + ' (' + d.ageCheck.parent.relationship + ') confirmed their date of birth. Check the parent ID in Drive.'
    : 'Under 18: check the date of birth on their photo ID in Drive matches ' + d.personal.dateOfBirth + '.');
  if (d.media && d.media.concern) todo.push('Social media: they\u2019ve given a safety or personal reason not to appear online. Read it in their Drive record and talk to them before anyone posts them.');
  if (d.health && d.health.disclosed) todo.push('They disclosed a pre-existing injury or condition. Read the health section of their record in Drive. If it matters for the job, ask for a fitness-for-work note from their doctor before rostering duties that could affect it (unless they uploaded one).');
  if (d.rsa === 'will') todo.push('No RSA yet: they\u2019ve agreed to get one when asked.');
  if (!out.drive.ok) todo.push('Drive didn\u2019t save (' + out.drive.error + '). Ask them to send their ID photos again.');
  const li = (t) => '<li style="margin:0 0 6px">' + obEsc(t) + '</li>';
  const html = '<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#6B1A1A;background:#FDF7EE;padding:24px">'
    + '<p style="font-size:20px;font-weight:bold;margin:0 0 12px">' + obEsc(out.name) + (out.contractMode ? ' signed their contract and updated their records' : out.existing ? ' updated their staff records' : ' sent their new starter form') + '</p>'
    + '<p>' + (d.role === 'kitchen' ? 'Kitchen only' : 'Front of house and/or kitchen') + (out.existing ? '' : ', casual') + '. Sent ' + obEsc(obMelStamp(new Date(out.submittedAt))) + '.</p>'
    + (out.xero.skipped ? '<p><b>Xero:</b> not linked, nothing changed<br>' : out.existing ? '<p><b>Xero:</b> ' + (out.xero.ok ? ((out.xero.changed || []).length ? 'updated (' + obEsc(out.xero.changed.join(', ')) + ')' : 'no changes') : 'NOT updated') + '<br>' : '<p><b>Xero:</b> ' + (out.xero.ok ? 'added as an employee, start date ' + obEsc(out.xero.startDate) : 'NOT added') + '<br>')
    + '<b>Drive:</b> ' + (out.drive.ok ? '<a href="' + obEsc(out.drive.folderUrl) + '" style="color:#6B1A1A">open their folder</a>' : 'NOT saved') + '</p>'
    + '<p style="margin:16px 0 6px"><b>Still to do</b></p><ul style="padding-left:20px;margin:0">' + todo.map(li).join('') + '</ul>'
    + '<p style="margin-top:20px"><a href="' + origin + '/staff" style="color:#6B1A1A">Open New staff</a></p></div>';
  const raw = [
    'To: ' + OB_NOTIFY,
    'Subject: ' + obMimeWord((out.contractMode ? 'Contract + records: ' + out.name + ' signed' : out.existing ? 'Staff records: ' + out.name + ' sent their form' : 'New starter: ' + out.name + ' sent their form') + (out.xero.ok && out.drive.ok ? '' : ' (needs a look)')),
    'MIME-Version: 1.0',
    'Content-Type: text/html; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    obStd64(html).replace(/(.{76})/g, '$1\r\n')
  ].join('\r\n');
  await obG(env, 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ raw: obB64Url(raw) })
  });
}

/* OWNER DECISION 28 Oct 2026: the manager (rostering password, 'r1' session) can
   use New staff to email forms and see who has filled them in. Owner only: Drive
   file lists, the Xero employee check, removing records, and the connections. */
/* Daily (cron): one email to hello@bainz.au on day 28 for anyone still waiting
   on a tax file number. "Got it" on /staff removes them from the list. */
async function obTfnReminders(env) {
  /* OWNER DECISION 28 Oct 2026: day 28 -> the starter gets a reminder with their
     link; day 30 -> hello@bainz.au is told if it still hasn't come in.
     13 Dec 2026: same for an under 18's super fund, due 14 days after they
     started (no TFN needed) or after they sent their TFN; told 2 days later. */
  const pend = (await env.TOKENS.get('tfn:pending', 'json')) || [];
  if (!pend.length) return;
  const now = Date.now();
  const day = (iso) => obMelStamp(new Date(iso)).replace(/ at .*/, '');
  let changed = false;
  for (const p of pend) {
    p.reminded = p.reminded || [];
    const needTfn = p.needTfn !== false, needSuper = !!p.needSuper;
    if (now >= Date.parse(p.dueAt) && !p.reminded.includes('staff28')) {
      if (p.email && p.tfnUrl) {
        try {
          await obSendMail(env, p.email, needTfn ? 'Reminder: your tax file number for Bainz' : 'Reminder: your super fund details for Bainz', obFollowEmail(p.firstName || p.name, p.tfnUrl, needTfn, needSuper, 'reminder'));
          p.reminded.push('staff28'); changed = true;
        } catch (e) { /* tries again tomorrow */ }
      } else { p.reminded.push('staff28'); changed = true; }
    }
    const ownerAt = p.ownerAt || new Date(Date.parse(p.dueAt) + 2 * 86400000).toISOString();
    if (now >= Date.parse(ownerAt) && !p.reminded.includes('owner30')) {
      const what = needTfn && needSuper ? 'tax file number or super fund' : needTfn ? 'tax file number' : 'super fund';
      const html = '<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#6B1A1A;background:#FDF7EE;padding:24px">'
        + '<p style="font-size:20px;font-weight:bold;margin:0 0 12px">Still no ' + what + ': ' + obEsc(p.name) + '</p>'
        + (needTfn
          ? '<p>' + obEsc(p.name) + ' said they were waiting for a tax file number when they sent their form on ' + obEsc(day(p.submittedAt)) + '. Their 28 days ended on ' + obEsc(day(p.dueAt)) + ' and they haven’t sent it. They were emailed a reminder with their link on that day.</p><p>Until you have it, tax has to be withheld at the top rate plus Medicare.</p>'
          : '<p>' + obEsc(p.name) + ' (under 18) had no super fund yet. Their 14 days to send it ended on ' + obEsc(day(p.dueAt)) + ' and they haven’t sent it. They were emailed a reminder with their link on that day.</p><p>Super still has to be paid by the due date. If they don’t choose a fund, request their stapled fund from the ATO (Online services for business) or pay into the default fund.</p>')
        + (needTfn && needSuper ? '<p>They also still need to send their super fund details.</p>' : '')
        + '<p>Contact: ' + obEsc(p.phone || '') + (p.email ? ' · ' + obEsc(p.email) : '') + '</p>'
        + '<p>If they give it to you another way, add it in Xero and tick <b>Got it</b> on the New staff page.</p></div>';
      try {
        await obSendMail(env, OB_NOTIFY, 'Still no ' + what + ' from ' + p.name, html);
        p.reminded.push('owner30'); changed = true;
      } catch (e) { /* tries again tomorrow */ }
    }
  }
  if (changed) await env.TOKENS.put('tfn:pending', JSON.stringify(pend));
}

function obEmailOk(e) { return /^[^@\s<>,;]+@[^@\s<>,;]+\.[^@\s<>,;]+$/.test(e); }
async function obMakeLink(env, origin, b, via) {
  const code = obCode();
  const email = String(b.email || '').trim().slice(0, 120);
  if (email && !obEmailOk(email)) return { ok: false, error: 'Check the email address.' };
  const rec = { firstName: String(b.firstName || '').trim().slice(0, 40), lastName: String(b.lastName || '').trim().slice(0, 40), email, role: 'all', mode: b.mode === 'existing' ? 'existing' : 'new', xeroId: String(b.xeroId || '').slice(0, 40), via: via || 'staff', created: new Date().toISOString(), status: 'open' };
  if (b.ct) rec.connecteam = { at: rec.created, userId: b.ct.userId, by: b.ct.by };
  await env.TOKENS.put('join:' + code, JSON.stringify(rec), { expirationTtl: OB_LINK_DAYS * 86400 });
  const list = ((await env.TOKENS.get('staff:links', 'json')) || []).filter((l) => Date.now() - Date.parse(l.created) < OB_LINK_DAYS * 86400000);
  list.unshift({ code, created: rec.created });
  await env.TOKENS.put('staff:links', JSON.stringify(list.slice(0, 50)));
  const link = origin + '/join/' + code;
  let emailed = false, emailError = '';
  if (email) {
    try { await obSendInvite(env, email, rec.firstName, link, rec.role, rec.mode === 'existing'); emailed = true; }
    catch (e) { emailError = (e && e.message) || 'failed'; }
  }
  return { ok: true, url: link, emailed, emailError };
}

/* Poster QR (28 Oct 2026): /start/<poster code> lets a new starter request their
   form by email. The code lives in KV; Linda can reset it on /staff (old posters
   stop working). Limits: 3 requests per email per day, 30 per hour overall. */
async function obPosterCode(env, reset) {
  let c = reset ? null : await env.TOKENS.get('sys:poster');
  if (!c) { c = obCode().replace(/[^A-Za-z0-9]/g, '').slice(0, 20); await env.TOKENS.put('sys:poster', c); }
  return c;
}
async function obStartRoute(env, request, url, path) {
  const m = /^\/(api\/)?start\/([A-Za-z0-9]{8,40})$/.exec(path);
  if (!m) return new Response('Not found', { status: 404 });
  const valid = m[2] === await env.TOKENS.get('sys:poster');
  if (!m[1]) return htmlResponse(startHtml.replace('/*__BOOT__*/null', JSON.stringify({ state: valid ? 'open' : 'expired' })));
  if (request.method !== 'POST') return json({ error: 'not found' }, 404);
  if (!valid) return json({ ok: false, error: 'This poster is out of date. Ask the manager for help.' }, 410);
  let b = {}; try { b = await request.json(); } catch (e) {}
  if (b.website) return json({ ok: true }); /* honeypot */
  const first = String(b.firstName || '').trim(), last = String(b.lastName || '').trim(), email = String(b.email || '').trim().toLowerCase();
  if (!first || !last) return json({ ok: false, error: 'Enter your first and last name.' }, 400);
  if (!obEmailOk(email)) return json({ ok: false, error: 'Check your email address.' }, 400);
  const hour = 'start:h:' + new Date().toISOString().slice(0, 13);
  const nh = Number(await env.TOKENS.get(hour) || 0);
  if (nh >= 30) return json({ ok: false, error: 'Too many requests right now. Try again in an hour, or ask the manager.' }, 429);
  const ek = 'start:e:' + email;
  const ne = Number(await env.TOKENS.get(ek) || 0);
  if (ne >= 3) return json({ ok: false, error: 'We\u2019ve already sent this email a few forms today. Check your inbox and junk folder, or ask the manager.' }, 429);
  await env.TOKENS.put(hour, String(nh + 1), { expirationTtl: 7200 });
  await env.TOKENS.put(ek, String(ne + 1), { expirationTtl: 86400 });
  /* OWNER DECISION 28 Oct 2026: the poster is for new starters only */
  const r = await obMakeLink(env, url.origin, { firstName: first, lastName: last, email, mode: 'new' }, 'poster');
  if (!r.ok) return json({ ok: false, error: r.error }, 400);
  if (!r.emailed) return json({ ok: false, error: 'We couldn\u2019t send the email just now. Please ask the manager.' }, 502);
  return json({ ok: true });
}

/* ---- "Try Xero again" (4 Nov 2026, owner request) ----
   For a new starter whose Xero step failed: read their details back from Drive
   (the retry JSON if saved, otherwise their onboarding record Doc), check they
   aren't already in Xero, then create them exactly like the form does. */
async function obGRaw(env, url) {
  const r = await obAuthed(env, 'drive', url, {});
  if (!r.ok) { const e = new Error('Google Drive said no (' + r.status + ')'); e.status = r.status; throw e; }
  return r.text();
}
function obHtmlText(h) {
  return String(h).replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;|&#x27;|&rsquo;|&#8217;/g, '\u2019').replace(/&bull;|&#8226;/g, '\u2022').replace(/\s+/g, ' ').trim();
}
/* Rebuild the form's data from the record Doc exported as HTML (rows are label | value) */
function obParseRecord(html, sub) {
  const rows = {};
  const trs = String(html).match(/<tr[\s\S]*?<\/tr>/gi) || [];
  for (const tr of trs) {
    const tds = tr.match(/<td[\s\S]*?<\/td>/gi) || [];
    if (tds.length < 2) continue;
    const k = obHtmlText(tds[0]), v = obHtmlText(tds[1]);
    if (k && !(k in rows)) rows[k] = v;
  }
  const need = [];
  const nameParts = (rows['Name'] || sub.name || '').trim().split(/\s+/);
  const addr = (rows['Address'] || '').split(',').map((x) => x.trim());
  const postalCode = addr.pop() || '', region = addr.pop() || '', city = addr.pop() || '', line1 = addr.join(', ');
  const tfnRaw = rows['Tax file number'] || '';
  const tfnDigits = tfnRaw.replace(/\D/g, '');
  let tfnMode = '';
  if (/^Not given: has applied/i.test(tfnRaw)) tfnMode = 'applied';
  else if (/•|\u2022|full number is in Xero/.test(tfnRaw)) need.push('tax file number (the record only shows it masked)');
  else if (obTfnValid(tfnDigits)) tfnMode = 'provided';
  else need.push('tax file number');
  const resRaw = rows['Residency'] || '';
  const residency = /^Australian resident/i.test(resRaw) ? 'AUSTRALIANRESIDENT' : /^Foreign/i.test(resRaw) ? 'FOREIGNRESIDENT' : /^Working holiday/i.test(resRaw) ? 'WORKINGHOLIDAYMAKER' : '';
  if (!residency) need.push('residency');
  const acc = (rows['Account number'] || '');
  if (/•|\u2022|full number is in Xero/.test(acc)) need.push('bank account (the record only shows it masked)');
  const d = {
    personal: {
      firstName: nameParts.shift() || '', lastName: nameParts.join(' '),
      dateOfBirth: (rows['Date of birth'] || '').trim(),
      gender: ({ Male: 'M', Female: 'F', 'Non-binary / gender diverse': 'I' })[rows['Gender']] || 'N',
      address: { line1, city, region, postalCode, country: 'AUSTRALIA' },
      phone: (rows['Mobile'] || '').replace(/[\s()-]/g, ''), email: (rows['Email'] || '').trim()
    },
    tax: { tfnMode, tfn: tfnMode === 'provided' ? tfnDigits : '', residency,
      countryOfResidence: ((resRaw.match(/passport country ([A-Z]{2})/) || [])[1]) || '',
      claimTaxFreeThreshold: /^yes/i.test(rows['Claims tax-free threshold from Bainz'] || ''),
      studyTrainingLoan: /^yes/i.test(rows['Study or training loan'] || '') },
    super: { fundName: rows['Fund'] || '', usi: (rows['USI'] || '').replace(/\s*\(checked:.*$/, '').replace(/\s/g, '').toUpperCase(), memberNumber: (rows['Member number'] || '').trim() },
    bank: { accountName: rows['Account name'] || '', bsb: (rows['BSB'] || '').replace(/\D/g, ''), accountNumber: acc.replace(/\D/g, '') },
    role: /^Kitchen only/i.test(rows['Role'] || '') ? 'kitchen' : 'all'
  };
  if (!d.personal.firstName || !d.personal.lastName) need.push('name');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.personal.dateOfBirth)) need.push('date of birth');
  if (!/^\d{4}$/.test(d.personal.address.postalCode)) need.push('address');
  if (/^Not yet/i.test(rows['Fund'] || '')) d.super = { pending: true, fundName: '', usi: '', memberNumber: '' };
  else if (!OB_USI.test(d.super.usi) || !d.super.memberNumber) need.push('super');
  if (!/^\d{6}$/.test(d.bank.bsb) || !/^\d{5,9}$/.test(d.bank.accountNumber) || !d.bank.accountName) { if (!need.some((n) => /^bank/.test(n))) need.push('bank'); }
  return { d, need };
}
function obXDateToYmd(x) {
  const m = /Date\((\d+)/.exec(String(x || ''));
  return m ? new Date(Number(m[1])).toISOString().slice(0, 10) : String(x || '').slice(0, 10);
}
async function obXeroRetry(env, id) {
  const sub = await env.TOKENS.get('sub:' + id, 'json');
  if (!sub) return { ok: false, error: 'Couldn’t find that form.' };
  if (sub.existing) return { ok: false, error: 'This was a records update, so nothing goes to Xero.' };
  if (sub.xero && sub.xero.ok) return { ok: true, already: true, employeeId: sub.xero.employeeId };
  if (!sub.drive || !sub.drive.ok) return { ok: false, error: 'Their details didn’t save to Drive either, so there’s nothing to retry from. Add them by hand.' };
  const folderId = ((sub.drive.folderUrl || '').match(/folders\/([A-Za-z0-9_-]+)/) || [])[1];
  if (!folderId) return { ok: false, error: 'Couldn’t find their Drive folder.' };

  /* 1. their details */
  let d = null, source = '';
  const q = encodeURIComponent("'" + folderId + "' in parents and trashed = false");
  const listing = await obG(env, GAPI + '/drive/v3/files?q=' + q + '&fields=files(id,name,mimeType)');
  const files = listing.files || [];
  const jf = (sub.drive.retryFileId && files.find((f) => f.id === sub.drive.retryFileId)) || files.find((f) => / - Xero retry data\.json$/.test(f.name));
  if (jf) {
    try { d = JSON.parse(await obGRaw(env, GAPI + '/drive/v3/files/' + jf.id + '?alt=media')); source = 'retry data'; } catch (e) { d = null; }
  }
  if (!d) {
    const doc = files.find((f) => f.mimeType === 'application/vnd.google-apps.document' && /Onboarding record/.test(f.name));
    if (!doc) return { ok: false, error: 'Couldn’t find their onboarding record in Drive.' };
    const html = await obGRaw(env, GAPI + '/drive/v3/files/' + doc.id + '/export?mimeType=' + encodeURIComponent('text/html'));
    const parsed = obParseRecord(html, sub);
    if (parsed.need.length) return { ok: false, error: 'Their record is missing or unclear on: ' + parsed.need.join(', ') + '. Add them by hand.' };
    d = parsed.d; source = 'onboarding record';
  }

  /* 2. already in Xero? (the first try may have half-worked) */
  const t = await xeroTenant(env, makeHelpers(env, 'accounting'));
  const fn = String(d.personal.firstName).toLowerCase(), ln = String(d.personal.lastName).toLowerCase();
  let found = null;
  for (let page = 1; page <= 5 && !found; page++) {
    const r = await obXpay(env, t.id, '/Employees?page=' + page);
    const list = r.Employees || [];
    found = list.find((e) => String(e.FirstName || '').toLowerCase() === fn && String(e.LastName || '').toLowerCase() === ln
      && (!e.DateOfBirth || obXDateToYmd(e.DateOfBirth) === d.personal.dateOfBirth));
    if (list.length < 100) break;
  }

  /* 3. create */
  let x;
  if (found) x = { employeeId: found.EmployeeID, startDate: found.StartDate ? obXDateToYmd(found.StartDate) : '', notes: ['They were already in Xero, so nothing new was created. Check their details there.'] };
  else {
    try { x = await obCreateInXero(env, d, new Date(sub.submittedAt)); }
    catch (e) { return { ok: false, error: 'Xero still said no: ' + ((e && e.message) || 'failed') + '. Try again later, or add them by hand.' }; }
  }

  /* 4. record it */
  sub.xero = { ok: true, employeeId: x.employeeId, startDate: x.startDate, notes: x.notes, retriedAt: new Date().toISOString(), retriedFrom: source };
  await env.TOKENS.put('sub:' + id, JSON.stringify(sub));
  if (jf) { try { await obAuthed(env, 'drive', GAPI + '/drive/v3/files/' + jf.id, { method: 'DELETE' }); } catch (e) {} }
  try {
    await obPutDoc(env, folderId, sub.name + ' - Added to Xero', '<html><body style="font-family:Arial,sans-serif;font-size:11pt;color:#2A1512">'
      + '<h1 style="color:#6B1A1A;font-size:16pt">' + obEsc(sub.name) + ' - added to Xero</h1>'
      + '<p>' + (found ? 'Found already in Xero' : 'Added to Xero') + ' on ' + obEsc(obMelStamp(new Date())) + ' using the Try Xero again button, from their ' + obEsc(source) + '.'
      + (x.startDate ? ' Start date in Xero: ' + obEsc(x.startDate) + '.' : '') + '</p>'
      + '<p>Their onboarding record in this folder was written while Xero was unavailable, so it still shows their full tax file number and bank account.</p></body></html>');
  } catch (e) {}
  /* a later TFN declaration (applied-for) should update this employee */
  if (env.TOKENS.list) {
    try {
      const keys = await env.TOKENS.list({ prefix: 'tfnlink:' });
      for (const k of keys.keys || []) {
        const v = await env.TOKENS.get(k.name, 'json');
        if (v && v.subId === id && !v.employeeId) await env.TOKENS.put(k.name, JSON.stringify({ ...v, employeeId: x.employeeId }), { expirationTtl: 60 * 86400 });
      }
    } catch (e) {}
  }
  return { ok: true, found: !!found, employeeId: x.employeeId, startDate: x.startDate, notes: x.notes };
}

async function obStaffRoute(env, request, url, path, manager) {
  if (path === '/staff') return htmlResponse(staffHtml);
  if (path === '/api/staff/xero-retry' && request.method === 'POST') {
    if (manager) return json({ ok: false, error: 'owner only' }, 403);
    let b = {}; try { b = await request.json(); } catch (e) {}
    try { return json(await obXeroRetry(env, String(b.id || ''))); }
    catch (e) { return json({ ok: false, error: (e && e.message) || 'failed' }, 502); }
  }
  if (path === '/api/staff/tfn-done' && request.method === 'POST') {
    let b = {}; try { b = await request.json(); } catch (e) {}
    const pend = ((await env.TOKENS.get('tfn:pending', 'json')) || []).filter((p) => p.id !== b.id);
    await env.TOKENS.put('tfn:pending', JSON.stringify(pend));
    return json({ ok: true });
  }
  if (manager && (path === '/api/staff/files' || path === '/api/staff/employee' || path === '/api/staff/remove')) return json({ error: 'owner only' }, 403);
  if (manager && path === '/api/staff' && request.method === 'GET') {
    const st = await obStaffStatus(env);
    return json({
      manager: true,
      xero: { connected: st.xero.connected, payroll: st.xero.payroll },
      drive: { connected: st.drive.connected, mail: st.drive.mail, keysSet: st.drive.keysSet },
      links: st.links,
      inductions: (st.inductions || []).map((i) => ({ name: i.name, role: i.role, date: i.date, inductor: i.inductor, at: i.at })),
      subs: st.subs.map((x) => ({ id: x.id, name: x.name, role: x.role, media: x.media || '', submittedAt: x.submittedAt,
        existing: !!x.existing, contract: x.contract ? { title: x.contract.title } : null, xero: { ok: !!(x.xero && x.xero.ok), startDate: x.xero && x.xero.startDate, changed: (x.xero && x.xero.changed) || [] }, drive: { ok: !!(x.drive && x.drive.ok) } }))
    });
  }
  /* Current staff from Xero Payroll (active employees), with where each is up to */
  if (path === '/api/staff/team' && request.method === 'GET') {
    try {
      const t = await xeroTenant(env, makeHelpers(env, 'accounting'));
      const all = [];
      for (let page = 1; page <= 5; page++) {
        const r = await obXpay(env, t.id, '/Employees?page=' + page);
        const list = r.Employees || [];
        all.push(...list);
        if (list.length < 100) break;
      }
      const st = await obStaffStatus(env);
      const team = all.filter((e) => e.Status === 'ACTIVE' && e.EmploymentType !== 'CONTRACTOR').map((e) => {
        const email = String(e.Email || '').toLowerCase();
        const done = st.subs.find((x) => (x.xeroLinkId && x.xeroLinkId === e.EmployeeID) || (email && String(x.email || '').toLowerCase() === email) || (x.xero && x.xero.employeeId === e.EmployeeID));
        const open = st.links.find((l) => (l.xeroId && l.xeroId === e.EmployeeID) || (email && String(l.email || '').toLowerCase() === email));
        return { id: e.EmployeeID, firstName: e.FirstName || '', lastName: e.LastName || '', email: e.Email || '', jobTitle: e.JobTitle || '', state: done ? 'done' : open ? 'sent' : 'todo', when: done ? done.submittedAt : open ? open.created : '' };
      }).sort((a, b) => (a.firstName + a.lastName).localeCompare(b.firstName + b.lastName));
      return json({ team });
    } catch (e) { return json({ error: (e && e.message) || 'failed' }, 502); }
  }
  if (path === '/api/staff/files' && request.method === 'GET') {
    try {
      const sub = await env.TOKENS.get('sub:' + (url.searchParams.get('id') || ''), 'json');
      const fid = sub && sub.drive && sub.drive.folderUrl && (sub.drive.folderUrl.match(/folders\/([A-Za-z0-9_-]+)/) || [])[1];
      if (!fid) return json({ error: 'no folder' }, 404);
      const q = encodeURIComponent("'" + fid + "' in parents and trashed = false");
      const r = await obG(env, GAPI + '/drive/v3/files?q=' + q + '&fields=files(id,name,mimeType,size,webViewLink,createdTime)');
      const root = await env.TOKENS.get('drive:root');
      let rootInfo = null; try { rootInfo = await obG(env, GAPI + '/drive/v3/files/' + root + '?fields=id,name,parents,webViewLink,owners(emailAddress)'); } catch (e) {}
      return json({ folder: sub.drive.folderUrl, root: rootInfo, files: r.files || [] });
    } catch (e) { return json({ error: (e && e.message) || 'failed' }, 502); }
  }
  if (path === '/api/staff/employee' && request.method === 'GET') {
    try { return json(await obEmployeeCheck(env, url.searchParams.get('id') || '')); }
    catch (e) { return json({ error: (e && e.message) || 'failed' }, 502); }
  }
  if (path === '/api/staff' && request.method === 'GET') return json(await obStaffStatus(env));
  if (path === '/api/staff/contract' && request.method === 'POST') {
    if (manager) return json({ ok: false, error: 'owner only' }, 403);
    try { return json(await obMakeContract(env, request, url.origin)); }
    catch (e) { return json({ ok: false, error: (e && e.message) || 'failed' }, 502); }
  }
  /* Food safety certificate invites (3 Dec 2026): owner and manager */
  if (path === '/api/staff/foodcert' && request.method === 'GET') {
    const st = await fcStatus(env);
    if (manager) st.done = st.done.map((x) => ({ name: x.name, at: x.at }));
    return json(st);
  }
  if (path === '/api/staff/foodcert' && request.method === 'POST') {
    let b = {}; try { b = await request.json(); } catch (e) {}
    return json(await fcMakeInvite(env, url.origin, b));
  }
  /* Active staff from Connecteam, for the certificate invites (3 Dec 2026) */
  if (path === '/api/staff/foodcert/team' && request.method === 'GET') {
    try {
      const uj = await ctFetch(env, '/users/v1/users?limit=500&userStatus=active');
      const st = await fcStatus(env);
      const all = ((await env.TOKENS.get('fc:index', 'json')) || []);
      const people = ((uj.data && uj.data.users) || []).filter((u) => !u.isArchived && u.email).map((u) => {
        const email = String(u.email).trim().toLowerCase();
        const full = [u.firstName, u.lastName].filter(Boolean).join(' ').trim().toLowerCase();
        const done = all.find((x) => String(x.email || '').toLowerCase() === email || (full && String(x.name || '').toLowerCase() === full));
        const waiting = st.open.find((l) => String(l.email || '').toLowerCase() === email);
        return { firstName: u.firstName || '', lastName: u.lastName || '', email, state: done ? 'done' : waiting ? 'waiting' : 'todo' };
      }).sort((a, b) => (a.firstName + a.lastName).localeCompare(b.firstName + b.lastName));
      return json({ people });
    } catch (e) { return json({ error: 'Couldn’t load staff from Connecteam (' + ((e && e.message) || 'failed') + ').' }, 502); }
  }
  /* Staff phone list (27 Dec 2026): names + mobiles live from Connecteam; people left off are kept in KV pl:hide */
  if (path === '/api/staff/phones' && request.method === 'GET') {
    try {
      const uj = await ctFetch(env, '/users/v1/users?limit=500&userStatus=active');
      const hide = (await env.TOKENS.get('pl:hide', 'json')) || [];
      const people = ((uj.data && uj.data.users) || []).filter((u) => !u.isArchived && (u.firstName || u.lastName)).map((u) => {
        const name = [u.firstName, u.lastName].map((v) => String(v || '').trim()).filter(Boolean).join(' ');
        return { id: String(u.userId), name, phone: String(u.phoneNumber || '').trim(), kitchen: ctIsKitchen(name), off: hide.includes(String(u.userId)) };
      }).sort((a, b) => a.name.localeCompare(b.name));
      return json({ people });
    } catch (e) { return json({ error: 'Couldn’t load staff from Connecteam (' + ((e && e.message) || 'failed') + ').' }, 502); }
  }
  if (path === '/api/staff/phones/hide' && request.method === 'POST') {
    let b = {}; try { b = await request.json(); } catch (e) {}
    if (!Array.isArray(b.ids)) return json({ ok: false }, 400);
    await env.TOKENS.put('pl:hide', JSON.stringify(b.ids.map((x) => String(x).slice(0, 40)).slice(0, 500)));
    return json({ ok: true });
  }
  /* Staff t-shirts (11 Dec 2026): owner and manager */
  if (path === '/api/staff/tshirts' && request.method === 'GET') {
    const list = (await env.TOKENS.get('ts:list', 'json')) || [];
    /* 14 Dec 2026 (owner): who in Connecteam (active) hasn't answered yet, so she can contact them */
    let notReplied = null, unmatched = [], ctError = '';
    try {
      const uj = await ctFetch(env, '/users/v1/users?limit=500&userStatus=active');
      const users = ((uj.data && uj.data.users) || []).filter((u) => !u.isArchived && (u.firstName || u.lastName));
      const lc = (v) => String(v || '').trim().toLowerCase();
      const used = {};
      const matchOf = (u) => {
        const f = lc(u.firstName), l = lc(u.lastName);
        let m = list.find((x) => !used[x.id] && lc(x.firstName) === f && lc(x.lastName) === l);
        if (!m) m = list.find((x) => !used[x.id] && lc(x.firstName) === f && l && lc(x.lastName).charAt(0) === l.charAt(0));
        if (!m && users.filter((v) => lc(v.firstName) === f).length === 1) {
          const c = list.filter((x) => !used[x.id] && lc(x.firstName) === f); if (c.length === 1) m = c[0];
        }
        return m;
      };
      notReplied = [];
      for (const u of users) {
        const m = matchOf(u);
        if (m) { used[m.id] = 1; continue; }
        notReplied.push({ firstName: u.firstName || '', lastName: u.lastName || '', phone: String(u.phoneNumber || '').trim(), email: String(u.email || '').trim() });
      }
      notReplied.sort((a, b) => (a.firstName + ' ' + a.lastName).localeCompare(b.firstName + ' ' + b.lastName));
      unmatched = list.filter((x) => !used[x.id]).map((x) => x.firstName + ' ' + x.lastName);
    } catch (e) { ctError = 'Couldn’t load staff from Connecteam (' + ((e && e.message) || 'failed') + ').'; }
    return json({ list, price: TS_PRICE, sizes: TS_SIZES, notReplied, unmatched, ctError });
  }
  if (path === '/api/staff/tshirts/remove' && request.method === 'POST') {
    let b = {}; try { b = await request.json(); } catch (e) {}
    const list = ((await env.TOKENS.get('ts:list', 'json')) || []).filter((x) => x.id !== String(b.id || ''));
    await env.TOKENS.put('ts:list', JSON.stringify(list));
    return json({ ok: true });
  }
  /* Group interview invites (3 Dec 2026): owner and manager */
  if (path === '/api/staff/gi' && request.method === 'GET') return json(await giStatus(env));
  if (path.startsWith('/api/staff/gi/') && request.method === 'POST') {
    let b = {}; try { b = await request.json(); } catch (e) {}
    const act = path.slice('/api/staff/gi/'.length);
    if (act === 'add') return json(await giAdd(env, b));
    if (act === 'invite') return json(await giInvite(env, url.origin, b));
    if (act === 'remove') return json(await giRemove(env, b));
    if (act === 'event') return json(await giSetEvent(env, b));
    if (act === 'result/templates') return json(await giSaveTemplates(env, b));
    if (act === 'result/pick') return json(await giPick(env, b));
    if (act === 'result/send') return json(await giSendResult(env, b));
    if (act === 'result/test') return json(await giTestResult(env, b));
    return json({ error: 'not found' }, 404);
  }
  if (path === '/api/staff/foodcert/cancel' && request.method === 'POST') {
    let b = {}; try { b = await request.json(); } catch (e) {}
    if (b.code) { const c = String(b.code).replace(/[^A-Za-z0-9_-]/g, ''); await env.TOKENS.delete('fc:' + c); await fcPendingDrop(env, c); }
    return json({ ok: true });
  }
  /* 14 Dec 2026: new starter form is sent only to someone picked from Connecteam (owner + manager) */
  if (path === '/api/staff/ct-people' && request.method === 'GET') {
    try {
      const uj = await ctFetch(env, '/users/v1/users?limit=500&userStatus=active');
      const st = await obStaffStatus(env);
      const sentTo = {}; for (const l of st.links) if (l.mode === 'new' && l.connecteam && l.connecteam.userId) sentTo[l.connecteam.userId] = l.created;
      const doneNames = {}; for (const s of st.subs) if (!s.existing && !s.contract) doneNames[String(s.name || '').trim().toLowerCase()] = 1;
      const people = ((uj.data && uj.data.users) || []).filter((u) => !u.isArchived && (u.firstName || u.lastName)).map((u) => {
        const name = [u.firstName, u.lastName].filter(Boolean).join(' ').trim();
        return { id: String(u.userId), firstName: u.firstName || '', lastName: u.lastName || '', email: String(u.email || '').trim().toLowerCase(),
          state: doneNames[name.toLowerCase()] ? 'done' : sentTo[String(u.userId)] ? 'sent' : '' };
      }).sort((a, b) => (a.firstName + ' ' + a.lastName).localeCompare(b.firstName + ' ' + b.lastName));
      return json({ people });
    } catch (e) { return json({ error: 'Couldn’t load staff from Connecteam (' + ((e && e.message) || 'failed') + ').' }, 502); }
  }
  if (path === '/api/staff/link' && request.method === 'POST') {
    let b = {}; try { b = await request.json(); } catch (e) {}
    /* 14 Dec 2026 (owner): a new starter's form is only sent once they're set up in Connecteam */
    if (b.mode !== 'existing') {
      /* only someone picked from Connecteam's active staff; name comes from Connecteam */
      const id = String(b.ctUserId || '');
      if (!id) return json({ ok: false, error: 'Pick them from the Connecteam list first.' }, 400);
      let u = null;
      try { const uj = await ctFetch(env, '/users/v1/users?limit=500&userStatus=active'); u = ((uj.data && uj.data.users) || []).find((x) => String(x.userId) === id && !x.isArchived); }
      catch (e) { return json({ ok: false, error: 'Couldn’t check Connecteam (' + ((e && e.message) || 'failed') + '). Try again.' }, 502); }
      if (!u) return json({ ok: false, error: 'That person isn’t an active user in Connecteam.' }, 400);
      b.firstName = u.firstName || b.firstName || ''; b.lastName = u.lastName || '';
      b.ct = { userId: id, by: manager ? 'manager' : 'owner' };
    }
    return json(await obMakeLink(env, url.origin, b));
  }
  if (path === '/api/staff/link/connecteam' && request.method === 'POST') {
    let b = {}; try { b = await request.json(); } catch (e) {}
    const code = String(b.code || '');
    const v = /^[A-Za-z0-9_-]{6,64}$/.test(code) ? await env.TOKENS.get('join:' + code, 'json') : null;
    if (!v || v.status === 'done') return json({ ok: false, error: 'That link has gone.' }, 404);
    v.connecteam = { at: new Date().toISOString(), by: manager ? 'manager' : 'owner' };
    const left = Math.max(60, Math.floor((Date.parse(v.created) + OB_LINK_DAYS * 86400000 - Date.now()) / 1000));
    await env.TOKENS.put('join:' + code, JSON.stringify(v), { expirationTtl: left });
    return json({ ok: true });
  }
  if (path === '/api/staff/poster' && request.method === 'GET') {
    return json({ url: url.origin + '/start/' + await obPosterCode(env, false) });
  }
  if (path === '/api/staff/poster/reset' && request.method === 'POST') {
    if (manager) return json({ error: 'owner only' }, 403);
    return json({ url: url.origin + '/start/' + await obPosterCode(env, true) });
  }
  if (path === '/staff/poster' && request.method === 'GET') return htmlResponse(posterHtml);
  if (path === '/api/staff/kitchen-poster' && request.method === 'GET') {
    return json({ url: url.origin + '/ordering' });
  }
  if (path === '/api/staff/kitchen-poster/reset' && request.method === 'POST') {
    if (manager) return json({ error: 'owner only' }, 403);
    return json({ url: url.origin + '/k/' + await koCode(env, true) });
  }
  if (path === '/staff/kitchen-poster' && request.method === 'GET') return htmlResponse(kitchenPosterHtml());
  if (path === '/api/staff/link/cancel' && request.method === 'POST') {
    let b = {}; try { b = await request.json(); } catch (e) {}
    if (b.code) await env.TOKENS.delete('join:' + String(b.code));
    return json({ ok: true });
  }
  if (path === '/api/staff/remove' && request.method === 'POST') {
    let b = {}; try { b = await request.json(); } catch (e) {}
    const idx = ((await env.TOKENS.get('staff:index', 'json')) || []).filter((id) => id !== b.id);
    await env.TOKENS.put('staff:index', JSON.stringify(idx));
    if (b.id) await env.TOKENS.delete('sub:' + String(b.id));
    return json({ ok: true });
  }
  return json({ error: 'not found' }, 404);
}

let BRAND_KILI = null;
function brandKili() {
  if (!BRAND_KILI) { const b = atob(brandAssets.kiliCapsWoff2 || ''); BRAND_KILI = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) BRAND_KILI[i] = b.charCodeAt(i); }
  return new Response(BRAND_KILI, { headers: { 'Content-Type': 'font/woff2', 'Cache-Control': 'public, max-age=31536000, immutable' } });
}
let BRAND_FONT = null;
function brandFont() {
  if (!BRAND_FONT) { const b = atob(brandAssets.eightiesWoff2 || ''); BRAND_FONT = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) BRAND_FONT[i] = b.charCodeAt(i); }
  return new Response(BRAND_FONT, { headers: { 'Content-Type': 'font/woff2', 'Cache-Control': 'public, max-age=31536000, immutable' } });
}

/* ---------------- Catering (6 Nov 2026) ----------------
   OWNER DECISIONS 6 Nov 2026:
   - Pickup only, from Bainz. No payment on the page (invoiced separately in Xero).
   - Inquiry form: direction (salads, soups, sandwiches, morning tea - any mix),
     date, pickup time, number of people, dietary needs, contact details, notes.
   - Bainz writes the menu on /catering-orders and sends it; the customer confirms
     it on their own link (/catering/<code>).
   - Customer changes and cancelling close 3 days (72 h) before pickup; after that
     the page says to email hello@bainz.au. Bainz can still edit from /catering-orders.
   - Every inquiry, confirmation, change and cancellation is emailed to hello@bainz.au
     (Reply-To = the customer). Customer gets an email for each step too.
   KV: cat:<code> (order, kept ~13 months), cat:index (newest first, 500 max),
   catrl:<ip> (5 inquiries an hour). */
const CAT_DIRECTIONS = { salads: 'Salads', soups: 'Soups', sandwiches: 'Sandwiches', morningtea: 'Morning tea' };
const CAT_DIET = { vegetarian: 'Vegetarian', vegan: 'Vegan', glutenfree: 'Gluten free', dairyfree: 'Dairy free' };
const CAT_CUTOFF_H = 72;
const CAT_KEEP = 400 * 86400;
const CAT_NOTIFY = 'hello@bainz.au';

function catOffsetMin(dateStr) {
  try {
    const p = new Intl.DateTimeFormat('en-US', { timeZone: 'Australia/Melbourne', timeZoneName: 'longOffset' })
      .formatToParts(new Date(dateStr + 'T02:00:00Z')).find((x) => x.type === 'timeZoneName');
    const m = /GMT([+-])(\d{1,2}):?(\d{2})?/.exec(p ? p.value : '');
    if (m) return (m[1] === '-' ? -1 : 1) * (parseInt(m[2], 10) * 60 + parseInt(m[3] || '0', 10));
  } catch (e) {}
  return 600;
}
function catPickupMs(o) {
  const [y, mo, d] = o.date.split('-').map(Number), [h, mi] = o.time.split(':').map(Number);
  return Date.UTC(y, mo - 1, d, h, mi) - catOffsetMin(o.date) * 60000;
}
function catCutoffMs(o) { return catPickupMs(o) - CAT_CUTOFF_H * 3600000; }
function catNice(ms, withTime) {
  const o = { timeZone: 'Australia/Melbourne', weekday: 'short', day: 'numeric', month: 'short' };
  if (withTime !== false) { o.hour = 'numeric'; o.minute = '2-digit'; }
  return new Intl.DateTimeFormat('en-AU', o).format(new Date(ms)).replace(/\s?([ap])\.?m\.?/i, (x, a) => a.toLowerCase() + 'm');
}
function catWhen(o) { return catNice(catPickupMs(o)); }
/* pickup slots: weekdays 7:00-14:30, weekends 8:00-14:30 (trading hours 7-3 / 8-3) */
function catTimeOk(date, time) {
  const dow = new Date(date + 'T00:00:00Z').getUTCDay();
  const m = /^(\d{2}):(\d{2})$/.exec(time || ''); if (!m) return false;
  const mins = parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
  return mins % 15 === 0 && mins >= (dow === 0 || dow === 6 ? 480 : 420) && mins <= 870;
}

/* Validate the order fields (inquiry, customer change, Bainz edit). */
function catClean(b, partial) {
  const s = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
  const out = {};
  const directions = Array.isArray(b.directions) ? b.directions.filter((d) => CAT_DIRECTIONS[d]) : [];
  if (!directions.length) return { error: 'Pick at least one: salads, soups, sandwiches or morning tea.' };
  out.directions = [...new Set(directions)];
  out.date = s(b.date, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(out.date) || isNaN(Date.parse(out.date))) return { error: 'Pick a date.' };
  out.time = s(b.time, 5);
  if (!catTimeOk(out.date, out.time)) return { error: 'Pick a pickup time between 7am (8am on weekends) and 2:30pm.' };
  out.people = parseInt(b.people, 10);
  if (!(out.people >= 1 && out.people <= 500)) return { error: 'Enter how many people (1 to 500).' };
  out.diet = {};
  for (const k of Object.keys(CAT_DIET)) {
    const n = parseInt((b.diet || {})[k], 10);
    if (n > 0) out.diet[k] = Math.min(n, out.people);
  }
  out.allergies = s(b.allergies, 600);
  out.notes = s(b.notes, 1500);
  out.name = s(b.name, 80);
  out.phone = s(b.phone, 30);
  out.company = s(b.company, 100);
  if (!out.name) return { error: 'Enter your name.' };
  if (!/^[+()\d\s-]{8,}$/.test(out.phone)) return { error: 'Enter a phone number we can call on the day.' };
  if (!partial) {
    out.email = s(b.email, 120).toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(out.email)) return { error: 'Check your email address.' };
  }
  return { data: out };
}

function catPublic(o) {
  const cutoff = catCutoffMs(o);
  return {
    code: o.code, status: o.status, created: o.created, directions: o.directions, date: o.date, time: o.time,
    people: o.people, diet: o.diet, allergies: o.allergies, notes: o.notes, name: o.name, email: o.email,
    phone: o.phone, company: o.company, menu: o.menu ? { text: o.menu.text, sentAt: o.menu.sentAt } : null,
    confirmedAt: o.confirmedAt || null, when: catWhen(o), cutoff, cutoffNice: catNice(cutoff),
    locked: Date.now() >= cutoff, past: Date.now() >= catPickupMs(o) + 6 * 3600000
  };
}

async function catGet(env, code) {
  if (!/^[A-Za-z0-9_-]{16,40}$/.test(code || '')) return null;
  return await env.TOKENS.get('cat:' + code, 'json');
}
async function catPut(env, o) {
  o.updated = new Date().toISOString();
  await env.TOKENS.put('cat:' + o.code, JSON.stringify(o), { expirationTtl: CAT_KEEP });
  const idx = (await env.TOKENS.get('cat:index', 'json')) || [];
  const row = { code: o.code, name: o.name, date: o.date, time: o.time, people: o.people, status: o.status, created: o.created, updated: o.updated };
  const next = [row, ...idx.filter((r) => r.code !== o.code)].slice(0, 500);
  await env.TOKENS.put('cat:index', JSON.stringify(next));
}
function catLog(o, by, what) {
  o.history = [...(o.history || []), { at: new Date().toISOString(), by, what }].slice(-60);
}

/* ---- email ---- */
async function catMail(env, to, subject, html, replyTo) {
  const g = await getTokens(env, 'drive');
  if (!g || !/gmail\.send/.test(g.scope || '')) throw new Error('Gmail is not connected');
  const raw = [
    'To: ' + to,
    ...(replyTo ? ['Reply-To: ' + replyTo] : []),
    'Subject: ' + obMimeWord(subject),
    'MIME-Version: 1.0',
    'Content-Type: text/html; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    obStd64(html).replace(/(.{76})/g, '$1\r\n')
  ].join('\r\n');
  await obG(env, 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ raw: obB64Url(raw) })
  });
}
async function catMailSafe(env, o, to, subject, html, replyTo) {
  try { await catMail(env, to, subject, html, replyTo); return true; }
  catch (e) { catLog(o, 'system', 'Email to ' + to + ' failed: ' + (e && e.message)); o.mailError = true; return false; }
}
function catWrap(title, inner, button) {
  return '<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#6B1A1A;background:#FDF7EE;padding:24px">'
    + '<p style="font-size:22px;font-weight:bold;margin:0 0 6px">Bainz.</p>'
    + '<p style="font-size:19px;font-weight:bold;margin:0 0 14px">' + obEsc(title) + '</p>' + inner
    + (button ? '<p style="margin:24px 0"><a href="' + button.href + '" style="background:#6B1A1A;color:#FDF7EE;padding:12px 22px;border-radius:999px;text-decoration:none;font-weight:bold">' + obEsc(button.label) + '</a></p>' : '')
    + '<p style="font-size:13px;margin-top:22px">Bainz · 4 Baines Crescent, Torquay · pickup only</p></div>';
}
function catDietText(o) {
  const d = Object.keys(o.diet || {}).map((k) => o.diet[k] + ' ' + CAT_DIET[k].toLowerCase());
  return d.length ? d.join(', ') : 'None';
}
function catSummary(o, withContact) {
  const row = (k, v) => '<tr><td style="padding:3px 14px 3px 0;vertical-align:top;color:#8C4A44">' + k + '</td><td style="padding:3px 0">' + v + '</td></tr>';
  return '<table style="border-collapse:collapse;font-size:15px;margin:6px 0 10px">'
    + row('Pickup', obEsc(catWhen(o)))
    + row('People', String(o.people))
    + row('Direction', obEsc(o.directions.map((d) => CAT_DIRECTIONS[d]).join(', ')))
    + row('Dietary', obEsc(catDietText(o)))
    + (o.allergies ? row('Allergies', obEsc(o.allergies)) : '')
    + (o.notes ? row('Notes', obEsc(o.notes).replace(/\n/g, '<br>')) : '')
    + (withContact ? row('Name', obEsc(o.name) + (o.company ? ' (' + obEsc(o.company) + ')' : ''))
      + row('Phone', obEsc(o.phone)) + row('Email', obEsc(o.email)) : '')
    + '</table>';
}
function catMenuHtml(o) {
  return o.menu && o.menu.text ? '<div style="background:#FFFBF5;border:1px solid #E3C9BA;border-radius:10px;padding:14px 16px;margin:8px 0 12px">'
    + obEsc(o.menu.text).replace(/\n/g, '<br>') + '</div>' : '';
}
function catDiff(a, b) {
  const ch = [];
  const f = (label, x, y) => { if (String(x) !== String(y)) ch.push(label + ': ' + (x || '-') + ' → ' + (y || '-')); };
  f('Pickup', catWhen(a), catWhen(b));
  f('People', a.people, b.people);
  f('Direction', a.directions.map((d) => CAT_DIRECTIONS[d]).join(', '), b.directions.map((d) => CAT_DIRECTIONS[d]).join(', '));
  f('Dietary', catDietText(a), catDietText(b));
  f('Allergies', a.allergies, b.allergies);
  f('Notes', a.notes, b.notes);
  f('Name', a.name, b.name); f('Phone', a.phone, b.phone); f('Company', a.company, b.company);
  return ch;
}
const CAT_EDIT_FIELDS = ['directions', 'date', 'time', 'people', 'diet', 'allergies', 'notes', 'name', 'phone', 'company'];

/* ---------------- Local artists (7 Dec 2026) ----------------
   OWNER REQUEST 7 Dec 2026: public form at /artists for local artists to express
   interest in displaying their artwork at Bainz over the busy summer. Fields (owner,
   7 Dec 2026 update): name, email, website + Instagram (both required),
   expression-of-interest tick, artwork ready now? (if not: when), comments.
   Each one is emailed to hello@bainz.au (Reply-To = the artist) and the artist gets
   a copy. KV: art:<code> (kept ~13 months), art:index, artrl:<ip> (5 an hour). */
function artLink(v, insta) {
  v = String(v || '').trim();
  if (!v) return '';
  if (insta && !/^https?:\/\//i.test(v) && !/instagram\.com/i.test(v)) return 'https://instagram.com/' + v.replace(/^@/, '').replace(/\/+$/, '');
  return /^https?:\/\//i.test(v) ? v : 'https://' + v;
}
/* ================= Staff t-shirts (11 Dec 2026) =================
   Owner request: staff tell us their name, size and how many t-shirts in total.
   Fewer than 4 shifts a week = 2 free, 4+ shifts = 3 free; extras are paid by
   the staff member (around $20 each). Owner 11 Dec 2026: no shift question,
   the page just states the rule; staff give their total. One answer per name (sending again
   replaces it). Stored in KV ts:list; card on /staff. */
const TS_SIZES = ['XS', 'S', 'M', 'L', 'XL', '2XL', '3XL'];   /* match the supplier's size chart (public/tshirt-sizes.jpg) */
const TS_PRICE = 20;
async function tsRoute(env, request, path) {
  if (path === '/tshirts') return htmlResponse(tshirtsHtml);
  if (request.method !== 'POST') return json({ error: 'not found' }, 404);
  let b = {};
  try { b = await request.json(); } catch (e) { return json({ ok: false, error: 'Something went wrong. Try again.' }, 400); }
  const s = (v, n) => String(v == null ? '' : v).trim().replace(/\s+/g, ' ').slice(0, n);
  const firstName = s(b.firstName, 40), lastName = s(b.lastName, 40), size = s(b.size, 4);
  const total = Math.floor(Number(b.total));
  if (!firstName || !lastName) return json({ ok: false, error: 'Add your first name and surname.' }, 400);
  if (TS_SIZES.indexOf(size) < 0) return json({ ok: false, error: 'Pick your size.' }, 400);
  if (!(total >= 1 && total <= 10)) return json({ ok: false, error: 'Choose between 1 and 10 t-shirts.' }, 400);
  if (total > 2 && !b.agree) return json({ ok: false, error: 'Tick the box to say you understand extra t-shirts are around $20 each.' }, 400);
  const ip = request.headers.get('CF-Connecting-IP') || 'x';
  const rl = parseInt((await env.TOKENS.get('tsrl:' + ip)) || '0', 10);
  if (rl >= 40) return json({ ok: false, error: 'Lots of answers from here already. Try again in an hour.' }, 429);
  await env.TOKENS.put('tsrl:' + ip, String(rl + 1), { expirationTtl: 3600 });
  const key = (firstName + ' ' + lastName).toLowerCase();
  const list = ((await env.TOKENS.get('ts:list', 'json')) || []).filter((x) => (x.firstName + ' ' + x.lastName).toLowerCase() !== key);
  list.push({ id: obCode().slice(0, 12), firstName, lastName, size, total, at: new Date().toISOString() });
  list.sort((x, y) => (x.firstName + x.lastName).localeCompare(y.firstName + y.lastName));
  await env.TOKENS.put('ts:list', JSON.stringify(list.slice(0, 200)));
  return json({ ok: true });
}

async function artRoute(env, request, path) {
  if (path === '/artists') return htmlResponse(artistsHtml);
  if (request.method !== 'POST') return json({ error: 'not found' }, 404);
  let b = {};
  try { b = await request.json(); } catch (e) { return json({ ok: false, error: 'Something went wrong. Try again.' }, 400); }
  if (b.website) return json({ ok: true });   /* bot trap */
  const s = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
  const a = { name: s(b.name, 80), email: s(b.email, 120).toLowerCase(), ready: b.ready === 'yes' ? 'yes' : b.ready === 'no' ? 'no' : '', when: s(b.when, 200),
    site: artLink(s(b.site, 300), false), instagram: artLink(s(b.instagram, 200), true), comments: s(b.comments, 2000) };
  if (!a.name) return json({ ok: false, error: 'Add your name.' }, 400);
  if (!/^[^@\s<>,;]+@[^@\s<>,;]+\.[^@\s<>,;]+$/.test(a.email)) return json({ ok: false, error: 'Check your email address.' }, 400);
  if (!a.site) return json({ ok: false, error: 'Add your website.' }, 400);
  if (!a.instagram) return json({ ok: false, error: 'Add your Instagram.' }, 400);
  if (!a.ready) return json({ ok: false, error: 'Tell us if your artwork is ready to display.' }, 400);
  if (a.ready === 'no' && !a.when) return json({ ok: false, error: 'Tell us roughly when you’d like to display it.' }, 400);
  if (!b.eoi) return json({ ok: false, error: 'Tick the box to send your expression of interest.' }, 400);
  const ip = request.headers.get('CF-Connecting-IP') || 'x';
  const rl = parseInt((await env.TOKENS.get('artrl:' + ip)) || '0', 10);
  if (rl >= 5) return json({ ok: false, error: 'Lots of forms from here already. Email hello@bainz.au instead.' }, 429);
  await env.TOKENS.put('artrl:' + ip, String(rl + 1), { expirationTtl: 3600 });
  const o = { code: obCode(), created: new Date().toISOString(), ...a };
  const row = (k, v) => '<tr><td style="padding:3px 14px 3px 0;vertical-align:top;color:#8C4A44">' + k + '</td><td style="padding:3px 0">' + v + '</td></tr>';
  const link = (u) => '<a href="' + obEsc(u) + '" style="color:#6B1A1A">' + obEsc(u.replace(/^https?:\/\/(www\.)?/i, '')) + '</a>';
  const table = (withContact) => '<table style="border-collapse:collapse;font-size:15px;margin:6px 0 10px">'
    + row('Name', obEsc(a.name))
    + (a.site ? row('Website', link(a.site)) : '') + (a.instagram ? row('Instagram', link(a.instagram)) : '')
    + (withContact ? row('Email', obEsc(a.email)) : '')
    + row('Summer', 'Wants to display their artwork at Bainz over summer')
    + row('Artwork ready?', a.ready === 'yes' ? 'Yes, ready now' : 'Not yet. Would like to display: ' + obEsc(a.when))
    + (a.comments ? row('Comments', obEsc(a.comments).replace(/\n/g, '<br>')) : '') + '</table>';
  try {
    await catMail(env, CAT_NOTIFY, 'Local artist: ' + a.name + (a.ready === 'yes' ? ' (artwork ready now)' : ' (from ' + a.when.slice(0, 60) + ')'),
      catWrap('New local artist expression of interest', table(true) + '<p>Reply to this email to write to them directly.</p>'), a.email);
    o.mailed = true;
  } catch (e) { o.mailError = String(e && e.message); }
  try {
    await catMail(env, a.email, 'Bainz: thanks for your interest in showing your art',
      catWrap('Thanks, ' + a.name.split(' ')[0] + '!', '<p>We’ve got your expression of interest to display your artwork at Bainz this summer. Here’s what you sent:</p>'
        + table(false) + '<p>We’ll be in touch soon. If anything changes, just reply to this email.</p>'), CAT_NOTIFY);
  } catch (e) {}
  await env.TOKENS.put('art:' + o.code, JSON.stringify(o), { expirationTtl: CAT_KEEP });
  const idx = (await env.TOKENS.get('art:index', 'json')) || [];
  await env.TOKENS.put('art:index', JSON.stringify([{ code: o.code, name: a.name, ready: a.ready, when: a.when, created: o.created }, ...idx].slice(0, 500)));
  return json({ ok: true });
}

/* ---- routes ---- */
async function catPublicRoute(env, request, url, path) {
  const origin = url.origin;
  if (path === '/catering' && request.method === 'GET') {
    return htmlResponse(cateringHtml.replace('/*__BOOT__*/null', JSON.stringify({ mode: 'new' })));
  }
  const pm = /^\/catering\/([A-Za-z0-9_-]{16,40})$/.exec(path);
  if (pm && request.method === 'GET') {
    const o = await catGet(env, pm[1]);
    const boot = o ? { mode: 'order', order: catPublic(o) } : { mode: 'missing' };
    return htmlResponse(cateringHtml.replace('/*__BOOT__*/null', JSON.stringify(boot).replace(/</g, '\\u003c')));
  }
  if (request.method !== 'POST') return json({ error: 'not found' }, 404);
  let b = {};
  try { b = await request.json(); } catch (e) { return json({ ok: false, error: 'Something went wrong. Try again.' }, 400); }

  if (path === '/api/catering/inquiry') {
    if (b.website) return json({ ok: true, link: origin + '/catering' });   /* bot trap */
    const ip = request.headers.get('CF-Connecting-IP') || 'x';
    const rl = parseInt((await env.TOKENS.get('catrl:' + ip)) || '0', 10);
    if (rl >= 5) return json({ ok: false, error: 'Lots of inquiries from here already. Email hello@bainz.au and we’ll sort it out.' }, 429);
    const c = catClean(b, false);
    if (c.error) return json({ ok: false, error: c.error }, 400);
    if (catCutoffMs(c.data) <= Date.now()) return json({ ok: false, error: 'We need at least 3 days’ notice. For anything sooner, email hello@bainz.au and we’ll see what we can do.' }, 400);
    await env.TOKENS.put('catrl:' + ip, String(rl + 1), { expirationTtl: 3600 });
    const o = { code: obCode(), status: 'new', created: new Date().toISOString(), ...c.data };
    catLog(o, 'customer', 'Sent the inquiry');
    const link = origin + '/catering/' + o.code;
    await catMailSafe(env, o, CAT_NOTIFY, 'Catering inquiry: ' + o.name + ', ' + o.people + ' people, ' + catNice(catPickupMs(o), false),
      catWrap('New catering inquiry', catSummary(o, true) + '<p>Write their menu and send it from Catering orders. Reply to this email to write to them directly.</p>',
        { href: origin + '/catering-orders#' + o.code, label: 'Open Catering orders' }), o.email);
    await catMailSafe(env, o, o.email, 'Bainz catering: we’ve got your inquiry',
      catWrap('Thanks, ' + o.name.split(' ')[0] + '. We’ve got your inquiry.', catSummary(o, false)
        + '<p>We’ll put a menu together and email it to you soon. You’ll then confirm it on your order page.</p>'
        + '<p>You can change or cancel your order on that page until ' + obEsc(catNice(catCutoffMs(o))) + ' (3 days before pickup).</p>',
        { href: link, label: 'View my order' }), CAT_NOTIFY);
    await catPut(env, o);
    return json({ ok: true, link });
  }

  const am = /^\/api\/catering\/o\/([A-Za-z0-9_-]{16,40})\/(confirm|change|cancel)$/.exec(path);
  if (!am) return json({ error: 'not found' }, 404);
  const o = await catGet(env, am[1]);
  if (!o) return json({ ok: false, error: 'We can’t find this order. Email hello@bainz.au.' }, 404);
  if (o.status === 'cancelled') return json({ ok: false, error: 'This order was cancelled.' }, 400);
  if (Date.now() >= catCutoffMs(o)) return json({ ok: false, error: 'Your order is locked in now (3 days before pickup). To change anything, email hello@bainz.au.', order: catPublic(o) }, 400);
  const link = origin + '/catering/' + o.code;
  const adminLink = { href: origin + '/catering-orders#' + o.code, label: 'Open Catering orders' };

  if (am[2] === 'confirm') {
    if (o.status !== 'menu_sent') return json({ ok: false, error: o.status === 'confirmed' ? 'Already confirmed.' : 'We haven’t sent your menu yet.', order: catPublic(o) }, 400);
    o.status = 'confirmed'; o.confirmedAt = new Date().toISOString(); o.needsReview = false;
    catLog(o, 'customer', 'Confirmed the order (' + o.people + ' people)');
    await catMailSafe(env, o, CAT_NOTIFY, 'Catering CONFIRMED: ' + o.name + ', ' + o.people + ' people, ' + catNice(catPickupMs(o), false),
      catWrap(o.name + ' confirmed their catering', catSummary(o, true) + '<p style="margin:12px 0 4px"><b>Menu they confirmed</b></p>' + catMenuHtml(o)
        + '<p>They can still change it until ' + obEsc(catNice(catCutoffMs(o))) + '. You’ll get an email if they do.</p>', adminLink), o.email);
    await catMailSafe(env, o, o.email, 'Bainz catering confirmed for ' + catNice(catPickupMs(o), false),
      catWrap('You’re all set', catSummary(o, false) + catMenuHtml(o)
        + '<p>Need to change something? You can do it on your order page until ' + obEsc(catNice(catCutoffMs(o))) + '. After that, email us at hello@bainz.au.</p>'
        + '<p>See you at pickup!</p>', { href: link, label: 'View my order' }), CAT_NOTIFY);
    await catPut(env, o);
    return json({ ok: true, order: catPublic(o) });
  }

  if (am[2] === 'cancel') {
    const was = o.status;
    o.status = 'cancelled'; o.cancelledAt = new Date().toISOString();
    catLog(o, 'customer', 'Cancelled the order');
    await catMailSafe(env, o, CAT_NOTIFY, 'Catering CANCELLED: ' + o.name + ', ' + catNice(catPickupMs(o), false),
      catWrap(o.name + ' cancelled their catering', '<p>It was ' + (was === 'confirmed' ? 'confirmed' : 'not confirmed yet') + '.</p>' + catSummary(o, true), adminLink), o.email);
    await catMailSafe(env, o, o.email, 'Bainz catering cancelled',
      catWrap('Your order is cancelled', '<p>We’ve cancelled your catering for ' + obEsc(catWhen(o)) + '. If that was a mistake, just reply to this email.</p>'), CAT_NOTIFY);
    await catPut(env, o);
    return json({ ok: true, order: catPublic(o) });
  }

  /* change */
  const c = catClean(b, true);
  if (c.error) return json({ ok: false, error: c.error }, 400);
  if (catCutoffMs(c.data) <= Date.now()) return json({ ok: false, error: 'That pickup is less than 3 days away. For a date that close, email hello@bainz.au.' }, 400);
  const before = JSON.parse(JSON.stringify(o));
  for (const k of CAT_EDIT_FIELDS) o[k] = c.data[k];
  const ch = catDiff(before, o);
  if (!ch.length) return json({ ok: true, order: catPublic(o), unchanged: true });
  if (o.status !== 'new') o.needsReview = true;
  catLog(o, 'customer', 'Changed: ' + ch.join('; '));
  const li = ch.map((t) => '<li>' + obEsc(t) + '</li>').join('');
  await catMailSafe(env, o, CAT_NOTIFY, 'Catering CHANGED: ' + o.name + ', ' + o.people + ' people, ' + catNice(catPickupMs(o), false),
    catWrap(o.name + ' changed their catering', '<p><b>What changed</b></p><ul style="padding-left:20px">' + li + '</ul>'
      + '<p>Order is now ' + (o.status === 'confirmed' ? 'still confirmed' : o.status === 'menu_sent' ? 'waiting for them to confirm the menu' : 'waiting for a menu') + '.'
      + (o.status !== 'new' ? ' Check the menu still works for the new details. If you send an updated menu, they’ll confirm it again.' : '') + '</p>'
      + catSummary(o, true), adminLink), o.email);
  await catMailSafe(env, o, o.email, 'Bainz catering: change saved',
    catWrap('We’ve saved your change', '<ul style="padding-left:20px">' + li + '</ul>' + catSummary(o, false)
      + '<p>We’ll be in touch if the menu needs to change.</p>', { href: link, label: 'View my order' }), CAT_NOTIFY);
  await catPut(env, o);
  return json({ ok: true, order: catPublic(o) });
}

/* Bainz side (owner or manager): /catering-orders */
async function catAdminRoute(env, request, url, path) {
  const origin = url.origin;
  if (path === '/catering-orders') return htmlResponse(cateringAdminHtml);
  if (path === '/api/catering/admin/list' && request.method === 'GET') {
    const idx = (await env.TOKENS.get('cat:index', 'json')) || [];
    const orders = [];
    for (const r of idx.slice(0, 200)) {
      const o = await catGet(env, r.code);
      if (o) orders.push({ ...catPublic(o), needsReview: !!o.needsReview, mailError: !!o.mailError, history: o.history || [], link: origin + '/catering/' + o.code });
    }
    const g = await getTokens(env, 'drive');
    return json({ orders, publicLink: origin + '/catering', mail: !!(g && /gmail\.send/.test(g.scope || '')) });
  }
  const m = /^\/api\/catering\/admin\/([A-Za-z0-9_-]{16,40})\/(menu|edit|checked|cancel|reopen)$/.exec(path);
  if (!m || request.method !== 'POST') return json({ error: 'not found' }, 404);
  const o = await catGet(env, m[1]);
  if (!o) return json({ ok: false, error: 'Order not found' }, 404);
  let b = {};
  try { b = await request.json(); } catch (e) {}
  const link = origin + '/catering/' + o.code;
  o.mailError = false;
  if (m[2] === 'menu') {
    const text = String(b.text || '').trim().slice(0, 4000);
    if (!text) return json({ ok: false, error: 'Write the menu first.' }, 400);
    const resend = !!(o.menu && o.menu.text);
    o.menu = { text, sentAt: new Date().toISOString() };
    o.status = 'menu_sent'; o.needsReview = false; o.confirmedAt = null;
    catLog(o, 'bainz', resend ? 'Sent an updated menu' : 'Sent the menu');
    const sent = await catMailSafe(env, o, o.email, (resend ? 'Updated menu' : 'Your menu') + ' for your Bainz catering, ' + catNice(catPickupMs(o), false),
      catWrap(resend ? 'Here’s your updated menu' : 'Here’s your catering menu', '<p>Hi ' + obEsc(o.name.split(' ')[0]) + ',</p>' + catMenuHtml(o) + catSummary(o, false)
        + '<p>If it all looks good, tap the button and confirm your numbers. You can still make changes on that page until ' + obEsc(catNice(catCutoffMs(o))) + ' (3 days before pickup).</p>'
        + '<p>Questions? Just reply to this email.</p>', { href: link, label: 'Review and confirm' }), CAT_NOTIFY);
    await catPut(env, o);
    return json({ ok: true, emailed: sent });
  }
  if (m[2] === 'edit') {
    const c = catClean({ ...o, ...b }, true);
    if (c.error) return json({ ok: false, error: c.error }, 400);
    const before = JSON.parse(JSON.stringify(o));
    for (const k of CAT_EDIT_FIELDS) o[k] = c.data[k];
    const ch = catDiff(before, o);
    if (ch.length) catLog(o, 'bainz', 'Edited: ' + ch.join('; '));
    await catPut(env, o);
    return json({ ok: true, changes: ch });
  }
  if (m[2] === 'checked') { o.needsReview = false; catLog(o, 'bainz', 'Checked the change'); await catPut(env, o); return json({ ok: true }); }
  if (m[2] === 'cancel') {
    o.status = 'cancelled'; o.cancelledAt = new Date().toISOString(); catLog(o, 'bainz', 'Cancelled by Bainz');
    let sent = false;
    if (b.tell) sent = await catMailSafe(env, o, o.email, 'Bainz catering cancelled',
      catWrap('Your catering is cancelled', '<p>Hi ' + obEsc(o.name.split(' ')[0]) + ', we’ve cancelled your catering for ' + obEsc(catWhen(o)) + '. Reply to this email if you have any questions.</p>'), CAT_NOTIFY);
    await catPut(env, o);
    return json({ ok: true, emailed: sent });
  }
  /* reopen a cancelled order */
  o.status = o.confirmedAt ? 'confirmed' : o.menu ? 'menu_sent' : 'new'; catLog(o, 'bainz', 'Reopened');
  await catPut(env, o);
  return json({ ok: true });
}

/* ================= Staff safety induction (30 Nov 2026) =================
   OWNER REQUEST 30 Nov 2026: staff open /induction (no login, same idea as the
   QR ordering page), enter first name, last name, email, tick front of house /
   kitchen / both, and see only the parts for their role (core always). At the
   end: date, their signature, the name + signature of the person showing them
   around. Saved as a PDF in their "First Last" folder in Bainz Staff Records
   (same folder the new starter form uses), copy emailed to them, notice to
   hello@bainz.au. Words live in induction-content.js (one place). */
const IND_RATE_PER_HOUR = 30;
function indBootJson() { return JSON.stringify(indContent).replace(/</g, '\\u003c'); }
function indWalkItems(role) {
  const w = indContent.walkaround || {};
  return (indContent.roles[role] || []).flatMap((id) => w[id] || []);
}
function indRecordHtml(r) {
  const p = (s) => obEsc(s);
  const parts = (indContent.roles[r.role] || []).map((id) => indContent.parts.find((x) => x.id === id)).filter(Boolean);
  let n = 0;
  const body = parts.map((part) => '<h2>' + p(part.title) + '</h2>'
    + part.sections.map((s) => { n++; return '<h3>' + n + '. ' + p(s.h) + '</h3>' + (s.video ? '<p><i>Video "' + p(s.video) + '": ' + ((r.watched || []).includes(s.video) ? 'watched' : 'not recorded as watched') + '</i></p>' : '') + s.html; }).join('')
    + '<p><b>✓ ' + p(r.name) + ' ticked: "I have read and understood ' + p(part.title.replace(/:.*/, '')) + '"</b></p>').join('');
  return '<html><body style="font-family:Arial,sans-serif;font-size:11pt;color:#222">'
    + '<h1>Bainz Café – Staff Safety Induction</h1>'
    + '<p>Jenik Hospitality Pty Ltd trading as Bainz Café, 4 Baines Crescent, Torquay VIC 3228</p>'
    + '<table border="1" cellpadding="6" style="border-collapse:collapse">'
    + '<tr><td><b>Staff member</b></td><td>' + p(r.name) + '</td></tr>'
    + '<tr><td><b>Email</b></td><td>' + p(r.email) + '</td></tr>'
    + '<tr><td><b>Works in</b></td><td>' + p(indContent.roleNames[r.role]) + '</td></tr>'
    + '<tr><td><b>Parts completed</b></td><td>' + p(parts.map((x) => x.title).join('; ')) + '</td></tr>'
    + '<tr><td><b>Induction date</b></td><td>' + p(r.dateText) + '</td></tr>'
    + '<tr><td><b>Shown around by</b></td><td>' + p(r.inductor) + ' (' + indWalkItems(r.role).filter((it) => (r.shown || []).includes(it.id)).length + ' of ' + indWalkItems(r.role).length + ' walk-around items ticked)</td></tr>'
    + '<tr><td><b>Induction version</b></td><td>' + p(indContent.version) + '</td></tr>'
    + '<tr><td><b>Videos watched</b></td><td>' + (() => { const all = parts.flatMap((x) => x.sections.filter((y) => y.video).map((y) => y.video)); return all.filter((v) => (r.watched || []).includes(v)).length + ' of ' + all.length; })() + '</td></tr>'
    + '</table>'
    + body
    + '<h2>Sign off</h2>'
    + '<p><b>Staff member:</b> ' + p(indContent.staffDeclaration) + '</p>'
    + (r.sig ? '<p><img src="' + r.sig + '" width="260" alt="signature"></p>' : '')
    + '<p>' + p(r.name) + ' · ' + p(r.dateText) + '</p>'
    + '<h3>Shown in person (walk-around)</h3><p>Ticked by ' + p(r.inductor) + ':</p><ul>'
    + indWalkItems(r.role).map((it) => '<li>' + ((r.shown || []).includes(it.id) ? '✓ ' : '✗ NOT ticked: ') + p(it.t) + '</li>').join('')
    + '</ul>'
    + '<p><b>Person showing them around:</b> ' + p(indContent.inductorDeclaration) + '</p>'
    + (r.isig ? '<p><img src="' + r.isig + '" width="260" alt="signature"></p>' : '')
    + '<p>' + p(r.inductor) + ' · ' + p(r.dateText) + '</p>'
    + '<p style="font-size:9pt;color:#666">Submitted online at /induction on ' + p(r.stamp) + ' (Melbourne time). Device: ' + p(r.ua) + '</p>'
    + '</body></html>';
}
async function indPngDataUrl(file) {
  if (!file || typeof file !== 'object' || !file.size || file.size > 400000) return '';
  const bytes = new Uint8Array(await file.arrayBuffer());
  let bin = ''; for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
  return 'data:image/png;base64,' + btoa(bin);
}
async function indSubmit(env, request) {
  const hourKey = 'ind:rate:' + new Date().toISOString().slice(0, 13);
  const used = Number(await env.TOKENS.get(hourKey)) || 0;
  if (used >= IND_RATE_PER_HOUR) return json({ ok: false, error: 'Too many inductions this hour. Try again a bit later.' }, 429);
  await env.TOKENS.put(hourKey, String(used + 1), { expirationTtl: 7200 });

  let form; try { form = await request.formData(); } catch (e) { return json({ ok: false, error: 'That didn’t arrive in one piece. Try again.' }, 400); }
  const g = (k, max) => String(form.get(k) || '').trim().slice(0, max);
  const firstName = g('firstName', 40), lastName = g('lastName', 40), email = g('email', 120), role = g('role', 10);
  const date = g('date', 10), inductor = g('inductor', 60);
  const read = form.getAll('read').map(String);
  const watchedVids = form.getAll('watched').map(String).filter((v) => /^[0-9a-z-]{3,40}$/.test(v));
  const shown = form.getAll('shown').map(String);
  if (!firstName || !lastName) return json({ ok: false, error: 'Add your first and last name.' }, 400);
  if (!obEmailOk(email)) return json({ ok: false, error: 'Add a valid email address.' }, 400);
  if (!indContent.roles[role]) return json({ ok: false, error: 'Choose where you work.' }, 400);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return json({ ok: false, error: 'Add the date.' }, 400);
  if (!inductor) return json({ ok: false, error: 'Add the name of the person showing you around.' }, 400);
  const missing = indContent.roles[role].filter((id) => !read.includes(id));
  if (missing.length) return json({ ok: false, error: 'Tick that you have read every part.' }, 400);
  const walkNeeded = indWalkItems(role);
  if (walkNeeded.some((it) => !shown.includes(it.id))) return json({ ok: false, error: 'The person showing you around needs to tick everything they showed you.' }, 400);
  const sig = await indPngDataUrl(form.get('signature'));
  const isig = await indPngDataUrl(form.get('inductorSignature'));
  if (!sig || !isig) return json({ ok: false, error: 'Both signatures are needed.' }, 400);

  const g2 = await getTokens(env, 'drive');
  if (!g2 || !g2.refresh_token) return json({ ok: false, error: 'The induction can’t be saved right now. Please tell Linda.' }, 503);

  const name = (firstName + ' ' + lastName).replace(/\s+/g, ' ');
  const now = new Date();
  const dateText = new Date(date + 'T12:00:00Z').toLocaleDateString('en-AU', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const rec = { name, email, role, date, dateText, inductor, sig, isig, watched: watchedVids, shown, stamp: obMelStamp(now), ua: (request.headers.get('User-Agent') || '').slice(0, 160) };
  const fileName = name + ' - Safety Induction (' + date + ')';
  let folder, doc;
  try {
    folder = await obPersonFolder(env, name);
    doc = await obPutDoc(env, folder.id, fileName, indRecordHtml(rec));
  } catch (e) {
    try { await obSendMail(env, OB_NOTIFY, 'Bainz: a safety induction did not save', '<p>' + obEsc(name) + ' (' + obEsc(email) + ') finished the safety induction on ' + obEsc(dateText) + ' with ' + obEsc(inductor) + ', but it could not be saved to Google Drive: ' + obEsc((e && e.message) || 'failed') + '.</p><p>Ask them to do it again once Drive is working (check New staff → Connections).</p>'); } catch (e2) {}
    return json({ ok: false, error: 'It didn’t save to your staff file. Please try again, or tell Linda.' }, 502);
  }

  /* copy to the staff member (PDF attached when the PDF step worked) */
  let emailed = false;
  try {
    const hi = '<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#6B1A1A;background:#FDF7EE;padding:24px">'
      + '<p style="font-size:22px;font-weight:bold;margin:0 0 16px">Bainz.</p><p>Hi ' + obEsc(firstName) + ',</p>'
      + '<p>Thanks for completing the Bainz safety induction on ' + obEsc(dateText) + '. Your signed copy is attached. Keep it handy, and ask Tyler, Dan or Linda if anything is unclear.</p>'
      + '<p>Linda<br>Bainz · 4 Baines Crescent, Torquay</p></div>';
    if (doc.pdf) {
      const bytes = await obDriveBytes(env, doc.id);
      await obSendMailFiles(env, email, 'Your Bainz safety induction', hi, [{ name: fileName + '.pdf', type: 'application/pdf', bytes }]);
    } else await obSendMail(env, email, 'Your Bainz safety induction', hi);
    emailed = true;
  } catch (e) {}
  try {
    await obSendMail(env, OB_NOTIFY, 'Bainz: safety induction completed – ' + name,
      '<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5">'
      + '<p><b>' + obEsc(name) + '</b> completed the safety induction.</p>'
      + '<p>Works in: ' + obEsc(indContent.roleNames[role]) + '<br>Date: ' + obEsc(dateText) + '<br>Shown around by: ' + obEsc(inductor) + '<br>Email: ' + obEsc(email) + (emailed ? ' (copy sent)' : ' (copy NOT sent)') + '</p>'
      + '<p><a href="' + obEsc(doc.webViewLink || '') + '">Open the signed induction</a> · <a href="' + obEsc(folder.webViewLink || '') + '">Open their folder</a></p></div>');
  } catch (e) {}

  const idx = (await env.TOKENS.get('ind:index', 'json')) || [];
  idx.unshift({ id: obCode().slice(0, 12), name, email, role, date, inductor, at: now.toISOString(), fileUrl: doc.webViewLink || '', folderUrl: folder.webViewLink || '', emailed });
  await env.TOKENS.put('ind:index', JSON.stringify(idx.slice(0, 300)));
  return json({ ok: true, emailed });
}
async function indRoute(env, request, path) {
  if (path === '/induction') return htmlResponse(inductionHtml.replace('/*__BOOT__*/null', indBootJson()));
  if (path === '/api/induction' && request.method === 'POST') {
    try { return await indSubmit(env, request); }
    catch (e) { return json({ ok: false, error: 'That didn’t save. Try again, or tell Linda.' }, 500); }
  }
  return json({ error: 'not found' }, 404);
}

/* ================= Food safety certificate (3 Dec 2026) =================
   OWNER REQUEST 3 Dec 2026: invite staff by email to do the free DoFoodSafely
   course (Victorian Department of Health), then upload the certificate on a
   page instead of emailing it. They enter first name, surname, email and the
   file; it is saved in their "First Last" folder in Bainz Staff Records (same
   folder as the induction). Personal links /foodcert/<code> (60 days, prefilled,
   closed once uploaded) plus a general /foodcert link for anyone. Notice to
   hello@bainz.au with the Drive link; short thank-you email to the staff member. */
const FC_COURSE = 'https://dofoodsafely.health.vic.gov.au';
const FC_DAYS = 60;
const FC_MAX = 10 * 1024 * 1024;
const FC_RATE_PER_HOUR = 30;
/* OWNER DECISION 3 Dec 2026: certificate due 5 days after the invite is sent;
   reminder to the staff member on day 4; hello@bainz.au told the morning after
   the due day if it still isn't in. Run by the 5-minute daytime tick, which
   reads one KV key (fc:next) and only does work on a day something is due. */
const FC_DUE_DAYS = 5, FC_REMIND_DAY = 4;
function fcAddDays(ymd, n) { const d = new Date(ymd + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
function fcNiceDate(ymd) { return new Date(ymd + 'T12:00:00Z').toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }); }
const FC_WHY = '<p>Handling food properly is how we keep our customers safe. Something as small as a missed hand wash, a fridge running warm, or a mix-up with allergens can make someone seriously ill, and for a customer with a food allergy a small mistake can be life-threatening. Our customers trust us with what they eat, so everyone at Bainz, front of house and kitchen, needs to really understand safe food handling. It\u2019s also something the law expects of every food business.</p>';
async function fcPendingSave(env, list) {
  await env.TOKENS.put('fc:pending', JSON.stringify(list));
  const dates = [];
  for (const p of list) {
    if (!(p.reminded || []).includes('staff')) dates.push(fcAddDays(p.sent, FC_REMIND_DAY));
    if (!(p.reminded || []).includes('owner')) dates.push(fcAddDays(p.due, 1));
  }
  if (dates.length) await env.TOKENS.put('fc:next', dates.sort()[0]); else await env.TOKENS.delete('fc:next');
}
async function fcPendingDrop(env, code) {
  const list = (await env.TOKENS.get('fc:pending', 'json')) || [];
  const left = list.filter((p) => p.code !== code);
  if (left.length !== list.length) await fcPendingSave(env, left);
}
async function fcReminders(env, force) {
  const next = await env.TOKENS.get('fc:next');
  const today = obMelDate(new Date());
  if (!next || (!force && next > today)) return;
  const list = (await env.TOKENS.get('fc:pending', 'json')) || [];
  let sends = 0; const overdue = [];
  for (const p of list) {
    p.reminded = p.reminded || [];
    if (!p.reminded.includes('staff') && fcAddDays(p.sent, FC_REMIND_DAY) <= today && sends < 12) {
      if (p.due >= today) {
        try {
          await obSendMail(env, p.email, 'Reminder: your food safety certificate is due ' + (p.due === today ? 'today' : 'tomorrow'),
            '<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#6B1A1A;background:#FDF7EE;padding:24px">'
            + '<p style="font-size:22px;font-weight:bold;margin:0 0 16px">Bainz.</p>'
            + '<p>' + (p.firstName ? 'Hi ' + obEsc(p.firstName) + ',' : 'Hi,') + '</p>'
            + '<p>Just a reminder: we haven\u2019t received your DoFoodSafely certificate yet. Please do the course and upload your certificate by <b>' + obEsc(fcNiceDate(p.due)) + '</b>.</p>'
            + '<p>If you haven\u2019t started, the free course is at <a href="' + FC_COURSE + '" style="color:#6B1A1A">dofoodsafely.health.vic.gov.au</a>.</p>'
            + '<p style="margin:24px 0"><a href="' + p.url + '" style="background:#6B1A1A;color:#FDF7EE;padding:12px 22px;border-radius:999px;text-decoration:none;font-weight:bold">Upload my certificate</a></p>'
            + '<p>Thanks!<br>Linda<br>Bainz \u00b7 4 Baines Crescent, Torquay</p></div>');
          sends++; p.reminded.push('staff');
        } catch (e) { /* tries again on the next tick */ }
      } else p.reminded.push('staff');
    }
    if (!p.reminded.includes('owner') && fcAddDays(p.due, 1) <= today) overdue.push(p);
  }
  if (overdue.length) {
    const html = '<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#6B1A1A;background:#FDF7EE;padding:24px">'
      + '<p style="font-size:20px;font-weight:bold;margin:0 0 12px">Food safety certificate overdue</p>'
      + '<p>' + (overdue.length === 1 ? 'This person hasn\u2019t' : 'These people haven\u2019t') + ' uploaded their DoFoodSafely certificate within 5 days. They were emailed a reminder on day 4.</p><ul>'
      + overdue.map((p) => '<li><b>' + obEsc(p.firstName || p.email) + '</b> \u00b7 ' + obEsc(p.email) + ' \u00b7 sent ' + obEsc(fcNiceDate(p.sent)) + ', due ' + obEsc(fcNiceDate(p.due)) + '</li>').join('')
      + '</ul><p>Their link still works if they upload late. You can see who\u2019s waiting on the New staff page.</p></div>';
    try {
      await obSendMail(env, OB_NOTIFY, 'Overdue food safety certificate' + (overdue.length > 1 ? 's (' + overdue.length + ')' : ': ' + (overdue[0].firstName || overdue[0].email)), html);
      overdue.forEach((p) => p.reminded.push('owner'));
    } catch (e) { /* tries again on the next tick */ }
  }
  /* both steps done: the link stays open for a late upload, but tracking stops */
  await fcPendingSave(env, list.filter((p) => !(p.reminded.includes('staff') && p.reminded.includes('owner'))));
}
const FC_TYPES = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/heic': 'heic', 'image/heif': 'heif', 'image/webp': 'webp' };
async function fcSendInvite(env, to, firstName, link, due) {
  const hi = firstName ? 'Hi ' + obEsc(firstName) + ',' : 'Hi,';
  return obSendMail(env, to, 'Bainz: your food safety certificate',
    '<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#6B1A1A;background:#FDF7EE;padding:24px">'
    + '<p style="font-size:22px;font-weight:bold;margin:0 0 16px">Bainz.</p>'
    + '<p>' + hi + '</p>'
    + '<p>Everyone who works at Bainz needs a food handler certificate. Please do the free online DoFoodSafely course from the Victorian Department of Health and upload your certificate by <b>' + obEsc(fcNiceDate(due)) + '</b>.</p>'
    + FC_WHY
    + '<p><b>1. Do the course</b><br>Go to <a href="' + FC_COURSE + '" style="color:#6B1A1A">dofoodsafely.health.vic.gov.au</a>, go through the topics, then do the assessment. When you pass, download or save your certificate (a PDF or a screenshot is fine).</p>'
    + '<p><b>2. Upload your certificate here</b><br>Please don’t email it to us. Use your link below so it goes straight into your staff file.</p>'
    + '<p style="margin:24px 0"><a href="' + link + '" style="background:#6B1A1A;color:#FDF7EE;padding:12px 22px;border-radius:999px;text-decoration:none;font-weight:bold">Upload my certificate</a></p>'
    + '<p style="font-size:13px">Or copy this link: ' + link + '<br>The link is just for you and works for ' + FC_DAYS + ' days.</p>'
    + '<p>Thanks!<br>Linda<br>Bainz · 4 Baines Crescent, Torquay</p></div>');
}
async function fcMakeInvite(env, origin, b) {
  const email = String(b.email || '').trim().slice(0, 120);
  const firstName = String(b.firstName || '').trim().slice(0, 40);
  if (!obEmailOk(email)) return { ok: false, error: 'Add their email address.' };
  const code = obCode();
  const sent = obMelDate(new Date()), due = fcAddDays(sent, FC_DUE_DAYS);
  const rec = { firstName, email, created: new Date().toISOString(), sent, due, status: 'open' };
  await env.TOKENS.put('fc:' + code, JSON.stringify(rec), { expirationTtl: FC_DAYS * 86400 });
  const list = ((await env.TOKENS.get('fc:links', 'json')) || []).filter((l) => Date.now() - Date.parse(l.created) < FC_DAYS * 86400000);
  list.unshift({ code, created: rec.created });
  await env.TOKENS.put('fc:links', JSON.stringify(list.slice(0, 80)));
  const link = origin + '/foodcert/' + code;
  let emailed = false, emailError = '';
  try { await fcSendInvite(env, email, firstName, link, due); emailed = true; }
  catch (e) { emailError = (e && e.message) || 'failed'; }
  if (emailed) {
    const pend = (await env.TOKENS.get('fc:pending', 'json')) || [];
    pend.push({ code, firstName, email, url: link, sent, due, reminded: [] });
    await fcPendingSave(env, pend);
  }
  return { ok: true, url: link, emailed, emailError, due };
}
async function fcStatus(env) {
  const open = [];
  for (const l of ((await env.TOKENS.get('fc:links', 'json')) || [])) {
    const v = await env.TOKENS.get('fc:' + l.code, 'json');
    if (v && v.status !== 'done') open.push({ code: l.code, firstName: v.firstName, email: v.email, created: v.created, due: v.due || '' });
  }
  return { open, done: ((await env.TOKENS.get('fc:index', 'json')) || []).slice(0, 40) };
}
async function fcSubmit(env, request, code) {
  const hourKey = 'fc:rate:' + new Date().toISOString().slice(0, 13);
  const used = Number(await env.TOKENS.get(hourKey)) || 0;
  if (used >= FC_RATE_PER_HOUR) return json({ ok: false, error: 'Too many uploads this hour. Try again a bit later.' }, 429);
  await env.TOKENS.put(hourKey, String(used + 1), { expirationTtl: 7200 });

  let invite = null;
  if (code) {
    invite = await env.TOKENS.get('fc:' + code, 'json');
    if (!invite) return json({ ok: false, error: 'This link has expired. Ask Linda or Tyler for a new one.' }, 410);
    if (invite.status === 'done') return json({ ok: false, error: 'A certificate has already been uploaded with this link.' }, 409);
  }
  let form; try { form = await request.formData(); } catch (e) { return json({ ok: false, error: 'That didn’t arrive in one piece. Try again.' }, 400); }
  const g = (k, max) => String(form.get(k) || '').trim().replace(/\s+/g, ' ').slice(0, max);
  const firstName = g('firstName', 40), lastName = g('lastName', 40), email = g('email', 120);
  const file = form.get('certificate');
  if (!firstName || !lastName) return json({ ok: false, error: 'Add your first name and surname.' }, 400);
  if (!obEmailOk(email)) return json({ ok: false, error: 'Add a valid email address.' }, 400);
  if (!file || typeof file !== 'object' || !file.size) return json({ ok: false, error: 'Add your certificate.' }, 400);
  if (file.size > FC_MAX) return json({ ok: false, error: 'That file is too big (10 MB max). Try a screenshot instead.' }, 400);
  const ext = FC_TYPES[String(file.type || '').toLowerCase()];
  if (!ext) return json({ ok: false, error: 'Upload a PDF or a photo (JPG or PNG).' }, 400);

  const g2 = await getTokens(env, 'drive');
  if (!g2 || !g2.refresh_token) return json({ ok: false, error: 'Your certificate can’t be saved right now. Please tell Linda.' }, 503);

  const name = firstName + ' ' + lastName;
  const now = new Date();
  const fileName = name + ' - DoFoodSafely Certificate (' + obMelDate(now) + ').' + ext;
  let folder, fileId;
  try {
    folder = await obPersonFolder(env, name);
    fileId = await obPutFile(env, folder.id, fileName, file);
  } catch (e) {
    try { await obSendMail(env, OB_NOTIFY, 'Bainz: a food safety certificate did not save', '<p>' + obEsc(name) + ' (' + obEsc(email) + ') tried to upload their DoFoodSafely certificate, but it could not be saved to Google Drive: ' + obEsc((e && e.message) || 'failed') + '.</p><p>Ask them to try again once Drive is working (check New staff → Connections).</p>'); } catch (e2) {}
    return json({ ok: false, error: 'It didn’t save to your staff file. Please try again, or tell Linda.' }, 502);
  }
  const fileUrl = 'https://drive.google.com/file/d/' + fileId + '/view';
  if (invite) { invite.status = 'done'; invite.doneAt = now.toISOString(); await env.TOKENS.put('fc:' + code, JSON.stringify(invite), { expirationTtl: 30 * 86400 }); await fcPendingDrop(env, code); }

  try {
    await obSendMail(env, email, 'Bainz: we got your food safety certificate',
      '<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#6B1A1A;background:#FDF7EE;padding:24px">'
      + '<p style="font-size:22px;font-weight:bold;margin:0 0 16px">Bainz.</p><p>Hi ' + obEsc(firstName) + ',</p>'
      + '<p>Thanks! Your DoFoodSafely certificate is saved in your staff file. Keep your own copy too, it’s yours to take to any job.</p>'
      + '<p>Linda<br>Bainz · 4 Baines Crescent, Torquay</p></div>');
  } catch (e) {}
  try {
    await obSendMail(env, OB_NOTIFY, 'Bainz: food safety certificate uploaded – ' + name,
      '<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5">'
      + '<p><b>' + obEsc(name) + '</b> uploaded their DoFoodSafely certificate.</p>'
      + '<p>Email: ' + obEsc(email) + (invite && invite.email && invite.email.toLowerCase() !== email.toLowerCase() ? ' (invite was sent to ' + obEsc(invite.email) + ')' : '') + '</p>'
      + '<p><a href="' + obEsc(fileUrl) + '">Open the certificate</a> · <a href="' + obEsc(folder.webViewLink || '') + '">Open their folder</a></p></div>');
  } catch (e) {}

  const idx = (await env.TOKENS.get('fc:index', 'json')) || [];
  idx.unshift({ id: obCode().slice(0, 12), name, email, at: now.toISOString(), fileUrl, folderUrl: folder.webViewLink || '', invited: !!invite });
  await env.TOKENS.put('fc:index', JSON.stringify(idx.slice(0, 300)));
  return json({ ok: true });
}
async function fcRoute(env, request, path) {
  const m = /^\/(api\/)?foodcert(?:\/([A-Za-z0-9_-]{16,40}))?$/.exec(path);
  if (!m) return json({ error: 'not found' }, 404);
  const code = m[2] || '';
  if (m[1]) {
    if (request.method !== 'POST') return json({ error: 'not found' }, 404);
    try { return await fcSubmit(env, request, code); }
    catch (e) { return json({ ok: false, error: 'That didn’t save. Try again, or tell Linda.' }, 500); }
  }
  let boot = { state: 'open', firstName: '', email: '', course: FC_COURSE };
  if (code) {
    const v = await env.TOKENS.get('fc:' + code, 'json');
    boot = !v ? { state: 'expired' } : v.status === 'done' ? { state: 'done' } : { state: 'open', firstName: v.firstName || '', email: v.email || '', course: FC_COURSE, due: v.due ? fcNiceDate(v.due) : '' };
  }
  return htmlResponse(foodcertHtml.replace('/*__BOOT__*/null', JSON.stringify(boot).replace(/</g, '\\u003c')));
}

/* ================= Group interview invites (3 Dec 2026) =================
   OWNER REQUEST 3 Dec 2026: like the food safety invites. Paste the job
   applicants once (name + email), tick who to invite, and the dashboard emails
   each one their own link with Yes / No buttons. The New staff page shows who
   is coming, who isn't and who hasn't replied. Each answer also emails a short
   notice with the running count to hello@bainz.au.
   KV: gi:event {when, where}; gi:people [{id, name, email, code, added}] (only
   changed from the owner's page); per person gi:s:<code> {sentAt} and
   gi:a:<code> {answer, note, at}, so replies arriving together never overwrite
   each other. The email buttons only OPEN the page (mail scanners follow
   links); the answer is saved when they tap a button on the page. */
const GI_DEFAULT_EVENT = { when: 'Saturday 5 December at 4pm', where: 'Bainz, 4 Baines Crescent, Torquay' };
const GI_DAYS = 45;
const GI_RATE_PER_HOUR = 120;
async function giEvent(env) { return Object.assign({}, GI_DEFAULT_EVENT, (await env.TOKENS.get('gi:event', 'json')) || {}); }
async function giPeople(env) { return (await env.TOKENS.get('gi:people', 'json')) || []; }
function giFirst(name) { const f = String(name || '').trim().split(/\s+/)[0] || ''; return f.charAt(0).toUpperCase() + f.slice(1); }
function giTitle(name) { return String(name || '').trim().replace(/\s+/g, ' ').split(' ').map((w) => w ? w.charAt(0).toUpperCase() + w.slice(1) : w).join(' '); }
async function giStatus(env) {
  const people = await giPeople(env);
  const out = [];
  for (const p of people) {
    const s = await env.TOKENS.get('gi:s:' + p.code, 'json');
    const a = await env.TOKENS.get('gi:a:' + p.code, 'json');
    const r = await env.TOKENS.get('gi:r:' + p.code, 'json');
    out.push({ id: p.id, name: p.name, email: p.email, added: p.added, sentAt: (s && s.sentAt) || '', answer: (a && a.answer) || '', answeredAt: (a && a.at) || '', note: (a && a.note) || '', pick: (r && r.pick) || '', resultSent: (r && r.sent) || '', resultSentAt: (r && r.sentAt) || '' });
  }
  const c = { yes: 0, no: 0, waiting: 0, notSent: 0 };
  out.forEach((p) => { if (p.answer === 'yes') c.yes++; else if (p.answer === 'no') c.no++; else if (p.sentAt) c.waiting++; else c.notSent++; });
  return { event: await giEvent(env), people: out, counts: c, templates: await giTemplates(env) };
}
async function giAdd(env, b) {
  const list = Array.isArray(b.people) ? b.people : [];
  const people = await giPeople(env);
  const have = {}; people.forEach((p) => { have[p.email] = 1; });
  let added = 0; const skipped = [];
  for (const x of list.slice(0, 200)) {
    const email = String(x.email || '').trim().toLowerCase().slice(0, 120);
    const name = giTitle(String(x.name || '').replace(/[<>"]/g, '').slice(0, 80));
    if (!obEmailOk(email)) continue;
    if (have[email]) { skipped.push(email); continue; }
    have[email] = 1;
    people.push({ id: obCode().slice(0, 12), name, email, code: obCode(), added: new Date().toISOString() });
    added++;
  }
  if (people.length > 300) return { ok: false, error: 'That’s more than 300 people. Remove some first.' };
  await env.TOKENS.put('gi:people', JSON.stringify(people));
  return { ok: true, added, skipped };
}
async function giInvite(env, origin, b) {
  const people = await giPeople(env);
  const p = people.find((x) => x.id === String(b.id || ''));
  if (!p) return { ok: false, error: 'Not on the list any more.' };
  const ev = await giEvent(env);
  const link = origin + '/gi/' + p.code;
  const hi = p.name ? 'Hi ' + obEsc(giFirst(p.name)) + ',' : 'Hi,';
  const btn = (a, label, solid) => '<a href="' + link + '?a=' + a + '" style="display:inline-block;margin:0 8px 10px 0;' + (solid ? 'background:#6B1A1A;color:#FDF7EE;' : 'background:#FDF7EE;color:#6B1A1A;') + 'border:2px solid #6B1A1A;padding:12px 22px;border-radius:999px;text-decoration:none;font-weight:bold">' + label + '</a>';
  try {
    await obSendMail(env, p.email, 'Bainz group interview: can you come on ' + ev.when.replace(/ at .*$/, '') + '?',
      '<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#6B1A1A;background:#FDF7EE;padding:24px">'
      + '<p style="font-size:22px;font-weight:bold;margin:0 0 16px">Bainz.</p>'
      + '<p>' + hi + '</p>'
      + '<p>Thanks for applying to work at Bainz! We’re holding a group interview and we’d love to see you there.</p>'
      + '<p style="background:#F0DACB;border-radius:10px;padding:12px 16px"><b>' + obEsc(ev.when) + '</b><br>' + obEsc(ev.where) + '</p>'
      + '<p>Please let us know if you can come, even if you said on your application that you couldn’t. Tap one of the buttons:</p>'
      + '<p style="margin:20px 0 14px">' + btn('yes', 'Yes, I’ll be there', true) + btn('no', 'No, I can’t come', false) + '</p>'
      + '<p style="font-size:13px">Or open this link: ' + link + '<br>You can change your answer later with the same link.</p>'
      + '<p>Thanks!<br>Linda<br>Bainz · 4 Baines Crescent, Torquay</p></div>');
  } catch (e) { return { ok: false, error: (e && e.message) || 'email failed' }; }
  await env.TOKENS.put('gi:s:' + p.code, JSON.stringify({ sentAt: new Date().toISOString() }), { expirationTtl: GI_DAYS * 86400 });
  return { ok: true };
}
async function giRemove(env, b) {
  const people = await giPeople(env);
  const ids = Array.isArray(b.ids) ? b.ids.map(String) : [String(b.id || '')];
  const gone = people.filter((x) => ids.includes(x.id));
  for (const p of gone) { await env.TOKENS.delete('gi:s:' + p.code); await env.TOKENS.delete('gi:a:' + p.code); await env.TOKENS.delete('gi:r:' + p.code); }
  await env.TOKENS.put('gi:people', JSON.stringify(people.filter((x) => !ids.includes(x.id))));
  return { ok: true, removed: gone.length };
}
async function giSetEvent(env, b) {
  const when = String(b.when || '').trim().replace(/\s+/g, ' ').slice(0, 80);
  const where = String(b.where || '').trim().replace(/\s+/g, ' ').slice(0, 120);
  if (!when) return { ok: false, error: 'Add the day and time.' };
  await env.TOKENS.put('gi:event', JSON.stringify({ when, where: where || GI_DEFAULT_EVENT.where }));
  return { ok: true };
}
/* ---- Interview results emails (8 Dec 2026) ----
   OWNER REQUEST 8 Dec 2026: after the group interview, pick for each applicant
   which email they get: the job offer, the "Pond Cafe is hiring" email (we
   loved you, limited spots, our friends at Pond Cafe would love to hear from
   you) or the plain "not this time" email. The three emails are editable on
   the New staff page (KV gi:tpl). {first} = first name, {pond_email} = the
   Pond Cafe email typed on the page. Per person KV gi:r:<code> {pick, sent,
   sentAt}; the pick is saved as soon as it is chosen, and each person is
   emailed by their own POST, like the invites. Nobody gets the same kind of
   email twice unless the owner ticks "send again". */
const GI_RESULT_KINDS = ['offer', 'pond', 'sorry'];
const GI_TPL_DEFAULT = {
  offer: { subject: 'Welcome to the Bainz team!', body: 'Hi {first},\n\nThank you so much for applying to Bainz. We loved getting to know you, and we’re really happy to offer you a junior position with us this summer!\n\nWe’ll be in touch in the next few days with your next steps, including your new starter form and your first shifts.\n\nIf you have any questions, just reply to this email.\n\nWelcome to the team!\nLinda\nBainz · 4 Baines Crescent, Torquay' },
  pond: { subject: 'Thank you from Bainz', body: 'Hi {first},\n\nThank you so much for applying to Bainz. We really loved meeting you, and this was a hard decision. We only had a limited number of spots this summer, so we’re not able to offer you a position this time.\n\nThe good news: our friends at Pond Cafe are looking for staff right now. We told them we’d met a few amazing people we weren’t able to offer a job to, and they would love for you to reach out to them directly at {pond_email}.\n\nThanks again, and we hope to see you around!\nLinda\nBainz · 4 Baines Crescent, Torquay' },
  sorry: { subject: 'Thank you from Bainz', body: 'Hi {first},\n\nThank you for applying to work at Bainz, and for your interest in joining our team. We had so many great applicants this summer and only a limited number of spots, so unfortunately we’re not able to offer you a position this time.\n\nWe really appreciate you taking the time to apply, and we’d love you to keep us in mind in the future.\n\nAll the best,\nLinda\nBainz · 4 Baines Crescent, Torquay' },
  pondEmail: ''
};
async function giTemplates(env) {
  const t = (await env.TOKENS.get('gi:tpl', 'json')) || {};
  const out = { pondEmail: String(t.pondEmail || '') };
  for (const k of GI_RESULT_KINDS) out[k] = Object.assign({}, GI_TPL_DEFAULT[k], t[k] || {});
  return out;
}
async function giSaveTemplates(env, b) {
  const out = {};
  for (const k of GI_RESULT_KINDS) {
    const x = (b && b[k]) || {};
    const subject = String(x.subject || '').replace(/\s+/g, ' ').trim().slice(0, 150);
    const body = String(x.body || '').replace(/\r\n?/g, '\n').trim().slice(0, 4000);
    if (!subject || !body) return { ok: false, error: 'Each email needs a subject and some words.' };
    out[k] = { subject, body };
  }
  const pond = String((b && b.pondEmail) || '').trim().toLowerCase().slice(0, 120);
  if (pond && !obEmailOk(pond)) return { ok: false, error: 'The Pond Cafe email doesn’t look right.' };
  out.pondEmail = pond;
  await env.TOKENS.put('gi:tpl', JSON.stringify(out));
  return { ok: true };
}
async function giPick(env, b) {
  const people = await giPeople(env);
  const ids = Array.isArray(b.ids) ? b.ids.map(String) : [String(b.id || '')];
  const pick = GI_RESULT_KINDS.includes(b.pick) ? b.pick : '';
  let n = 0;
  for (const p of people.filter((x) => ids.includes(x.id))) {
    const r = (await env.TOKENS.get('gi:r:' + p.code, 'json')) || {};
    r.pick = pick;
    await env.TOKENS.put('gi:r:' + p.code, JSON.stringify(r), { expirationTtl: 180 * 86400 });
    n++;
  }
  return { ok: true, changed: n };
}
function giResultHtml(tpl, kind, first, pondEmail) {
  const t = tpl[kind];
  const fill = (s) => s.replace(/\{first\}/g, first || 'there');
  const bodyEsc = obEsc(fill(t.body)).replace(/\{pond_email\}/g, pondEmail ? '<a href="mailto:' + obEsc(pondEmail) + '" style="color:#6B1A1A;font-weight:bold">' + obEsc(pondEmail) + '</a>' : '[Pond Cafe email]');
  const paras = bodyEsc.split(/\n{2,}/).map((x) => '<p>' + x.replace(/\n/g, '<br>') + '</p>').join('');
  return {
    subject: fill(t.subject).replace(/\{pond_email\}/g, pondEmail || ''),
    html: '<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#6B1A1A;background:#FDF7EE;padding:24px">'
      + '<p style="font-size:22px;font-weight:bold;margin:0 0 16px">Bainz.</p>' + paras + '</div>'
  };
}
async function giSendResult(env, b) {
  const people = await giPeople(env);
  const p = people.find((x) => x.id === String(b.id || ''));
  if (!p) return { ok: false, error: 'Not on the list any more.' };
  const r = (await env.TOKENS.get('gi:r:' + p.code, 'json')) || {};
  const kind = r.pick;
  if (!GI_RESULT_KINDS.includes(kind)) return { ok: false, error: 'No email picked.' };
  if (r.sent === kind && !b.again) return { ok: false, error: 'Already sent this one.' };
  const tpl = await giTemplates(env);
  if (kind === 'pond' && /\{pond_email\}/.test(tpl.pond.body + tpl.pond.subject) && !tpl.pondEmail) return { ok: false, error: 'Add the Pond Cafe email first.' };
  const m = giResultHtml(tpl, kind, giFirst(p.name), tpl.pondEmail);
  try { await obSendMail(env, p.email, m.subject, m.html); }
  catch (e) { return { ok: false, error: (e && e.message) || 'email failed' }; }
  r.sent = kind; r.sentAt = new Date().toISOString();
  await env.TOKENS.put('gi:r:' + p.code, JSON.stringify(r), { expirationTtl: 180 * 86400 });
  return { ok: true };
}
async function giTestResult(env, b) {
  const kind = GI_RESULT_KINDS.includes(b.kind) ? b.kind : '';
  if (!kind) return { ok: false, error: 'Which email?' };
  const tpl = await giTemplates(env);
  const m = giResultHtml(tpl, kind, 'Mia', tpl.pondEmail);
  try { await obSendMail(env, OB_NOTIFY, '[Test] ' + m.subject, m.html); }
  catch (e) { return { ok: false, error: (e && e.message) || 'email failed' }; }
  return { ok: true, to: OB_NOTIFY };
}
async function giAnswer(env, request, code) {
  const hourKey = 'gi:rate:' + new Date().toISOString().slice(0, 13);
  const used = Number(await env.TOKENS.get(hourKey)) || 0;
  if (used >= GI_RATE_PER_HOUR) return json({ ok: false, error: 'Too many replies this hour. Try again a bit later.' }, 429);
  await env.TOKENS.put(hourKey, String(used + 1), { expirationTtl: 7200 });
  const people = await giPeople(env);
  const p = people.find((x) => x.code === code);
  if (!p) return json({ ok: false, error: 'This link doesn’t work any more. Email hello@bainz.au.' }, 410);
  let b = {}; try { b = await request.json(); } catch (e) {}
  const answer = b.answer === 'yes' ? 'yes' : b.answer === 'no' ? 'no' : '';
  if (!answer) return json({ ok: false, error: 'Tap Yes or No.' }, 400);
  const note = String(b.note || '').trim().replace(/\s+/g, ' ').slice(0, 300);
  const prev = await env.TOKENS.get('gi:a:' + code, 'json');
  await env.TOKENS.put('gi:a:' + code, JSON.stringify({ answer, note, at: new Date().toISOString() }), { expirationTtl: GI_DAYS * 86400 });
  if (!prev || prev.answer !== answer || (prev.note || '') !== note) {
    try {
      const st = await giStatus(env);
      const c = st.counts;
      await obSendMail(env, OB_NOTIFY, 'Group interview: ' + (p.name || p.email) + (answer === 'yes' ? ' is coming' : ' can’t come') + (prev ? ' (changed)' : ''),
        '<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5">'
        + '<p><b>' + obEsc(p.name || p.email) + '</b> ' + (answer === 'yes' ? 'is coming' : 'can’t come') + ' to the group interview (' + obEsc(st.event.when) + ').' + (prev && prev.answer !== answer ? ' They changed their answer.' : '') + '</p>'
        + (note ? '<p>Their note: “' + obEsc(note) + '”</p>' : '')
        + '<p>So far: <b>' + c.yes + ' coming</b> · ' + c.no + ' not coming · ' + c.waiting + ' no reply yet.</p>'
        + '<p>The full list is on the New staff page of the dashboard.</p></div>');
    } catch (e) { /* the answer is saved either way */ }
  }
  return json({ ok: true });
}
async function giRoute(env, request, path) {
  const m = /^\/(api\/)?gi\/([A-Za-z0-9_-]{16,40})$/.exec(path);
  if (!m) return json({ error: 'not found' }, 404);
  const code = m[2];
  if (m[1]) {
    if (request.method !== 'POST') return json({ error: 'not found' }, 404);
    try { return await giAnswer(env, request, code); }
    catch (e) { return json({ ok: false, error: 'That didn’t send. Try again.' }, 500); }
  }
  const p = (await giPeople(env)).find((x) => x.code === code);
  let boot = { state: 'expired' };
  if (p) {
    const ev = await giEvent(env);
    const a = await env.TOKENS.get('gi:a:' + code, 'json');
    boot = { state: 'open', firstName: giFirst(p.name), when: ev.when, where: ev.where, answer: (a && a.answer) || '', note: (a && a.note) || '' };
  }
  return htmlResponse(giHtml.replace('/*__BOOT__*/null', JSON.stringify(boot).replace(/</g, '\\u003c')));
}

/* ----------------------------------------------------------------------------
   Contract hours (14 Dec 2026, owner): staff on contract hours averaged over a
   4-week cycle. Hours worked = Connecteam timesheet paid hours (payItems hours,
   same as the check page) per Mon-Sun week, plus a fixed weekly extra (Tyler: 3 h
   admin from home, paid as operational wages so not in Connecteam), plus any
   hours the owner types in for a week (leave, public holiday). Read-only.
   Owner, 14 Dec 2026: Tyler 35 h; Rebecca and Michael full time (38 h assumed,
   editable); the week ending Sun 6 Dec 2026 is week 1 of a 4-week cycle.
---------------------------------------------------------------------------- */
const CH_DEFAULT = {
  people: [
    { id: 'tyler', label: 'Tyler', match: 'Tyler', contract: 35, extra: 3, extraLabel: 'Admin from home', cycleStart: '2026-11-30', note: '' },
    { id: 'rebecca', label: 'Rebecca', match: 'Rebecca', contract: 38, extra: 0, extraLabel: '', cycleStart: '2026-11-30', note: '' },
    { id: 'michael', label: 'Michael', match: 'Michael Kaufman', contract: 38, extra: 0, extraLabel: '', cycleStart: '2026-11-30', note: 'On WorkCover' }
  ],
  adj: {}   /* { personId: { Monday: { h, why } } } */
};
const CH_PREV_CYCLES = 2;
function chMondayOf(d) { const dow = (new Date(d + 'T12:00:00Z').getUTCDay() + 6) % 7; return addDay(d, -dow); }
function chNameMatches(name, match) {
  const n = String(name || '').trim().toLowerCase(), k = String(match || '').trim().toLowerCase();
  return !!n && !!k && (n === k || n.startsWith(k + ' ') || k.startsWith(n + ' '));
}
async function chConfig(env) {
  const raw = await env.TOKENS.get('ch:cfg');
  if (raw) { try { const c = JSON.parse(raw); if (c && Array.isArray(c.people)) { c.adj = c.adj || {}; return c; } } catch (e) {} }
  return JSON.parse(JSON.stringify(CH_DEFAULT));
}
function chClean(body) {
  const num = (v, lo, hi, d) => { const x = Number(v); return isFinite(x) ? Math.max(lo, Math.min(hi, Math.round(x * 100) / 100)) : d; };
  const str = (v, n) => String(v == null ? '' : v).replace(/[<>]/g, '').trim().slice(0, n);
  const people = [];
  const seen = {};
  for (const p of (Array.isArray(body.people) ? body.people : []).slice(0, 20)) {
    const label = str(p.label, 40), match = str(p.match, 60);
    if (!label || !match) continue;
    let id = str(p.id, 40).toLowerCase().replace(/[^a-z0-9-]/g, '') || label.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    while (seen[id]) id += '-2';
    seen[id] = 1;
    const cs = /^\d{4}-\d{2}-\d{2}$/.test(p.cycleStart || '') ? chMondayOf(p.cycleStart) : '2026-11-30';
    people.push({ id: id, label: label, match: match, contract: num(p.contract, 0, 80, 38), extra: num(p.extra, 0, 40, 0), extraLabel: str(p.extraLabel, 40), cycleStart: cs, note: str(p.note, 80) });
  }
  const adj = {};
  const src = body.adj && typeof body.adj === 'object' ? body.adj : {};
  for (const p of people) {
    const a = src[p.id]; if (!a || typeof a !== 'object') continue;
    for (const [mon, v] of Object.entries(a)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(mon)) continue;
      const h = num(v && v.h, -80, 80, 0);
      if (!h) continue;
      adj[p.id] = adj[p.id] || {};
      adj[p.id][chMondayOf(mon)] = { h: h, why: str(v && v.why, 60) };
    }
  }
  return { people: people, adj: adj };
}

/* hours per Connecteam user per day for a..b: { userId: { 'YYYY-MM-DD': h } } */
async function ctHoursByUserDay(env, a, b) {
  const clocks = await ctClocks(env);
  const out = {};
  for (let s = a; s <= b; s = addDay(s, 45)) {
    let e = addDay(s, 44); if (e > b) e = b;
    for (const c of clocks) {
      const j = await ctFetch(env, '/time-clock/v1/time-clocks/' + c.id + '/timesheet?startDate=' + s + '&endDate=' + e);
      for (const u of ((j.data && j.data.users) || [])) {
        for (const d of (u.dailyRecords || [])) {
          const dk = typeof d.date === 'string' ? d.date.slice(0, 10) : null;
          if (!dk) continue;
          let h = 0;
          if ((d.payItems || []).length) for (const it of d.payItems) h += typeof it.hours === 'number' ? it.hours : 0;
          else h = typeof d.dailyTotalWorkHours === 'number' ? d.dailyTotalWorkHours : (typeof d.dailyTotalHours === 'number' ? d.dailyTotalHours : 0);
          if (!h) continue;
          out[u.userId] = out[u.userId] || {};
          out[u.userId][dk] = (out[u.userId][dk] || 0) + h;
        }
      }
    }
  }
  return out;
}

async function apiContractHours(env, url) {
  const cfg = await chConfig(env);
  const today = tradingDay(Date.now(), 'Australia/Melbourne', 0);
  const thisMon = chMondayOf(today);
  const r2 = (x) => Math.round(x * 100) / 100;
  /* cycles to show per person: the current one + up to CH_PREV_CYCLES before it, never before cycleStart */
  const plan = cfg.people.map((p) => {
    const k = Math.floor((Date.parse(thisMon) - Date.parse(p.cycleStart)) / (28 * 864e5));
    const cur = k < 0 ? 0 : k;
    const starts = [];
    for (let i = cur; i >= Math.max(0, cur - CH_PREV_CYCLES); i--) starts.push(addDay(p.cycleStart, 28 * i));
    return { p: p, starts: starts };
  });
  let from = today;
  for (const x of plan) for (const s of x.starts) if (s < from) from = s;
  const cacheKey = 'chcache:' + from + '|' + today;
  let hrs = null, names = null, fetchedAt = null;
  if (url.searchParams.get('refresh') !== '1') {
    const c = await env.TOKENS.get(cacheKey);
    if (c) { try { const o = JSON.parse(c); hrs = o.hrs; names = o.names; fetchedAt = o.at; } catch (e) {} }
  }
  let ctError = null;
  if (!hrs) {
    try {
      names = await ctUserNames(env);
      hrs = from <= today ? await ctHoursByUserDay(env, from, today) : {};
      fetchedAt = new Date().toISOString();
      await env.TOKENS.put(cacheKey, JSON.stringify({ hrs: hrs, names: names, at: fetchedAt }), { expirationTtl: 1800 });
    } catch (e) { ctError = 'Could not read Connecteam just now (' + (e.message || 'error') + ').'; hrs = {}; names = names || {}; }
  }
  const people = plan.map(({ p, starts }) => {
    const uids = Object.keys(names || {}).filter((id) => chNameMatches(names[id], p.match));
    const ctNames = uids.map((id) => names[id]);
    const dayHours = (d) => uids.reduce((s, id) => s + ((hrs[id] && hrs[id][d]) || 0), 0);
    const adj = cfg.adj[p.id] || {};
    const cycles = starts.map((cs, ci) => {
      const weeks = [];
      for (let w = 0; w < 4; w++) {
        const mon = addDay(cs, 7 * w), sun = addDay(mon, 6);
        const status = sun < today ? 'done' : (mon <= today ? 'current' : 'future');
        let worked = 0; const days = [];
        if (status !== 'future') for (let i = 0; i < 7; i++) { const d = addDay(mon, i); const h = dayHours(d); worked += h; days.push(r2(h)); }
        const extra = status === 'future' ? 0 : p.extra;
        const a = adj[mon] || null;
        const total = worked + extra + (a ? a.h : 0);
        weeks.push({ n: w + 1, mon: mon, sun: sun, status: status, days: days, worked: r2(worked), extra: extra, adj: a, total: status === 'future' && !a ? null : r2(total), diff: status === 'done' ? r2(total - p.contract) : null });
      }
      const done = weeks.filter((w) => w.status === 'done');
      const started = weeks.filter((w) => w.status !== 'future');
      const soFar = r2(started.reduce((s, w) => s + (w.total || 0), 0) + weeks.filter((w) => w.status === 'future' && w.adj).reduce((s, w) => s + w.adj.h, 0));
      const target = r2(p.contract * 4);
      const doneBal = r2(done.reduce((s, w) => s + w.total, 0) - p.contract * done.length);
      const left = r2(target - soFar);
      const weeksLeft = weeks.filter((w) => w.status !== 'done').length;
      return { start: cs, end: addDay(cs, 27), current: ci === 0 && cs <= today, weeks: weeks, target: target, soFar: soFar, doneWeeks: done.length, doneBalance: doneBal, left: left, weeksLeft: weeksLeft, finished: weeksLeft === 0 };
    });
    return { id: p.id, label: p.label, contract: p.contract, extra: p.extra, extraLabel: p.extraLabel, note: p.note, match: p.match, cycleStart: p.cycleStart, ctNames: ctNames, cycles: cycles };
  });
  return json({ today: today, fetchedAt: fetchedAt, ctError: ctError, people: people, cfg: cfg });
}

async function chRoute(env, request, url, path) {
  if (path === '/api/contract-hours' && request.method === 'GET') return apiContractHours(env, url);
  if (path === '/api/contract-hours/config' && request.method === 'POST') {
    let body; try { body = await request.json(); } catch (e) { return json({ ok: false }, 400); }
    const clean = chClean(body || {});
    if (!clean.people.length) return json({ ok: false, error: 'Add at least one person.' }, 400);
    await env.TOKENS.put('ch:cfg', JSON.stringify(clean));
    return json({ ok: true });
  }
  if (path === '/api/contract-hours/adjust' && request.method === 'POST') {
    let body; try { body = await request.json(); } catch (e) { return json({ ok: false }, 400); }
    const cfg = await chConfig(env);
    const pid = String(body.person || ''), mon = String(body.mon || '');
    if (!cfg.people.some((p) => p.id === pid) || !/^\d{4}-\d{2}-\d{2}$/.test(mon)) return json({ ok: false }, 400);
    cfg.adj[pid] = cfg.adj[pid] || {};
    cfg.adj[pid][mon] = { h: body.h, why: body.why };
    const clean = chClean(cfg);
    await env.TOKENS.put('ch:cfg', JSON.stringify(clean));
    return json({ ok: true });
  }
  return json({ error: 'not found' }, 404);
}

/* ---------------- Router ---------------- */

function json(obj, status) {
  return new Response(JSON.stringify(obj), {
    status: status || 200,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path === '/favicon.ico') return new Response(null, { status: 204 });
    if (path === '/brand/eighties.woff2') return brandFont();
    /* pdf-lib for the contract pages (13 Nov 2026): plain file, cached a year */
    if (path === '/vendor/pdf-lib.mjs') return new Response(pdfLibJs, { headers: { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'public, max-age=31536000, immutable' } });
    if (path === '/brand/kili-caps.woff2') return brandKili();
    if (path === '/api/login' && request.method === 'POST') return apiLogin(env, request);
    if (path === '/api/setup' && request.method === 'POST') return apiSetup(env, request);
    if (path === '/api/logout' && request.method === 'POST') return apiLogout();
    if (path === '/api/ingest' && request.method === 'POST') return apiIngest(env, request, url);

    /* New starter form (28 Oct 2026): public, but only through a one-person
       link the owner creates on /staff. */
    if (path.startsWith('/join/') || path.startsWith('/api/join/')) return obJoinRoute(env, request, url, path);
    if (path.startsWith('/start/') || path.startsWith('/api/start/')) return obStartRoute(env, request, url, path);
    /* Staff safety induction (30 Nov 2026): public, anyone with the link. */
    if (path === '/induction' || path === '/api/induction') return indRoute(env, request, path);
    /* Food safety certificate upload (3 Dec 2026): personal links + general link. */
    if (path === '/foodcert' || path.startsWith('/foodcert/') || path === '/api/foodcert' || path.startsWith('/api/foodcert/')) return fcRoute(env, request, path);
    /* Group interview replies (3 Dec 2026): personal links only. */
    if (path.startsWith('/gi/') || path.startsWith('/api/gi/')) return giRoute(env, request, path);
    if (path === '/sds' || path === '/sds/' || path === '/sds/index.html') return new Response(sdsHtml, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
    /* Kitchen close / reopen (29 Oct 2026): public through the QR code only. */
    if (path.startsWith('/k/') || path.startsWith('/api/k/') || path === '/ordering' || path.startsWith('/api/ordering')) return koRoute(env, request, path);
    /* Catering (6 Nov 2026): public inquiry form + each customer's own order link. */
    /* Local artists (7 Dec 2026): public expression of interest form. */
    if (path === '/artists' || path === '/api/artists') return artRoute(env, request, path);
    /* Staff t-shirt sizes (11 Dec 2026): public form, anyone with the link. */
    if (path === '/tshirts' || path === '/api/tshirts') return tsRoute(env, request, path);
    if (path === '/catering' || path.startsWith('/catering/') || path === '/api/catering/inquiry' || path.startsWith('/api/catering/o/')) return catPublicRoute(env, request, url, path);
    const tfnM = /^\/(api\/)?tfn\/([A-Za-z0-9_-]{16,40})$/.exec(path);
    if (tfnM) {
      if (tfnM[1]) return request.method === 'POST' ? obTfnSubmit(env, request, tfnM[2]) : json({ error: 'not found' }, 404);
      const tl = await env.TOKENS.get('tfnlink:' + tfnM[2], 'json');
      const tboot = JSON.stringify({ state: !tl ? 'expired' : tl.status === 'done' ? 'done' : 'open', firstName: (tl && tl.firstName) || '', needTfn: !tl || tl.needTfn !== false, needSuper: !!(tl && tl.needSuper) }).replace(/</g, '\\u003c');
      return htmlResponse(tfnHtml.replace('/*__BOOT__*/null', tboot));
    }

    const loggedIn = await isLoggedIn(request, env);
    /* Manager (rostering password): Wages + New staff only (owner, 28 Oct 2026). */
    const managerIn = loggedIn ? false : await roManagerLoggedIn(request, env);
    if (path === '/team') {
      if (loggedIn || managerIn) return Response.redirect(url.origin + '/', 302);
      return htmlResponse(await roLoginPage(env, true));
    }
    if (path === '/staff' || path === '/staff/poster' || path === '/staff/kitchen-poster' || path.startsWith('/api/staff')) {
      if (!loggedIn && !managerIn) return path.startsWith('/staff') ? Response.redirect(url.origin + '/', 302) : json({ error: 'auth' }, 401);
      return obStaffRoute(env, request, url, path, managerIn);
    }

    /* Catering orders (6 Nov 2026): owner and manager. */
    if (path === '/catering-orders' || path.startsWith('/api/catering/admin/')) {
      if (!loggedIn && !managerIn) return path === '/catering-orders' ? Response.redirect(url.origin + '/', 302) : json({ error: 'auth' }, 401);
      return catAdminRoute(env, request, url, path);
    }
    /* OWNER DECISION 28 Oct 2026: home page with three doors (Reporting = the
       dashboard, Wages = /roster, New staff = /staff). */
    if (path === '/' || path === '/index.html') {
      if (loggedIn) return htmlResponse(hubHtml);
      if (managerIn) return htmlResponse(hubHtml.replace('<script>', '<script>var BAINZ_ROLE = "manager";</script><script>'));
      return htmlResponse((await passcodeSet(env)) ? loginPage() : setupPage());
    }
    if (path === '/reporting') {
      if (!loggedIn) return Response.redirect(url.origin + '/', 302);
      return htmlResponse(dashboardHtml);
    }
    /* OWNER DECISION 21 Oct 2026: no cron. The dashboard calls this when it is
       opened or Refresh is pressed; each call is one catch-up pass (same work the
       old 5-minute cron did) and says whether Square is still behind, so the page
       can call again. Nothing runs in the background. */
    if (path === '/api/catchup' && request.method === 'POST') {
      if (!loggedIn) return json({ error: 'auth' }, 401);
      return apiCatchup(env);
    }
    /* Rostering tool (21 Oct 2026): its own page and manager password. A manager
       session ('r1') opens only these routes, never the dashboard or its data. */
    if (path === '/roster' || path.startsWith('/api/roster/')) {
      return rosterRoute(env, request, url, path, loggedIn);
    }
    /* Surcharge refunds (27 Oct 2026): owner only. The only route that writes to Square. */
    if (path === '/refunds' && request.method === 'GET') {
      if (!loggedIn) return Response.redirect(url.origin + '/', 302);
      return htmlResponse(refundsHtml);
    }
    if (path.startsWith('/api/refunds/')) {
      if (!loggedIn) return json({ error: 'auth' }, 401);
      return rfRoute(env, request, url, path);
    }
    /* Contract hours over a 4-week cycle (14 Dec 2026): owner only. Reads Connecteam. */
    if (path === '/contract-hours') {
      if (!loggedIn) return Response.redirect(url.origin + '/', 302);
      return htmlResponse(contractHoursHtml);
    }
    if (path.startsWith('/api/contract-hours')) {
      if (!loggedIn) return json({ error: 'auth' }, 401);
      try { return await chRoute(env, request, url, path); } catch (e) { return json({ error: e.message }, 502); }
    }
    if (path === '/api/weeks' && request.method === 'GET') {
      if (!loggedIn) return json({ error: 'auth' }, 401);
      return apiWeeks(env, url);
    }
    /* Paid wages from Xero pay runs, by the week worked (27 Nov 2026). Read-only. */
    if (path === '/api/paid' && request.method === 'GET') {
      if (!loggedIn) return json({ error: 'auth' }, 401);
      return apiPaid(env, url);
    }
    if (path === '/check/payruns' && request.method === 'GET') {
      if (!loggedIn) return Response.redirect(url.origin + '/', 302);
      return payrunsCheckPage(env, url);
    }
    if (path === '/api/metrics' && request.method === 'GET') {
      if (!loggedIn) return json({ error: 'auth' }, 401);
      return apiMetrics(env, url);
    }
    const authRoute = /^\/auth\/(accounting|pos|rostering|drive)\/(start|callback)$/.exec(path);
    if (authRoute && request.method === 'GET') {
      if (!loggedIn) return Response.redirect(url.origin + '/', 302);
      return authRoute[2] === 'start' ? authStart(env, authRoute[1], url) : authCallback(env, authRoute[1], url);
    }
    if (path === '/check/connecteam' && request.method === 'GET') {
      if (!loggedIn) return Response.redirect(url.origin + '/', 302);
      return connecteamCheckPage(env, url);
    }
    if (path === '/check/busy-days' && request.method === 'GET') {
      if (!loggedIn) return Response.redirect(url.origin + '/', 302);
      return busyDaysPage(env, url);
    }
    if (path === '/check/square' && request.method === 'GET') {
      if (!loggedIn) return Response.redirect(url.origin + '/', 302);
      return squareCheckPage(env, url);
    }
    if (path === '/api/patagonia' && request.method === 'GET') {
      if (!loggedIn) return json({ error: 'auth' }, 401);
      try { return await apiPatagonia(env, url); } catch (e) { return json({ error: e.message }, e.status === 429 ? 429 : 502); }
    }
    if (path === '/patagonia' && request.method === 'GET') {
      if (!loggedIn) return Response.redirect(url.origin + '/', 302);
      return patagoniaPage(env, url);
    }
    if (path === '/check/square-hours' && request.method === 'GET') {
      if (!loggedIn) return Response.redirect(url.origin + '/', 302);
      return squareHoursCheckPage(env);
    }
    if (path === '/check/roster-cost' && request.method === 'GET') {
      if (!loggedIn) return Response.redirect(url.origin + '/', 302);
      return rosterCostCheckPage(env, url);
    }
    if (path === '/check/xero' && request.method === 'GET') {
      if (!loggedIn) return Response.redirect(url.origin + '/', 302);
      return xeroCheckPage(env, url);
    }
    if (path === '/api/disconnect' && request.method === 'POST') {
      if (!loggedIn) return json({ error: 'auth' }, 401);
      const source = url.searchParams.get('source');
      if (['accounting', 'pos', 'rostering'].includes(source)) {
        await clearTokens(env, source);
        return json({ ok: true });
      }
      return json({ error: 'unknown source' }, 400);
    }
    return new Response('Not found', { status: 404 });
  },

  /* Cron rung: uncomment [triggers] in wrangler.toml and give any adapter a
     scheduledPull() to fetch its tool's own export on a schedule. */
  async scheduled(event, env, ctx) {
    if (event && event.cron === KO_CRON) {   /* nightly: kitchen / online ordering back to normal hours */
      try { await koRestore(env, 'Back to normal hours (overnight)'); } catch (e) { console.log('kitchen restore failed: ' + (e && e.message)); }
      try { await ksRestore(env, 'Kitchen back on (overnight)'); } catch (e) { console.log('kitchen sold-out restore failed: ' + (e && e.message)); }
      return;
    }
    if (event && event.cron === KS_TICK) {   /* every 5 min, daytime: a kitchen close set for a later time */
      try { await ksTick(env); } catch (e) { console.log('kitchen tick failed: ' + (e && e.message)); }
      try { await fcReminders(env); } catch (e) { console.log('food cert reminders failed: ' + (e && e.message)); }
      return;
    }
    try { await obTfnReminders(env); } catch (e) { console.log('tfn reminders failed: ' + (e && e.message)); }
    for (const source of ['accounting', 'pos', 'rostering']) {
      const a = ADAPTERS[source];
      if (a && typeof a.scheduledPull === 'function') {
        try {
          await a.scheduledPull(env, makeHelpers(env, source));
          await noteSync(env, source);
        } catch (e) {
          console.log('scheduledPull failed for ' + source + ': ' + (e && e.message));
        }
      }
    }
  },

  /* Email rung (Path B): the tool's own report scheduler emails its export;
     the owner's domain on their Cloudflare routes that address here (Email
     Routing -> this Worker). Complete when this rung is chosen:
       1. parse the message with postal-mime (add the dependency)
       2. find the CSV/report attachment, work out which source sent it
          (sender address or subject)
       3. reuse adapter.parseExport + saveIngestedRows + noteSync, exactly
          like /api/ingest
     Until then this logs and discards. */
  async email(message, env, ctx) {
    console.log('email received from ' + message.from + '; email ingest not wired yet');
  }
};
// EOF worker.js
