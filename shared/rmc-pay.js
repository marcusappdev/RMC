/* =====================================================================
   RMC Wharf - pay hours from timesheets (no screen code, so it can be tested).
   The wharf's fortnightly "Wharf Support Pers Timesheet" counts:
     - paid time = finish - start, less the unpaid lunch where the shift
       covers the lunch window (a night shift 20:00-05:00 has none)
     - per day: ordinary hours up to ORD_HOURS_PER_DAY, the rest overtime;
       all of it double time on a DOUBLE_WEEKDAYS day or public holiday
     - pay periods of PERIOD_DAYS, counted from PERIOD_ANCHOR (a Thursday;
       the period ends on a Wednesday, the "PPE" date)
   Pay rates, tax, loans and bank accounts are NOT here: they stay in the
   payroll workbook. The payroll export only carries hours.

   Load order in the browser: after rmc-config.js. In node: require("./rmc-pay.js").
   ===================================================================== */
(function (root) {
  const DEF = { ORD_HOURS_PER_DAY: 8, LUNCH_FROM: "12:00", LUNCH_TO: "13:00", DOUBLE_WEEKDAYS: [], PUBLIC_HOLIDAYS: [],
    PERIOD_DAYS: 14, PERIOD_ANCHOR: "2026-11-26" };
  const cfgOf = c => Object.assign({}, DEF, (typeof RMC_PAY !== "undefined" ? RMC_PAY : root.RMC_PAY) || {}, c || {});   // RMC_PAY: shared/rmc-config.js
  const dOf = s => String(s || "").slice(0, 10);
  const hm = s => { const m = /(\d{1,2}):(\d{2})/.exec(String(s || "")); return m ? +m[1] * 60 + +m[2] : 0; };
  const mins = s => hm(String(s || "").slice(10));
  const dayNo = d => Math.round(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 86400000);
  const fromNo = n => { const x = new Date(n * 86400000); return `${x.getUTCFullYear()}-${String(x.getUTCMonth() + 1).padStart(2, "0")}-${String(x.getUTCDate()).padStart(2, "0")}`; };
  const at = s => dayNo(dOf(s)) * 1440 + mins(s);                       // minutes since 1970, local wall clock
  const addDays = (d, n) => fromNo(dayNo(d) + n);
  const weekday = d => (dayNo(d) + 4) % 7;                               // 0 = Sunday (1970-01-01 was a Thursday)
  const r2 = n => Math.round(n * 100) / 100;

  /* Paid minutes of one shift: clock time less the overlap with each day's lunch window */
  function paidMinutes(start, end, cfg) {
    const c = cfgOf(cfg); if (!start || !end) return 0;
    const a = at(start), b = at(end); if (!(b > a)) return 0;
    let lunch = 0;
    for (let d = dayNo(dOf(start)); d <= dayNo(dOf(end)); d++) {
      const lf = d * 1440 + hm(c.LUNCH_FROM), lt = d * 1440 + hm(c.LUNCH_TO);
      lunch += Math.max(0, Math.min(b, lt) - Math.max(a, lf));
    }
    return b - a - lunch;
  }
  const isDouble = (d, cfg) => { const c = cfgOf(cfg); return c.DOUBLE_WEEKDAYS.includes(weekday(d)) || c.PUBLIC_HOLIDAYS.includes(d); };

  /* The pay period (from, to) that holds date d */
  function periodOf(d, cfg) {
    const c = cfgOf(cfg), n = Math.floor((dayNo(d) - dayNo(c.PERIOD_ANCHOR)) / c.PERIOD_DAYS);
    const from = addDays(c.PERIOD_ANCHOR, n * c.PERIOD_DAYS);
    return { from, to: addDays(from, c.PERIOD_DAYS - 1) };
  }

  /* One person's days in a period. rows = their timesheets (StartAt, EndAt, task text in .task).
     A shift counts on the day it starts. */
  function personDays(rows, from, to, cfg) {
    const c = cfgOf(cfg), byDay = new Map();
    for (const t of rows || []) {
      const d = dOf(t.StartAt); if (!t.EndAt || d < from || d > to) continue;
      const g = byDay.get(d) || { date: d, jobs: [], in: t.StartAt, out: t.EndAt, mins: 0 };
      if (t.task && !g.jobs.includes(t.task)) g.jobs.push(t.task);
      if (String(t.StartAt) < String(g.in)) g.in = t.StartAt;
      if (String(t.EndAt) > String(g.out)) g.out = t.EndAt;
      g.mins += paidMinutes(t.StartAt, t.EndAt, c); byDay.set(d, g);
    }
    const days = [];
    for (let d = from; d <= to; d = addDays(d, 1)) {
      const g = byDay.get(d), total = g ? r2(g.mins / 60) : 0;
      const dbl = g && isDouble(d, c) ? total : 0, ord = g && !dbl ? Math.min(total, c.ORD_HOURS_PER_DAY) : 0;
      days.push({ date: d, weekday: weekday(d), jobs: g?.jobs || [], in: g?.in || "", out: g?.out || "", total, ord: r2(ord), ot: r2(total - ord - dbl), dbl: r2(dbl) });
    }
    const sum = k => r2(days.reduce((s, x) => s + x[k], 0));
    return { days, total: sum("total"), ord: sum("ord"), ot: sum("ot"), dbl: sum("dbl"), worked: days.filter(x => x.total > 0).length };
  }

  /* Rows for the payroll workbook (hours only), one per person with time in the period */
  function payrollRows(people, from, to, cfg) {
    return people.map(p => ({ ...p, ...personDays(p.rows, from, to, cfg) })).filter(p => p.total > 0)
      .map((p, i) => ({ no: i + 1, name: p.name, position: p.position || "", crew: p.crew || "", from, to, ord: p.ord, ot: p.ot, dbl: p.dbl, total: p.total, worked: p.worked }));
  }

  const api = { paidMinutes, periodOf, personDays, payrollRows, isDouble, weekday, addDays };
  if (typeof module !== "undefined") module.exports = api; else root.RMCPay = api;
})(typeof window !== "undefined" ? window : globalThis);
