(() => {
    const modes = ['Retail', 'Wholesale', 'Employee'];
    const money = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
    const rounded = value => Math.round((value + Number.EPSILON) * 100) / 100;
    const number = value => Number(value) || 0;
    const html = value => window.ZenithReportTools.escapeHtml(value);
    const options = (values, selected) => values.map(value =>
        `<option${value === selected ? ' selected' : ''}>${html(value)}</option>`).join('');

    function customerSearch(root, endpoint, receive, failed) {
        const input = root.querySelector('[data-customer-search]');
        if (!input) return () => {};
        const status = root.querySelector('[data-customer-search-status]');
        const lifetime = new AbortController();
        let timer, request;
        input.addEventListener('input', () => {
            clearTimeout(timer); request?.abort();
            timer = setTimeout(async () => {
                request = new AbortController();
                const signal = request.signal;
                status.textContent = 'Searching…';
                try {
                    const url = new URL(endpoint, location.origin);
                    url.searchParams.set('kind','customer'); url.searchParams.set('term',input.value.trim());
                    const response = await fetch(url,{signal,headers:{Accept:'application/json'}});
                    if (!response.ok) throw Error();
                    const rows = await response.json();
                    if (!Array.isArray(rows)) throw Error();
                    if (signal.aborted || !root.isConnected) return;
                    status.textContent = rows.length === 25 ? 'First 25 matches; refine the search if needed.' : rows.length + (rows.length === 1 ? ' matching customer' : ' matching customers');
                    receive(rows);
                } catch (error) {
                    if (error.name === 'AbortError') return;
                    status.textContent = 'Customer search unavailable. Try again.';
                    failed?.();
                }
            },200);
        },{signal:lifetime.signal});
        return () => { clearTimeout(timer); request?.abort(); lifetime.abort(); };
    }
    function mountRegister(root) {
        const select = root.querySelector('[name="filterCustomer"]');
        return customerSearch(root,root.dataset.customerEndpoint,rows => {
            const value = select.value;
            const saved = [...select.options].find(option => option.value === value);
            const retained = value && value !== '__WALK_IN__' && !rows.some(row => row.id === value) ?
                `<option value="${html(value)}">${html(saved?.textContent || value)}</option>` : '';
            select.innerHTML = '<option value="">All customers</option><option value="__WALK_IN__">Walk-in Customer</option>' + retained +
                rows.map(row => `<option value="${html(row.id)}">${html(row.name)}</option>`).join('');
            select.value = value;
        });
    }
    function mount(root) {
        if (root.dataset.ready) return;
        root.dataset.ready = 'true';
        const state = JSON.parse(root.dataset.state);
        const quote = state.kind === 'quote';
        const editable = state.canEdit;
        const name = quote ? 'Quotation' : 'Sales Order';
        let endpoint = root.dataset.endpoint + '/';
        const $ = selector => root.querySelector(selector);
        const action = key => $(`[data-act="${key}"]`);
        const form = $('[data-form]');
        const dialog = $('[data-dialog]');
        const dialogBody = $('[data-dialog-body]');
        const query = $('[data-product-query]');
        const results = $('[data-results]');
        const lines = state.lines;
        const details = { orderDate: state.date, ...state.details };
        const lifecycle = new AbortController();
        let customer = state.customer;
        let dirty = false;
        let leaving = false;
        let found = [];
        let selected = -1;
        let stockFilter = 'all';
        let saving = false;
        let request;
        let timer;
        let productGroup = '';
        let productLocation = state.facilities.some(f => f.id === state.activeFacility) ? state.activeFacility : '';

        const set = (selector, value) => { $(selector).textContent = value; };
        const disabled = !editable ? ' disabled' : '';
        set('[data-date]', new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(state.date + 'T12:00:00Z')));
        set('[data-header-reference]', state.reference || 'New ' + name);
        if (state.reference) {
            set('[data-revision]', 'Revision ' + state.revision);
            set('[data-status]', state.status || 'Saved');
            $('[data-revision]').hidden = $('[data-status]').hidden = false;
        }
        if (state.origin) {
            $('[data-status]').textContent += ' · From ' + state.origin;
        }
        form.action = endpoint + (state.orderId ? 'saveWorkspace' : quote ? 'createQuotation' : 'createOrder');
        for (const field of root.querySelectorAll('[data-detail]')) {
            field.value = details[field.dataset.detail] || '';
            field.disabled = !editable;
        }
        const facility = $('[name="facilityId"]');
        if (facility && !state.orderId) {
            facility.innerHTML = '<option value="">Select a stock location</option>' + state.facilities.map(row =>
                `<option value="${html(row.id)}">${html(row.name)}</option>`).join('');
            facility.value = state.facilities.some(row => row.id === state.activeFacility)
                ? state.activeFacility : state.facilities.length === 1 ? state.facilities[0].id : '';
            facility.required = true;
            $('[data-order-date]').hidden = false;
            facility.disabled = !editable;
            $('[data-facility]').hidden = false;
        }
        action('product-filters').hidden = !editable || !(state.facilities.length || state.groups.length);
        for (const key of ['find', 'add-custom', 'clear', 'gst']) {
            for (const button of root.querySelectorAll(`[data-act="${key}"]`)) button.disabled = !editable;
        }
        query.disabled = !editable;
        $('[data-mode]').disabled = !editable;
        action('revision').hidden = !quote || !state.orderId || !state.canWrite;
        action('native').hidden = !state.orderId;
        if (state.approval) {
            const badge = document.createElement('span');
            badge.textContent = state.approval;
            $('.zsw-tags').append(badge);
        }

        function markDirty() {
            dirty = true;
            set('[data-dirty]', 'Unsaved changes');
            $('[data-dirty]').dataset.pending = 'true';
            $('[data-alert]').hidden = true;
            updateActions();
        }

        function showError(message) {
            set('[data-alert]', message);
            $('[data-alert]').hidden = false;
        }

        const customerInput = $('[data-customer-search]');
        const customerResults = $('[data-customer-results]');
        let choosing = false;
        let showFields = false;
        let customerOptions = [];
        let customerIndex = -1;
        let customerPending = false;
        let chooseWhenReady = false;

        const customerFixed = () => !editable || !!(state.orderId && customer);
        const customerNamed = () => !!(customer || details.walkInName || details.phone);
        const digits = value => String(value || '').replace(/\D/g, '').slice(-10);
        const isPhone = value => /^[\d\s+()-]+$/.test(value) && digits(value).length >= 6;

        function drawCustomer() {
            const box = !customerFixed() && (choosing || !customerNamed());
            const label = customer?.name || details.walkInName || 'Walk-in Customer';
            customerInput.hidden = !box;
            $('[data-customer-card]').hidden = box;
            set('[data-customer-initial]', [...label][0].toUpperCase());
            set('[data-customer-name]', label);
            set('[data-customer-note]', details.phone || (!customer && details.walkInName ? 'New name, not in your customer list' : ''));
            $('[data-customer-fields]').hidden = !showFields;
            action('customer').setAttribute('aria-expanded', String(showFields));
            if (!box) closeCustomers();
        }

        function closeCustomers() {
            chooseWhenReady = false;
            customerOptions = [];
            customerResults.hidden = true;
            customerInput.setAttribute('aria-expanded', 'false');
            customerInput.removeAttribute('aria-activedescendant');
            set('[data-customer-search-status]', '');
        }

        function drawCustomers() {
            const term = customerInput.value.trim();
            const rows = state.orderId || customerPending ? [] : (state.customers || []).slice(0, 25);
            customerOptions = rows.map(row => ({ label: row.name, note: row.phone, run: () => pickCustomer(row) }));
            if (term) customerOptions.push({ label: isPhone(term) ? `Use phone ${term}` : `Use “${term}” as a new name`, create: true, run: () => useTyped(term) });
            else if (customerNamed()) customerOptions.unshift({ label: 'Walk-in Customer', run: () => pickCustomer(null) });
            customerResults.innerHTML = customerOptions.map((option, i) =>
                `<div role="option" id="zsw-customer-${i}" data-customer-option="${i}"${option.create ? ' class="zsw-customer-create"' : ''}><span>${html(option.label)}</span>${option.note ? `<small>${html(option.note)}</small>` : ''}</div>`).join('');
            customerResults.hidden = !customerOptions.length;
            customerInput.setAttribute('aria-expanded', String(!customerResults.hidden));
            highlightCustomer(term && customerOptions.length ? 0 : -1);
        }

        function highlightCustomer(index) {
            customerIndex = index;
            customerInput.removeAttribute('aria-activedescendant');
            customerResults.querySelectorAll('[role="option"]').forEach((node, i) => {
                node.setAttribute('aria-selected', String(i === index));
                if (i !== index) return;
                customerInput.setAttribute('aria-activedescendant', node.id);
                node.scrollIntoView({ block: 'nearest' });
            });
        }

        // Address, state and GSTIN belong to a saved customer, so they must not follow a change away from or to one.
        // Renaming a walk-in keeps them: it is usually a correction, and the fields stay open to check.
        function changeCustomer(row, walkInName, phone) {
            if (!state.orderId && (customer || (row && details.walkInName))) {
                for (const key of ['address', 'email', 'customerState', 'gstin']) details[key] = '';
            }
            customer = row;
            details.walkInName = walkInName;
            details.phone = phone;
            for (const key of ['phone', 'address', 'email', 'customerState', 'gstin']) $(`[data-detail="${key}"]`).value = details[key] || '';
            customerInput.value = '';
            choosing = false;
            markDirty();
            drawCustomer();
        }

        function pickCustomer(row) {
            showFields = false;
            changeCustomer(row, '', row?.phone || '');
        }

        function useTyped(term) {
            if (isPhone(term)) {
                showFields = false;
                changeCustomer(null, customer ? '' : details.walkInName, term);
            } else {
                showFields = true;
                changeCustomer(null, term.slice(0, 150), customer ? '' : details.phone);
            }
        }

        function chooseCustomer(index) {
            const option = customerOptions[index];
            if (!option) return;
            option.run();
            (showFields ? $('[data-detail="phone"]') : query).focus();
        }

        const exactCustomers = (rows, term) => rows.filter(row => row.id === term || row.name.toLowerCase() === term.toLowerCase() ||
            (isPhone(term) && digits(row.phone) === digits(term)));

        // Text left in the box is never dropped: one exact match picks that customer, none keeps the text as a new
        // name, and several leave the list open. Returns false while the customer is still undecided.
        async function commitCustomer(beforeSave) {
            while (!customerInput.hidden) {
                const term = customerInput.value.trim();
                if (!term) {
                    choosing = false;
                    closeCustomers();
                    drawCustomer();
                    return true;
                }
                let rows = [];
                if (!state.orderId) {
                    try { rows = await lookup({ kind: 'customer', term }); } catch { /* keep the typed name */ }
                }
                if (customerInput.hidden) return true;
                if (!beforeSave && document.activeElement === customerInput) return false;
                if (customerInput.value.trim() !== term) continue;
                const exact = exactCustomers(rows, term);
                if (exact.length > 1) {
                    state.customers = rows;
                    customerPending = false;
                    drawCustomers();
                    set('[data-customer-search-status]', 'More than one customer matches. Pick one.');
                    return false;
                }
                if (exact.length) pickCustomer(exact[0]);
                else useTyped(term);
            }
            return true;
        }

        function drawDuration() {
            const label = $('[data-duration]');
            if (!label) return;
            const day = value => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(value.slice(0, 10) + 'T12:00:00'));
            const days = (Date.parse(details.validUntil) - Date.parse(details.validFrom)) / 86400000;
            label.textContent = Number.isFinite(days) && days >= 0 ? days + (days === 1 ? ' day' : ' days') : 'Change';
            set('[data-valid-date]', details.validUntil ? day(details.validUntil) : 'No end date');
            $('[data-required-note]').hidden = !details.requiredBy;
            set('[data-required-note]', details.requiredBy ? 'Required by ' + day(details.requiredBy) : '');
        }

        function updateActions() {
            const usable = lines.length > 0 && !saving;
            action('print').disabled = !usable || (quote && !state.canRelease);
            if (action('share')) action('share').disabled = action('print').disabled;
            for (const key of ['share-menu', 'proforma-preview']) {
                if (action(key)) action(key).disabled = action('print').disabled;
            }
            action('convert').disabled = !usable || !state.canWrite || (quote && (!editable || !state.canRelease));
            const saved = !!state.orderId && !dirty;
            action('save').hidden = !editable || saved;
            for (const key of ['print', 'share', 'convert']) if (action(key)) action(key).hidden = editable && !saved;
            $('[data-approval-note]').hidden = !quote || !state.orderId || state.canRelease;
        }

        function drawTotals() {
            updateActions();
            const totals = { subtotal: 0, discount: 0, cgst: 0, sgst: 0, igst: 0, tax: 0, grand: 0 };
            const interstate = lines.some(line => number(line.igst) > 0);
            lines.forEach((line, index) => {
                const subtotal = rounded(number(line.quantity) * number(line.rate));
                const discount = rounded(subtotal * number(line.discount) / 100);
                const taxable = !dirty && line.id && line.taxable != null ? number(line.taxable) : subtotal - discount;
                const noTax = details.gstOff || details.isReverseCharge === 'Y' || details.isExport === 'Y';
                const tax = noTax ? 0 : (!dirty && line.id && line.tax != null) ? number(line.tax)
                    : rounded(taxable * number(line.gst) / 100);
                totals.subtotal += subtotal;
                totals.discount += discount;
                totals.tax += tax;
                if (quote && tax) {
                    if (!dirty && line.id) {
                        totals.cgst += number(line.cgst);
                        totals.sgst += number(line.sgst);
                        totals.igst += number(line.igst);
                    } else if (interstate) {
                        totals.igst += tax;
                    } else {
                        const centralTax = rounded(tax / 2);
                        totals.cgst += centralTax;
                        totals.sgst += tax - centralTax;
                    }
                }
                totals.grand += taxable + tax;
                const cell = $(`[data-row="${index}"] [data-line-total]`);
                if (cell) cell.textContent = money.format(taxable + tax);
            });
            if (state.orderId && !dirty) totals.grand = state.savedTotal;
            $('[data-discount-row]').hidden = totals.discount === 0;
            if (quote) {
                $('[data-interstate-tax]').hidden = totals.igst === 0;
                root.querySelectorAll('[data-local-tax]').forEach(row => { row.hidden = details.gstOff || (totals.igst > 0 && totals.cgst === 0 && totals.sgst === 0); });
            }
            for (const label of root.querySelectorAll('[data-total]')) label.textContent = money.format(totals[label.dataset.total]);
            if ($('[data-estimated]')) $('[data-estimated]').hidden = !!(state.orderId && !dirty);
            if (action('gst')) {
                root.classList.toggle('zsw-no-gst', !!details.gstOff);
                set('[data-gst-label]', details.gstOff ? 'GST Off' : 'GST On');
                action('gst').setAttribute('aria-pressed', String(!details.gstOff));
            }
        }

        function drawLines() {
            $('[data-lines]').innerHTML = lines.map((line, i) => {
                const field = (key, label, constraints) => `<input type="number" data-line="${key}"${key === 'rate' ? ' placeholder="Enter rate"' : ''} aria-label="${label} for item ${i + 1}" value="${html(line[key])}" step="any" ${constraints}${disabled}>`;
                return `<tr data-row="${i}">
                    <td>${i + 1}</td>
                    <td><button type="button" data-act="line-detail">${html(line.description || 'Custom item')}</button>
                        ${line.hsn ? `<small> ${html(line.hsn)}</small>` : ''}</td>
                    <td><select data-line="mode" aria-label="Mode for item ${i + 1}"${disabled}>${options(modes, line.mode)}</select></td>
                    <td>${field('rate', 'Rate', 'min="0" required')}</td>
                    <td><div class="zsw-qty">${field('quantity', 'Quantity', 'min="0.000001" required')} <small>${html(line.unit)}</small></div></td>
                    <td>${field('discount', 'Discount', 'min="0" max="100" required')}</td>
                    <td>${quote ? field('gst', 'GST', 'min="0" max="100" required') : html(line.gst) + '%'}</td>
                    <td data-line-total></td>
                    <td><button type="button" data-act="remove" aria-label="Remove item ${i + 1}"${disabled}>×</button></td>
                </tr>`;
            }).join('');
            $('[data-empty]').hidden = lines.length > 0;
            set('[data-summary-count]', lines.length + (lines.length === 1 ? ' item' : ' items'));
            action('clear').disabled = !editable || !lines.length;
            drawTotals();
        }

        function clearResults() {
            if (request) request.abort();
            clearTimeout(timer);
            found = [];
            selected = -1;
            results.hidden = true;
            query.setAttribute('aria-expanded', 'false');
            query.removeAttribute('aria-activedescendant');
        }

        async function lookup(params, signal) {
            const response = await fetch(endpoint + 'workspaceLookup?' + new URLSearchParams(params), {
                credentials: 'same-origin', signal, headers: { Accept: 'application/json' }
            });
            if (!response.ok) throw new Error('Search unavailable');
            const rows = await response.json();
            if (params.kind !== 'productDetail' && !Array.isArray(rows)) throw new Error('Search unavailable');
            return rows;
        }

        function highlight(index) {
            selected = index;
            results.querySelectorAll('[role="option"]').forEach((node, i) => {
                node.setAttribute('aria-selected', String(i === index));
                if (i === index) {
                    query.setAttribute('aria-activedescendant', node.id);
                    node.scrollIntoView({ block: 'nearest' });
                }
            });
        }

        function drawFinderFilters() {
            $('[data-product-groups]').innerHTML = [{ id: '', name: 'All products' }, ...state.groups].map(group =>
                `<button type="button" data-product-group="${html(group.id)}" aria-pressed="${group.id === productGroup}">${html(group.name)}</button>`).join('');
            $('[data-finder-store]').innerHTML = '<option value="">All stores</option>' + state.facilities.map(store =>
                `<option value="${html(store.id)}">${html(store.name)}</option>`).join('');
            $('[data-finder-store]').value = productLocation;
            $('[data-finder-stock]').value = stockFilter;
        }

        root.addEventListener('change', event => {
            if (dialog.classList.contains('zsw-item-dialog') && event.target.matches('[data-modal-field=mode]')) {
                const price = itemProduct?.priceApplies === false ? null : itemProduct?.modes?.[event.target.value];
                if (price != null) dialogBody.querySelector('[data-modal-field=rate]').value = price;
                itemTotal();
            }
            if (event.target.matches('[data-finder-store]')) productLocation = event.target.value;
            else if (event.target.matches('[data-finder-stock]')) stockFilter = event.target.value;
            else return;
            query.focus();
            searchProducts(true, true);
        });

        function searchProducts(immediate = false, selectFirst = false) {
            clearResults();
            timer = setTimeout(async () => {
                const controller = new AbortController();
                request = controller;
                try {
                    found = await lookup({ kind: 'product', term: query.value.trim(),
                        customerPartyId: customer?.id || '', mode: $('[data-mode]').value,
                        group: productGroup, facilityId: productLocation }, controller.signal);
                    if (controller.signal.aborted) return;
                    found = found.filter(row => {
                        if (stockFilter === 'all') return true;
                        if (stockFilter === 'service') return row.stock == null;
                        if (row.stock == null) return false;
                        if (stockFilter === 'zero') return number(row.stock) === 0;
                        if (stockFilter === 'low') return number(row.stock) > 0 && number(row.stock) <= number(row.reorder);
                        return number(row.stock) > 0;
                    });
                    $('[data-product-matches]').innerHTML = found.length ? found.map((row, index) => {
                        const amount = number(row.stock);
                        const low = row.stock != null && amount > 0 && amount <= number(row.reorder);
                        const stock = row.stock == null ? 'Service · No stock' : amount === 0 ? 'Out of stock' :
                            (low ? 'Low stock · ' : 'Available ') + amount + ' ' + row.unit;
                        return `<div class="zsw-product-result" role="option" tabindex="-1" id="zsw-product-${index}" aria-selected="false" data-product-index="${index}">
                            <div><h3>${html(row.name)}</h3><small>${html(row.code)} · ${html(row.group)}</small></div>
                            <span class="zsw-result-stock${amount === 0 && row.stock != null ? ' zero' : low ? ' low' : ''}">${html(stock)}</span>
                            <div class="zsw-result-price">${money.format(number(row.rate))}<small>/ ${html(row.unit)} · ${number(row.gst) ? 'GST ' + html(row.gst) + '%' : 'Exempt'}</small></div>
                            <button type="button" class="zsw-result-add" aria-label="Add ${html(row.name)}">+</button>
                        </div>`;
                    }).join('') : '<div class="zsw-result-none">No matching products. <button type="button" data-act="reset-product-filters">Clear filters</button></div>';
                    set('[data-product-count]', found.length + ' products · ' + $('[data-mode]').value);
                    results.hidden = false;
                    query.setAttribute('aria-expanded', 'true');
                    if (found.length) highlight(0);
                } catch (error) {
                    if (error.name !== 'AbortError') showError('Product search is unavailable. Please try again.');
                }
            }, immediate ? 0 : 170);
        }

        function insertProduct(product) {
            if (!product) return;
            const mode = $('[data-mode]').value;
            lines.push({ productId: product.id, description: product.name, mode, unit: product.unit,
                rate: product.rate, quantity: 1, gst: product.gst, discount: 0, hsn: product.hsn });
            query.value = '';
            clearResults();
            markDirty();
            drawLines();
            focusLine(lines.length - 1, product.rate == null || product.rate === '' ? 'rate' : 'quantity');
        }

        function focusLine(index, field) {
            const control = $(`[data-row="${index}"] [data-line="${field}"]`);
            if (control && !control.disabled) control.focus();
        }

        function open(title, content) {
            clearResults();
            set('#zsw-dialog-heading', title);
            dialog.classList.remove('zsw-print-dialog', 'zsw-convert-dialog', 'zsw-item-dialog');
            $('[data-dialog-subtitle]').hidden = true;
            dialogBody.innerHTML = content;
            if (!dialog.open) dialog.showModal();
            dialogBody.querySelector('input,select,textarea,button,a')?.focus();
        }

        const footer = (label, key) => `<div class="zsw-dialog-buttons"><button type="button" data-act="close">Cancel</button><button class="zsw-primary" type="button" data-act="${key}">${label}</button></div>`;
        function confirm(title, message, label, key) {
            open(title, '<p>' + html(message) + '</p>' + footer(label, key));
        }
        const field = (label, key, value, type = 'text') =>
            `<label>${label}<input data-modal-field="${key}" type="${type}" value="${html(value)}"${disabled}></label>`;
        const modalFields = () => Object.fromEntries([...dialogBody.querySelectorAll('[data-modal-field]')]
            .map(input => [input.dataset.modalField, input.value]));

        function showTerms() {
            const area = (label, key) => `<label class="zsw-wide">${label}<textarea maxlength="4000" data-modal-field="${key}"${disabled}>${html(details[key])}</textarea></label>`;
            const flag = (label, key) => `<label>${label}<select data-modal-field="${key}"${state.orderId ? ' disabled' : disabled}>${options(['N', 'Y'], details[key])}</select></label>`;
            const paymentTerms = state.settlementTerms.length ? `<label>Payment terms<select data-modal-field="settlementTermId">
                <option value="">Select payment terms</option>${state.settlementTerms.map(term =>
                    `<option value="${html(term.id)}"${term.id === details.settlementTermId ? ' selected' : ''}>${html(term.name)}</option>`).join('')}</select></label>` : '';
            open('Terms & notes', '<div class="zsw-fields">' + paymentTerms + area('Terms & conditions', 'terms') + area('Notes', 'notes') +
                flag('Reverse charge', 'isReverseCharge') + flag('Export', 'isExport') +
                (quote ? '' : flag('SEZ supply', 'isSezSupply') + field('LUT / bond number', 'lutBondNumber', details.lutBondNumber)) +
                '</div>' + (editable ? footer('Apply', 'apply-terms') : ''));
        }

        function showCustomer() {
            showFields = true;
            choosing = !customerFixed();
            drawCustomer();
            (choosing ? customerInput : $('[data-detail="phone"]')).focus();
        }

        let editIndex;
        let itemRequest;
        let itemProduct;
        function itemTotal() {
            const values = modalFields();
            const base = rounded(number(values.rate) * number(values.quantity) * (1 - number(values.discount) / 100));
            const gst = details.gstOff || details.isReverseCharge === 'Y' || details.isExport === 'Y' ? 0 : number(values.gst);
            set('[data-item-total]', money.format(base + rounded(base * gst / 100)));
            const price = itemProduct?.priceApplies === false ? null : itemProduct?.modes?.[values.mode];
            set('[data-item-price-note]', price == null ? 'Entered item price' : number(values.rate) === number(price) ? values.mode + ' mode price' : 'Custom price');
            if (action('mode-price')) action('mode-price').hidden = !editable || price == null || number(values.rate) === number(price);
        }
        function itemTab(tab) {
            for (const button of dialogBody.querySelectorAll('[data-item-tab]')) button.setAttribute('aria-selected', String(button.dataset.itemTab === tab));
            for (const panel of dialogBody.querySelectorAll('[data-item-panel]')) panel.hidden = panel.dataset.itemPanel !== tab;
        }
        async function showLine(index) {
            itemRequest?.abort();
            const controller = new AbortController();
            itemRequest = controller;
            editIndex = index;
            itemProduct = null;
            const line = lines[index] || { mode: $('[data-mode]').value, unit: 'Nos', rate: '', quantity: 1, discount: 0, gst: 0 };
            const gstRates = [...new Set(['0','5','12','18','28',String(line.gst || 0)])];
            const tabs = [quote ? 'Quotation' : 'Sales order','Product','Stock & tracking'];
            open(index == null ? 'Custom item' : line.description, `<nav class="zsw-item-tabs" role="tablist" aria-label="Item details">${['quotation','product','stock'].map((tab,i) =>
                `<button type="button" role="tab" id="zsw-item-tab-${tab}" aria-controls="zsw-item-panel-${tab}" aria-selected="${i === 0}" data-item-tab="${tab}">${tabs[i]}</button>`).join('')}</nav>
                <section role="tabpanel" id="zsw-item-panel-quotation" aria-labelledby="zsw-item-tab-quotation" data-item-panel="quotation" class="zsw-item-panel">
                <div class="zsw-fields"><label>Sales mode<select data-modal-field="mode"${disabled}>${options(modes,line.mode)}</select></label>
                <label>Selling unit<select data-modal-field="unit"${disabled}><option>${html(line.unit || 'Nos')}</option></select></label>
                ${field('Quantity','quantity',line.quantity,'number')}${field('Unit price ₹ · before GST','rate',line.rate,'number')}
                ${field('Discount %','discount',line.discount,'number')}
                <label>GST %<select data-modal-field="gst"${!quote || !editable ? ' disabled' : ''}>${gstRates.map(rate => `<option value="${rate}"${number(rate) === number(line.gst) ? ' selected' : ''}>${rate}%</option>`).join('')}</select></label>
                ${field('HSN / SAC','hsn',line.hsn)}${field('Description','description',line.description)}</div>
                <div class="zsw-item-price"><small data-item-price-note>Entered item price</small><button type="button" data-act="mode-price" hidden>Use mode price</button></div>
                <div class="zsw-item-total"><span>Estimated item total</span><strong data-item-total></strong></div></section>
                <section role="tabpanel" id="zsw-item-panel-product" aria-labelledby="zsw-item-tab-product" data-item-panel="product" class="zsw-item-panel" hidden><p>${line.productId ? 'Loading product details…' : 'Custom item. No catalog product is linked.'}</p></section>
                <section role="tabpanel" id="zsw-item-panel-stock" aria-labelledby="zsw-item-tab-stock" data-item-panel="stock" class="zsw-item-panel" hidden><p>${line.productId ? 'Loading stock details…' : 'Stock tracking is unavailable for custom items.'}</p></section>
                <footer class="zsw-modal-footer"><button type="button" data-act="close">Close</button>${editable ? '<button type="button" class="zsw-primary" data-act="apply-line">' + (index == null ? 'Add item' : 'Apply item') + '</button>' : ''}</footer>`);
            dialog.classList.add('zsw-item-dialog');
            dialogBody.querySelectorAll('input[type="number"]').forEach(input => { input.step = 'any'; input.min = '0'; });
            itemTotal();
            if (!line.productId) return;
            try {
                const product = await lookup({ kind:'productDetail', productId:line.productId, customerPartyId:customer?.id || '' },controller.signal);
                if (controller.signal.aborted || !dialog.open || !dialog.classList.contains('zsw-item-dialog')) return;
                if (!product.id) throw new Error('Product details are unavailable.');
                product.priceApplies = !line.unitId || line.unitId === product.unitId;
                itemProduct = product;
                set('#zsw-dialog-heading',product.name);
                set('[data-dialog-subtitle]',product.code);
                $('[data-dialog-subtitle]').hidden = false;
                const unit = dialogBody.querySelector('[data-modal-field="unit"]');
                unit.innerHTML = `<option>${html(line.unitId ? line.unit : product.unit)}</option>`;
                const value = data => html(data == null || data === '' ? 'Not set' : data);
                const pairs = [['Item code',product.code],['Barcode',product.barcode],['Product group',product.group],['Type',product.type],
                    ['Brand',product.brand],['Base unit / UQC',product.unit],['MRP / retail reference',product.mrp == null ? null : money.format(product.mrp)],
                    ['HSN / SAC',product.hsn],['GST',product.gst + '%'],['Reorder point',product.reorder + ' ' + product.unit]];
                $('[data-item-panel="product"]').innerHTML = `<dl class="zsw-product-facts">${pairs.map(([label,data]) => `<div><dt>${label}</dt><dd>${value(data)}</dd></div>`).join('')}</dl>
                    ${product.description ? `<p class="zsw-product-description">${html(product.description)}</p>` : ''}
                    <table class="zsw-detail-table"><thead><tr><th>Sales mode</th><th>Price before GST / ${html(product.unit)}</th></tr></thead><tbody>${modes.map(mode => `<tr><td>${mode}</td><td>${product.modes[mode] == null ? 'Not configured' : money.format(product.modes[mode])}</td></tr>`).join('')}</tbody></table>`;
                $('[data-item-panel="stock"]').innerHTML = (product.stockTracked ? `<table class="zsw-detail-table"><thead><tr><th>Store</th><th>On hand</th><th>Free to sell</th></tr></thead><tbody>${product.stores.map(store => `<tr><td>${html(store.name)}</td><td>${html(store.onHand)} ${html(product.unit)}</td><td>${html(store.free)} ${html(product.unit)}</td></tr>`).join('') || '<tr><td colspan="3">No stores configured.</td></tr>'}</tbody></table>` : '<p>Service or non-stock product · No physical stock.</p>') +
                    `<div class="zsw-tracking-tags"><span>Batch tracking: ${product.batch ? 'On' : 'Off'}</span><span>Serial tracking: ${product.serial ? 'On' : 'Off'}</span></div>
                    <h3>Batch availability</h3>${product.batches.length ? `<table class="zsw-detail-table"><thead><tr><th>Batch / store</th><th>Free to sell</th><th>Expiry</th></tr></thead><tbody>${product.batches.map(batch => `<tr><td>${html(batch.code)}<small>${html(batch.store)}</small></td><td>${html(batch.quantity)} ${html(product.unit)}</td><td>${html(batch.expiry || 'Not set')}${batch.expiry && batch.expiry < state.date ? ' · Expired' : ''}</td></tr>`).join('')}</tbody></table>` : '<p>No batches available.</p>'}
                    <p class="zsw-stock-note">${quote ? 'Stock is for reference. This quotation does not reserve stock, batches or serial numbers.' : 'Stock availability is for reference. Reservations follow the sales order workflow.'}</p>`;
                itemTotal();
            } catch (error) {
                if (error.name === 'AbortError' || !dialog.open || !dialog.classList.contains('zsw-item-dialog')) return;
                for (const tab of ['product','stock']) set(`[data-item-panel="${tab}"]`, 'Details could not be loaded. Close and reopen the item to retry.');
            }
        }

        function applyLine() {
            const values = modalFields();
            if (!values.description.trim() || !values.rate.trim() || number(values.quantity) <= 0 ||
                number(values.rate) < 0 || number(values.discount) < 0 || number(values.discount) > 100 ||
                number(values.gst) < 0 || number(values.gst) > 100) {
                let error = dialogBody.querySelector('[role="alert"]');
                if (!error) {
                    error = document.createElement('p');
                    error.className = 'zsw-alert';
                    error.setAttribute('role', 'alert');
                    dialogBody.prepend(error);
                }
                error.textContent = 'Enter a description, valid rate and quantity. Discount and GST must be between 0 and 100%.';
                return;
            }
            if (editIndex == null) {
                editIndex = lines.length;
                lines.push({ mode: $('[data-mode]').value, unit: 'Nos', gst: 0 });
            }
            Object.assign(lines[editIndex], values);
            markDirty();
            drawLines();
            dialog.close();
            focusLine(editIndex, 'quantity');
        }

        function addHidden(target, key, value) {
            const input = document.createElement('input');
            input.type = 'hidden';
            input.name = key;
            input.value = value ?? '';
            target.append(input);
        }

        function post(transition) {
            leaving = true;
            const submit = document.createElement('form');
            submit.method = 'post';
            submit.action = endpoint + transition;
            addHidden(submit, 'moquiSessionToken', form.elements.moquiSessionToken.value);
            addHidden(submit, 'orderId', state.orderId);
            document.body.append(submit);
            submit.submit();
        }

        async function savedAction(callback) {
            if ((dirty || !state.orderId) && !(await saveDraft())) return;
            if (quote && !state.canRelease) {
                showError('This quotation needs discount approval before it can be printed, shared or converted.');
                return;
            }
            callback();
        }

        async function saveDraft() {
            if (!editable || saving) return false;
            if (!await commitCustomer(true)) {
                showError(`More than one customer matches “${customerInput.value.trim()}”. Pick one from the list.`);
                customerInput.focus();
                return false;
            }
            const unpriced = lines.findIndex(line => String(line.rate ?? '').trim() === '');
            if (unpriced >= 0) {
                showError(`Enter a rate for ${lines[unpriced].description || 'item ' + (unpriced + 1)}.`);
                focusLine(unpriced, 'rate');
                return false;
            }
            // The browser cannot point at an invalid field while its section is closed.
            if ($('[data-customer-fields] :invalid')) { showFields = true; drawCustomer(); }
            for (const menu of root.querySelectorAll('.zsw-presets,.zsw-more')) if (menu.querySelector(':invalid')) menu.open = true;
            if (saving || !form.reportValidity()) return false;
            if (!lines.length) {
                showError('Add at least one item before saving.');
                query.focus();
                return false;
            }
            if (quote && details.validFrom && details.validUntil && details.validUntil < details.validFrom) {
                showError('Valid until must be on or after Valid from.');
                return false;
            }
            const payload = new URLSearchParams(new FormData(form));
            payload.set('workspaceJson', JSON.stringify({ kind: state.kind, stamp: state.stamp, lines, details }));
            if (state.orderId) payload.set('orderId', state.orderId);
            else {
                payload.set('customerPartyId', customer?.id || '');
                payload.set('salesOpportunityId', state.opportunity || '');
                payload.set('orderDate', (quote ? (details.validFrom || state.date) : (details.orderDate || state.date)) + ' 00:00:00');
                for (const key of ['isReverseCharge','isExport','isSezSupply','lutBondNumber','settlementTermId']) payload.set(key, details[key] || '');
            }
            saving = true;
            action('save').disabled = true;
            updateActions();
            try {
                const response = await fetch(form.action, { method: 'POST', body: payload, credentials: 'same-origin' });
                let markup = new DOMParser().parseFromString(await response.text(), 'text/html');
                let saved = markup.querySelector('#sales-document-workspace');
                if (!saved && response.ok && response.url.includes('/zenith/sales/Edit')) {
                    const page = await fetch(response.url.replace('/qapps/', '/apps/'), { credentials: 'same-origin' });
                    markup = new DOMParser().parseFromString(await page.text(), 'text/html');
                    saved = markup.querySelector('#sales-document-workspace');
                }
                const errors = [...markup.querySelectorAll('.alert-danger,.text-negative,.q-banner.bg-negative')].map(node => node.textContent.trim()).filter(Boolean);
                if (!response.ok || errors.length || !saved) throw new Error(errors.join(' ') || 'The document could not be saved. Please check the fields and try again.');
                const next = JSON.parse(saved.dataset.state);
                if (!next.orderId || (!state.orderId && next.stamp == null)) throw new Error('The document could not be saved. Please check the fields and try again.');
                Object.assign(state, next);
                lines.splice(0, lines.length, ...next.lines);
                Object.assign(details, next.details);
                endpoint = saved.dataset.endpoint + '/';
                form.action = endpoint + 'saveWorkspace';
                history.replaceState(null, '', endpoint.slice(0, -1) + '?' + new URLSearchParams({ orderId: state.orderId }));
                dirty = false;
                $('[data-dirty]').removeAttribute('data-pending');
                set('[data-dirty]', 'Saved');
                set('[data-header-reference]', state.reference);
                set('[data-revision]', 'Revision ' + state.revision);
                set('[data-status]', state.status || 'Saved');
                $('[data-revision]').hidden = $('[data-status]').hidden = false;
                action('revision').hidden = !quote || !state.canWrite;
                action('native').hidden = false;
                $('[data-alert]').hidden = true;
                drawCustomer();
                drawLines();
                return true;
            } catch (error) {
                showError(error.message || 'The document could not be saved. Please try again.');
                return false;
            } finally {
                saving = false;
                action('save').disabled = false;
                updateActions();
            }
        }

        let previewProforma = false;
        let printFormat = 'a4';

        function documentMarkup(thermal = false) {
            const customerName = customer?.name || details.walkInName || 'Walk-in Customer';
            const heading = previewProforma ? 'PROFORMA' : quote ? 'QUOTATION' : 'SALES ORDER';
            const dateLabel = value => value ? new Intl.DateTimeFormat('en-IN', { day:'2-digit', month:'short', year:'numeric' })
                .format(new Date(value.length === 10 ? value + 'T12:00:00' : value)) : '—';
            const totals = { subtotal:0, discount:0, cgst:0, sgst:0, igst:0 };
            const noTax = details.gstOff || details.isReverseCharge === 'Y' || details.isExport === 'Y';
            for (const line of lines) {
                totals.subtotal += rounded(number(line.quantity) * number(line.rate));
                totals.discount += rounded(number(line.quantity) * number(line.rate) * number(line.discount) / 100);
                totals.cgst += number(line.cgst); totals.sgst += number(line.sgst); totals.igst += number(line.igst);
            }
            const summaryRows = [['Subtotal',totals.subtotal],...(totals.discount ? [['Discount',-totals.discount]] : []),
                ...(totals.igst ? [['IGST',totals.igst]] : [['CGST',totals.cgst],['SGST',totals.sgst]])];
            const adjustment = rounded(number(state.savedTotal) - (totals.subtotal - totals.discount + totals.cgst + totals.sgst + totals.igst));
            if (adjustment) summaryRows.push(['Other adjustments',adjustment]);
            const summary = summaryRows.map(([label,amount]) => `<div><span>${label}</span><strong>${money.format(amount)}</strong></div>`).join('');
            const rows = lines.map((line,index) => {
                const base = line.taxable != null ? number(line.taxable) : rounded(number(line.quantity) * number(line.rate) * (1 - number(line.discount) / 100));
                const total = money.format(base + number(line.tax));
                const gst = noTax ? 0 : number(line.gst);
                return thermal ? `<tr><td><strong>${html(line.description)}</strong><small>${money.format(number(line.rate))} / ${html(line.unit)} · GST ${gst}%${number(line.discount) ? ' · Disc. ' + html(line.discount) + '%' : ''}</small></td><td>${html(line.quantity)}</td><td>${total}</td></tr>` :
                    `<tr><td>${index + 1}</td><td><strong>${html(line.description)}</strong></td><td>${html(line.hsn || '—')}</td>
                    <td>${html(line.quantity)}<small>${html(line.unit)}</small></td><td>${money.format(number(line.rate))}</td>
                    <td>${number(line.discount) ? html(line.discount) + '%' : '—'}</td><td>${gst}%</td><td>${total}</td></tr>`;
            }).join('');
            const terms = state.settlementTerms.find(term => term.id === details.settlementTermId)?.name;
            const metadata = [[quote ? 'Quotation date' : 'Order date',dateLabel(state.date)],
                ...(quote && details.validUntil ? [['Valid until',dateLabel(details.validUntil)]] : []),['Revision',state.revision]];
            const information = [['Valid from',dateLabel(details.validFrom || state.date)],
                ...(details.requiredBy ? [['Required by',dateLabel(details.requiredBy)]] : []),
                ...(terms ? [['Payment terms',terms]] : []),['Currency','INR'],...(noTax ? [['GST','Not charged']] : [])];
            return `<article class="zsw-print-sheet${thermal ? ' zsw-print-receipt' : ''}" data-print-document>
                <header><div class="zsw-print-seller"><small>Prepared by</small><h4>${html(state.owner)}</h4></div>
                    <div class="zsw-print-identity"><h3>${heading}</h3><span>${html(state.reference)}</span></div></header>
                <dl class="zsw-print-meta">${metadata.map(([label,value]) => `<div><dt>${html(label)}</dt><dd>${html(value)}</dd></div>`).join('')}</dl>
                <div class="zsw-print-parties"><section><h5>Prepared for</h5><strong>${html(customerName)}</strong>
                    ${['phone','address','email','gstin'].filter(key => details[key]).map(key => `<p>${key === 'gstin' ? 'GSTIN: ' : ''}${html(details[key])}</p>`).join('')}</section>
                    <section><h5>Document details</h5><dl>${information.map(([label,value]) => `<div><dt>${html(label)}</dt><dd>${html(value)}</dd></div>`).join('')}</dl></section></div>
                <section class="zsw-print-items"><h5>Items <span>${lines.length}</span></h5>
                <table>${thermal ? '<colgroup><col style="width:52%"><col style="width:16%"><col style="width:32%"></colgroup><thead><tr><th>Item</th><th>Qty</th><th>Total</th></tr></thead>' :
                    '<colgroup><col style="width:4%"><col style="width:28%"><col style="width:10%"><col style="width:10%"><col style="width:14%"><col style="width:8%"><col style="width:8%"><col style="width:18%"></colgroup><thead><tr><th>#</th><th>Item / description</th><th>HSN/SAC</th><th>Qty / unit</th><th>Rate</th><th>Disc.</th><th>GST</th><th>Total</th></tr></thead>'}
                <tbody>${rows}</tbody></table></section>
                <div class="zsw-print-bottom"><div class="zsw-print-copy">
                    ${details.terms ? `<section class="zsw-print-notes"><h5>Terms &amp; conditions</h5><p>${html(details.terms)}</p></section>` : ''}
                    ${details.notes ? `<section class="zsw-print-notes"><h5>Notes</h5><p>${html(details.notes)}</p></section>` : ''}
                </div><div class="zsw-print-totals">${summary}<div class="zsw-print-grand"><span>${quote || previewProforma ? 'Estimated total' : 'Order total'}</span><strong>${money.format(number(state.savedTotal))}</strong></div></div></div>
                <footer><strong>${html(state.reference)}</strong><span>${quote || previewProforma ? 'Not a tax invoice' : 'Sales order'} · Amounts in INR</span></footer>
            </article>`;
        }

        function renderPrintDocument() {
            $('[data-print-scroll]').innerHTML = documentMarkup(printFormat === 'thermal');
            set('[data-print-help]', printFormat === 'thermal' ? 'Choose your 3-inch printer in the print dialog.' : 'Choose Save as PDF or your A4 printer in the print dialog.');
            set('[data-act="print-document"]', printFormat === 'thermal' ? 'Print 3-inch' : 'Print / Save PDF');
        }

        function print(proforma = false) {
            savedAction(() => {
                previewProforma = proforma;
                open(proforma ? 'Proforma preview' : quote ? 'Quotation preview' : 'Sales order preview',
                    `<div class="zsw-print-controls"><label>Print format <select data-print-format><option value="a4">PDF / A4</option><option value="thermal">3-inch printer</option></select></label></div>
                    <div class="zsw-print-scroll" data-print-scroll></div><p class="zsw-print-help" data-print-help></p>
                    <footer class="zsw-modal-footer"><button type="button" data-act="close">Close</button><button type="button" class="zsw-primary" data-act="print-document">Print / Save PDF</button></footer>`);
                dialog.classList.add('zsw-print-dialog');
                $('[data-print-format]').value = printFormat;
                renderPrintDocument();
            });
        }

        function printDocument() {
            const frame = document.createElement('iframe');
            frame.title = 'Print document';
            frame.className = 'zsw-print-frame';
            frame.style.width = printFormat === 'thermal' ? '80mm' : '210mm';
            frame.addEventListener('load', () => {
                frame.contentWindow.addEventListener('afterprint', () => frame.remove(), { once: true });
                frame.contentWindow.print();
            }, { once: true });
            const stylesheet = document.querySelector('link[href*="sales-document-workspace.css"]')?.href || '/zenithstatic/css/sales-document-workspace.css?v=13';
            frame.srcdoc = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${html(state.reference)}</title><link rel="stylesheet" href="${html(stylesheet)}">
                <style>@page{size:${printFormat === 'thermal' ? 'auto' : 'A4'};margin:${printFormat === 'thermal' ? '4mm' : '12mm'}}body{margin:0;background:white}
                .zsw-print-sheet{box-shadow:none;border:0;margin:0;padding:0;min-height:0;width:${printFormat === 'thermal' ? '72mm' : '100%'};max-width:100%}</style></head>
                <body>${documentMarkup(printFormat === 'thermal')}</body></html>`;
            root.append(frame);
        }

        function conversionPreview() {
            if (!quote) {
                confirm('Create invoice?', 'This creates an invoice from the saved sales order.', 'Create invoice', 'confirm-convert');
                return;
            }
            open('Convert to sales order?', `<section class="zsw-convert-summary"><p>${html(state.reference)} → <strong>Sales order</strong></p>
                <strong class="zsw-convert-total">${money.format(state.savedTotal)}</strong>
                <small>The final order number is assigned when you convert.</small></section>
                <footer class="zsw-modal-footer"><button type="button" data-act="close">Cancel</button><button type="button" class="zsw-primary" data-act="confirm-convert">Convert</button></footer>`);
            dialog.classList.add('zsw-convert-dialog');
        }

        function exportItems() {
            const cell = value => {
                const text = String(value ?? '');
                return '"' + (/^[=+\-@\t\r]/.test(text) ? "'" : '') + text.replaceAll('"', '""') + '"';
            };
            const csv = [['Product', 'Mode', 'Rate', 'Quantity', 'Unit', 'Discount %', 'GST %', 'HSN/SAC'],
                ...lines.map(line => [line.description, line.mode, line.rate, line.quantity, line.unit, line.discount, line.gst, line.hsn])]
                .map(row => row.map(cell).join(',')).join('\r\n');
            const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
            const link = document.createElement('a');
            link.href = url;
            link.download = (state.reference || 'sales-draft').replaceAll('/', '-') + '-items.csv';
            link.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
        }

        root.addEventListener('click', event => {
            const tab = event.target.closest('[data-item-tab]');
            if (tab) return itemTab(tab.dataset.itemTab);
            const group = event.target.closest('[data-product-group]');
            if (group) {
                productGroup = group.dataset.productGroup;
                drawFinderFilters();
                query.focus();
                searchProducts(true, true);
                return;
            }
            const product = event.target.closest('[data-product-index]');
            if (product) return insertProduct(found[Number(product.dataset.productIndex)]);
            const option = event.target.closest('[data-customer-option]');
            if (option) return chooseCustomer(Number(option.dataset.customerOption));
            const days = event.target.closest('[data-days]');
            if (days && editable) {
                const start = new Date((details.validFrom || state.date) + 'T12:00:00Z');
                start.setUTCDate(start.getUTCDate() + Number(days.dataset.days));
                details.validUntil = start.toISOString().slice(0, 10);
                days.closest('details').open = false;
                drawDuration();
                $('[data-detail="validUntil"]').value = details.validUntil;
                markDirty();
                return;
            }
            const button = event.target.closest('[data-act]');
            if (!button || button.disabled) return;
            const key = button.dataset.act;
            const row = button.closest('[data-row]');
            if ($('.zsw-more').contains(button)) $('.zsw-more').open = false;
            switch (key) {
                case 'close': dialog.close(); break;
                case 'close-products': clearResults(); query.focus(); break;
                case 'find': query.focus(); searchProducts(true); break;
                case 'product-filters': query.focus(); searchProducts(true, true); break;
                case 'reset-product-filters': productGroup = ''; productLocation = ''; stockFilter = 'all'; drawFinderFilters(); searchProducts(true, true); break;
                case 'terms': showTerms(); break;
                case 'apply-terms': Object.assign(details, modalFields()); dialog.close(); markDirty(); drawTotals(); break;
                case 'customer':
                    if (!showFields) showCustomer();
                    else { showFields = choosing = false; customerInput.value = ''; drawCustomer(); }
                    break;
                case 'gst': details.gstOff = !details.gstOff; markDirty(); drawTotals(); break;
                case 'add-custom': showLine(null); break;
                case 'line-detail': showLine(Number(row.dataset.row)); break;
                case 'apply-line': applyLine(); break;
                case 'mode-price': {
                    const mode = dialogBody.querySelector('[data-modal-field=mode]').value;
                    dialogBody.querySelector('[data-modal-field=rate]').value = itemProduct.modes[mode];
                    itemTotal();
                    break;
                }
                case 'remove': lines.splice(Number(row.dataset.row), 1); markDirty(); drawLines(); break;
                case 'clear': confirm('Clear all items?', 'This removes every item from the current draft.', 'Clear items', 'confirm-clear'); break;
                case 'confirm-clear': lines.length = 0; dialog.close(); markDirty(); drawLines(); query.focus(); break;
                case 'print': print(); break;
                case 'proforma-preview': print(true); break;
                case 'print-document': printDocument(); break;
                case 'convert': savedAction(conversionPreview); break;
                case 'confirm-convert': post(quote ? 'convertToOrder' : 'convertToInvoice'); break;
                case 'revision': savedAction(() => confirm('Create a new version?', 'A new revision will open for editing.', 'New version', 'confirm-revision')); break;
                case 'confirm-revision': post('createRevision'); break;
                case 'share-menu':
                case 'share': savedAction(() => {
                    const message = [state.owner, name + ' ' + state.reference, customer?.name || details.walkInName,
                        'Total ' + money.format(state.savedTotal), details.validUntil && 'Valid until ' + details.validUntil]
                        .filter(Boolean).join('\n');
                    open('Share on WhatsApp', '<p>' + html(message).replaceAll('\n', '<br>') +
                        '</p><a target="_blank" rel="noopener" href="https://wa.me/' +
                        String(details.phone || '').replace(/\D/g, '') + '?text=' + encodeURIComponent(message) + '">Open WhatsApp</a>');
                }); break;
                case 'native': {
                    const native = document.querySelector('.zsw-native');
                    if (native) { native.open = true; native.scrollIntoView({ block: 'start', behavior: 'smooth' }); }
                    break;
                }
                case 'activity': open(quote ? 'Quotation activity' : 'Order activity', '<p>' + html([state.date, state.reference, 'Revision ' + state.revision,
                    state.status, state.origin && 'From ' + state.origin].filter(Boolean).join(' · ')) + '</p>'); break;
                case 'csv': exportItems(); break;
                case 'help': open('Keyboard shortcuts', '<p><kbd>/</kbd> Find product · <kbd>↑</kbd> <kbd>↓</kbd> Select · <kbd>Enter</kbd> Add or start the next search</p>' +
                    '<p><kbd>Alt+G</kbd> Product filters · <kbd>F2</kbd> Sales modes · <kbd>F3</kbd> Customer · <kbd>F4</kbd> Terms &amp; notes</p>' +
                    '<p><kbd>F6</kbd> New quotation version · <kbd>F8</kbd> Save · <kbd>F9</kbd> Print · <kbd>F10</kbd> Convert</p>' +
                    '<p><kbd>Alt+↑</kbd> <kbd>Alt+↓</kbd> Reorder line · <kbd>Alt+Delete</kbd> Remove line</p>'); break;
            }
        });

        root.addEventListener('change', event => {
            if (event.target.matches('[data-print-format]')) {
                printFormat = event.target.value;
                renderPrintDocument();
            }
        });

        root.addEventListener('input', event => {
            const input = event.target;
            if (dialog.classList.contains('zsw-item-dialog') && input.matches('[data-modal-field]')) return itemTotal();
            if (input === query) return searchProducts();
            if (input === facility) { productLocation = ''; markDirty(); }
            if (input.dataset.detail) {
                details[input.dataset.detail] = input.value;
                drawDuration();
                if (input.dataset.detail === 'phone' && !choosing) drawCustomer();
                markDirty();
            }
            if (input.dataset.line) {
                lines[Number(input.closest('[data-row]').dataset.row)][input.dataset.line] = input.value;
                markDirty();
                drawTotals();
            }
        });

        customerInput.addEventListener('focus', () => { if (customerInput.value.trim() || state.customers?.length) drawCustomers(); });
        customerInput.addEventListener('input', () => {
            customerPending = !state.orderId;
            chooseWhenReady = false;
            drawCustomers();
        });
        customerInput.addEventListener('blur', () => { if (document.hasFocus()) commitCustomer(); });
        customerResults.addEventListener('mousedown', event => event.preventDefault());
        customerInput.addEventListener('keydown', event => {
            if (event.key === 'Escape') {
                event.preventDefault();
                customerInput.value = '';
                showFields = false;
                query.focus();
            } else if (event.key === 'Enter') {
                event.preventDefault();
                if (!customerInput.value.trim() && customerIndex < 0) query.focus();
                else if (customerPending) chooseWhenReady = true;
                else if (customerIndex >= 0) chooseCustomer(customerIndex);
                else query.focus();
            } else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && !event.altKey) {
                event.preventDefault();
                if (customerResults.hidden) drawCustomers();
                const step = event.key === 'ArrowDown' ? 1 : -1;
                if (customerOptions.length) highlightCustomer(customerIndex < 0 ? (step > 0 ? 0 : customerOptions.length - 1) :
                    (customerIndex + step + customerOptions.length) % customerOptions.length);
            }
        });

        root.addEventListener('keydown', event => {
            if (event.target !== query) return;
            if (event.key === 'Escape') { clearResults(); return; }
            if (event.key === 'Enter') {
                event.preventDefault();
                if (found.length && !results.hidden) insertProduct(found[selected < 0 ? 0 : selected]);
                else searchProducts(true, true);
            }
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault();
                if (results.hidden) searchProducts(true, true);
                else if (found.length) highlight((selected + (event.key === 'ArrowDown' ? 1 : -1) + found.length) % found.length);
            }
        });

        document.addEventListener('keydown', event => {
            if (!root.isConnected || dialog.open || event.defaultPrevented) return;
            if ((event.key === 'F8' || ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's')) && editable) {
                event.preventDefault();
                form.requestSubmit();
            } else if ((event.key === 'F9' || ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'p')) && !action('print').disabled) {
                event.preventDefault();
                print(quote && event.shiftKey);
            } else if (event.key === 'F10' && !action('convert').disabled) {
                event.preventDefault();
                action('convert').click();
            } else if (editable && event.altKey && event.key.toLowerCase() === 'g' && !action('product-filters').hidden) {
                event.preventDefault();
                query.focus(); searchProducts(true, true);
            } else if (editable && event.key === 'F2') {
                event.preventDefault();
                const mode = $('[data-mode]');
                mode.focus();
                mode.showPicker?.();
            } else if (editable && event.key === 'F3') {
                event.preventDefault();
                showCustomer();
            } else if (event.key === 'F4') {
                event.preventDefault();
                showTerms();
            } else if (quote && event.key === 'F6' && !action('revision').hidden) {
                event.preventDefault();
                action('revision').click();
            } else if (editable && event.key === '/' && !event.target.matches('input,textarea,select,[contenteditable]')) {
                event.preventDefault();
                query.focus();
            }
            const row = event.target.closest('[data-row]');
            if (!editable || !root.contains(row)) return;
            const index = Number(row.dataset.row);
            if (event.key === 'Enter' && event.target.dataset.line) {
                event.preventDefault();
                query.focus();
                query.select();
            }
            if (event.altKey && ['Delete', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
                event.preventDefault();
                const next = index + (event.key === 'ArrowUp' ? -1 : 1);
                if (event.key === 'Delete') lines.splice(index, 1);
                else if (next >= 0 && next < lines.length) [lines[index], lines[next]] = [lines[next], lines[index]];
                else return;
                markDirty();
                drawLines();
                focusLine(event.key === 'Delete' ? Math.min(index, lines.length - 1) : next, 'quantity');
            }
        }, { signal: lifecycle.signal });

        document.addEventListener('click', event => {
            if (root.isConnected && !event.target.closest('[data-product-search]')) clearResults();
            for (const menu of root.querySelectorAll('.zsw-more[open],.zsw-presets[open]')) if (!menu.contains(event.target)) menu.open = false;
        }, { capture: true, signal: lifecycle.signal });
        window.addEventListener('beforeunload', event => {
            if (root.isConnected && dirty && !leaving) {
                event.preventDefault();
                event.returnValue = '';
            }
        }, { signal: lifecycle.signal });

        form.addEventListener('submit', event => {
            event.preventDefault();
            saveDraft();
        });

        const customerReady = rows => {
            const choose = chooseWhenReady;
            chooseWhenReady = customerPending = false;
            if (rows) state.customers = rows;
            if (document.activeElement !== customerInput) {
                if (exactCustomers(rows || [], customerInput.value.trim()).length > 1) set('[data-customer-search-status]', 'More than one customer matches. Pick one.');
                return;
            }
            drawCustomers();
            const term = customerInput.value.trim();
            if (!choose || !rows || !term) return;
            // Enter was pressed before these results were visible, so only take one the text names exactly.
            const exact = exactCustomers(rows, term);
            if (exact.length === 1) pickCustomer(exact[0]);
            else if (!rows.length) useTyped(term);
            else return;
            (showFields ? $('[data-detail="phone"]') : query).focus();
        };
        const stopCustomerSearch = customerSearch(root, endpoint + 'workspaceLookup', customerReady, () => { state.customers = []; customerReady(); });
        set('[data-dirty]', state.orderId ? 'Saved' : 'Not saved');
        $('[data-dirty]').toggleAttribute('data-pending', !state.orderId);
        drawFinderFilters();
        drawCustomer();
        drawDuration();
        drawLines();
        return () => {
            stopCustomerSearch();
            clearResults();
            itemRequest?.abort();
            lifecycle.abort();
        };
    }

    let activeWorkspace;
    let unmount;
    function findWorkspace() {
        const workspace = document.getElementById('sales-document-workspace') || document.querySelector('.zsw-register');
        if (workspace === activeWorkspace) return;
        if (unmount) unmount();
        activeWorkspace = workspace;
        unmount = workspace ? (workspace.id === 'sales-document-workspace' ? mount(workspace) : mountRegister(workspace)) : null;
    }
    findWorkspace();
    new MutationObserver(findWorkspace).observe(document.body, { childList: true, subtree: true });
})();
