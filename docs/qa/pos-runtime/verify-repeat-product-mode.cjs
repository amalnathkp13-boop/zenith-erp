// Run against a disposable, empty POS cart. The real UI and ajaxCart transition are used.
const assert = require('node:assert/strict');

module.exports = async ({a, base, sessionId, transactionId, productId, otherProductId, shell = 'apps'}) => {
  const page = await a.c.newPage();
  page.setDefaultTimeout(30000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const endpoint = base + '/' + shell + '/zenith/pos/Terminal';
  const row = id => page.locator(`.pos-cart tr[data-pos-product="${id}"]`);
  const saved = action => page.waitForResponse(response => response.url().endsWith('/ajaxCart') &&
    new URLSearchParams(response.request().postData()).get('action') === action);
  const add = async id => {
    await page.locator('#cartInlineSearch').fill(id);
    const response = saved('addItem');
    await page.locator(`#cartSearchDropdown .cart-dd-item[data-pid="${id}"]`).click();
    const cart = await (await response).json();
    assert.equal(cart.success, true, JSON.stringify(cart));
    return cart;
  };
  const mode = async value => {
    const response = saved('setItemMode');
    await row(productId).locator('.aj-mode').selectOption(value);
    const cart = await (await response).json();
    assert.equal(cart.success, true);
    const price = Number(cart.items.find(item => item.pid === productId).price);
    await page.waitForFunction(([id, mode, price]) => {
      const row = document.querySelector(`.pos-cart tr[data-pos-product="${id}"]`);
      return row?.querySelector('.aj-mode')?.value === mode && Number(row.querySelector('.aj-p')?.value) === price;
    }, [productId, value, price]);
  };
  const verify = (cart, qty, mode, price) => {
    const lines = cart.items.filter(item => item.pid === productId);
    assert.equal(lines.length, 1, 'repeat additions retain one product line');
    assert.equal(Number(lines[0].qty), qty);
    assert.equal(lines[0].mode, mode);
    assert.equal(Number(lines[0].price), price);
    return lines[0];
  };
  try {
    await page.goto(endpoint + `?sessionId=${sessionId}&transactionId=${transactionId}&salesModeId=RETAIL&taxOn=N`, {waitUntil:'domcontentloaded'});
    await page.waitForFunction(() => document.getElementById('cartInlineAddForm')?.dataset.posEngineBound);
    const menu = page.locator('.pos-header .nb-modes');
    const toggle = menu.locator('summary');
    await toggle.click();
    assert.equal(await menu.evaluate(node => node.open), true);
    await menu.getByText('Sales mode', {exact:true}).click();
    assert.equal(await menu.evaluate(node => node.open), true, 'menu contents remain usable');
    await page.getByRole('heading', {name:/Bill Items/}).click();
    assert.equal(await menu.evaluate(node => node.open), false, 'clicking elsewhere closes Modes');
    await toggle.click();
    await page.locator('#cartInlineSearch').click();
    assert.equal(await menu.evaluate(node => node.open), false, 'another control closes Modes');
    await toggle.click();
    await toggle.click();
    assert.equal(await menu.evaluate(node => node.open), false, 'Modes still toggles normally');
    let cart = await add(productId);
    const seq = cart.items[0].seq;
    await mode('WHOLESALE');
    const wholesalePrice = Number(await row(productId).locator('.aj-p').inputValue());
    cart = await add(productId);
    assert.equal(verify(cart, 2, 'WHOLESALE', wholesalePrice).seq, seq, 'same line identity');
    assert.equal(await row(productId).count(), 1, 'no optimistic duplicate remains');
    assert.equal(await page.locator('#cartInlineAddForm [name=salesModeId]').inputValue(), 'RETAIL');
    cart = await add(otherProductId);
    assert.equal(cart.items.find(item => item.pid === otherProductId).mode, 'RETAIL', 'other products use the bill default');
    cart = await add(productId);
    verify(cart, 3, 'WHOLESALE', wholesalePrice);

    // A repeat scan can arrive while the row-mode request is still in flight.
    let release, entered;
    const gate = new Promise(resolve => { release = resolve; });
    const started = new Promise(resolve => { entered = resolve; });
    await page.route('**/ajaxCart', async route => {
      if (new URLSearchParams(route.request().postData()).get('action') === 'setItemMode') {
        entered(); await gate;
      }
      await route.continue();
    });
    await row(productId).locator('.aj-mode').selectOption('RETAIL');
    await started;
    await page.locator('#cartInlineSearch').fill(productId);
    await page.locator(`#cartSearchDropdown .cart-dd-item[data-pid="${productId}"]`).click();
    assert.equal(await row(productId).count(), 1, 'in-flight mode edit does not create a second row');
    const added = saved('addItem');
    release();
    cart = await (await added).json();
    assert.equal(cart.success, true);
    const retailPrice = Number(cart.items.find(item => item.pid === productId).price);
    verify(cart, 4, 'RETAIL', retailPrice);
    await page.unroute('**/ajaxCart');

    await mode('WHOLESALE');
    const manualPrice = wholesalePrice + 0.25;
    const priceSaved = saved('updatePrice');
    await row(productId).locator('.aj-p').fill(String(manualPrice));
    assert.equal((await (await priceSaved).json()).success, true);
    cart = await add(productId);
    verify(cart, 5, 'WHOLESALE', manualPrice);
    assert.equal(errors.length, 0, errors.join('\n'));
    console.log('PASS Modes outside-click dismissal and toggle, repeat-product line identity, retained mode/rate, default for other products, in-flight mode edit and manual rate.');
  } finally {
    await page.close();
  }
};
