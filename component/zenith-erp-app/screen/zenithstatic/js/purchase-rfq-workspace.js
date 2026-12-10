(() => {
    'use strict';

    function mount(root) {
        const clock = root.querySelector('[data-rfq-clock]');
        const time = new Intl.DateTimeFormat('en-IN', { timeStyle: 'medium', timeZone: root.dataset.zone });
        const tick = () => { clock.textContent = time.format(new Date()); };
        tick();
        const timer = setInterval(tick, 1000);
        const form = root.querySelector('form');
        if (!form) return () => clearInterval(timer);

        const lines = form.querySelector('[data-rfq-lines]');
        const alert = form.querySelector('[data-rfq-alert]');
        const search = form.querySelector('[data-rfq-search]');
        const results = form.querySelector('#zrfq-products');
        const matches = results.querySelector('[data-product-matches]');
        const matchCount = results.querySelector('[data-rfq-matches]');
        const save = form.querySelector('[type="submit"]');
        const clear = form.querySelector('[data-act="clear"]');
        const dialog = root.querySelector('[data-rfq-dialog]');
        const dialogBody = root.querySelector('[data-rfq-dialog-body]');
        const vendorSelect = form.querySelector('[data-rfq-vendor-select]');
        const vendorList = form.querySelector('[data-rfq-vendors]');
        const store = form.querySelector('[data-rfq-store]');
        const stock = form.querySelector('[data-rfq-stock]');
        const groups = form.querySelector('[data-rfq-groups]');
        const action = name => form.querySelector(`[data-act="${name}"]`);
        const org = form.elements.organizationPartyId.value;
        const token = form.elements.moquiSessionToken.value;
        const vendors = new Map(Array.from(vendorSelect.options).filter(option => option.value)
            .map(option => [option.value, { id: option.value, ...option.dataset }]));
        let state = JSON.parse(root.dataset.state);
        let attemptedRecipients = new Set();
        let recipients = new Map(), focusedVendor = '', dirty = false;
        let terms, itemRequest;
        let request, debounce, busy = false, selected = 0, group = '', printFormat = 'a4';
        let detailRow;
        const dateFormat = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' });
        const date = value => value ? dateFormat.format(new Date(`${value}T12:00:00`)) : '—';
        const html = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[char]);
        const selectedVendors = () => Array.from(recipients, ([id, sent]) => ({ id, sent, attempted: attemptedRecipients.has(id), ...(vendors.get(id) || { name: 'Unavailable vendor' }) }));
        const field = (row, name) => row.querySelector(`[data-field="${name}"]`);
        const validValue = (row, name) => {
            const input = field(row, name);
            return input.validity.valid ? input.value : '';
        };
        const number = value => typeof value === 'string' && /e/i.test(value)
            ? Number(value).toLocaleString('en-US', { useGrouping:false, maximumFractionDigits:6 }) : String(value ?? '');
        const scaled = (value, places) => {
            const parts = /^(\d*)(?:\.(\d*))?$/.exec(number(value));
            if (!parts) return 0n;
            return BigInt((parts[1] || '0') + (parts[2] || '').padEnd(places, '0').slice(0, places));
        };
        const round = (amount, divisor) => (amount + divisor / 2n) / divisor;
        const quantityScale = 1000000n;
        const bases = { buying:'Buying price list', catalog:'Catalog estimate', manual:'Manual estimate' };
        const statusLabels = { RfqDraft:'Draft', RfqSent:'Sent to vendors', RfqClosed:'Closed', RfqCancelled:'Cancelled' };
        let money;

        function formatAmount(cents) {
            return money.formatToParts(cents / 100n)
                .map(part => part.type === 'fraction' ? String(cents % 100n).padStart(2, '0') : part.value).join('');
        }

        function estimate(quantity, rate, discountPercent, gst) {
            const gross = round(scaled(quantity, 6) * scaled(rate, 2), quantityScale);
            const discount = round(gross * scaled(discountPercent, 2), 10000n);
            const tax = terms.includeEstimateGst ? round((gross - discount) * scaled(gst, 2), 10000n) : 0n;
            return { gross, discount, tax, total:gross - discount + (terms.reverseCharge ? 0n : tax) };
        }

        function refreshEstimates() {
            const regions = selectedVendors().map(vendor => state.vendorRegions?.[vendor.id]);
            const hasRegions = state.buyerRegion && regions.length && regions.every(Boolean);
            const intrastate = !terms.reverseCharge && hasRegions && regions.every(region => region === state.buyerRegion);
            const interstate = !terms.reverseCharge && hasRegions && regions.every(region => region !== state.buyerRegion);
            let subtotal = 0n, discounts = 0n, taxes = 0n, centralTax = 0n, missing = 0;
            for (const row of lines.rows) {
                const rate = validValue(row, 'estimatedUnitAmount');
                const gst = validValue(row, 'estimatedGstRate');
                const { gross, discount, tax, total } = estimate(validValue(row, 'quantity'), rate, validValue(row, 'estimatedDiscountPercent'), gst);
                subtotal += gross;
                discounts += discount;
                taxes += tax;
                if (intrastate) centralTax += round(tax, 2n);
                if (rate === '' || (terms.includeEstimateGst && gst === '')) missing++;
                row.querySelector('[data-rfq-line-total]').textContent = rate === '' ? '—' : formatAmount(total);
                const basis = row.querySelector('[data-rfq-basis]');
                basis.textContent = rate === '' ? 'Rate pending' : bases[field(row, 'estimatePriceSource').value] || bases.manual;
            }
            const count = lines.rows.length;
            form.querySelector('[data-rfq-subtotal-label]').textContent = `Subtotal (${count} ${count === 1 ? 'item' : 'items'})`;
            form.querySelector('[data-rfq-discount]').hidden = discounts === 0n;
            form.querySelector('[data-rfq-tax-label]').textContent = terms.reverseCharge ? 'Estimated reverse-charge GST' :
                intrastate ? 'CGST' : interstate ? 'IGST' : 'Estimated GST';
            form.querySelector('[data-rfq-tax]').hidden = !terms.includeEstimateGst;
            form.querySelector('[data-rfq-sgst]').hidden = !terms.includeEstimateGst || !intrastate;
            const amounts = { subtotal, discount:discounts, tax:intrastate ? centralTax : taxes, sgst:taxes - centralTax,
                total:subtotal - discounts + (terms.reverseCharge ? 0n : taxes) };
            for (const value of form.querySelectorAll('[data-rfq-money]')) {
                value.textContent = (value.dataset.rfqMoney === 'discount' ? '−' : '') + formatAmount(amounts[value.dataset.rfqMoney]);
            }
            form.querySelector('[data-rfq-estimate-note]').textContent = missing
                ? `${missing} ${missing === 1 ? 'item has' : 'items have'} a missing rate or GST` : 'Vendor pricing pending';
        }

        function showError(message) {
            alert.textContent = message;
            alert.hidden = !message;
        }

        function updateActions() {
            const count = lines.rows.length;
            const editable = !state.locked && !busy;
            save.disabled = !editable;
            clear.disabled = !editable || !count;
            action('print').disabled = busy || !count;
            action('share').disabled = busy || !count;
            action('send').disabled = busy || !count || !recipients.size || state.status !== 'RfqDraft';
            vendorSelect.disabled = !editable || recipients.size >= 25;
            root.querySelectorAll('[data-act="custom"], [data-act="remove"], [data-field], [name="description"], [name="closingDate"], [name="requiredByDate"]').forEach(field => {
                field.disabled = !editable;
            });
            form.querySelector('.rfq-workspace-search').hidden = state.locked;
            root.querySelector('[data-dirty]').textContent = busy ? 'Working…' :
                state.status === 'RfqSent' ? 'Sent to vendors' : state.locked ? 'Delivery started' : dirty || !state.id ? 'Unsaved draft' : 'Saved';
        }

        function renderVendors() {
            const selectedVendorsList = selectedVendors();
            if (!recipients.has(focusedVendor)) focusedVendor = selectedVendorsList[0]?.id || '';
            vendorList.innerHTML = selectedVendorsList.map(vendor => `<div class="zrfq-vendor-chip">
                <button type="button" data-vendor-detail="${html(vendor.id)}" aria-pressed="${vendor.id === focusedVendor}">${html(vendor.name)}${vendor.sent ? ' · Sent' : vendor.attempted ? ' · Check delivery' : ''}</button>
                ${state.locked ? '' : `<button type="button" data-remove-vendor="${html(vendor.id)}" aria-label="Remove ${html(vendor.name)}">×</button>`}</div>`).join('');
            for (const option of vendorSelect.options) option.disabled = recipients.has(option.value);
            const contact = form.querySelector('[data-rfq-contact]');
            contact.hidden = !focusedVendor;
            for (const field of contact.querySelectorAll('[data-contact]')) field.value = vendors.get(focusedVendor)?.[field.dataset.contact] || '';
            form.querySelector('[data-rfq-vendor-count]').textContent = `${recipients.size} ${recipients.size === 1 ? 'vendor' : 'vendors'}`;
            refreshEstimates();
            updateActions();
        }

        function markDirty() {
            dirty = true;
            updateActions();
        }

        function refreshLines() {
            const count = lines.rows.length;
            Array.from(lines.rows).forEach((row, index) => {
                row.querySelector('[data-rfq-number]').textContent = index + 1;
            });
            root.querySelectorAll('[data-rfq-count]').forEach(badge => { badge.textContent = count; });
            form.querySelector('[data-rfq-empty]').hidden = count > 0;
            refreshEstimates();
            updateActions();
        }

        function closeResults() {
            clearTimeout(debounce);
            request?.abort();
            results.hidden = true;
        }

        function makeRow(item) {
            const row = root.querySelector('[data-rfq-row]').cloneNode(true);
            row.removeAttribute('data-rfq-row');
            row.dataset.id = item.id || '';
            row.dataset.productId = item.productId || '';
            row.dataset.productName = item.name || '';
            row.dataset.productCode = item.code || '';
            for (const input of row.querySelectorAll('[data-field]')) input.value = item[input.dataset.field] ?? '';
            row.querySelector('[data-rfq-product]').textContent = item.name || item.description || 'Custom item';
            row.querySelector('[data-rfq-unit]').textContent = item.unitLabel || '—';
            return row;
        }

        function addItem(product) {
            if (state.locked || busy) return;
            const existing = product && Array.from(lines.rows).find(row => row.dataset.productId === product.id);
            if (!existing && lines.rows.length >= 200) {
                showError('An RFQ can contain up to 200 lines.');
                closeResults();
                return;
            }
            search.value = '';
            closeResults();
            showError('');
            if (existing) {
                const quantity = field(existing, 'quantity');
                const units = scaled(validValue(existing, 'quantity'), 6) + quantityScale;
                const whole = units / quantityScale;
                const fraction = (units % quantityScale).toString().padStart(6, '0').replace(/0+$/, '');
                quantity.value = fraction ? `${whole}.${fraction}` : String(whole);
                refreshEstimates();
                markDirty();
                quantity.select();
                return;
            }
            const row = makeRow({ productId:product?.id, code:product?.code, name:product?.name, description:product?.name,
                quantity:'1', uomId:product?.uom, unitLabel:product?.unit, productTaxCode:product?.taxCode,
                estimatedUnitAmount:product?.rate, estimatedGstRate:product?.gstRate, estimatedDiscountPercent:0, estimatePriceSource:product?.basis });
            if (!product) {
                showItemDetails(row);
                return;
            }
            lines.append(row);
            refreshLines();
            markDirty();
            field(row, 'quantity').select();
        }

        const productButtons = () => Array.from(matches.querySelectorAll('button'));
        function selectResult(index, scroll = false) {
            const buttons = productButtons();
            if (!buttons.length) return;
            selected = Math.max(0, Math.min(index, buttons.length - 1));
            buttons.forEach((button, position) => button.closest('.rfq-workspace-product-result').setAttribute('aria-selected', String(position === selected)));
            if (scroll) buttons[selected].scrollIntoView({ block: 'nearest' });
        }

        async function findProducts() {
            request?.abort();
            const controller = new AbortController();
            request = controller;
            const params = new URLSearchParams({ term: search.value, organizationPartyId: org, rfqId:state.id || '', group, store:store.value, stock:stock.value });
            matchCount.textContent = '';
            matches.textContent = 'Searching…';
            results.hidden = false;
            try {
                const response = await fetch(`${root.dataset.endpoint}/findProducts?${params}`, { signal: controller.signal });
                if (!response.ok) throw new Error();
                const products = await response.json();
                if (controller.signal.aborted) return;
                matches.innerHTML = products.map(product => {
                    const availability = product.service ? 'Service · No stock' : product.stock == null ? 'Stock not tracked' : product.stock <= 0 ? 'Out of stock' :
                        `${product.stock <= product.reorder ? 'Low stock ·' : 'Available'} ${product.stock} ${product.unit}`;
                    const tone = product.stock == null ? '' : product.stock <= 0 ? 'zero' : product.stock <= product.reorder ? 'low' : '';
                    const unit = product.unit ? `/ ${product.unit}` : '';
                    const tax = product.gstRate == null ? 'GST unavailable' : `GST ${product.gstRate}%`;
                    return `<div class="rfq-workspace-product-result"><div><h3>${html(product.name)}</h3><small>${html([product.code, product.group].filter(Boolean).join(' · '))}</small></div>
                        <div class="rfq-workspace-result-stock ${tone}">${html(availability)}</div>
                        <div class="rfq-workspace-result-price">${product.rate == null ? 'Rate pending' : formatAmount(scaled(product.rate, 2))}<small>${html([unit, tax].filter(Boolean).join(' · '))}</small></div>
                        <button type="button" class="rfq-workspace-result-add" aria-label="Add ${html(product.name)}">+</button></div>`;
                }).join('') || '<div class="rfq-workspace-result-none">No matching products.</div>';
                productButtons().forEach((button, index) => {
                    button.closest('.rfq-workspace-product-result').addEventListener('click', () => addItem(products[index]));
                });
                matchCount.textContent = `${products.length} ${products.length === 1 ? 'product' : 'products'}`;
                selectResult(0);
            } catch {
                if (!controller.signal.aborted) matches.textContent = 'Product search is unavailable. Try again.';
            }
        }

        search.addEventListener('focus', findProducts);
        search.addEventListener('input', () => {
            clearTimeout(debounce);
            request?.abort();
            matches.textContent = 'Searching…';
            debounce = setTimeout(findProducts, 150);
        });
        search.addEventListener('keydown', event => {
            if (!['ArrowDown', 'ArrowUp', 'Enter', 'Escape'].includes(event.key)) return;
            event.preventDefault();
            if (event.key === 'Escape') closeResults();
            else if (results.hidden) findProducts();
            else if (event.key === 'Enter') productButtons()[selected]?.click();
            else selectResult(selected + (event.key === 'ArrowDown' ? 1 : -1), true);
        });
        groups.addEventListener('click', event => {
            const button = event.target.closest('[data-group]');
            if (!button) return;
            group = button.dataset.group;
            for (const chip of groups.querySelectorAll('button')) chip.setAttribute('aria-pressed', String(chip === button));
            findProducts();
        });
        store.addEventListener('change', findProducts);
        stock.addEventListener('change', findProducts);
        vendorSelect.addEventListener('change', () => {
            if (!vendorSelect.value || recipients.size >= 25) return;
            focusedVendor = vendorSelect.value;
            recipients.set(focusedVendor, false);
            vendorSelect.value = '';
            renderVendors();
            markDirty();
        });
        vendorList.addEventListener('click', event => {
            const button = event.target.closest('button');
            if (!button) return;
            if (button.dataset.removeVendor && !state.locked && !busy) {
                recipients.delete(button.dataset.removeVendor);
                dirty = true;
            }
            if (button.dataset.vendorDetail) focusedVendor = button.dataset.vendorDetail;
            renderVendors();
        });
        form.addEventListener('input', event => {
            const row = event.target.closest('tr');
            if (event.target.dataset.field === 'estimatedUnitAmount') field(row, 'estimatePriceSource').value = 'manual';
            if (row && lines.contains(row)) refreshEstimates();
            if (event.target.matches('[data-field], [name="description"], [name="closingDate"], [name="requiredByDate"]')) markDirty();
        });

        function hydrate(data) {
            state = data;
            const currency = /^[A-Z]{3}$/.test(state.currency) ? state.currency : 'INR';
            money = new Intl.NumberFormat('en-IN', { style:'currency', currency, minimumFractionDigits:2, maximumFractionDigits:2 });
            dirty = false;
            terms = { remarks:state.remarks || '', paymentTerms:state.paymentTerms || '', freightTerms:state.freightTerms || '',
                includeEstimateGst:state.includeEstimateGst !== false, reverseCharge:state.reverseCharge === true, quoteBeforeGst:state.quoteBeforeGst === true };
            recipients = new Map(state.recipients.map(vendor => [vendor.id, vendor.sent]));
            attemptedRecipients = new Set(state.recipients.filter(vendor => vendor.attempted).map(vendor => vendor.id));
            form.elements.description.value = state.description;
            form.elements.closingDate.value = state.closingDate;
            form.elements.requiredByDate.value = state.requiredByDate || '';
            lines.replaceChildren(...state.items.map(makeRow));
            root.querySelector('[data-rfq-title]').textContent = state.reference || 'New RFQ';
            form.querySelector('[data-rfq-date]').textContent = date(state.date);
            const statusText = { RfqSent:'Open', RfqClosed:'Closed', RfqCancelled:'Cancelled' };
            form.querySelector('[data-rfq-status]').textContent = statusText[state.status] || 'Draft';
            const responses = root.querySelector('[data-rfq-responses]');
            responses.hidden = !state.id;
            if (state.id) responses.href = `${root.dataset.endpoint.replace(/CreateRfq$/, 'EditRfq')}?rfqId=${encodeURIComponent(state.id)}`;
            refreshLines();
            renderVendors();
        }

        async function saveDraft() {
            if (busy || state.locked || !form.reportValidity()) return false;
            if (Array.from(lines.rows).some(row => !field(row, 'description').value.trim())) {
                showError('Enter a description for every requested item.');
                return false;
            }
            const payload = new URLSearchParams(new FormData(form));
            for (const [key,value] of Object.entries(terms)) payload.set(key, typeof value === 'boolean' ? (value ? 'Y' : 'N') : value);
            payload.set('vendorsJson', JSON.stringify([...recipients.keys()]));
            if (state.id) {
                payload.set('rfqId', state.id);
                payload.set('stamp', state.stamp || '');
            }
            payload.set('itemsJson', JSON.stringify(Array.from(lines.rows, row => ({
                id: row.dataset.id,
                productId: row.dataset.productId,
                ...Object.fromEntries(Array.from(row.querySelectorAll('[data-field]'), input => [input.dataset.field, input.value]))
            }))));
            busy = true;
            closeResults();
            showError('');
            updateActions();
            try {
                const response = await fetch(form.action, { method: 'POST', body: payload });
                const destination = new URL(response.url);
                let markup = new DOMParser().parseFromString(await response.text(), 'text/html');
                if (response.ok && destination.pathname.endsWith('/CreateRfq') && destination.searchParams.has('rfqId')) {
                    const url = new URL(`${root.dataset.endpoint}${destination.search}`, window.location.href);
                    history.replaceState(history.state, '', url);
                    let savedRoot = markup.querySelector('#purchase-rfq-workspace');
                    if (!savedRoot && url.pathname.startsWith('/qapps/')) {
                        const template = new URL(url);
                        template.pathname = template.pathname.replace('/qapps/', '/apps/') + '.qvt';
                        markup = new DOMParser().parseFromString(await (await fetch(template)).text(), 'text/html');
                        savedRoot = markup.querySelector('#purchase-rfq-workspace');
                    }
                    const saved = savedRoot ? JSON.parse(savedRoot.dataset.state) : null;
                    if (saved?.id === url.searchParams.get('rfqId')) {
                        hydrate(saved);
                        return true;
                    }
                    window.location.assign(url);
                    return false;
                }
                const detail = markup.querySelector('.alert-danger, .alert-error, .bg-negative');
                showError(detail?.textContent.trim() || 'The RFQ could not be saved. Check the details and try again.');
            } catch {
                showError('The RFQ could not be saved. Check your connection and try again.');
            } finally {
                busy = false;
                updateActions();
            }
            return false;
        }

        async function withSavedDocument(callback) {
            if (busy || !lines.rows.length) return;
            if ((!state.id || dirty) && !(await saveDraft())) return;
            callback();
        }

        function openDialog(title, content, variant = '', subtitle = '') {
            itemRequest?.abort();
            root.querySelector('#zrfq-dialog-title').textContent = title;
            const headingDetail = dialog.querySelector('[data-dialog-subtitle]');
            headingDetail.textContent = subtitle;
            headingDetail.hidden = !subtitle;
            dialog.className = `rfq-workspace-dialog ${variant}`;
            dialogBody.innerHTML = content;
            dialog.showModal();
        }
        const close = '<button type="button" data-act="close-dialog">Close</button>';
        const footer = content => `<footer class="rfq-workspace-modal-footer">${close}${content}</footer>`;

        function selectItemTab(button, focus = false) {
            for (const tab of dialogBody.querySelectorAll('[role="tab"]')) {
                tab.setAttribute('aria-selected', String(tab === button));
                tab.tabIndex = tab === button ? 0 : -1;
            }
            for (const panel of dialogBody.querySelectorAll('[role="tabpanel"]')) panel.hidden = panel.id !== button.getAttribute('aria-controls');
            if (focus) button.focus();
        }

        const itemInput = name => dialogBody.querySelector(`[data-item-detail="${name}"]`);

        function refreshItemTotal() {
            const values = ['quantity','estimatedUnitAmount','estimatedDiscountPercent','estimatedGstRate'].map(name => {
                const input = itemInput(name);
                return input.validity.valid ? input.value : '';
            });
            dialogBody.querySelector('[data-item-total]').textContent = values[1] === '' ? '—' : formatAmount(estimate(...values).total);
            dialogBody.querySelector('[data-item-basis]').textContent = values[1] === '' ? 'Rate pending' :
                bases[itemInput('estimatePriceSource').value] || bases.manual;
        }

        async function loadProductDetail(applyRate = false) {
            const row = detailRow;
            if (!row?.dataset.productId) return;
            const quantity = itemInput('quantity');
            if (applyRate && !quantity.reportValidity()) return;
            const rateInput = itemInput('estimatedUnitAmount');
            const enteredRate = rateInput.value;
            itemRequest?.abort();
            const controller = new AbortController();
            itemRequest = controller;
            const button = dialogBody.querySelector('[data-act="item-rate"]');
            const feedback = dialogBody.querySelector('[data-item-rate-feedback]');
            if (button) button.disabled = true;
            if (applyRate) feedback.textContent = 'Checking buying price…';
            const params = new URLSearchParams({ organizationPartyId:org, rfqId:state.id || '', productId:row.dataset.productId,
                quantity:number(quantity.validity.valid ? quantity.value : '1') });
            const productPanel = dialogBody.querySelector('#zrfq-item-panel-product');
            const stockPanel = dialogBody.querySelector('#zrfq-item-panel-stock');
            try {
                const response = await fetch(`${root.dataset.endpoint}/productDetail?${params}`, { signal:controller.signal });
                if (!response.ok) throw new Error();
                const product = await response.json();
                if (controller.signal.aborted || !dialog.open) return;
                if (!product.id) throw new Error();
                const value = data => html(data == null || data === '' ? 'Not set' : data);
                const unit = html(product.unit || '');
                const rate = product.rate == null ? 'Not configured' : formatAmount(scaled(product.rate, 2));
                const facts = [['Item code',product.code],['Barcode',product.barcode],['Product group',product.group],['Type',product.type],
                    ['Brand',product.brand],['Base unit / UQC',product.unit],['MRP / retail reference',product.mrp == null ? null : formatAmount(scaled(product.mrp, 2))],
                    ['HSN / SAC',product.hsn],['GST',product.gst == null ? null : `${product.gst}%`],
                    ['Reorder point',product.reorder == null ? null : `${product.reorder} ${product.unit || ''}`.trim()]];
                productPanel.innerHTML = `<dl class="rfq-workspace-product-facts">${facts.map(([label,data]) => `<div><dt>${label}</dt><dd>${value(data)}</dd></div>`).join('')}</dl>
                    ${product.description ? `<p class="rfq-workspace-product-description">${html(product.description)}</p>` : ''}
                    <table class="rfq-workspace-detail-table"><thead><tr><th>Price basis</th><th>Estimated rate before GST${unit ? ' / ' + unit : ''}</th></tr></thead><tbody>
                    <tr><td>${product.rate == null ? 'Buying rate' : bases[product.basis]} · Qty ${html(product.quantity)}</td><td>${rate}</td></tr></tbody></table>`;
                stockPanel.innerHTML = (product.tracked ? `<table class="rfq-workspace-detail-table"><thead><tr><th>Store</th><th>On hand</th><th>Available</th></tr></thead>
                    <tbody>${product.stores.map(store => `<tr><td>${html(store.name)}</td><td>${html(store.onHand)} ${unit}</td><td>${html(store.available)} ${unit}</td></tr>`).join('') || '<tr><td colspan="3">No stores configured.</td></tr>'}</tbody></table>` : '<p>Physical stock is untracked for this product.</p>') +
                    `<div class="rfq-workspace-tracking-tags"><span>Batch tracking: ${product.batch ? 'On' : 'Off'}</span><span>Serial tracking: ${product.serial ? 'On' : 'Off'}</span></div>
                    ${product.batch ? `<h3>Batch availability</h3>${product.batches.length ? `<table class="rfq-workspace-detail-table"><thead><tr><th>Batch / store</th><th>Available</th><th>Expiry</th></tr></thead>
                    <tbody>${product.batches.map(batch => `<tr><td>${html(batch.code)}<small>${html(batch.store)}</small></td><td>${html(batch.available)} ${unit}</td><td>${batch.expiry ? date(batch.expiry) : '—'}</td></tr>`).join('')}</tbody></table>` : '<p>No batches available.</p>'}` : ''}
                    ${product.serial ? `<h3>In-stock serial numbers</h3>${product.serials.length ? `<div class="rfq-workspace-tracking-tags zrfq-serials">${product.serials.map(serial => `<span>${html(serial)}</span>`).join('')}</div>` : '<p>No in-stock serial numbers.</p>'}` : ''}
                    <p class="rfq-workspace-stock-note">Stock availability is for reference only.</p>`;
                if (!applyRate) return;
                const sameUnit = !field(row,'uomId').value || field(row,'uomId').value === product.unitId;
                if (Number(quantity.value) !== Number(product.quantity)) {
                    feedback.textContent = 'Quantity changed. Check the buying rate again.';
                } else if (rateInput.value !== enteredRate) {
                    feedback.textContent = 'The entered rate has changed. Check the buying rate again.';
                } else if (product.rate == null || !sameUnit) {
                    feedback.textContent = 'No buying rate for this quantity and unit.';
                } else {
                    rateInput.value = product.rate;
                    itemInput('estimatePriceSource').value = product.basis;
                    feedback.textContent = 'Rate loaded. Apply item to keep it.';
                    refreshItemTotal();
                }
            } catch {
                if (!controller.signal.aborted && dialog.open) {
                    if (applyRate) feedback.textContent = 'Buying rate could not be loaded. Try again.';
                    else for (const panel of [productPanel,stockPanel]) panel.textContent = 'Details could not be loaded. Reopen the item to retry.';
                }
            } finally {
                if (button && !controller.signal.aborted) button.disabled = false;
            }
        }

        function showItemDetails(row) {
            detailRow = row;
            const readonly = state.locked || busy;
            const title = row.dataset.productName || field(row, 'description').value || 'Custom item';
            const code = row.dataset.productCode;
            const commonDate = form.elements.requiredByDate.value;
            const tabs = [['request','RFQ item'],['product','Product'],['stock','Stock & tracking']];
            openDialog(title, `<form data-item-details-form novalidate>
                <nav class="rfq-workspace-item-tabs" role="tablist" aria-label="Item details">${tabs.map(([key,label],index) =>
                    `<button type="button" role="tab" id="zrfq-item-tab-${key}" aria-controls="zrfq-item-panel-${key}" aria-selected="${index === 0}" tabindex="${index === 0 ? 0 : -1}">${label}</button>`).join('')}</nav>
                <section role="tabpanel" id="zrfq-item-panel-request" aria-labelledby="zrfq-item-tab-request" class="rfq-workspace-item-panel">
                    <div class="rfq-workspace-fields">
                        <div class="zrfq-basis-field"><span>Price basis</span><output data-item-basis></output></div>
                        <label>Purchasing unit<input data-item-detail="uomId" maxlength="40" placeholder="Each, Box, kg…"></label>
                        <label>Quantity<input type="number" data-item-detail="quantity"></label>
                        <label>Estimated unit rate · before GST<input type="number" data-item-detail="estimatedUnitAmount"></label>
                        <label>Discount %<input type="number" data-item-detail="estimatedDiscountPercent"></label>
                        <label>Estimated GST %<input type="number" data-item-detail="estimatedGstRate"></label>
                        <label>HSN / SAC<input data-item-detail="productTaxCode" maxlength="30"></label>
                        <label>${commonDate ? 'RFQ required by' : 'Required by'}<input type="date" data-item-detail="requiredByDate"></label>
                        <label class="rfq-workspace-wide">Item description<input data-item-detail="description" maxlength="255" required></label>
                    </div>
                    <input type="hidden" data-item-detail="estimatePriceSource">
                    ${row.dataset.productId && !readonly ? `<div class="rfq-workspace-item-price"><small data-item-rate-feedback aria-live="polite"></small>
                        <button type="button" data-act="item-rate">Use buying rate for this quantity</button></div>` : ''}
                    <div class="rfq-workspace-item-total"><span>Estimated item total</span><strong data-item-total></strong></div>
                </section>
                <section role="tabpanel" id="zrfq-item-panel-product" aria-labelledby="zrfq-item-tab-product" class="rfq-workspace-item-panel" hidden><p>${row.dataset.productId ? 'Loading product details…' : 'Custom item. No catalog product is linked.'}</p></section>
                <section role="tabpanel" id="zrfq-item-panel-stock" aria-labelledby="zrfq-item-tab-stock" class="rfq-workspace-item-panel" hidden><p>${row.dataset.productId ? 'Loading stock details…' : 'Stock tracking is unavailable for custom items.'}</p></section>
                ${footer(readonly ? '' : '<button class="rfq-workspace-primary" type="submit">Apply item</button>')}
            </form>`, 'rfq-workspace-item-dialog', code);
            for (const input of dialogBody.querySelectorAll('[data-item-detail]')) {
                const name = input.dataset.itemDetail;
                input.value = name === 'uomId' && row.querySelector('[data-rfq-unit]').textContent !== '—'
                    ? row.querySelector('[data-rfq-unit]').textContent : field(row, name).value;
                input.readOnly = readonly || (name === 'uomId' && Boolean(row.dataset.productId) && Boolean(field(row, name).value));
                if (input.type === 'number') {
                    const original = field(row,name);
                    input.min = original.min;
                    input.max = original.max;
                    input.step = original.step;
                    input.required = original.required;
                }
                if (name === 'requiredByDate' && commonDate) {
                    input.value = commonDate;
                    input.readOnly = true;
                }
            }
            refreshItemTotal();
            loadProductDetail();
        }

        dialogBody.addEventListener('input', event => {
            const name = event.target.dataset.itemDetail;
            if (name === 'estimatedUnitAmount') itemInput('estimatePriceSource').value = 'manual';
            if (event.target.type === 'number' && name) refreshItemTotal();
        });
        dialogBody.addEventListener('click', event => {
            const tab = event.target.closest('[role="tab"]');
            if (tab) selectItemTab(tab);
        });
        dialogBody.addEventListener('keydown', event => {
            const tab = event.target.closest('[role="tab"]');
            if (!tab || !['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
            event.preventDefault();
            const tabs = Array.from(tab.parentElement.querySelectorAll('[role="tab"]'));
            const direction = event.key === 'ArrowLeft' ? -1 : 1;
            const index = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 :
                (tabs.indexOf(tab) + direction + tabs.length) % tabs.length;
            selectItemTab(tabs[index], true);
        });
        dialogBody.addEventListener('submit', event => {
            if (!event.target.matches('[data-item-details-form]')) return;
            event.preventDefault();
            if (state.locked || busy) return;
            const row = detailRow;
            const description = event.target.querySelector('[data-item-detail="description"]');
            description.value = description.value.trim();
            const invalid = Array.from(event.target.elements).find(input => !input.validity.valid);
            if (invalid) {
                selectItemTab(dialogBody.querySelector('#zrfq-item-tab-request'));
                invalid.reportValidity();
                return;
            }
            for (const input of event.target.querySelectorAll('[data-item-detail]:not([readonly])')) {
                const name = input.dataset.itemDetail;
                const value = input.value.trim();
                field(row, name).value = name === 'uomId' && /^(ea|each)$/i.test(value) ? 'OTH_ea' : value;
                if (name === 'uomId') row.querySelector('[data-rfq-unit]').textContent = /^ea$/i.test(value) ? 'Each' : value || '—';
            }
            row.querySelector('[data-rfq-product]').textContent = row.dataset.productName || field(row, 'description').value;
            if (!row.isConnected) lines.append(row);
            refreshLines();
            markDirty();
            dialog.close();
            field(row, 'quantity').focus();
        });

        function showNotes() {
            if (busy) return;
            const disabled = state.locked ? ' disabled' : '';
            const flag = (name, label) => `<label class="zrfq-check"><input type="checkbox" data-rfq-term="${name}"${terms[name] ? ' checked' : ''}${disabled}> ${label}</label>`;
            openDialog('Terms & notes', `<div class="rfq-workspace-item-panel">
                <div class="rfq-workspace-fields">
                    <label>Payment terms<input data-rfq-term="paymentTerms" maxlength="255" placeholder="e.g. Due in 15 days"${disabled}></label>
                    <label>Status<input value="${html(statusLabels[state.status] || 'Draft')}" readonly></label>
                    <label class="rfq-workspace-wide">Freight / trade terms<input data-rfq-term="freightTerms" maxlength="255" placeholder="Optional"${disabled}></label>
                    <label class="rfq-workspace-wide">RFQ note<textarea data-rfq-term="remarks" rows="3" maxlength="4000" placeholder="Optional"${disabled}></textarea></label>
                    <div class="rfq-workspace-wide">${flag('includeEstimateGst','Include GST in the estimate')}</div>
                    ${flag('reverseCharge','Reverse charge')}
                    ${flag('quoteBeforeGst','Ask vendors to quote before GST')}
                </div></div>
                <footer class="rfq-workspace-modal-footer">${state.locked ? close : '<button type="button" data-act="close-dialog">Cancel</button><button type="button" class="rfq-workspace-primary" data-act="apply-notes">Apply details</button>'}</footer>`, 'rfq-workspace-item-dialog');
            for (const input of dialogBody.querySelectorAll('[data-rfq-term]:not([type="checkbox"])')) input.value = terms[input.dataset.rfqTerm];
        }

        function applyTerms() {
            if (state.locked || busy) return;
            for (const input of dialogBody.querySelectorAll('[data-rfq-term]')) {
                terms[input.dataset.rfqTerm] = input.type === 'checkbox' ? input.checked : input.value.trim();
            }
            refreshEstimates();
            markDirty();
            dialog.close();
        }

        function vendorTerms() {
            return [
                terms.paymentTerms && `Payment terms: ${terms.paymentTerms}`,
                terms.freightTerms && `Freight / trade terms: ${terms.freightTerms}`,
                terms.reverseCharge && 'Reverse charge applies.',
                terms.quoteBeforeGst && 'Please quote prices before GST.',
                terms.remarks
            ].filter(Boolean);
        }

        function documentMarkup() {
            const compact = printFormat === 'thermal';
            const commonDate = state.requiredByDate;
            const sharedTerms = vendorTerms();
            const vendor = vendors.get(dialog.querySelector('[data-print-vendor]')?.value);
            const rows = state.items.map((item, index) => `<tr>${compact ? '' : `<td>${index + 1}</td>`}
                <td><strong>${html(item.description)}</strong>${compact && !commonDate && item.requiredByDate ? `<small>Required by ${date(item.requiredByDate)}</small>` : ''}</td>
                <td>${html(item.quantity)}<small>${html(item.unitLabel)}</small></td>${compact ? '' : `<td>${html(item.productTaxCode || '—')}</td>`}
                ${!compact && !commonDate ? `<td>${date(item.requiredByDate)}</td>` : ''}</tr>`).join('');
            return `<article class="rfq-workspace-print-sheet zrfq-print-sheet${compact ? ' rfq-workspace-print-receipt' : ''}" data-print-document>
                <header><div class="rfq-workspace-print-seller"><small>Requested by</small><h4>${html(state.organization)}</h4></div>
                <div class="rfq-workspace-print-identity"><h3>REQUEST FOR QUOTATION</h3><span>${html(state.reference)}</span></div></header>
                <dl class="rfq-workspace-print-meta"><div><dt>RFQ date</dt><dd>${date(state.date)}</dd></div><div><dt>Closing date</dt><dd>${date(state.closingDate)}</dd></div>
                ${commonDate ? `<div><dt>Required by</dt><dd>${date(commonDate)}</dd></div>` : ''}</dl>
                ${vendor || state.description ? `<div class="rfq-workspace-print-parties">${vendor ? `<section><h5>Prepared for</h5><strong>${html(vendor.name)}</strong><p>${html(vendor.address)}</p><p>${html(vendor.email)}</p></section>` : ''}
                ${state.description ? `<section><h5>Description</h5><p>${html(state.description)}</p></section>` : ''}</div>` : ''}
                <section class="rfq-workspace-print-items"><h5>Requested items <span>${state.items.length}</span></h5><table>
                ${compact ? '<colgroup><col style="width:72%"><col style="width:28%"></colgroup><thead><tr><th>Item</th><th>Qty / unit</th></tr></thead>' : `<thead><tr><th>#</th><th>Item / description</th><th>Qty / unit</th><th>HSN/SAC</th>${commonDate ? '' : '<th>Required by</th>'}</tr></thead>`}<tbody>${rows}</tbody></table></section>
                ${sharedTerms.length ? `<section class="rfq-workspace-print-notes"><h5>Terms &amp; notes</h5>${sharedTerms.map(term => `<p>${html(term)}</p>`).join('')}</section>` : ''}
                <footer><strong>${html(state.reference)}</strong><span>Request for pricing and delivery terms</span></footer></article>`;
        }

        function updatePrint() {
            dialogBody.querySelector('[data-print-scroll]').innerHTML = documentMarkup();
            dialogBody.querySelector('[data-print-help]').textContent = printFormat === 'thermal' ?
                'Choose your 3-inch printer in the print dialog.' : 'Choose Save as PDF or your A4 printer in the print dialog.';
            dialogBody.querySelector('[data-act="print-document"]').textContent = printFormat === 'thermal' ? 'Print 3-inch' : 'Print / Save PDF';
        }

        function showPrint() {
            const options = selectedVendors().map(vendor => `<option value="${html(vendor.id)}">${html(vendor.name)}</option>`).join('');
            openDialog('RFQ preview', `<div class="rfq-workspace-print-controls"><label>Print format <select data-print-format><option value="a4">PDF / A4</option><option value="thermal">3-inch printer</option></select></label>
                ${options ? `<label>Vendor <select data-print-vendor>${options}<option value="">No vendor shown</option></select></label>` : ''}</div>
                <div class="rfq-workspace-print-scroll" data-print-scroll></div><p class="rfq-workspace-print-help" data-print-help></p>
                ${footer('<button type="button" class="rfq-workspace-primary" data-act="print-document">Print / Save PDF</button>')}`, 'rfq-workspace-print-dialog');
            dialogBody.querySelector('[data-print-format]').value = printFormat;
            if (focusedVendor && options) dialogBody.querySelector('[data-print-vendor]').value = focusedVendor;
            updatePrint();
        }

        function printDocument() {
            const frame = document.createElement('iframe');
            frame.title = 'Print RFQ';
            frame.className = 'rfq-workspace-print-frame';
            const thermal = printFormat === 'thermal';
            frame.style.width = thermal ? '80mm' : '210mm';
            frame.addEventListener('load', () => {
                frame.contentWindow.addEventListener('afterprint', () => frame.remove(), { once:true });
                frame.contentWindow.print();
            }, { once:true });
            frame.srcdoc = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${html(state.reference)}</title>
                <link rel="stylesheet" href="/zenithstatic/css/purchase-rfq-workspace.css?v=1">
                <style>@page{size:${thermal ? 'auto' : 'A4'};margin:${thermal ? '4mm' : '12mm'}}body{margin:0;background:white}
                .rfq-workspace-print-sheet{border:0;box-shadow:none;margin:0;padding:0;min-height:0;width:${thermal ? '72mm' : '100%'}}</style></head><body>${documentMarkup()}</body></html>`;
            root.append(frame);
        }

        function showShare() {
            const recipientsForShare = selectedVendors();
            if (!recipientsForShare.length) recipientsForShare.push({ name:'' });
            const links = recipientsForShare.map(vendor => {
                const digits = vendor.phone?.replace(/\D/g, '') || '';
                const number = vendor.phone?.startsWith('+') && /^\d{8,15}$/.test(digits) ? digits : '';
                const message = [`Hello${vendor.name ? ' ' + vendor.name : ''},`, `Please quote for RFQ ${state.reference} from ${state.organization}.`,
                    state.description, `Closing date: ${date(state.closingDate)}`, state.requiredByDate && `Required by: ${date(state.requiredByDate)}`,
                    ...state.items.map(item => `• ${item.description} — ${item.quantity} ${item.unitLabel}`.trimEnd() +
                        (!state.requiredByDate && item.requiredByDate ? `, required by ${date(item.requiredByDate)}` : '')),
                    ...vendorTerms(), 'Please include pricing, delivery lead time and payment terms.'].filter(Boolean).join('\n');
                return `<a class="zrfq-share-link" href="https://wa.me/${number}?text=${html(encodeURIComponent(message))}" target="_blank" rel="noopener noreferrer">${html(vendor.name || 'Choose a WhatsApp contact')} →</a>`;
            }).join('');
            openDialog('Share via WhatsApp', `<div class="zrfq-dialog-content"><p>Open WhatsApp to review and send the RFQ message.</p>${links}</div>${footer('')}`);
        }

        function showSend() {
            const pending = selectedVendors().filter(vendor => !vendor.sent);
            const ready = pending.some(vendor => !vendor.attempted) && pending.every(vendor => vendor.email);
            openDialog('Send to vendors?', `<div class="zrfq-dialog-content"><p>${html(state.reference)} · ${state.items.length} requested ${state.items.length === 1 ? 'line' : 'lines'}</p>
                <ul class="zrfq-mail-list">${pending.map(vendor => `<li><strong>${html(vendor.name)}</strong><span>${html(vendor.attempted ? 'Delivery attempted; check outgoing mail before retrying' : vendor.email || 'No email on file')}</span></li>`).join('')}</ul>
                ${pending.some(vendor => !vendor.email) ? '<p>Add the missing email addresses in Contacts before sending.</p>' : ''}
                </div>${footer(`<button type="button" class="rfq-workspace-primary" data-act="confirm-send"${ready ? '' : ' disabled'}>Send email</button>`)}`, 'rfq-workspace-convert-dialog');
        }

        async function sendToVendors() {
            if (busy) return;
            dialog.close();
            busy = true;
            showError('');
            updateActions();
            try {
                const body = new URLSearchParams({ rfqId:state.id, stamp:state.stamp || '', organizationPartyId:org, moquiSessionToken:token });
                const response = await fetch(`${root.dataset.endpoint}/sendToVendors`, { method:'POST', body });
                const result = await response.json();
                for (const id of result.sentIds || []) recipients.set(id, true);
                for (const id of result.attemptedIds || []) attemptedRecipients.add(id);
                state.locked = state.locked || attemptedRecipients.size > 0 || [...recipients.values()].some(Boolean);
                if (result.ok) {
                    state.status = 'RfqSent';
                    form.querySelector('[data-rfq-status]').textContent = 'Open';
                } else showError(result.message || 'The RFQ could not be sent.');
                renderVendors();
            } catch {
                showError('Could not confirm delivery. Reopen the saved RFQ to check which vendors received it.');
            } finally {
                busy = false;
                updateActions();
            }
        }

        dialog.addEventListener('change', event => {
            if (event.target.matches('[data-print-format]')) printFormat = event.target.value;
            if (event.target.matches('[data-print-format], [data-print-vendor]')) updatePrint();
        });
        dialog.addEventListener('close', () => { if (!dialog.open) itemRequest?.abort(); });
        root.addEventListener('click', event => {
            if (!event.target.closest('.rfq-workspace-search')) closeResults();
            const button = event.target.closest('[data-act]');
            if (!button) return;
            switch (button.dataset.act) {
                case 'find': search.focus(); break;
                case 'close': closeResults(); break;
                case 'product-filters': if (results.hidden) findProducts(); else closeResults(); break;
                case 'custom': root.querySelector('.rfq-workspace-more').open = false; addItem(); break;
                case 'item-details': showItemDetails(button.closest('tr')); break;
                case 'item-rate': loadProductDetail(true); break;
                case 'remove': button.closest('tr').remove(); refreshLines(); markDirty(); break;
                case 'clear':
                    if (window.confirm('Clear all requested items?')) { lines.replaceChildren(); refreshLines(); markDirty(); }
                    break;
                case 'notes': showNotes(); break;
                case 'apply-notes': applyTerms(); break;
                case 'close-dialog': dialog.close(); break;
                case 'print': withSavedDocument(showPrint); break;
                case 'print-document': printDocument(); break;
                case 'share': withSavedDocument(showShare); break;
                case 'send': withSavedDocument(showSend); break;
                case 'confirm-send': sendToVendors(); break;
            }
        });

        const shortcuts = new AbortController();
        document.addEventListener('keydown', event => {
            if (dialog.open) return;
            let shortcut;
            if (event.key === 'F3' && !vendorSelect.disabled) shortcut = () => vendorSelect.focus();
            if (event.key === 'F4') shortcut = showNotes;
            if (event.key === 'F8' && !save.disabled) shortcut = () => form.requestSubmit();
            if (event.key === 'F9' && !action('print').disabled) shortcut = () => action('print').click();
            if (event.key === 'F10' && !action('send').disabled) shortcut = () => action('send').click();
            if (event.altKey && event.key.toLowerCase() === 'g' && !state.locked) shortcut = findProducts;
            if (event.key === '/' && !state.locked && !event.target.closest?.('input, textarea, select, [contenteditable]')) shortcut = () => search.focus();
            if (shortcut) { event.preventDefault(); shortcut(); }
        }, { signal: shortcuts.signal });

        form.addEventListener('submit', event => {
            event.preventDefault();
            saveDraft();
        });

        hydrate(state);
        return () => { clearInterval(timer); closeResults(); itemRequest?.abort(); shortcuts.abort(); };
    }

    let active, unmount;
    function refresh() {
        const current = document.getElementById('purchase-rfq-workspace');
        if (current === active) return;
        unmount?.();
        active = current;
        unmount = active ? mount(active) : null;
    }
    new MutationObserver(refresh).observe(document.body, { childList: true, subtree: true });
    refresh();
})();
