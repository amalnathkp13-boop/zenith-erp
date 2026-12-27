import assert from 'node:assert/strict';

// Read-only: Apply in the HR dashboard's "Date-wise" box must take the click and reload the dashboard on the chosen range.
export async function verifyHrDateRange(page, base, surface) {
  const path = `/${surface}/zenith/Hr/HrDashboard`;
  await page.goto(base + path, { waitUntil: 'networkidle2' });
  if (surface === 'qapps') await page.waitForFunction(() => document.documentElement.classList.contains('zq-nav-ready'));
  // Locator clicks wait for the shared shell to finish moving the control.
  await page.locator('details.zdash-dr > summary').click();
  await page.waitForSelector('.zdash-dr-apply', { visible: true });
  await page.$eval('form.zdash-dr-pop', form => { form.dashDate.value = '2026-12-01'; form.dashDateTo.value = '2026-12-31'; });
  // A card that lifts on hover drops its open box behind the cards below, and they take the click instead.
  await page.hover('.zdash-dr-apply');
  const lifted = await page.$eval('.zdash-dr-apply', apply => new Promise(resolve => {
    const card = apply.closest('.zenith-card'), end = performance.now() + 300; // the lift takes 150 ms
    (function frame() {
      if (getComputedStyle(card).transform !== 'none') resolve(true);
      else if (performance.now() > end) resolve(false);
      else requestAnimationFrame(frame);
    })();
  }));
  assert(!lifted, `/${surface} HR range card must stay still under the pointer`);
  await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle2' }), page.locator('.zdash-dr-apply').click()]);
  assert.equal(new URL(page.url()).pathname, path, `/${surface} HR range Apply must stay on the dashboard`);
  await page.waitForSelector('details.zdash-dr > summary.on', { visible: true });
  assert.match(await page.$eval('details.zdash-dr > summary', summary => summary.textContent), /2026-12-01 to 2026-12-31/,
    `/${surface} HR dashboard must show the chosen range`);
  console.log(`PASS HR dashboard Date-wise range on /${surface}`);
}
