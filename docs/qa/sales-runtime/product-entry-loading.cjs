// A streamed form must not initialize against its incomplete catalog-only chunk.
const path = require('node:path');
module.exports = async function checkProductEntryLoading(context, check) {
    const page = await context.newPage();
    try {
        await page.setContent('<form><fieldset class="zpe-form" data-currency="INR"><section class="zpe-catalog"><select class="zpe-source" name="productId"><option value="">Choose a product</option><option value="QA_PRODUCT">QA product</option></select><div class="zpe-picker"></div></section></fieldset></form>');
        await page.addScriptTag({ path: path.resolve(__dirname, '../../../component/zenith-erp-app/screen/zenithstatic/js/product-entry.js') });
        check('product entry waits for the complete streamed form', await page.locator('.zpe-form').getAttribute('data-ready') === null);
        await page.locator('.zpe-form').evaluate(entry => entry.insertAdjacentHTML('beforeend', '<section class="zpe-entry"><h3 data-selected-name>Select a product</h3><p class="zpe-price-status"></p><input name="quantity" value="1"><input name="amount"><details><summary>More options</summary><input name="description"></details><button type="submit">Add item</button><button type="button" data-custom-item>Custom item</button></section><span hidden data-product-entry-end></span>'));
        await page.locator('.zpe-form[data-ready="true"]').waitFor();
        await page.getByRole('button', { name: 'Custom item', exact: true }).click();
        check('streamed custom item handler opens Description', await page.locator('[name=description]').isVisible());
        check('streamed custom item handler updates the selection', await page.locator('[data-selected-name]').innerText() === 'Custom item');
    } finally {
        await page.close();
    }
};
