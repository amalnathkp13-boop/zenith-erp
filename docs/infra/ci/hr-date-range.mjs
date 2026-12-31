import assert from 'node:assert/strict';

// Read-only: Apply in the HR dashboard's Custom date box must take the click and reload the dashboard on the chosen range.
export async function verifyHrDateRange(page, base, surface) {
  const path = `/${surface}/zenith/Hr/HrDashboard`;
  await page.goto(base + path, { waitUntil: 'networkidle2' });
  if (surface === 'qapps') await page.waitForFunction(() => document.documentElement.classList.contains('zq-nav-ready'));
  // Locator clicks wait for the shared shell to finish moving the control.
  await page.locator('details.z-period-custom > summary').click();
  await page.waitForSelector('.z-period-custom button', { visible: true });
  // A finished month: a range that ends today can be This Month, and then the bar marks that instead of Custom.
  await page.$eval('details.z-period-custom form', form => { form.dashDate.value = '2026-11-01'; form.dashDateTo.value = '2026-11-30'; });
  // A card that lifts on hover drops its open box behind the cards below, and they take the click instead. No card is fine.
  await page.hover('.z-period-custom button');
  const lifted = await page.$eval('.z-period-custom button', apply => new Promise(resolve => {
    const card = apply.closest('.zenith-card') || apply, end = performance.now() + 300; // the lift takes 150 ms
    (function frame() {
      if (getComputedStyle(card).transform !== 'none') resolve(true);
      else if (performance.now() > end) resolve(false);
      else requestAnimationFrame(frame);
    })();
  }));
  assert(!lifted, `/${surface} HR range card must stay still under the pointer`);
  await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle2' }), page.locator('.z-period-custom button').click()]);
  assert.equal(new URL(page.url()).pathname, path, `/${surface} HR range Apply must stay on the dashboard`);
  await page.waitForSelector('details.z-period-custom > summary[aria-current]', { visible: true });
  assert.match(await page.$eval('details.z-period-custom > summary', summary => summary.textContent), /1 Nov 2026 to 30 Nov 2026/,
    `/${surface} HR dashboard must show the chosen range`);
  console.log(`PASS HR dashboard Custom range on /${surface}`);
}
