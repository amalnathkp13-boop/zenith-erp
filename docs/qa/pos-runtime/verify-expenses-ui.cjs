// Called by the disposable POS runner only. Never target a live database or tenant.
const path = require('node:path');
module.exports = async function ({a, foreign, base, check, q, post, out}) {
    if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(base)) throw Error('Loopback runtime required');
    const prefix = 'POS_QA_EXPENSE_UI_';
    const quote = value => "'" + String(value).replace(/'/g, "''") + "'";
    const page = await a.c.newPage();
    const route = shell => `${base}/${shell}/zenith/pos/Expenses/ExpenseEntry`;
    const ids = [];
    const pageErrors = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    let budget;
    try {
        check('expense UI fixture starts clean', Number(q(`SELECT count(*) AS n FROM pos_expense WHERE description LIKE '${prefix}%'`)[0].n) === 0);
        await page.goto(route('apps'));
        const fromDate = await page.locator('#ExpFilter_filterDate').inputValue();
        const thruDate = await page.locator('#ExpFilter_filterThruDate').inputValue();
        const initialMonth = Number((await page.locator('.pos-expenses-kpi').nth(1).locator('strong').innerText()).replace(/[^0-9.-]/g, ''));
        budget = await page.locator('#SetBudgetForm [name=budgetInput]').inputValue();
        const category = q("SELECT category_id FROM pos_expense_category WHERE is_active='Y' ORDER BY category_id LIMIT 1")[0].category_id;
        for (let index = 0; index < 26; index++) {
            const description = prefix + String(index).padStart(2, '0');
            const result = await post('Expenses/ExpenseEntry', 'createExpense', {
                expenseDate: fromDate + ' 00:00:00', categoryId: category,
                description, referenceNumber: description, paymentMethod: 'UPI', amount: String(index + 1)
            });
            const rows = q(`SELECT expense_id FROM pos_expense WHERE organization_party_id='POS_QA_A' AND description=${quote(description)}`);
            ids.push(...rows.map(row => row.expense_id));
            check('expense UI fixture uses guarded create: ' + index, result.status() < 400 && rows.length === 1);
        }
        const rejected = await post('Expenses/ExpenseEntry', 'deleteExpense', {expenseId: ids[0]}, foreign);
        check('expense UI retains cross-organization deletion denial', rejected.status() === 403 && Number(q(`SELECT count(*) AS n FROM pos_expense WHERE expense_id=${quote(ids[0])}`)[0].n) === 1);
        for (const shell of ['apps', 'qapps']) {
            const query = new URLSearchParams({searchText: prefix, filterDate: fromDate, filterThruDate: thruDate, filterCategoryId: category, expenseSort: 'amount-desc'});
            await page.goto(route(shell) + '?' + query);
            await page.locator('.pos-expenses-transactions :is(table, .table)').waitFor();
            check(shell + ' expense cards are compact and honest about unsupported approvals', await page.locator('.pos-expenses-kpi').count() === 4 && await page.locator('#ExpFilter_status').isDisabled());
            const currentMonth = Number((await page.locator('.pos-expenses-kpi').nth(1).locator('strong').innerText()).replace(/[^0-9.-]/g, ''));
            check(shell + ' month total includes expenses at the first-day midnight boundary', currentMonth === initialMonth + 351);
            check(shell + ' expenses paginate the filtered records', await page.locator('.pos-expenses-transactions :is(tbody tr, .tbody > .tr)').count() === 25 && (await page.locator('.pos-expenses-pagination').innerText()).includes('Page 1 of 2'));
            check(shell + ' expense amount sorting is applied before pagination', (await page.locator('.pos-expenses-transactions :is(tbody tr, .tbody > .tr)').first().innerText()).includes(prefix + '25'));
            const exportUrl = new URL(await page.getByRole('link', {name: 'Export Report', exact: true}).getAttribute('href'), base);
            const exported = await a.c.request.get(exportUrl.toString());
            const csv = await exported.text();
            check(shell + ' expense export retains the whole filtered set, not just one page', exported.status() === 200 && csv.split('\n').filter(line => line.includes(prefix)).length === 26 && exportUrl.searchParams.get('filterCategoryId') === category && exportUrl.searchParams.get('searchText') === prefix);
            await page.getByRole('link', {name: 'Next', exact: true}).click();
            await page.getByText('Page 2 of 2', {exact: true}).waitFor();
            check(shell + ' second expense page has no dropped or duplicate rows', await page.locator('.pos-expenses-transactions :is(tbody tr, .tbody > .tr)').count() === 1 && (await page.locator('.pos-expenses-transactions :is(tbody, .tbody)').innerText()).includes(prefix + '00'));
            const view = page.locator('.pos-expenses-action:not(.pos-expenses-delete)').first();
            check(shell + ' expense icons retain accessible text', (await view.textContent()).includes('View expense'));
            await view.click();
            await page.locator('.pos-expenses-detail').waitFor();
            check(shell + ' expense record details are reachable', (await page.locator('.pos-expenses-detail').innerText()).includes(prefix + '00'));
            await page.getByRole('link', {name: 'Close details', exact: true}).click();
            await page.locator('.pos-expenses-tabs').getByRole('link', {name: 'Analytics', exact: true}).click();
            await page.getByText('Avg. Daily Expense', {exact: true}).waitFor();
            check(shell + ' analytics retain metrics and charts outside Transactions', await page.locator('.pos-expenses-transactions').count() === 0 && await page.getByText('Expenses Overview', {exact: true}).isVisible() && await page.getByText('Expense Trend', {exact: true}).isVisible());
            await page.setViewportSize({width:390,height:844});
            check(shell + ' expense analytics avoid mobile page overflow', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2));
            await page.screenshot({path:path.join(out, `${shell}-expenses-analytics-mobile.png`),fullPage:true});
            await page.setViewportSize({width:1366,height:900});
            await page.locator('.pos-expenses-tabs').getByRole('link', {name: 'Budgets', exact: true}).click();
            await page.locator('#BudgetDetailsForm').waitFor();
            await page.locator('#BudgetDetailsForm [name=budgetInput]').fill('1000');
            const savedBudget = page.waitForResponse(response => response.url().includes('/setBudget') && response.request().method() === 'POST');
            await page.locator('#BudgetDetailsForm').getByRole('button', {name: 'Save Budget', exact: true}).click();
            check(shell + ' budgets submit through the existing preference transition', (await savedBudget).status() < 400);
            await page.goto(route(shell) + '?expenseTab=budgets&' + query);
            check(shell + ' budget changes persist after refresh', await page.locator('#BudgetDetailsForm [name=budgetInput]').inputValue() === '1000');
            await page.locator('.pos-expenses-tabs').getByRole('link', {name: 'Transactions', exact: true}).click();
            await page.locator('.pos-expenses-transactions').waitFor();
            check(shell + ' switching expense tabs retains combined criteria', await page.locator('#ExpFilter_searchText').inputValue() === prefix && await page.locator('#ExpFilter_filterCategoryId').inputValue() === category && await page.locator('#ExpFilter_filterDate').inputValue() === fromDate);
            await page.setViewportSize({width: 1366, height: 900});
            const tableTop = await page.locator('.pos-expenses-transactions').evaluate(el => el.getBoundingClientRect().top);
            check(shell + ' transaction heading is above the desktop fold', tableTop < 780);
            await page.screenshot({path: path.join(out, `${shell}-expenses-desktop.png`), fullPage: true});
            for (const width of [768, 390]) {
                await page.setViewportSize({width, height: 844});
                check(shell + ' expenses avoid page overflow at width ' + width, await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2));
            }
            await page.screenshot({path: path.join(out, `${shell}-expenses-mobile.png`), fullPage: true});
            await page.setViewportSize({width: 1366, height: 900});
            query.set('searchText', prefix + 'NO_MATCH');
            await page.goto(route(shell) + '?' + query);
            await page.getByText('No expenses match these filters. Adjust your search or clear the filters.', {exact: true}).waitFor();
            check(shell + ' expenses have an explicit empty result state', await page.locator('.pos-expenses-transactions :is(tbody tr, .tbody > .tr)').count() === 0);
            await page.getByRole('link', {name: 'Clear', exact: true}).click();
            await page.waitForFunction(() => document.querySelector('#ExpFilter_searchText')?.value === '' && document.querySelector('#ExpFilter_filterCategoryId')?.value === '');
            check(shell + ' Clear restores default expense criteria', await page.locator('#ExpFilter_searchText').inputValue() === '' && await page.locator('#ExpFilter_filterCategoryId').inputValue() === '');

            const nativeDescription = prefix + 'NATIVE_' + shell;
            const attempt = {description: nativeDescription, amount: '12', categoryId: category, paymentMethod: 'Cash', expenseDate: fromDate + ' 00:00:00'};
            await a.c.request.get(route(shell) + '/createExpense?' + new URLSearchParams(attempt));
            check(shell + ' expense creation still rejects GET', q(`SELECT expense_id FROM pos_expense WHERE description=${quote(nativeDescription)}`).length === 0);
            const noCsrf = await a.c.request.post(route(shell) + '/createExpense', {form: attempt, maxRedirects: 0});
            check(shell + ' expense creation still requires CSRF', [401, 403].includes(noCsrf.status()) && /session token|csrf/i.test(await noCsrf.text()) && q(`SELECT expense_id FROM pos_expense WHERE description=${quote(nativeDescription)}`).length === 0, {status: noCsrf.status()});
            await page.getByRole('button', {name: '+ New Expense', exact: true}).click();
            const form = page.locator('#AddExpense');
            await form.waitFor({state: 'visible'});
            // fill() accepts visible inputs while Quasar is still opening; click waits for stable geometry.
            await form.locator('[name=amount]').click();
            const nativeCategory = await form.locator('[name=categoryId]').inputValue();
            await form.locator('[name=amount]').fill('12');
            await form.locator('[name=description]').fill(nativeDescription);
            await form.locator('[name=referenceNumber]').fill(nativeDescription);
            const savedExpense = page.waitForResponse(response => response.url().includes('/createExpense') && response.request().method() === 'POST');
            await form.locator('[name=submitBtn]').click();
            const savedStatus = (await savedExpense).status();
            const nativeRows = q(`SELECT expense_id, amount, category_id, payment_method, reference_number, organization_party_id FROM pos_expense WHERE description=${quote(nativeDescription)}`);
            ids.push(...nativeRows.map(row => row.expense_id));
            check(shell + ' native dialog saves one correctly scoped expense', savedStatus < 400 && nativeRows.length === 1 && Number(nativeRows[0].amount) === 12 && nativeRows[0].category_id === nativeCategory && nativeRows[0].payment_method === 'Cash' && nativeRows[0].reference_number === nativeDescription && nativeRows[0].organization_party_id === 'POS_QA_A', {savedStatus, nativeRows});
            await form.waitFor({state: 'hidden'});
            await page.getByRole('button', {name: '+ New Expense', exact: true}).click();
            await form.waitFor({state: 'visible'});
            await form.locator('[name=amount]').click();
            await form.locator('[name=amount]').fill('0');
            await form.locator('[name=description]').fill(nativeDescription + '_ZERO');
            const invalidExpense = page.waitForResponse(response => response.url().includes('/createExpense') && response.request().method() === 'POST');
            await form.locator('[name=submitBtn]').click();
            await invalidExpense;
            check(shell + ' native dialog rejects zero amounts', q(`SELECT expense_id FROM pos_expense WHERE description=${quote(nativeDescription + '_ZERO')}`).length === 0);
            await post('Expenses/ExpenseEntry', 'deleteExpense', {expenseId: nativeRows[0].expense_id});
            check(shell + ' native dialog fixture is removed', q(`SELECT expense_id FROM pos_expense WHERE expense_id=${quote(nativeRows[0].expense_id)}`).length === 0);
        }
        await post('Expenses/ExpenseEntry', 'setBudget', {budgetInput: '1000'});
        await page.goto(route('apps') + '?expenseTab=budgets');
        check('expense budget updates retain the existing form value', await page.locator('#BudgetDetailsForm [name=budgetInput]').inputValue() === '1000');
        const balance = new Intl.NumberFormat('en-IN', {minimumFractionDigits: 2, maximumFractionDigits: 2}).format(1000 - initialMonth - 351);
        check('expense budget balance subtracts actual monthly expenses', (await page.locator('.pos-expenses-budget-panel').innerText()).includes('Remaining: ₹' + balance));
    } catch (error) {
        await page.screenshot({path: path.join(out, 'expenses-failure.png'), fullPage: true});
        throw error;
    } finally {
        if (budget !== undefined) await post('Expenses/ExpenseEntry', 'setBudget', {budgetInput: budget});
        for (const expenseId of ids) {
            if (Number(q(`SELECT count(*) AS n FROM pos_expense WHERE expense_id=${quote(expenseId)}`)[0].n)) {
                await post('Expenses/ExpenseEntry', 'deleteExpense', {expenseId});
            }
        }
        await page.close();
        check('expense UI fixtures leave no expense records behind', Number(q(`SELECT count(*) AS n FROM pos_expense WHERE description LIKE '${prefix}%'`)[0].n) === 0);
        check('expense UI has no new browser exceptions', pageErrors.length === 0, {pageErrors});
    }
};
