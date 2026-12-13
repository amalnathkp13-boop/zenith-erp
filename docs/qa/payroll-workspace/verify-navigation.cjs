// Source-level navigation regression check; no server or browser dependency.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(
  path.resolve(
    __dirname,
    "../../../component/zenith-erp-app/screen/zenithstatic/js/payroll-workspace.js",
  ),
  "utf8",
);
const reportTools = fs.readFileSync(
  path.resolve(
    __dirname,
    "../../../component/zenith-erp-app/screen/zenithstatic/js/zenith-report-tools.js",
  ),
  "utf8",
);
const allAccess = Object.fromEntries(
  [
    "runs",
    "structures",
    "ctc",
    "compliance",
    "epf",
    "esi",
    "declarations",
    "advances",
  ].map((key) => [key, true]),
);

async function mount(entry, query = "", permissions = allAccess) {
  const elements = Object.fromEntries(
    ["app", "overlay", "toast", "ctcForm", "ctcResult"].map((id) => [
      id,
      {
        innerHTML: "",
        isConnected: true,
        querySelectorAll: () => [],
        addEventListener() {},
        focus() {},
        classList: { add() {}, remove() {} },
      },
    ]),
  );
  const root = {
    isConnected: true,
    dataset: {
      entry,
      period: "2026-12",
      workspaceData: "/data",
      calculateCtc: "/ctc",
    },
    querySelector(selector) {
      const id = selector.replace("#pw-", "");
      if (
        id === "ctcForm" &&
        !elements.app.innerHTML.includes('id="pw-ctcForm"')
      )
        return null;
      return elements[id] || null;
    },
    addEventListener() {},
    removeAttribute() {},
    setAttribute() {},
  };
  const location = new URL(
    "http://localhost/apps/zenith/payroll/" + entry + query,
  );
  let destination;
  location.assign = (value) => {
    destination = new URL(value);
  };
  const window = { scrollTo() {} };
  const data = {
    permissions,
    canWrite: true,
    canManageOrganizationRules: true,
    financialYear: "2026-27",
    employees: [],
    structures: [],
    runs: [],
    preview: [],
    previewIssues: [],
    checks: {},
    inputs: {},
    loans: [],
    declarations: [],
    audit: [],
  };
  vm.runInNewContext(reportTools, { window });
  vm.runInNewContext(source, {
    window,
    location,
    URL,
    URLSearchParams,
    AbortController,
    setTimeout,
    clearTimeout,
    document: { addEventListener() {} },
    FormData: class {
      *[Symbol.iterator]() {}
    },
    fetch: async (endpoint) => ({
      ok: true,
      headers: { get: () => "application/json" },
      json: async () =>
        endpoint === "/ctc"
          ? { breakdown: { lines: [], net: 0, annualNet: 0 } }
          : data,
    }),
  });
  window.ZenithPayroll.mount(root);
  await new Promise(setImmediate);
  assert(!elements.app.innerHTML.includes("Payroll unavailable"), entry);
  return {
    api: window.ZenithPayroll,
    html: () => elements.app.innerHTML,
    destination: () => destination,
  };
}

(async () => {
  for (const [entry, title] of Object.entries({
    SalaryStructures: "Salary structures",
    CtcCalculator: "CTC calculator",
    TaxDeclarations: "Tax declarations",
    SalaryAdvances: "Salary advances",
    StatutoryCompliance: "Statutory compliance",
    EpfRegister: "EPF register",
    EsiRegister: "ESI register",
  })) {
    const screen = await mount(entry);
    assert(screen.html().includes(`<h1 tabindex="-1">${title}</h1>`), entry);
    if (["SalaryAdvances", "TaxDeclarations"].includes(entry)) {
      assert(screen.html().includes('id="pw-financial-year"'), `${entry} lacks a usable year filter`);
      assert(screen.html().includes('FY 2026-27'), `${entry} does not identify the selected financial year`);
    }
    assert(
      !screen.html().includes('class="subtabs"'),
      `${entry} repeats top navigation`,
    );
    if (
      [
        "SalaryStructures",
        "CtcCalculator",
        "TaxDeclarations",
        "SalaryAdvances",
      ].includes(entry)
    )
      assert(
        !screen.html().includes('id="pw-period"'),
        `${entry} has an ineffective month filter`,
      );
  }
  const overview = await mount("PayrollRuns", "?period=2026-11");
  assert(
    !overview.html().includes("Run history") &&
      !overview.html().includes('class="steps"'),
  );
  overview.api.go("Payroll runs");
  assert.equal(
    (overview.html().match(/<h2>Run history<\/h2>/g) || []).length,
    1,
  );
  assert.equal(
    (overview.html().match(/onclick="ZenithPayroll.newRun\(\)"/g) || []).length,
    1,
  );
  overview.api.go("Employees & inputs");
  assert(!overview.html().includes("Advances & loans"));
  assert(!overview.html().includes('id="pw-period"'));
  overview.api.setSub("Monthly inputs");
  assert(overview.html().includes("Attendance & variable pay"));
  assert(overview.html().includes('id="pw-period"'));
  overview.api.go("Reports & audit");
  assert(
    overview.html().includes("Department cost") &&
      !overview.html().includes("sample preview"),
  );
  overview.api.setSub("Audit log");
  assert(overview.html().includes("Activity history"));
  assert(!overview.html().includes('id="pw-period"'));
  overview.api.go("Compliance", "EPF register");
  assert.equal(
    overview.destination().pathname,
    "/apps/zenith/payroll/EpfRegister",
  );
  assert.equal(overview.destination().searchParams.get("period"), "2026-11");
  const compliance = await mount("StatutoryCompliance");
  assert(
    compliance.html().includes("Employee tax deductions") &&
      !compliance.html().includes("Employee statutory summary"),
  );
  compliance.api.go("Compliance", "Tax declarations");
  assert.equal(
    compliance.destination().pathname,
    "/apps/zenith/payroll/TaxDeclarations",
  );
  const ctcOnly = await mount("CtcCalculator", "", {
    ...Object.fromEntries(Object.keys(allAccess).map((k) => [k, false])),
    ctc: true,
  });
  assert(
    ctcOnly.html().includes('id="pw-ctcForm"') &&
      !ctcOnly.html().includes("Earnings and CTC rules"),
  );
  const epfOnly = await mount("EpfRegister", "", {
    ...Object.fromEntries(Object.keys(allAccess).map((k) => [k, false])),
    epf: true,
  });
  assert(
    epfOnly.html().includes("EPF contribution register") &&
      !epfOnly.html().includes("Contribution settings"),
  );
  console.log(
    "Payroll navigation: dedicated screens, consolidated content, period links and narrow-role views pass.",
  );
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
