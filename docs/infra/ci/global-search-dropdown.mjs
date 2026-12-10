import assert from 'node:assert/strict';

// Read-only navigation on the existing disposable staging session.
export async function verifyGlobalSearchDropdown(page, base, surface) {
  const input = surface === 'qapps' ? '#zq-search-input' : '#z-search-input';
  const results = surface === 'qapps' ? '#zq-search-results' : '#z-search-results';
  const isOpen = () => page.$eval(results, list => list.classList.contains('show') && getComputedStyle(list).display !== 'none');
  const links = () => page.$$eval(results + ' a', rows => rows.map(row => row.href));
  const query = async text => {
    await page.focus(input);
    await page.keyboard.down('Control'); await page.keyboard.press('A'); await page.keyboard.up('Control');
    await page.keyboard.press('Backspace');
    if (text) await page.keyboard.type(text);
    assert.equal(await page.$$eval(results + ' a.sel', rows => rows.length), 0, 'Editing clears selection');
  };
  const selected = async expected => {
    assert(await isOpen(), 'Arrow navigation must open the dropdown');
    const state = await page.$eval(results, (list, input) => {
      const rows = [...list.querySelectorAll('a')], active = rows.filter(row => row.classList.contains('sel'));
      const row = active[0], bounds = row?.getBoundingClientRect(), box = list.getBoundingClientRect();
      return { count: rows.length, selected: active.length, index: rows.indexOf(row),
        focus: document.activeElement === document.querySelector(input),
        highlight: row && getComputedStyle(row).backgroundColor,
        visible: bounds && bounds.top >= box.top && bounds.bottom <= box.bottom };
    }, input);
    assert.equal(state.selected, 1, JSON.stringify(state));
    assert.equal(state.index, expected < 0 ? state.count + expected : expected, JSON.stringify(state));
    assert(state.focus && state.visible, JSON.stringify(state));
    assert(state.highlight && !['transparent', 'rgba(0, 0, 0, 0)'].includes(state.highlight), 'Keyboard selection must be visibly highlighted: ' + JSON.stringify(state));
  };
  for (let cycle = 0; cycle < 20; cycle++) {
    await page.goto(`${base}/${surface}/zenith/${cycle % 2 ? 'sales/FindInvoice' : 'Dashboard'}`, { waitUntil: 'networkidle2' });
    await page.waitForSelector(input, { visible: true });
    await page.keyboard.down('Control'); await page.keyboard.press('K'); await page.keyboard.up('Control');
    assert(await page.$eval(input, field => document.activeElement === field), 'Ctrl+K focuses search');
    await query('');
    await page.keyboard.press('ArrowDown'); await selected(0);
    await page.keyboard.press('Escape');
    await page.focus(input);
    const closedUrl = page.url();
    await page.keyboard.press('Enter');
    assert.equal(page.url(), closedUrl, 'Closed search must not navigate to a stale result');
    await page.keyboard.press('ArrowUp'); await selected(-1);
    await query('in');
    const filtered = await links();
    assert(filtered.length > 1, 'The fixture must provide multiple filtered results');
    // Dismiss through the real outside-click listener while retaining keyboard focus.
    await page.evaluate(() => document.body.click());
    assert(!(await isOpen()), 'Outside click closes search');
    await page.keyboard.press('ArrowDown'); await selected(0);
    assert.equal(await page.$eval(input, field => field.value), 'in', 'Reopening preserves the query');
    assert.deepEqual(await links(), filtered, 'Reopening shows the same filtered results');
    await page.keyboard.press('ArrowDown'); await selected(1);
    await page.keyboard.press('ArrowUp'); await selected(0);
    await page.keyboard.press('ArrowUp'); await selected(-1);
    await page.keyboard.press('ArrowDown'); await selected(0);
    await query('__qa_no_module_match__');
    await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowUp');
    assert.equal((await links()).length, 0, 'Unmatched query has no navigable results');
    await query('invoice');
    const destinations = await links(), index = destinations.findIndex(href => href !== page.url());
    assert(index >= 0, 'An alternate invoice destination is required');
    for (let step = 0; step <= index; step++) await page.keyboard.press('ArrowDown');
    await selected(index);
    let navigations = 0;
    const onNavigation = frame => { if (frame === page.mainFrame()) navigations++; };
    page.on('framenavigated', onNavigation);
    try {
      await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle2' }), page.keyboard.press('Enter')]);
      assert.equal(page.url(), destinations[index]);
      assert(navigations <= 1, 'Enter must not navigate twice');
    } finally { page.off('framenavigated', onNavigation); }
  }
  await query('invoice');
  const destinations = await links(), index = destinations.findIndex(href => href !== page.url());
  assert(index >= 0, 'An alternate destination is required for mouse selection');
  const rows = await page.$$(results + ' a');
  await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle2' }), rows[index].click()]);
  assert.equal(page.url(), destinations[index], 'Mouse selection keeps its destination');
  console.log(`PASS global search dropdown /${surface}: 20 cycles, empty/filtered reopening, boundaries, stale Enter, Escape, no matches and navigation`);
}
