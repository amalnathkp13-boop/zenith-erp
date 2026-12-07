// Disposable inventory entry regression; never run against production.
const { chromium, request } = require("playwright"),
  assert = require("node:assert/strict"),
  cp = require("node:child_process"),
  fs = require("node:fs"),
  path = require("node:path");
const base = process.env.POS_QA_BASE || "http://127.0.0.1:18090";
assert.match(base, /^http:\/\/(?:127\.0\.0\.1|localhost):\d+$/);
const root = process.env.POS_QA_NATIVE_ROOT,
  java = process.env.POS_QA_JAVA;
assert(root && java, "Set POS_QA_NATIVE_ROOT and POS_QA_JAVA");
const out = process.env.POS_QA_OUT || path.join(root, "inventory-entry-audit");
fs.mkdirSync(out, { recursive: true });
const classes = path.join(out, "db-probe");
fs.mkdirSync(classes, { recursive: true });
cp.execFileSync(
  path.join(path.dirname(java), "javac.exe"),
  ["-d", classes, path.join(__dirname, "../pos-runtime/PosDbProbe.java")],
  { windowsHide: true },
);
const quote = (x) => "'" + String(x).replaceAll("'", "''") + "'";
const q = (sql) =>
  JSON.parse(
    cp.execFileSync(
      java,
      [
        "-cp",
        path.join(root, "WEB-INF/lib/h2-2.4.240.jar") +
          path.delimiter +
          classes,
        "PosDbProbe",
      ],
      {
        input: sql,
        encoding: "utf8",
        windowsHide: true,
        env: {
          ...process.env,
          POS_QA_DB_URL:
            "jdbc:h2:tcp://127.0.0.1:19096/mem:pos-qa;IFEXISTS=TRUE",
        },
      },
    ),
  );
const quantity = (product, facility = "POS_QA_A_FAC", batch) =>
  Number(
    q(
      `SELECT coalesce(sum(quantity_on_hand_total),0) AS n FROM asset WHERE product_id=${quote(product)} AND facility_id=${quote(facility)}${batch ? ` AND batch_number=${quote(batch)}` : ""}`,
    )[0].n,
  );
const lines = (id) =>
  q(`SELECT * FROM stock_transfer_item WHERE stock_transfer_id=${quote(id)}`);
const checks = [];
let complete = false;
function check(name, ok, evidence = {}) {
  checks.push({ name, passed: !!ok, evidence });
  console.log((ok ? "PASS " : "FAIL ") + name + " " + JSON.stringify(evidence));
  assert(ok, name);
}
async function login(user) {
  const c = await request.newContext();
  const r = await c.get(base + "/apps/zenith/Inventory/StockTransfers", {
    headers: {
      Authorization: "Basic " + Buffer.from(user + ":moqui").toString("base64"),
    },
  });
  const token = (await r.text()).match(
    /name="moquiSessionToken" value="([^"]+)"/,
  )?.[1];
  assert(token, "session token");
  return {
    c,
    token,
    post: (screen, transition, params = {}, shell = "apps") =>
      c.post(`${base}/${shell}/zenith/Inventory/${screen}/${transition}`, {
        form: { moquiSessionToken: token, ...params },
        maxRedirects: 0,
      }),
  };
}
(async () => {
  let browser, a, foreign;
  try {
    for (let i = 0; i < 80; i++) {
      try {
        if ((await fetch(base + "/Login")).status === 200) break;
      } catch {}
      await new Promise((r) => setTimeout(r, 1000));
    }
    const admin = await login("john.doe");
    const init = await admin.c.get(
      base + "/apps/zenith/pos/PosQaAcceptance/initialize",
    );
    assert.equal(init.status(), 200);
    await admin.c.dispose();
    a = await login("pos.qa");
    foreign = await login("pos.b.qa");
    const seed = await a.c.post(
      base + "/apps/zenith/pos/InventoryEntryQa/seed",
      { form: { moquiSessionToken: a.token } },
    );
    check("fresh synthetic fixture", seed.status() === 200, {
      status: seed.status(),
      text: (await seed.text()).slice(0, 150),
    });
    const create = async () => {
      const r = await a.post("NewStockTransfer", "createTransfer", {
        fromFacilityId: "POS_QA_A_FAC",
        toFacilityId: "INV_ENTRY_DEST",
        ewayBillChoice: "N",
      });
      return new URL(r.headers().location, base).searchParams.get(
        "stockTransferId",
      );
    };
    const add = (id, p) =>
      a.post("EditStockTransfer", "addItem", { stockTransferId: id, ...p });
    const id = await create();
    await add(id, {
      productId: "INV_ENTRY_BATCH",
      batchNumber: "L-A",
      quantity: "10",
    });
    check(
      "recorded batch remains valid with batch tracking disabled",
      lines(id).length === 1 &&
        lines(id)[0].from_asset_id === "INV_ENTRY_BATCHL-A",
    );
    const ship = (client, transfer, shell = "apps") =>
      client.post(
        "EditStockTransfer",
        "shipTransfer",
        { stockTransferId: transfer },
        shell,
      );
    await ship(a, id);
    check(
      "only intended batch is deducted",
      quantity("INV_ENTRY_BATCH", "POS_QA_A_FAC", "L-A") === 50 &&
        quantity("INV_ENTRY_BATCH", "POS_QA_A_FAC", "L-B") === 40,
    );
    await ship(a, id, "qapps");
    check(
      "shipping replay does not deduct again",
      quantity("INV_ENTRY_BATCH", "POS_QA_A_FAC", "L-A") === 50,
    );
    await a.post("EditStockTransfer", "receiveTransfer", {
      stockTransferId: id,
    });
    const received = q(
      "SELECT * FROM asset WHERE product_id='INV_ENTRY_BATCH' AND facility_id='INV_ENTRY_DEST'",
    );
    check(
      "receipt preserves source batch and expiry",
      received.length === 1 &&
        received[0].batch_number === "L-A" &&
        received[0].expiry_date === "2027-01-01" &&
        Number(received[0].quantity_on_hand_total) === 10,
    );
    for (const bad of [
      { productId: "INV_ENTRY_BATCH", batchNumber: "unknown", quantity: "1" },
      { productId: "INV_ENTRY_BATCH", batchNumber: "L-A", quantity: "51" },
      { productId: "INV_ENTRY_PLAIN", batchNumber: "L-A", quantity: "1" },
      {
        productId: "INV_ENTRY_SERIAL_B",
        quantity: "1",
        serialNumbers: "INV_ENTRY_SERIAL_A1",
      },
    ]) {
      const transfer = await create();
      await add(transfer, bad);
      check(
        "invalid batch/serial input is rejected " + JSON.stringify(bad),
        lines(transfer).length === 0,
      );
    }
    const guarded = await create();
    await foreign.post("EditStockTransfer", "addItem", {
      stockTransferId: guarded,
      productId: "INV_ENTRY_BATCH",
      batchNumber: "L-A",
      quantity: "1",
    });
    check(
      "foreign organization cannot change transfer",
      lines(guarded).length === 0,
    );
    browser = await chromium.launch({
      ...(process.env.POS_QA_CHROME
        ? { executablePath: process.env.POS_QA_CHROME }
        : {}),
      headless: true,
    });
    const context = await browser.newContext({
      viewport: { width: 1366, height: 950 },
      serviceWorkers: "block",
    });
    await context.addCookies((await a.c.storageState()).cookies);
    const page = await context.newPage();
    const browserErrors = [];
    page.on("pageerror", (e) => browserErrors.push(e.message));
    const previews = [];
    for (const shell of ["apps", "qapps"]) {
      const transfer = await create();
      previews.push(transfer);
      await page.goto(
        `${base}/${shell}/zenith/Inventory/EditStockTransfer?stockTransferId=${transfer}`,
        { waitUntil: "networkidle" },
      );
      const entry = page.locator(".zpe-form[data-transfer-tracking=true]");
      await entry.locator(".zpe-product").first().waitFor();
      async function product(id) {
        await entry.locator(".zpe-picker input").fill(id);
        await entry.locator(`.zpe-product[data-product-id="${id}"]`).click();
      }
      await product("INV_ENTRY_SERIAL_A");
      const serial = entry.locator("[name=serialNumbers]");
      await serial.selectOption(["INV_ENTRY_SERIAL_A1"]);
      check(
        shell + " serial selection sets quantity",
        (await entry.locator("[name=quantity]").inputValue()) === "1",
      );
      const label = entry.locator("label[for=AddItemForm_serialNumbers]");
      const geometry = await label.evaluate((e) => ({
        label: e.getBoundingClientRect().toJSON(),
        input: document
          .getElementById(e.htmlFor)
          .getBoundingClientRect()
          .toJSON(),
      }));
      check(
        shell + " serial label stays outside input",
        geometry.label.bottom <= geometry.input.top,
        { geometry },
      );
      check(
        shell + " serial option labels contain only plain serial identities",
        await serial
          .locator("option")
          .evaluateAll((es) =>
            es.every(
              (e) => !e.textContent.includes("<b>") && !e.querySelector("b"),
            ),
          ),
      );
      await product("INV_ENTRY_SERIAL_B");
      check(
        shell + " switching product clears stale serials",
        (await serial.evaluate((e) => e.selectedOptions.length)) === 0,
      );
      check(
        shell + " serial choices belong to current product",
        await serial
          .locator("option")
          .evaluateAll((es) =>
            es.every(
              (e) => e.hidden || e.dataset.productId === "INV_ENTRY_SERIAL_B",
            ),
          ),
      );
      await serial.selectOption(["INV_ENTRY_SERIAL_B1"]);
      await entry.locator("[data-clear-serials]").click();
      check(
        shell + " clear selection resets native/model selection",
        (await serial.evaluate((e) => e.selectedOptions.length)) === 0,
      );
      await product("INV_ENTRY_BATCH");
      check(
        shell + " untracked product has no stale serial selector",
        !(await entry.locator("[data-serial-field]").isVisible()),
      );
      const batch = entry.locator("[name=batchNumber]");
      await batch.selectOption("L-A");
      await product("INV_ENTRY_PLAIN");
      check(
        shell + " product change clears previous batch",
        (await batch.inputValue()) === "",
      );
      await product("INV_ENTRY_BATCH");
      await batch.selectOption("L-A");
      await entry.locator("[name=quantity]").fill("10");
      await page.setViewportSize({ width: 390, height: 844 });
      check(
        shell + " tracking field fits narrow viewport",
        await batch.evaluate(
          (e) => e.getBoundingClientRect().right <= innerWidth + 1,
        ),
      );
      await page.setViewportSize({ width: 1366, height: 950 });
      await page.screenshot({ path: out + "/" + shell + "-tracking.jpg" });
      await Promise.all([
        page.waitForResponse(
          (r) =>
            r.request().method() === "POST" &&
            new URL(r.url()).pathname.endsWith("/addItem"),
        ),
        entry.locator("[type=submit]").click(),
      ]);
      await page.waitForLoadState("networkidle");
      check(
        shell + " real form saves intended product, lot and quantity once",
        lines(transfer).length === 1 &&
          lines(transfer)[0].product_id === "INV_ENTRY_BATCH" &&
          lines(transfer)[0].batch_number === "L-A" &&
          Number(lines(transfer)[0].quantity) === 10,
      );
      await page.goto(`${base}/${shell}/zenith/Inventory/FindReceipt`, {
        waitUntil: "networkidle",
      });
      await page
        .getByRole("button", { name: /Receive Stock Directly/ })
        .click();
      const form = page.locator("#DirectReceiveForm");
      await form.waitFor({ state: "visible" });
      check(
        shell + " direct receipt keeps compact native form",
        (await form.locator(".zpe-direct-receipt").count()) === 1 &&
          (await form.locator(".zpe-grid").count()) === 0,
      );
      check(
        shell + " duplicate direct receipt heading removed",
        (await page
          .getByText("Receive Stock Directly (no purchase order)", {
            exact: true,
          })
          .count()) === 0,
      );
      if (shell === "qapps") {
        const warehouseSearch = form.getByRole("combobox", {
          name: "Store / Warehouse to receive into",
          exact: true,
        });
        await warehouseSearch.focus();
        check(
          "qapps warehouse focus has no inner underline",
          (await warehouseSearch.evaluate(
            (e) => getComputedStyle(e).borderBottomWidth,
          )) === "0px",
        );
      }
      const labels = await form
        .locator(
          shell === "apps"
            ? ".form-group:has(input) > label,.form-group:has(input) .control-label"
            : ".q-field .q-field__label",
        )
        .evaluateAll((es) =>
          es
            .map((e) => {
              const group = e.closest(".form-group,.q-field");
              const input = group?.querySelector(
                "input:not([type=hidden]),select",
              );
              return input
                ? {
                    text: e.textContent,
                    label: e.getBoundingClientRect().toJSON(),
                    input: input.getBoundingClientRect().toJSON(),
                  }
                : null;
            })
            .filter(Boolean),
        );
      check(
        shell + " form labels do not overlap inputs",
        labels.length >= 2 &&
          labels.every((x) => x.label.bottom <= x.input.top + 1),
        { labels },
      );
      const footer = await form
        .locator(".direct-receive-footer")
        .evaluate((e) => {
          const b = e.querySelector("button[type=submit]");
          return {
            right: e.getBoundingClientRect().right,
            button: b.getBoundingClientRect().toJSON(),
            gap: getComputedStyle(b.querySelector(".q-btn__content") || b).gap,
          };
        });
      check(
        shell + " receipt action has a padded aligned footer",
        footer.button.right <= footer.right + 1 &&
          footer.right - footer.button.right < 30 &&
          parseFloat(footer.gap) >= 8,
        { footer },
      );
      await page.setViewportSize({ width: 390, height: 844 });
      check(
        shell + " receiving form fits narrow screen",
        await form.evaluate(
          (e) => e.getBoundingClientRect().right <= innerWidth + 1,
        ),
      );
      await page.setViewportSize({ width: 1366, height: 950 });
      await page.screenshot({ path: out + "/" + shell + "-receiving.jpg" });
      const beforeReceipt = quantity("INV_ENTRY_PLAIN", "INV_ENTRY_DEST");
      await form
        .locator("select[name=productId]")
        .selectOption("INV_ENTRY_PLAIN");
      if (shell === "apps")
        await form
          .locator("select[name=facilityId]")
          .selectOption("INV_ENTRY_DEST");
      else {
        await form
          .getByRole("combobox", {
            name: "Store / Warehouse to receive into",
            exact: true,
          })
          .click();
        await page
          .getByRole("option", {
            name: "Disposable entry receiver",
            exact: true,
          })
          .click();
      }
      await form.locator("[name=quantityDiff]").fill("2");
      await Promise.all([
        page.waitForResponse(
          (r) =>
            r.request().method() === "POST" &&
            new URL(r.url()).pathname.endsWith("/receiveDirectStock"),
        ),
        form.locator("[type=submit]").click(),
      ]);
      await page.waitForLoadState("networkidle");
      check(
        shell +
          " direct receiving posts exactly two units to the chosen warehouse",
        quantity("INV_ENTRY_PLAIN", "INV_ENTRY_DEST") === beforeReceipt + 2,
      );
    }
    const receiptBefore = quantity("INV_ENTRY_PLAIN", "INV_ENTRY_DEST");
    for (const params of [
      { quantityDiff: "0", facilityId: "INV_ENTRY_DEST" },
      { quantityDiff: "2", facilityId: "POS_QA_B_FAC" },
    ]) {
      await a.post("FindReceipt", "receiveDirectStock", {
        productId: "INV_ENTRY_PLAIN",
        ...params,
      });
      check(
        "invalid direct receipt leaves quantities unchanged " +
          JSON.stringify(params),
        quantity("INV_ENTRY_PLAIN", "INV_ENTRY_DEST") === receiptBefore,
      );
    }
    await a.c.post(
      base + "/apps/zenith/Inventory/FindReceipt/receiveDirectStock",
      {
        form: {
          productId: "INV_ENTRY_PLAIN",
          facilityId: "INV_ENTRY_DEST",
          quantityDiff: "2",
        },
        maxRedirects: 0,
      },
    );
    check(
      "direct receipt without CSRF cannot post stock",
      quantity("INV_ENTRY_PLAIN", "INV_ENTRY_DEST") === receiptBefore,
    );
    fs.writeFileSync(
      out + "/preview.json",
      JSON.stringify({ batchTransfer: id, transfers: previews }, null, 2),
    );
    check("no browser script errors", browserErrors.length === 0, {
      browserErrors,
    });
    complete = true;
    console.log("TOTAL " + checks.length + " checks passed");
  } finally {
    fs.writeFileSync(
      out + "/report.json",
      JSON.stringify({ passed: complete, checks }, null, 2),
    );
    await browser?.close();
    await a?.c.dispose();
    await foreign?.c.dispose();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
