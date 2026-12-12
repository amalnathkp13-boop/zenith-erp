/* Payroll workspace: reference layout with authenticated, organization-scoped services. */
(function () {
  "use strict";
  window.ZenithPayroll?.dispose?.();
  function mount(root) {
    if (!root?.isConnected || root.dataset.mounted) return;
    root.dataset.mounted = "true";
    window.ZenithPayroll?.dispose?.();
    const lifetime = new AbortController();
    let previousFocus,
      saving = false,
      busy = false,
      loading = false;
    const base = location.pathname.replace(/\/payroll(?:\/.*)?$/i, "/payroll");

    const $ = (id) => root.querySelector("#pw-" + id),
      ru = (n) =>
        "₹" +
        Number(n || 0).toLocaleString("en-IN", {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        }),
      esc = (s) =>
        String(s ?? "").replace(
          /[&<>"']/g,
          (c) =>
            ({
              "&": "&amp;",
              "<": "&lt;",
              ">": "&gt;",
              '"': "&quot;",
              "'": "&#39;",
            })[c],
        ),
      sum = (a, k) => a.reduce((s, x) => s + (x[k] || 0), 0);
    const paths = {
      home: '<path d="m3 10 9-7 9 7v10H3z"/><path d="M9 20v-7h6v7"/>',
      users:
        '<circle cx="9" cy="8" r="3"/><path d="M3 20v-3a6 6 0 0 1 12 0v3M16 5a3 3 0 0 1 0 6m2 3a5 5 0 0 1 3 5"/>',
      box: '<rect x="3" y="5" width="18" height="15" rx="2"/><path d="M3 10h18M9 15h6"/>',
      wallet:
        '<rect x="3" y="5" width="18" height="15" rx="3"/><path d="M21 10h-6a3 3 0 0 0 0 6h6M16 13h.01"/>',
      chart: '<path d="M4 3v17h17M8 15v-5m5 5V5m5 10V8"/>',
      shield:
        '<path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6z"/><path d="m9 12 2 2 4-4"/>',
      doc: '<path d="M6 3h9l4 4v14H6zM14 3v5h5M9 12h7m-7 4h7"/>',
      clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
      check: '<path d="m5 12 4 4L19 6"/>',
      alert: '<path d="M12 3 2 21h20zM12 9v4m0 3h.01"/>',
      calc: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8m-8 4h2m4 0h2m-8 4h2m4 0h2m-8 3h2m4 0h2"/>',
    };
    const ic = (n) =>
      `<span class="ico"><svg viewBox="0 0 24 24">${paths[n] || paths.box}</svg></span>`;
    let data;
    let page = "Overview",
      sub = "",
      period = root.dataset.period,
      search = "",
      dept = "All departments",
      toastTimer;
    const navs = [
      "Overview",
      "Payroll runs",
      "Employees & inputs",
      "Compensation",
      "Compliance",
      "Salary advances",
      "Reports & audit",
    ];
    const entries = {
      SalaryStructures: ["Compensation", "Salary structures"],
      CtcCalculator: ["Compensation", "CTC calculator"],
      TaxDeclarations: ["Compliance", "Tax declarations"],
      SalaryAdvances: ["Salary advances", ""],
      StatutoryCompliance: ["Compliance", "Overview"],
      EpfRegister: ["Compliance", "EPF register"],
      EsiRegister: ["Compliance", "ESI register"],
    };
    const monthName = (p) =>
      new Date(p + "-01T12:00:00").toLocaleDateString("en-IN", {
        month: "long",
        year: "numeric",
      });
    const emp = (id) => data.employees.find((e) => e.id === id) ||
      (data.employeeNames?.[id] ? {id, name: data.employeeNames[id]} : null);
    const structure = (id) => data.structures.find((s) => s.id == id);
    const run = () =>
      data.runs.find((r) => r.period === period && r.type === "Regular" &&
        (r.shopId || null) === (data.activeShopId || null));
    const selectedRun = () =>
      data.runs.find((r) => r.id === selectedRunId) || run();
    let selectedRunId = null;
    const checkNames = [
      "Attendance and leave confirmed",
      "Employee master & bank details reviewed",
      "Variable pay and deductions reviewed",
      "Previous payroll reconciled",
    ];
    const inputs = (id, p = period) => ({
      lop: 0,
      bonus: 0,
      offbonus: 0,
      arrears: 0,
      reimb: 0,
      tds: 0,
      pt: 0,
      hold: false,
      ...(data.inputs[p] || {})[id],
    });
    const check = () => data.checks[period] || [];

    function toast(s) {
      $("toast").textContent = s;
      $("toast").classList.add("show");
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => $("toast").classList.remove("show"), 3600);
    }
    function badge(s) {
      let c = [
        "Paid",
        "Verified",
        "Active",
        "Approved",
        "Published",
        "Ready",
        "Filed",
      ].includes(s)
        ? "green"
        : [
              "Pending",
              "Review",
              "Draft",
              "Held",
              "Unfiled",
              "Calculated",
            ].includes(s)
          ? "amber"
          : ["Missing", "Blocked", "Inactive"].includes(s)
            ? "red"
            : "purple";
      return `<span class="tag ${c}">${esc(s)}</span>`;
    }
    function person(e) {
      return `<div class="person"><span class="avatar">${esc(
        e.name
          .split(" ")
          .map((v) => v[0])
          .slice(0, 2)
          .join(""),
      )}</span><div><b>${esc(e.name)}</b><span class="muted small">${esc(e.code || e.id)} · ${esc(e.dept)}</span></div></div>`;
    }
    function field(label, name, value = "", type = "text", extra = "") {
      return `<div class="field"><label for="pw-f_${name}">${label}</label><input id="pw-f_${name}" name="${name}" type="${type}" ${type === "number" ? 'step="0.01"' : ""} value="${esc(value)}" ${extra}></div>`;
    }
    function selectField(label, name, options, val) {
      return `<div class="field"><label for="pw-f_${name}">${label}</label><select id="pw-f_${name}" name="${name}">${options
        .map((o) => {
          let a = Array.isArray(o) ? o : [o, o];
          return `<option value="${esc(a[0])}" ${String(a[0]) === String(val) ? "selected" : ""}>${esc(a[1])}</option>`;
        })
        .join("")}</select></div>`;
    }
    function checkbox(label, name, checked) {
      return `<label class="inline-check"><input type="checkbox" name="${name}" ${checked ? "checked" : ""}>${label}</label>`;
    }
    function btn(label, fn, style = "") {
      const write =
        /^(newRun|editEmployee|editInput|editLoan|approveLoan|editStructure|editRules|editDeclaration|verifyDeclaration|advanceRun|returnDraft|publish)\(/.test(
          fn,
        );
      const capability = {
        editEmployee: "runs",
        editInput: "runs",
        newRun: "runs",
        advanceRun: "runs",
        returnDraft: "runs",
        publish: "runs",
        editLoan: "advances",
        approveLoan: "advances",
        editStructure: "structures",
        editDeclaration: "declarations",
        verifyDeclaration: "declarations",
        editRules: "compliance",
      }[fn.split("(")[0]];
      const organizationRule = /^(editStructure|editRules)\(/.test(fn);
      const disabled = write && (!data.canWrite || !data.permissions[capability] ||
        (organizationRule && !data.canManageOrganizationRules));
      return `<button type="button" class="${style}" ${disabled ? 'disabled title="Your role does not allow this action"' : ""} onclick="ZenithPayroll.${fn}">${label}</button>`;
    }
    function usesPeriod() {
      return (
        ["Overview", "Payroll runs"].includes(page) ||
        (page === "Employees & inputs" && sub === "Monthly inputs") ||
        (page === "Compliance" && sub !== "Tax declarations") ||
        (page === "Reports & audit" && sub === "Reports")
      );
    }
    function usesFinancialYear() {
      return ["SalaryAdvances", "TaxDeclarations"].includes(root.dataset.entry);
    }
    function heading(title, desc, actions = "") {
      return `<div class="heading"><div><h1 tabindex="-1">${title}</h1><p class="muted">${desc}${data.scopeName ? " · " + esc(data.scopeName) : ""}</p></div><div class="heading-actions">${usesFinancialYear() ? financialYearControl() : usesPeriod() ? periodControl() : ""}<div class="actions">${actions}</div></div></div>`;
    }
    function columnKind(label) {
      if (!label) return "action";
      if (/^(Monthly|Annual)$/.test(label)) return "amount";
      if (/%/.test(label)) return "rate";
      if (/^(Status|Payment|Bank details|Hold)$/.test(label)) return "status";
      if (
        /^(Run type|Structure|Regime|Coverage|Default|PF in CTC|Gratuity in CTC|Department|Liability|Component|Earnings|Action)$/.test(
          label,
        )
      )
        return "category";
      if (
        /^(Employee|Name|Account|Code|Period|Date|Timestamp|Actor|Location|FY)$/.test(
          label,
        )
      )
        return "identity";
      if (/^(80C|80D|Home loan|NPS)$/.test(label)) return "relief";
      if (
        /deduction|professional tax|employee (PF|ESI)|TDS|\bPT\b|\bLOP\b|\bEMI\b|balance|credit|loan recovery/i.test(
          label,
        )
      )
        return "deduction";
      if (
        /employer|pension|admin|EDLI|remittance|EPF.*combined|ESI.*combined/i.test(
          label,
        )
      )
        return "contribution";
      if (
        /gross|wages|basic|HRA|\bDA\b|bonus|arrears|reimb|conveyance|medical|allowance|earnings|recovered|debit/i.test(
          label,
        )
      )
        return "earning";
      if (/net|total|cost|amount|monthly|annual/i.test(label)) return "total";
      return "detail";
    }
    function categoryCell(value, header) {
      if (header === "Coverage")
        return (
          String(value)
            .trim()
            .split(/\s+/)
            .filter(Boolean)
            .map(
              (v) =>
                `<span class="pw-chip pw-chip-${v === "PF" ? "teal" : "blue"}">${v}</span>`,
            )
            .join(" ") || "—"
        );
      const flags = ["Default", "PF in CTC", "Gratuity in CTC"];
      if (
        !["Run type", "Regime", "Department", "Action", ...flags].includes(
          header,
        )
      )
        return value;
      const tones = {
        New: "teal",
        Old: "amber",
        Regular: "blue",
        "Off-cycle bonus": "violet",
      };
      const categoryTone =
        header === "Department"
          ? "teal"
          : header === "Action"
            ? "violet"
            : "slate";
      const tone = flags.includes(header)
        ? header === "Default" && value === "Yes"
          ? "teal"
          : "slate"
        : Object.hasOwn(tones, value)
          ? tones[value]
          : categoryTone;
      return `<span class="pw-chip pw-chip-${tone}">${value}</span>`;
    }
    function table(headers, rows, kinds = []) {
      const roles = headers.map((h, i) => kinds[i] || columnKind(h));
      const numeric = (kind) =>
        [
          "amount",
          "earning",
          "deduction",
          "contribution",
          "total",
          "rate",
          "relief",
        ].includes(kind);
      return `<div class="table-wrap" tabindex="0" role="region" aria-label="Payroll records"><table><thead><tr>${headers.map((h, i) => `<th scope="col" class="pw-kind-${roles[i]} ${numeric(roles[i]) ? "num" : ""}">${h || "Actions"}</th>`).join("")}</tr></thead><tbody>${rows.length ? rows.map((r) => `<tr data-kind="${headers[0] === "Component" ? columnKind(String(r[0])) : "detail"}">${r.map((v, i) => `<td class="pw-kind-${roles[i]} ${numeric(roles[i]) ? "num" : ""}">${roles[i] === "category" ? categoryCell(v, headers[i]) : v}</td>`).join("")}</tr>`).join("") : `<tr><td colspan="${headers.length}" class="empty">No matching records. Try a different filter or add a record.</td></tr>`}</tbody></table></div>`;
    }
    function tabs(names) {
      return `<div class="subtabs">${names
        .filter((n) => allowedTabs().includes(n))
        .map((n) => btn(n, `setSub('${n}')`, sub === n ? "active" : ""))
        .join("")}</div>`;
    }
    function allowedPages() {
      const a = data.permissions;
      return navs.filter(
        (n) =>
          ({
            Overview: a.runs,
            "Payroll runs": a.runs,
            "Employees & inputs": a.runs,
            "Salary advances": a.advances,
            Compensation: a.structures || a.ctc,
            Compliance: a.compliance || a.epf || a.esi || a.declarations,
            "Reports & audit": a.runs,
          })[n],
      );
    }
    function allowedTabs() {
      const a = data.permissions;
      return Object.entries(
        {
          "Employees & inputs": {
            "Employee payroll": a.runs,
            "Monthly inputs": a.runs,
          },
          Compensation: {
            "Salary structures": a.structures,
            "CTC calculator": a.ctc,
          },
          Compliance: {
            Overview: a.compliance,
            "EPF register": a.epf,
            "ESI register": a.esi,
            "Tax declarations": a.declarations,
          },
          "Reports & audit": { Reports: a.runs, "Audit log": a.runs },
        }[page] || {},
      )
        .filter(([, allowed]) => allowed)
        .map(([name]) => name);
    }
    function kpi(label, value, detail, icon = "wallet") {
      return `<div class="card kpi pw-kind-${columnKind(label)}"><div class="kpi-top">${label}<span class="kpi-icon">${ic(icon)}</span></div><strong>${value}</strong><div class="small muted">${detail}</div></div>`;
    }
    function card(title, body, action = "") {
      return `<section class="card"><div class="card-head"><h2>${title}</h2>${action}</div>${body}</section>`;
    }
    function go(p, s = "") {
      if (loading) return;
      page = p;
      sub =
        s ||
        {
          "Employees & inputs": "Employee payroll",
          Compensation: "Salary structures",
          Compliance: "Overview",
          "Reports & audit": "Reports",
        }[p] ||
        "";
      const entry =
        Object.entries(entries).find(
          ([, [p, section]]) => p === page && section === sub,
        )?.[0] || "PayrollRuns";
      if (entry !== root.dataset.entry) {
        const url = new URL(base + "/" + entry, location.origin);
        url.searchParams.set("period", period);
        if (entry === "PayrollRuns") {
          url.searchParams.set("view", page);
          url.searchParams.set("section", sub);
        }
        location.assign(url.href);
        return;
      }
      search = "";
      dept = "All departments";
      selectedRunId = null;
      render();
      window.scrollTo(0, 0);
    }
    function setSub(s) {
      sub = s;
      search = "";
      render();
    }
    function setSearch(v) {
      search = v;
      render(true);
    }
    async function setPeriod(p) {
      period = p;
      selectedRunId = null;
      await loadPeriod();
      $("period")?.focus();
    }
    async function loadPeriod() {
      loading = true;
      root.setAttribute("aria-busy", "true");
      $("app")
        .querySelectorAll("button,input,select")
        .forEach((control) => (control.disabled = true));
      try {
        await refresh();
        render();
      } catch (error) {
        showError(error);
      } finally {
        loading = false;
        root.removeAttribute("aria-busy");
      }
    }
    async function init() {
      const entry = root.dataset.entry;
      const query = new URLSearchParams(location.search),
        selectedPeriod = query.get("period");
      if (/^\d{4}-(0[1-9]|1[0-2])$/.test(selectedPeriod))
        period = selectedPeriod;
      if (entries[entry]) [page, sub] = entries[entry];
      else if (
        [
          "Overview",
          "Payroll runs",
          "Employees & inputs",
          "Reports & audit",
        ].includes(query.get("view"))
      ) {
        page = query.get("view");
        sub = query.get("section") || "";
      }
      await refresh();
      render();
    }
    function render(refocus = false) {
      const pages = allowedPages();
      if (!pages.length)
        return showError(
          new Error("Your role has no payroll workspace sections."),
        );
      if (!pages.includes(page)) page = pages[0];
      const subtabs = allowedTabs();
      if (subtabs.length && !subtabs.includes(sub)) sub = subtabs[0];
      $("app").innerHTML = {
        Overview: overview,
        "Payroll runs": runsPage,
        "Employees & inputs": employeesPage,
        Compensation: compPage,
        Compliance: compliancePage,
        "Salary advances": advancesPage,
        "Reports & audit": reportsPage,
      }[page]();
      if ($("ctcForm")) calculateCTC($("ctcForm"));
      if (refocus) {
        let e = $("search");
        if (e) {
          e.focus();
          e.setSelectionRange(e.value.length, e.value.length);
        }
      }
    }
    function rows() {
      return data.preview || [];
    }
    function totals(a) {
      return Object.fromEntries(
        [
          "gross",
          "ded",
          "net",
          "cost",
          "pf",
          "erpf",
          "pension",
          "esi",
          "eresi",
          "tds",
          "pt",
          "admin",
          "edli",
          "reimb",
          "loan",
          "pfw",
        ].map((k) => [k, sum(a, k)]),
      );
    }
    function currentRows() {
      return run()?.rows?.length ? run().rows : rows(period, run()?.days || 26);
    }
    function issues(r) {
      return (
        r?.issues ||
        data.runs.find((x) => x.id === r?.id)?.issues ||
        data.previewIssues ||
        []
      );
    }
    const stages = ["Draft", "Calculated", "Review", "Approved", "Paid"];
    function stepper(status) {
      let idx = Math.max(0, stages.indexOf(status));
      return `<div class="steps">${["Prepare", "Calculate", "Review", "Approve", "Payout"].map((n, i) => `<div class="step ${i < idx ? "done" : i === idx ? "current" : ""}"><b>${i < idx ? "✓" : i + 1}</b>${n}</div>`).join("")}</div>`;
    }
    function task(icon, title, desc, action, warn = false) {
      return `<div class="task"><span class="dot ${warn ? "warn" : ""}">${ic(icon)}</span><div><b>${title}</b><div class="small muted">${desc}</div></div>${action || ""}</div>`;
    }
    function overview() {
      const r = run(),
        a = currentRows(),
        t = totals(a);
      const alerts =
        r && ["Approved", "Paid"].includes(r.status) ? [] : issues(r);
      const attention = [
        task(
          "alert",
          alerts.length +
            " payroll exception" +
            (alerts.length === 1 ? "" : "s"),
          alerts.length
            ? "Resolve before approving payroll"
            : "No blocking exceptions",
          btn("Review payroll", "go('Payroll runs')", "pw-small-button"),
          !!alerts.length,
        ),
        data.permissions.declarations
          ? task(
              "doc",
              data.declarations.filter((d) => d.status === "Pending").length +
                " pending tax declaration(s)",
              "Pending proof verification",
              btn(
                "Declarations",
                "go('Compliance','Tax declarations')",
                "pw-small-button",
              ),
            )
          : "",
        data.permissions.advances
          ? task(
              "wallet",
              data.loans.filter((l) => l.status === "Pending").length +
                " pending advance request(s)",
              "Review employee requests",
              btn("Advances", "go('Salary advances')", "pw-small-button"),
            )
          : "",
      ].join("");
      return (
        heading(
          "Payroll overview",
          "Payroll totals and trends for the selected month.",
          btn("Employees & inputs", "go('Employees & inputs')") +
            btn("Reports & audit", "go('Reports & audit')") +
            btn("Payroll runs", "go('Payroll runs')", "primary"),
        ) +
        `<div class="grid kpis">${kpi("Employees in payroll", a.length, "Across " + new Set(a.map((x) => x.shop)).size + " locations", "users")}${kpi("Gross payroll", ru(t.gross), r?.rows?.length ? "Calculated run" : "Estimated for selected month")}${kpi("Net pay", ru(t.net), "After deductions + reimbursements", "wallet")}${kpi("Employer cost", ru(t.cost), "Gross + employer contributions", "chart")}</div>` +
        `<div class="grid two">${card("Needs your attention", attention)}${card("Pay distribution", distributionChart(t), '<span class="small muted">Selected period</span>')}</div>` +
        `<div class="grid two">${card("Payroll by department", departmentBars(a), '<span class="small muted">Gross vs net</span>')}${card("Monthly payroll trend", trendChart(), '<span class="small muted">Gross pay · regular runs</span>')}</div>`
      );
    }
    function trendChart() {
      let hist = data.runs
        .filter(
          (r) =>
            r.type === "Regular" && r.period < period && r.status !== "Draft",
        )
        .sort((a, b) => a.period.localeCompare(b.period))
        .slice(-4)
        .map((r) => ({ p: r.period, v: r.legacyTotals.gross }));
      hist.push({ p: period, v: totals(currentRows()).gross });
      let mx = Math.max(1, ...hist.map((x) => x.v));
      return `<div class="trend-wrap">${hist.map((x) => `<div class="trend-item"><div class="trend-value" title="${ru(x.v)}">₹${(x.v / 100000).toFixed(2)}L</div><div class="trend-track"><i style="height:${Math.max(2, (x.v / mx) * 100)}%" title="${ru(x.v)}"></i></div><small>${monthName(x.p).split(" ")[0].slice(0, 3)}</small></div>`).join("")}</div><div class="legend"><span><i class="light"></i>Historical</span><span><i></i>Selected month</span></div>`;
    }
    function distributionChart(t) {
      let v = [
          ["Net pay", Math.max(0, t.net), "var(--p)"],
          ["Deductions", Math.max(0, t.ded), "#c39b55"],
          [
            "Employer contributions & charges",
            Math.max(0, t.cost - t.gross - t.reimb),
            "#a5afbd",
          ],
        ],
        total = v.reduce((s, x) => s + x[1], 0) || 1;
      return `<div class="chart-stack">${v.map(([n, a, c]) => `<span style="width:${(a / total) * 100}%;background:${c}" title="${n}: ${ru(a)}"></span>`).join("")}</div>${v.map(([n, a, c]) => `<div class="moneyline"><span><i style="display:inline-block;width:9px;height:9px;background:${c};border-radius:2px;margin-right:7px"></i>${n}</span><b>${ru(a)}</b></div>`).join("")}`;
    }
    function departmentBars(a) {
      let groups = [...new Set(a.map((x) => x.dept))].map((d) => ({
          d,
          g: sum(
            a.filter((x) => x.dept === d),
            "gross",
          ),
          n: sum(
            a.filter((x) => x.dept === d),
            "net",
          ),
        })),
        mx = Math.max(1, ...groups.map((x) => x.g));
      return `<div class="bars">${groups.map((x) => `<div class="bar-group"><div class="bar" style="height:${(x.g / mx) * 100}%" title="${esc(x.d)} gross ${ru(x.g)}"></div><div class="bar" style="height:${(x.n / mx) * 100}%" title="${esc(x.d)} net ${ru(x.n)}"></div></div>`).join("")}</div><div class="bar-labels">${groups.map((x) => `<span>${esc(x.d)}</span>`).join("")}</div><div class="legend"><span><i class="light"></i>Gross</span><span><i></i>Net</span></div>`;
    }
    function runTable(a) {
      return table(
        ["Period", "Shop", "Run type", "Employees", "Gross", "Net pay", "Status", ""],
        a.map((r) => {
          let a = r.status === "Draft" ? buildRows(r) : r.rows || [],
            t = a.length ? totals(a) : r.legacyTotals,
            preview =
              r.status === "Draft"
                ? '<div class="small muted">Estimate</div>'
                : "";
          return [
            esc(monthName(r.period)),
            esc(r.shop || data.scopeName || "All shops"),
            esc(r.type),
            a.length || r.legacyTotals?.count || "—",
            a.length || t.count ? ru(t.gross) + preview : "—",
            a.length || t.count ? ru(t.net) + preview : "—",
            badge(r.status),
            btn("Open", `openRun('${r.id}')`, "pw-small-button"),
          ];
        }),
      );
    }
    async function openRun(id) {
      let r = data.runs.find((x) => x.id === id);
      period = r.period;
      page = "Payroll runs";
      selectedRunId = id;
      await loadPeriod();
    }
    function newRun() {
      modal(
        "Create payroll run",
        "Choose the period and pay schedule.",
        `<div class="fields">${field("Payroll month", "month", period, "month", "required")}${selectField("Run type", "type", ["Regular", "Off-cycle bonus"], "Regular")}${field("Working days", "days", 26, "number", 'min="1" max="31" required')}${field("Pay date", "paydate", period + "-28", "date", "required")}</div><div class="notice">Regular runs include monthly salary and advance recovery. Off-cycle runs use separate bonus and withholding inputs, without repeating regular salary or advance recovery.</div>`,
        async (f) => {
          let result = await mutate("newRun", f);
          page = "Payroll runs";
          selectedRunId = result.runId;
          render();
        },
        "Create run",
      );
    }
    function buildRows(r) {
      return (
        r.preview ||
        (r.period === period && r.type === "Regular" ? data.preview : []) ||
        []
      );
    }
    function runsPage() {
      let r = selectedRun(),
        status = r?.status,
        locked = ["Approved", "Paid"].includes(status),
        a = r?.status === "Draft" ? buildRows(r) : r?.rows || [],
        t = totals(a),
        alerts = r && !locked ? issues({ ...r, rows: buildRows(r) }) : [],
        c = check();
      let content = heading(
        "Payroll runs",
        "Prepare, calculate, verify and release payroll.",
        btn("Overview", "go('Overview')") +
          btn("＋ New payroll run", "newRun()", "primary"),
      );
      if (r?.legacy)
        return (
          content +
          card(
            "Existing payroll run",
            `<p class="muted">This run uses the original payroll workflow. Its existing records are preserved.</p><a class="legacy-link" href="${base}/EditPayrollRun?payrollRunId=${encodeURIComponent(r.id)}">Open original payroll run</a>`,
          ) +
          card("Run history", runTable(data.runs))
        );
      if (r) {
        let actions =
          status === "Draft"
            ? btn("Calculate payroll", `advanceRun('${r.id}')`, "primary")
            : status === "Calculated"
              ? btn("Submit for review", `advanceRun('${r.id}')`, "primary")
              : status === "Review"
                ? btn("Approve & lock", `advanceRun('${r.id}')`, "primary")
                : status === "Approved"
                  ? btn("Record payout", `advanceRun('${r.id}')`, "primary")
                  : btn(
                      r.published ? "Payslips published" : "Publish payslips",
                      `publish('${r.id}')`,
                      r.published ? "" : "primary",
                    );
        if (["Calculated", "Review", "Approved"].includes(status))
          actions = btn("Return to draft", `returnDraft('${r.id}')`) + actions;
        content += `<section class="card" style="margin-bottom:17px"><div class="card-head"><div><h2>${monthName(r.period)} · ${esc(r.type)}</h2><p class="small muted">${r.days} working days · Pay date ${esc(r.paydate)}</p></div>${badge(status)}</div>${stepper(status)}<div class="notice">${locked ? "This run is locked. Its payroll results are preserved independently of subsequent employee changes." : "Complete preparation, resolve exceptions and review calculated totals before approval."}</div><div class="row" style="justify-content:flex-end">${actions}</div></section>`;
        if (!locked)
          content += `<div class="grid two">${card("Preparation checklist", checkNames.map((n, i) => `<label class="inline-check"><input type="checkbox" ${c.includes(i) ? "checked" : ""} ${!data.canWrite ? "disabled" : ""} onchange="ZenithPayroll.toggleCheck(${i},this.checked)">${n}</label>`).join(""))}${card("Validation exceptions", alerts.length ? alerts.map((x) => task("alert", esc(x.title), esc(x.desc), btn("Fix", `${["Negative net pay", "Invalid loss of pay", "Review partial-month attendance"].includes(x.title) ? "editInput" : "editEmployee"}('${x.id}')`, "pw-small-button"), true)).join("") : '<p class="muted">No blocking issues in current inputs.</p>')}</div>`;
        if (a.length)
          content += `<div class="grid kpis">${kpi("Employees", a.length, status === "Draft" ? "Preview records" : "Calculated records", "users")}${kpi("Gross pay", ru(t.gross), "Before deductions")}${kpi("Deductions", ru(t.ded), "Statutory + loan recovery")}${kpi("Net pay", ru(t.net), "Including reimbursements")}</div>${card(
            status === "Draft"
              ? "Estimated employee payroll · draft preview"
              : "Employee payroll results",
            (status === "Draft"
              ? '<div class="notice">Preview from current inputs. Resolve exceptions and calculate to create the payroll snapshot.</div>'
              : "") +
              table(
                [
                  "Employee",
                  "LOP",
                  "Gross",
                  "Deductions",
                  "Net pay",
                  "Payment",
                  "",
                ],
                a.map((x) => [
                  person(x),
                  x.lop,
                  ru(x.gross),
                  ru(x.ded),
                  ru(x.net),
                  badge(
                    x.hold
                      ? "Held"
                      : status === "Paid"
                        ? "Paid"
                        : !x.bank
                          ? "Missing"
                          : "Ready",
                  ),
                  status === "Draft"
                    ? "—"
                    : btn(
                        "Payslip",
                        `payslip('${r.id}','${x.id}')`,
                        "pw-small-button",
                      ),
                ]),
              ),
            btn(
              status === "Draft" ? "Export estimate CSV" : "Export CSV",
              `exportRun('${r.id}')`,
              "pw-small-button",
            ),
          )}`;
        if (status === "Approved" || status === "Paid")
          content += `<div class="grid two" style="margin-top:17px">${card(
            "Payment & accounting",
            `<div class="moneyline"><span>${status === "Paid" ? "Recorded payout" : "Payable now"}</span><b>${ru(
              sum(
                a.filter((x) => !x.hold),
                "net",
              ),
            )}</b></div><div class="moneyline"><span>Held salaries</span><b>${ru(
              sum(
                a.filter((x) => x.hold),
                "net",
              ),
            )}</b></div><div class="row" style="margin-top:12px">${btn("Bank advice CSV", `bankExport('${r.id}')`)}${btn("Journal preview", `journal('${r.id}')`)}</div>`,
          )}${card("Payslip distribution", `<p class="muted">${r.published ? "Payslips published internally." : "Release payslips after recording payroll payment."}</p><div class="notice">No real bank payment, accounting posting or email delivery occurs.</div>`)}</div>`;
      } else
        content += `<section class="card" style="margin-bottom:17px"><div class="empty">${ic("wallet")}<h2>No payroll run for ${monthName(period)}</h2><p style="margin:9px 0 15px">Start a new run to prepare and calculate employee salaries.</p></div></section>`;
      return (
        content +
        `<div style="margin-top:17px">${card("Run history", runTable(data.runs))}</div>`
      );
    }
    async function toggleCheck(i, v) {
      try {
        await mutate("check", { period, index: i, value: v });
        render();
      } catch (e) {
        toast(e.message);
        render();
      }
    }
    async function advanceRun(id) {
      let r = data.runs.find((x) => x.id === id);
      if (
        r.status === "Review" &&
        !confirm("Approve and lock this payroll snapshot?")
      )
        return;
      if (
        r.status === "Approved" &&
        !confirm(
          "Record this payout? This records payment only; no bank transfer will be made.",
        )
      )
        return;
      await runAction("advanceRun", r);
    }
    async function returnDraft(id) {
      if (!confirm("Return this unpaid run to draft? Its calculation and approval will be withdrawn and must be reviewed again. Recorded payouts cannot be reset.")) return;
      await runAction(
        "returnDraft",
        data.runs.find((x) => x.id === id),
      );
    }
    async function publish(id) {
      await runAction(
        "publish",
        data.runs.find((x) => x.id === id),
      );
    }
    function toolbar(extra = "") {
      return `<div class="toolbar"><div class="row"><input id="pw-search" aria-label="Search records" placeholder="Search name, code…" value="${esc(search)}" oninput="ZenithPayroll.setSearch(this.value)">${extra}</div>${usesFinancialYear() ? `<span class="small muted">FY ${esc(data.financialYear)}</span>` : usesPeriod() ? `<span class="small muted">${monthName(period)}</span>` : ""}</div>`;
    }
    function match(...v) {
      return v.join(" ").toLowerCase().includes(search.toLowerCase());
    }
    function employeesPage() {
      let tabsArr = ["Employee payroll", "Monthly inputs"];
      let h =
        heading(
          "Employees & inputs",
          "Manage payroll profiles and monthly adjustments.",
          btn("Payroll runs", "go('Payroll runs')") +
            (sub === "Employee payroll"
              ? btn("＋ Add employee", "editEmployee()", "primary")
              : ""),
        ) + tabs(tabsArr);
      if (sub === "Employee payroll") {
        let a = data.employees.filter(
          (e) =>
            match(e.name, e.id, e.dept, e.shop) &&
            (dept === "All departments" || dept === e.dept),
        );
        return (
          h +
          card(
            "Employee payroll profiles",
            toolbar(
              `<select aria-label="Department" onchange="ZenithPayroll.setDepartment(this.value)">${["All departments", ...new Set(data.employees.map((e) => e.dept))].map((d) => `<option ${d === dept ? "selected" : ""}>${esc(d)}</option>`).join("")}</select>`,
            ) +
              table(
                [
                  "Employee",
                  "Location",
                  "Agreed salary",
                  "Structure",
                  "Bank details",
                  "Coverage",
                  "",
                ],
                a.map((e) => [
                  person(e),
                  esc(e.shop),
                  ru(e.gross) + (e.salaryType === "daily" ? " / day" : " / month"),
                  esc(structure(e.structure)?.name || "Unassigned"),
                  badge(e.bank ? "Ready" : "Missing"),
                  `${e.pf ? "PF " : ""}${e.esi ? "ESI" : ""}`,
                  btn("Edit", `editEmployee('${e.id}')`, "pw-small-button"),
                ]),
              ),
          )
        );
      }
      if (sub === "Monthly inputs")
        return (
          h +
          card(
            "Attendance & variable pay",
            toolbar() +
              `<div class="notice">Inputs are scoped to the selected month. LOP uses working days in the run. Off-cycle withholding is entered separately in Edit. TDS and PT are entered manually; approved snapshots remain unchanged.</div>` +
              table(
                [
                  "Employee",
                  "LOP days",
                  "Regular bonus",
                  "Off-cycle bonus",
                  "Arrears",
                  "Reimb.",
                  "TDS",
                  "PT",
                  "Hold",
                  "",
                ],
                data.employees
                  .filter((e) => match(e.name, e.id))
                  .map((e) => {
                    let i = inputs(e.id);
                    return [
                      person(e),
                      i.lop,
                      ru(i.bonus),
                      ru(i.offbonus),
                      ru(i.arrears),
                      ru(i.reimb),
                      ru(i.tds),
                      ru(i.pt),
                      badge(i.hold ? "Held" : "Ready"),
                      btn("Edit", `editInput('${e.id}')`, "pw-small-button"),
                    ];
                  }),
              ),
          )
        );
    }
    function advancesPage() {
      const h = heading(
        "Salary advances",
        "Request, approve and track employee advance recovery.",
        btn("Export balances CSV", "exportReport('Advance balances')") +
          btn("＋ New advance", "editLoan()", "primary"),
      );
      return (
        h +
        card(
          "Advance requests and balances",
          `<div class="toolbar"><input id="pw-search" aria-label="Search records" placeholder="Search employee or reason…" value="${esc(search)}" oninput="ZenithPayroll.setSearch(this.value)"></div>` +
            table(
              [
                "Code",
                "Employee",
                "Date",
                "Amount",
                "Monthly EMI",
                "Recovered",
                "Balance",
                "Reason",
                "Status",
                "",
              ],
              data.loans
                .filter((l) => match(l.id, emp(l.emp)?.name, l.reason))
                .map((l) => [
                  esc(l.id),
                  esc(emp(l.emp)?.name),
                  esc(l.date),
                  ru(l.amount),
                  ru(l.emi),
                  ru(l.recovered),
                  ru(l.amount - l.recovered),
                  esc(l.reason),
                  badge(l.status),
                  l.status === "Pending"
                    ? btn(
                        "Approve",
                        `approveLoan('${l.id}')`,
                        "pw-small-button",
                      )
                    : "—",
                ]),
            ),
        )
      );
    }
    function editEmployee(id) {
      let e = emp(id) || {
        id: "EMP-" + String(data.employees.length + 1).padStart(3, "0"),
        name: "",
        dept: "Operations",
        shopId: "",
        gross: "",
        structure: data.structures.find((s) => s.def)?.id || 1,
        bank: false,
        pf: true,
        esi: false,
      };
      const shopOptions = (data.shops || []).map(s => [s.id, s.name]);
      if (!id || !e.shopId) shopOptions.unshift(["", "Unassigned"]);
      else if (!shopOptions.some(([value]) => value === e.shopId))
        shopOptions.unshift([e.shopId, "Keep current assignment"]);
      modal(
        id ? "Edit payroll profile" : "Add employee",
        "Payroll profile linked to the HR employee record.",
        `<div class="fields">${field("Employee name", "name", e.name, "text", "required")}${field("Department", "dept", e.dept, "text", "required")}${selectField("Location", "shopId", shopOptions, e.shopId || "")}${field(e.salaryType === "daily" ? "Daily rate (₹)" : "Monthly gross (₹)", "gross", e.gross, "number", 'min="1" required')}${!id ? field("Joining date", "joined", new Date().toLocaleDateString("en-CA"), "date", "required") : ""}${selectField(
          "Salary structure",
          "structure",
          data.structures
            .filter((s) => s.active || s.id === e.structure)
            .map((s) => [s.id, s.name]),
          e.structure,
        )}</div><div style="margin-top:15px">${checkbox("Bank payment details reviewed and verified", "bank", e.bank)}${checkbox("PF coverage enabled", "pf", e.pf)}${checkbox("ESI coverage enabled", "esi", e.esi)}</div>`,
        async (f) => {
          await mutate("employee", { ...f, id });
          render();
        },
      );
    }
    function editInput(id) {
      let i = inputs(id);
      modal(
        "Edit monthly inputs",
        emp(id).name + " · " + monthName(period),
        `<div class="fields">${field("Loss of pay days", "lop", i.lop, "number", 'min="0" max="31" step="1" required')}${field("Regular bonus (₹)", "bonus", i.bonus, "number", 'min="0" required')}${field("Off-cycle bonus (₹)", "offbonus", i.offbonus, "number", 'min="0" required')}${field("Arrears (₹)", "arrears", i.arrears, "number", 'min="0" required')}${field("Reimbursement (₹)", "reimb", i.reimb, "number", 'min="0" required')}${field("TDS (₹)", "tds", i.tds, "number", 'min="0" required')}${field("Professional tax (₹)", "pt", i.pt, "number", 'min="0" required')}${field("Off-cycle TDS (₹)", "offtds", i.offtds || 0, "number", 'min="0" required')}${field("Off-cycle PT (₹)", "offpt", i.offpt || 0, "number", 'min="0" required')}</div>${checkbox("Hold salary payment", "hold", i.hold)}`,
        async (f) => {
          await mutate("input", { ...f, id, period });
          render();
        },
      );
    }
    function editLoan() {
      modal(
        "New salary advance",
        "Create a request for approval.",
        `<div class="fields">${selectField(
          "Employee",
          "emp",
          data.employees.map((e) => [e.id, e.name]),
          data.employees[0]?.id,
        )}${field("Advance date", "date", period + "-01", "date", "required")}${field("Amount (₹)", "amount", "", "number", 'min="1" required')}${field("Monthly EMI (₹)", "emi", "", "number", 'min="1" required')}${field("Reason", "reason", "", "text", "required")}</div>`,
        async (f) => {
          await mutate("loan", { ...f });
          render();
        },
      );
    }
    async function approveLoan(id) {
      try {
        await mutate("approveLoan", { id });
        render();
      } catch (e) {
        toast(e.message);
      }
    }
    function compPage() {
      const h = heading(
        sub,
        sub === "Salary structures"
          ? "Define reusable earnings and CTC rules."
          : "Estimate monthly and annual take-home pay.",
        sub === "Salary structures"
          ? btn("＋ New structure", "editStructure()", "primary")
          : "",
      );
      if (sub === "Salary structures")
        return (
          h +
          card(
            "Earnings and CTC rules",
            table(
              [
                "Structure",
                "Basic %",
                "HRA % of basic",
                "DA %",
                "Conveyance",
                "Medical",
                "PF in CTC",
                "Default",
                "Status",
                "",
              ],
              data.structures.map((s) => [
                esc(s.name),
                s.basic + "%",
                s.hra + "%",
                s.da + "%",
                ru(s.conv),
                ru(s.med),
                s.epf ? "Yes" : "No",
                s.def ? "Yes" : "—",
                badge(s.active ? "Active" : "Inactive"),
                btn("Edit", `editStructure('${s.id}')`, "pw-small-button"),
              ]),
            ),
          ) +
          `<div class="notice">Basic and DA are percentages of fixed gross; HRA is a percentage of basic. Residual fixed pay becomes special allowance. CTC flags are used in the calculator; employee coverage controls payroll deductions.</div>`
        );
      return (
        h +
        `<div class="grid two"><section class="card"><div class="card-head"><h2>CTC to take-home calculator</h2>${ic("calc")}</div><form id="pw-ctcForm" onsubmit="event.preventDefault();ZenithPayroll.calculateCTC(this)"><div class="fields">${field("Annual CTC (₹)", "ctc", 600000, "number", 'required min="1"')}${selectField(
          "Salary structure",
          "structure",
          data.structures.filter((s) => s.active).map((s) => [s.id, s.name]),
          data.structures.find((s) => s.def)?.id,
        )}${selectField(
          "PF coverage",
          "pf",
          [
            [1, "Yes"],
            [0, "No"],
          ],
          1,
        )}${selectField(
          "ESI coverage",
          "esi",
          [
            [0, "No"],
            [1, "Yes"],
          ],
          0,
        )}${field("Monthly TDS + PT (₹)", "tax", 0, "number", 'min="0" required')}</div><div class="notice">Estimate uses the selected salary structure and organization contribution rates.</div><button class="primary" type="submit">Calculate take-home</button></form></section><section class="card"><div class="card-head"><h2>Estimated salary breakup</h2></div><div id="pw-ctcResult" class="empty">Enter CTC and calculate to see the monthly and annual breakup.</div></section></div>`
      );
    }
    function editStructure(id) {
      let s = structure(id) || {
        id: Date.now(),
        name: "",
        basic: 50,
        hra: 40,
        da: 0,
        conv: 0,
        med: 0,
        epf: true,
        active: true,
        def: false,
      };
      modal(
        id ? "Edit salary structure" : "New salary structure",
        "Set reusable earnings and CTC rules.",
        `<div class="fields">${field("Structure name", "name", s.name, "text", "required")}${field("Basic (% of gross)", "basic", s.basic, "number", 'min="0" max="100" required')}${field("HRA (% of basic)", "hra", s.hra, "number", 'min="0" max="100" required')}${field("DA (% of gross)", "da", s.da, "number", 'min="0" max="100" required')}${field("Conveyance (₹ / month)", "conv", s.conv, "number", 'min="0" required')}${field("Medical (₹ / month)", "med", s.med, "number", 'min="0" required')}</div><div style="margin-top:12px">${checkbox("Employer PF included in CTC", "epf", s.epf)}${checkbox("Default structure", "def", s.def)}${checkbox("Active", "active", s.active)}</div>`,
        async (f) => {
          await mutate("structure", { ...f, id });
          render();
        },
      );
    }
    async function calculateCTC(form) {
      const target = $("ctcResult");
      if (!target) return;
      target.innerHTML = '<p class="muted">Calculating…</p>';
      try {
        const { breakdown: a } = await request(
          "calculateCtc",
          Object.fromEntries(new FormData(form)),
        );
        if (!target.isConnected) return;
        target.className = "";
        target.innerHTML = `<div class="kpi ctc-net"><div class="small muted">Estimated monthly take-home</div><strong>${ru(a.net)}</strong><span class="small">Annual take-home ${ru(a.annualNet)}</span></div>${table(
          ["Component", "Monthly", "Annual"],
          a.lines.map(([n, m, y]) => [esc(n), ru(m), ru(y)]),
        )}<div class="moneyline total"><span>Annual CTC</span><b>${ru(a.annualCtc)}</b></div>`;
      } catch (e) {
        target.innerHTML = `<div class="notice warn">${esc(e.message)}</div>`;
      }
    }
    function compliancePage() {
      let a = currentRows(),
        t = totals(a),
        h = heading(
          sub === "Overview" ? "Statutory compliance" : sub,
          sub === "Tax declarations"
            ? "Record and verify employee income tax declarations."
            : sub === "Overview"
              ? "Review contribution liabilities and employee tax deductions."
              : "Employee contributions for the selected month.",
          sub === "Tax declarations"
            ? btn("＋ New declaration", "editDeclaration()", "primary")
            : sub === "Overview"
              ? btn("Contribution settings", "editRules()")
              : "",
        );
      if (sub === "Tax declarations")
        return (
          h +
          card(
            "Employee declarations",
            toolbar() +
              table(
                [
                  "Employee",
                  "FY",
                  "Regime",
                  "80C",
                  "80D",
                  "HRA",
                  "Home loan",
                  "NPS",
                  "Status",
                  "",
                ],
                data.declarations
                  .filter((d) => match(emp(d.emp)?.name, d.fy, d.regime))
                  .map((d) => [
                    esc(emp(d.emp)?.name),
                    esc(d.fy),
                    esc(d.regime),
                    ru(d.c80),
                    ru(d.d80),
                    ru(d.hra),
                    ru(d.home),
                    ru(d.nps),
                    badge(d.status),
                    btn(
                      "Edit",
                      `editDeclaration('${d.id}')`,
                      "pw-small-button",
                    ) +
                      (d.status === "Pending"
                        ? btn(
                            "Verify",
                            `verifyDeclaration('${d.id}')`,
                            "pw-small-button",
                          )
                        : ""),
                  ]),
              ),
          ) +
          `<div class="notice">Legacy tax labels mirror the existing ERP. Verification records a review; declarations do not automatically calculate TDS.</div>`
        );
      let note = `<div class="notice">${run()?.rows?.length ? "Based on the saved regular run." : "Estimated from current employee inputs; calculate a regular run for a payroll snapshot."} Organization contribution settings. All exports are reference CSVs.</div>`;
      if (sub === "EPF register")
        return (
          h +
          note +
          `<div class="grid kpis">${kpi("Covered employees", a.filter((x) => x.pfw > 0).length, "Configured coverage", "users")}${kpi("EPF wages", ru(t.pfw), "Configured wage cap")}${kpi("Employee PF", ru(t.pf), "Employee share")}${kpi("Total remittance", ru(t.pf + t.erpf + t.pension + t.admin + t.edli), "Includes pension & charges")}</div>` +
          card(
            "EPF contribution register",
            table(
              [
                "Employee",
                "PF wages",
                "Employee PF",
                "Employer PF",
                "Pension",
                "Admin",
                "EDLI",
              ],
              a
                .filter((x) => x.pfw > 0)
                .map((x) => [
                  person(x),
                  ru(x.pfw),
                  ru(x.pf),
                  ru(x.erpf),
                  ru(x.pension),
                  ru(x.admin),
                  ru(x.edli),
                ]),
            ),
            btn(
              "Export reference CSV",
              "exportReport('EPF register')",
              "pw-small-button",
            ),
          )
        );
      if (sub === "ESI register")
        return (
          h +
          note +
          `<div class="grid kpis">${kpi("Covered employees", a.filter((x) => x.esi || x.eresi).length, "Configured coverage", "users")}${kpi("Employee ESI", ru(t.esi), "Employee contribution")}${kpi("Employer ESI", ru(t.eresi), "Employer contribution")}${kpi("Total remittance", ru(t.esi + t.eresi), "Combined contribution")}</div>` +
          card(
            "ESI contribution register",
            table(
              ["Employee", "Gross wages", "Employee ESI", "Employer ESI"],
              a
                .filter((x) => x.esi || x.eresi)
                .map((x) => [person(x), ru(x.gross), ru(x.esi), ru(x.eresi)]),
            ),
            btn(
              "Export reference CSV",
              "exportReport('ESI register')",
              "pw-small-button",
            ),
          )
        );
      return (
        h +
        note +
        `<div class="grid kpis">${kpi("EPF · combined", ru(t.pf + t.erpf + t.pension + t.admin + t.edli), "Employee + employer + charges", "shield")}${kpi("ESI · combined", ru(t.esi + t.eresi), "Employee + employer", "shield")}${kpi("Professional tax", ru(t.pt), "Manual monthly input", "doc")}${kpi("TDS", ru(t.tds), "Manual monthly input", "doc")}</div><div class="grid two">${card(
          "Contribution breakdown",
          table(
            ["Liability", "Employee", "Employer", "Total"],
            [
              [
                "EPF + pension",
                ru(t.pf),
                ru(t.erpf + t.pension),
                ru(t.pf + t.erpf + t.pension),
              ],
              ["PF charges", "—", ru(t.admin + t.edli), ru(t.admin + t.edli)],
              ["ESI", ru(t.esi), ru(t.eresi), ru(t.esi + t.eresi)],
              ["PT", ru(t.pt), "—", ru(t.pt)],
              ["TDS", ru(t.tds), "—", ru(t.tds)],
            ],
            ["category", "deduction", "contribution", "total"],
          ),
        )}${card(
          "Contribution registers",
          [
            data.permissions.epf
              ? task(
                  "doc",
                  "EPF register",
                  "PF, pension and charges by employee",
                  btn(
                    "Open EPF register",
                    "go('Compliance','EPF register')",
                    "pw-small-button",
                  ),
                )
              : "",
            data.permissions.esi
              ? task(
                  "doc",
                  "ESI register",
                  "ESI coverage and contributions by employee",
                  btn(
                    "Open ESI register",
                    "go('Compliance','ESI register')",
                    "pw-small-button",
                  ),
                )
              : "",
          ].join(""),
        )}</div>` +
        card(
          "Employee tax deductions",
          table(
            ["Employee", "Professional tax", "TDS", "Total"],
            a.map((x) => [person(x), ru(x.pt), ru(x.tds), ru(x.pt + x.tds)]),
          ),
          btn(
            "Export statutory summary CSV",
            "exportReport('Statutory summary')",
            "pw-small-button",
          ),
        )
      );
    }
    function editRules() {
      let r = data.rules,
        labels = {
          pf: "Employee PF (%)",
          erp: "Employer PF total (%)",
          cap: "PF wage cap (₹)",
          eps: "Pension (%)",
          esi: "Employee ESI (%)",
          eres: "Employer ESI (%)",
          esiCap: "ESI wage ceiling (₹)",
          admin: "PF admin (%)",
          edli: "EDLI (%)",
        };
      modal(
        "Contribution settings",
        "Organization contribution rates and wage ceilings.",
        `<div class="fields">${Object.keys(labels)
          .map((k) =>
            field(
              labels[k],
              k,
              r[k],
              "number",
              `min="0" ${["cap", "esiCap"].includes(k) ? "" : 'max="100"'} step="0.01" required`,
            ),
          )
          .join(
            "",
          )}</div><div class="notice warn">Changes apply to future calculations; approved snapshots remain unchanged. Actual eligibility, wage definition, rounding and jurisdiction rules require verification.</div>`,
        async (f) => {
          await mutate("rules", { ...f });
          render();
        },
      );
    }
    function editDeclaration(id) {
      let d = data.declarations.find((x) => x.id === id) || {
        id: Date.now(),
        emp: data.employees[0]?.id,
        fy: data.financialYear,
        regime: "New",
        c80: 0,
        d80: 0,
        hra: 0,
        home: 0,
        nps: 0,
        status: "Pending",
      };
      modal(
        "Income tax declaration",
        "Record declared amounts for review.",
        `<div class="fields">${selectField(
          "Employee",
          "emp",
          data.employees.map((e) => [e.id, e.name]),
          d.emp,
        )}${field("Financial year", "fy", d.fy, "text", 'required pattern="[0-9]{4}-[0-9]{2}"')}${selectField("Tax regime", "regime", ["New", "Old"], d.regime)}${[
          ["c80", "80C"],
          ["d80", "80D"],
          ["hra", "HRA"],
          ["home", "Home loan"],
          ["nps", "NPS"],
        ]
          .map(([k, n]) =>
            field(n + " (₹)", k, d[k], "number", 'min="0" required'),
          )
          .join("")}</div>`,
        async (f) => {
          await mutate("declaration", { ...f, id });
          render();
        },
      );
    }
    async function verifyDeclaration(id) {
      try {
        await mutate("verifyDeclaration", { id });
        render();
      } catch (e) {
        toast(e.message);
      }
    }
    function reportsPage() {
      let h =
        heading(
          "Reports & audit",
          "Review payroll outputs, export reference data and trace changes.",
        ) + tabs(["Reports", "Audit log"]);
      if (sub === "Audit log")
        return (
          h +
          card(
            "Activity history",
            toolbar() +
              table(
                ["Timestamp", "Action", "Details", "Actor"],
                data.audit
                  .filter((x) => match(x.action, x.detail, x.actor))
                  .map((x) => [
                    esc(x.date),
                    esc(x.action),
                    esc(x.detail),
                    esc(x.actor),
                  ]),
              ),
            btn("Export log", "exportAudit()", "pw-small-button"),
          )
        );
      const [headers, records] = reportData("Department cost");
      return (
        h +
        `<div class="notice">${run()?.rows?.length ? "Based on the saved regular payroll run." : "Estimated from current employee inputs."} Run results and payroll CSVs are in Payroll runs; statutory exports are in their registers; advance balances are in Salary Advances.</div>` +
        card(
          "Department cost",
          table(
            headers,
            records.map((row) =>
              row.map((value, index) => (index > 1 ? ru(value) : esc(value))),
            ),
          ),
          btn(
            "Export department cost CSV",
            "exportReport('Department cost')",
            "pw-small-button",
          ),
        )
      );
    }
    function reportData(n, a = currentRows()) {
      if (n === "EPF register")
        return [
          [
            "Employee ID",
            "Name",
            "PF wages",
            "Employee PF",
            "Employer PF",
            "Pension",
            "Admin",
            "EDLI",
          ],
          a
            .filter((x) => x.pfw)
            .map((x) => [
              x.id,
              x.name,
              x.pfw,
              x.pf,
              x.erpf,
              x.pension,
              x.admin,
              x.edli,
            ]),
        ];
      if (n === "ESI register")
        return [
          ["Employee ID", "Name", "Gross", "Employee ESI", "Employer ESI"],
          a
            .filter((x) => x.esi || x.eresi)
            .map((x) => [x.id, x.name, x.gross, x.esi, x.eresi]),
        ];
      if (n === "Statutory summary")
        return [
          [
            "Employee ID",
            "Name",
            "PF EE",
            "PF ER",
            "Pension",
            "ESI EE",
            "ESI ER",
            "PT",
            "TDS",
            "Admin",
            "EDLI",
          ],
          a.map((x) => [
            x.id,
            x.name,
            x.pf,
            x.erpf,
            x.pension,
            x.esi,
            x.eresi,
            x.pt,
            x.tds,
            x.admin,
            x.edli,
          ]),
        ];
      if (n === "Department cost")
        return [
          ["Department", "Employees", "Gross", "Net pay", "Employer cost"],
          [...new Set(a.map((x) => x.dept))].map((d) => {
            let g = a.filter((x) => x.dept === d);
            return [
              d,
              g.length,
              sum(g, "gross"),
              sum(g, "net"),
              sum(g, "cost"),
            ];
          }),
        ];
      if (n === "Advance balances")
        return [
          [
            "Code",
            "Employee",
            "Amount",
            "Recovered",
            "Balance",
            "EMI",
            "Status",
          ],
          data.loans.map((x) => [
            x.id,
            emp(x.emp)?.name,
            x.amount,
            x.recovered,
            x.amount - x.recovered,
            x.emi,
            x.status,
          ]),
        ];
      return [
        [
          "Employee ID",
          "Name",
          "Department",
          "Gross",
          "Deductions",
          "Reimbursements",
          "Net pay",
          "Employer cost",
          "Hold",
        ],
        a.map((x) => [
          x.id,
          x.name,
          x.dept,
          x.gross,
          x.ded,
          x.reimb || 0,
          x.net,
          x.cost,
          x.hold ? "Yes" : "No",
        ]),
      ];
    }
    function csv(name, h, a) {
      let safe = (x) => {
          let v = String(x ?? "");
          if (typeof x === "string" && /^[=+\-@\t\r]/.test(v)) v = "'" + v;
          return '"' + v.replace(/"/g, '""') + '"';
        },
        blob = new Blob(
          ["\ufeff" + [h, ...a].map((r) => r.map(safe).join(",")).join("\r\n")],
          { type: "text/csv;charset=utf-8" },
        ),
        url = URL.createObjectURL(blob),
        link = document.createElement("a");
      link.href = url;
      link.download = name + ".csv";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast("Reference CSV generated");
    }
    function exportReport(n) {
      let [h, a] = reportData(n);
      csv(n.toLowerCase().replaceAll(" ", "-") + "-" + period, h, a);
    }
    function exportRun(id) {
      let r = data.runs.find((x) => x.id === id),
        [h, a] = reportData(
          "Payroll register",
          r.status === "Draft" ? buildRows(r) : r.rows,
        );
      csv("payroll-" + r.period + "-" + r.type, h, a);
    }
    function bankExport(id) {
      let r = data.runs.find((x) => x.id === id);
      csv(
        "bank-advice-" + r.period,
        ["Employee ID", "Name", "Amount INR", "Payment reference"],
        r.rows.filter((x) => !x.hold).map((x) => [x.id, x.name, x.net, r.id]),
      );
    }
    function journal(id) {
      let r = data.runs.find((x) => x.id === id),
        t = totals(r.rows),
        lines = [
          ["Salary expense", t.gross, 0],
          ["Reimbursement expense", t.reimb, 0],
          ["Employer contribution expense", t.cost - t.gross - t.reimb, 0],
          ["Employee net pay payable", 0, t.net],
          ["PF payable", 0, t.pf + t.erpf + t.pension + t.admin + t.edli],
          ["ESI payable", 0, t.esi + t.eresi],
          ["TDS payable", 0, t.tds],
          ["PT payable", 0, t.pt],
          ["Employee advance recovery", 0, t.loan],
        ];
      modal(
        "Accounting journal preview",
        "Illustrative accrual journal · " + monthName(r.period),
        table(
          ["Account", "Debit", "Credit"],
          [
            ...lines.map(([n, d, c]) => [n, ru(d), ru(c)]),
            [
              "<b>Total</b>",
              ru(lines.reduce((s, x) => s + x[1], 0)),
              ru(lines.reduce((s, x) => s + x[2], 0)),
            ],
          ],
        ) + '<div class="notice">Not posted to the Accounting module.</div>',
        null,
        "",
        true,
      );
    }
    function payslip(id, eid) {
      let r = data.runs.find((x) => x.id === id),
        x = r.rows.find((y) => y.id === eid);
      let earnings = [
          ["Basic", x.basic],
          ["DA", x.da],
          ["HRA", x.hra],
          ["Conveyance", x.conv],
          ["Medical", x.med],
          ["Special allowance", x.special],
          ["Bonus", x.bonus],
          ["Arrears", x.arrears],
        ],
        ded = [
          ["PF", x.pf],
          ["ESI", x.esi],
          ["TDS", x.tds],
          ["PT", x.pt],
          ["Loan recovery", x.loan],
        ];
      modal(
        "Salary payslip",
        monthName(r.period) + " · " + r.type + " · " + r.status,
        `<div class="row" style="justify-content:space-between;margin-bottom:15px">${person(x)}<span class="demo">PAYSLIP</span></div><div class="small muted">Working days: ${x.days} · LOP: ${x.lop} · ${x.hold ? "Payment held" : "Payment not held"}</div><div class="split" style="margin-top:15px">${table(
          ["Earnings", "Amount"],
          earnings.filter((y) => y[1]).map(([n, v]) => [n, ru(v)]),
          ["category", "earning"],
        )}${table(
          ["Deductions", "Amount"],
          ded.filter((y) => y[1]).map(([n, v]) => [n, ru(v)]),
          ["category", "deduction"],
        )}</div><div class="moneyline"><span>Gross earnings</span><b>${ru(x.gross)}</b></div><div class="moneyline"><span>Total deductions</span><b>${ru(x.ded)}</b></div><div class="moneyline"><span>Reimbursements</span><b>${ru(x.reimb)}</b></div><div class="moneyline total"><span>Net pay</span><b>${ru(x.net)}</b></div>`,
        null,
        "",
        false,
        btn("Print / save PDF", "printPayslip()", "primary"),
      );
    }
    function modal(
      title,
      desc,
      body,
      handler,
      submit = "Save",
      wide = false,
      extra = "",
    ) {
      previousFocus = document.activeElement;
      let m = $("modal");
      m.className = "modal" + (wide ? " wide" : "");
      m.innerHTML = `<div class="card-head"><div><h2 id="pw-dialog-title">${esc(title)}</h2><p class="small muted">${esc(desc)}</p></div><button type="button" class="close pw-small-button" aria-label="Close dialog" onclick="ZenithPayroll.closeModal()">✕</button></div><form id="pw-modalForm">${body}<div id="pw-formError" class="error" role="alert"></div><div class="modal-footer"><button type="button" onclick="ZenithPayroll.closeModal()">${handler ? "Cancel" : "Close"}</button>${extra}${handler ? `<button type="submit" class="primary">${submit}</button>` : ""}</div></form>`;
      $("overlay").classList.add("open");
      m.setAttribute("aria-labelledby", "pw-dialog-title");
      $("modalForm").onsubmit = async (e) => {
        e.preventDefault();
        if (!handler || saving) return;
        saving = true;
        let submitButton = e.target.querySelector("[type=submit]");
        submitButton.disabled = true;
        try {
          await handler(Object.fromEntries(new FormData(e.target)));
          saving = false;
          closeModal();
        } catch (err) {
          $("formError").textContent = err.message;
        } finally {
          saving = false;
          if (submitButton.isConnected) submitButton.disabled = false;
        }
      };
      m.querySelector("input,select,button")?.focus();
    }
    function closeModal() {
      if (saving) return;
      $("overlay").classList.remove("open");
      if (previousFocus?.isConnected) previousFocus.focus();
      else ($("period") || root.querySelector(".heading h1"))?.focus();
    }
    async function request(endpoint, payload) {
      const token =
        root.querySelector("[name=moquiSessionToken]")?.value ||
        window.moqui?.webrootVue?.moquiSessionToken ||
        "";
      const response = await fetch(root.dataset[endpoint], {
        method: payload ? "POST" : "GET",
        credentials: "same-origin",
        headers: { Accept: "application/json" },
        body: payload
          ? new URLSearchParams({
              payload: JSON.stringify(payload),
              operation: payload.operation || "",
              moquiSessionToken: token,
            })
          : undefined,
      });
      if (!response.headers.get("content-type")?.includes("application/json"))
        throw Error(
          "The session expired or payroll could not be loaded. Reload and sign in again.",
        );
      const result = await response.json();
      if (!response.ok || result.error || result.errors)
        throw Error(result.error || result.errors || "Payroll request failed.");
      return result;
    }
    async function refresh() {
      const response = await fetch(
        root.dataset.workspaceData + "?period=" + encodeURIComponent(period),
        { credentials: "same-origin", headers: { Accept: "application/json" } },
      );
      if (!response.headers.get("content-type")?.includes("application/json"))
        throw Error("Payroll could not be loaded. Reload and sign in again.");
      const next = await response.json();
      if (!response.ok || next.error)
        throw Error(next.error || "Payroll could not be loaded.");
      data = next;
    }
    function financialYearControl() {
      const start = Number(data.financialYear.slice(0, 4)), years = [];
      for (let y = Math.max(1999, start - 1); y <= Math.min(2100, start + 1); y++) {
        const fy = y + "-" + String((y + 1) % 100).padStart(2, "0");
        years.push(`<option value="${y}" ${y === start ? "selected" : ""}>FY ${fy}</option>`);
      }
      return `<select id="pw-financial-year" aria-label="Financial year">${years.join("")}</select>`;
    }
    function periodControl() {
      const periods = new Set([period, ...data.runs.map((r) => r.period)]),
        year = Number(period.slice(0, 4));
      for (let y = year - 1; y <= year + 1; y++)
        for (let m = 1; m <= 12; m++)
          periods.add(`${y}-${String(m).padStart(2, "0")}`);
      return `<select id="pw-period" aria-label="Payroll period">${[...periods]
        .sort()
        .map(
          (p) =>
            `<option value="${esc(p)}" ${p === period ? "selected" : ""}>${monthName(p)}</option>`,
        )
        .join("")}</select>`;
    }
    async function mutate(operation, values) {
      const result = await request("workspaceAction", {
        ...values,
        operation,
        expectedOrg: data.organizationPartyId,
        expectedShop: data.scopeKey,
      });
      if (operation === "newRun") period = values.month;
      if (operation === "loan") period = values.date.slice(0, 7);
      if (operation === "declaration") period = values.fy.slice(0, 4) + "-" + String(data.financialYearStartMonth).padStart(2, "0");
      await refresh();
      toast(result.note || "Saved successfully");
      return result;
    }
    async function runAction(operation, r) {
      if (busy) return;
      busy = true;
      root.setAttribute("aria-busy", "true");
      const statuses = {
        Draft: "PrDraft",
        Calculated: "PrProcessed",
        Review: "PrReview",
        Approved: "PrFinalized",
        Paid: "PrPaid",
      };
      try {
        await mutate(operation, {
          id: r.id,
          expectedStatus: statuses[r.status],
        });
        render();
      } catch (e) {
        toast(e.message);
        await refresh()
          .then(() => render())
          .catch(showError);
      } finally {
        busy = false;
        root.removeAttribute("aria-busy");
      }
    }
    function showError(error) {
      $("app").innerHTML =
        `<section class="card"><h2>Payroll unavailable</h2><p class="error" role="alert">${esc(error.message)}</p><button type="button" onclick="ZenithPayroll.retry()">Try again</button></section>`;
    }
    async function retry() {
      try {
        await refresh();
        render();
      } catch (e) {
        showError(e);
      }
    }
    function setDepartment(value) {
      dept = value;
      render();
    }
    function exportAudit() {
      csv(
        "payroll-audit-log",
        ["Timestamp", "Action", "Details", "Actor"],
        data.audit.map((x) => [x.date, x.action, x.detail, x.actor]),
      );
    }
    function printPayslip() {
      // Print a clean document so hidden ERP content cannot produce blank trailing pages.
      const frame = document.createElement("iframe");
      frame.title = "Salary payslip print";
      frame.style.cssText = "position:fixed;width:0;height:0;border:0";
      frame.addEventListener(
        "load",
        () => {
          frame.contentWindow.addEventListener(
            "afterprint",
            () => frame.remove(),
            { once: true },
          );
          frame.contentWindow.focus();
          frame.contentWindow.print();
        },
        { once: true },
      );
      const css = document.getElementById("payrollWorkspaceCss").href;
      frame.srcdoc = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Salary payslip</title><link rel="stylesheet" href="${esc(css)}"><style>@page{size:A4;margin:14mm}body{margin:0;background:#fff}#zenithPayrollWorkspace{background:#fff}#zenithPayrollWorkspace .modal{width:100%;max-width:none;max-height:none;height:auto;overflow:visible;box-shadow:none;padding:0;border-radius:0}#zenithPayrollWorkspace .modal-footer,#zenithPayrollWorkspace .close{display:none}#zenithPayrollWorkspace .table-wrap{overflow:visible}</style></head><body><div id="zenithPayrollWorkspace">${$("modal").outerHTML}</div></body></html>`;
      document.body.appendChild(frame);
    }
    root.addEventListener(
      "change",
      (e) => {
        if (e.target.id === "pw-financial-year") {
          const month = period.slice(5), year = Number(e.target.value) + (Number(month) < data.financialYearStartMonth ? 1 : 0);
          setPeriod(year + "-" + month).catch(showError);
        }
        if (e.target.id === "pw-period")
          setPeriod(e.target.value).catch(showError);
      },
      { signal: lifetime.signal },
    );
    $("overlay").addEventListener(
      "click",
      (e) => {
        if (e.target === $("overlay")) closeModal();
      },
      { signal: lifetime.signal },
    );
    document.addEventListener(
      "keydown",
      (e) => {
        if (!$("overlay").classList.contains("open")) return;
        if (e.key === "Escape") {
          e.preventDefault();
          closeModal();
        }
        if (e.key === "Tab") {
          const focus = [
            ...$("modal").querySelectorAll(
              "button:not(:disabled),input:not(:disabled),select:not(:disabled),a[href]",
            ),
          ];
          const first = focus[0],
            last = focus[focus.length - 1];
          if (e.shiftKey && document.activeElement === first) {
            e.preventDefault();
            last?.focus();
          }
          if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first?.focus();
          }
        }
      },
      { signal: lifetime.signal },
    );

    window.ZenithPayroll = {
      mount,
      dispose: () => lifetime.abort(),
      advanceRun,
      approveLoan,
      bankExport,
      calculateCTC,
      closeModal,
      editDeclaration,
      editEmployee,
      editInput,
      editLoan,
      editRules,
      editStructure,
      exportAudit,
      exportReport,
      exportRun,
      go,
      journal,
      newRun,
      openRun,
      payslip,
      printPayslip,
      publish,
      retry,
      returnDraft,
      setDepartment,
      setSearch,
      setSub,
      toggleCheck,
      verifyDeclaration,
    };
    init().catch(showError);
  }
  window.ZenithPayroll = { mount };
})();
