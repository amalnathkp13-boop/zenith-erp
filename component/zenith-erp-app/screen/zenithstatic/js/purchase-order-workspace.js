(function () {
    'use strict';

    function bind(form) {
        const $ = selector => form.querySelector(selector);
        const all = selector => [...form.querySelectorAll(selector)];
        const byName = name => form.elements.namedItem(name);
        const lines = $('[data-po-lines]');
        const error = $('[data-po-error]');
        const template = $('[data-po-row] tr');
        const search = $('[data-po-search]');
        const finder = $('#po-product-results');
        const results = $('[data-po-results]');
        const resultNote = $('[data-po-result-note]');
        const supplier = byName('vendorPartyId');
        const saveButton = $('[data-po-save-button]');
        const requestId = crypto.randomUUID();
        const currency = form.dataset.currency;
        const money = new Intl.NumberFormat('en-IN', {style:'currency', currency});
        const qtyFormat = new Intl.NumberFormat('en-IN', {maximumFractionDigits:6});
        const rowState = new WeakMap();
        let products = [], activeIndex = 0, pendingSearch, searchSequence = 0, saving = false;

        function setError(message) {
            error.textContent = message;
        }

        async function read(params) {
            const url = new URL(form.dataset.catalog, location.href);
            for (const [key,value] of Object.entries(params)) url.searchParams.set(key,value);
            return json(await fetch(url,{cache:'no-store',headers:{Accept:'application/json'}}));
        }

        async function json(response) {
            if (!response.headers.get('Content-Type')?.includes('application/json')) {
                throw Error('The server response could not be read. Reload and try again.');
            }
            const body = await response.json().catch(() => ({}));
            if (!response.ok || body.error) throw Error(body.error || 'The request could not be completed.');
            return body;
        }

        function updateTotals() {
            const rows = [...lines.rows];
            let quantity = 0, total = 0;
            rows.forEach((row,index) => {
                const qty = Number(row.querySelector('[data-po-qty]').value);
                const unitPrice = row.querySelector('[data-po-price]').value;
                const amount = qty * Number(unitPrice);
                quantity += qty;
                total += amount;
                row.querySelector('[data-po-index]').textContent = index + 1;
                row.querySelector('[data-po-amount]').textContent = unitPrice === '' ? '—' : money.format(amount);
            });
            all('[data-po-count]').forEach(el => el.textContent = rows.length);
            all('[data-po-total]').forEach(el => el.textContent = money.format(total));
            $('[data-po-quantity]').textContent = qtyFormat.format(quantity);
            $('[data-po-empty]').hidden = rows.length > 0;
        }

        async function quote(row) {
            const state = rowState.get(row);
            const qty = row.querySelector('[data-po-qty]');
            const price = row.querySelector('[data-po-price]');
            const source = row.querySelector('[data-po-source]');
            if (!state.productId || state.manual || !qty.validity.valid) return;
            const sequence = ++state.quoteSequence;
            price.value = '';
            source.textContent = 'Finding buying price…';
            updateTotals();
            try {
                const result = await read({productId:state.productId,quantity:qty.value});
                if (!row.isConnected || sequence !== state.quoteSequence || state.manual) return;
                price.value = result.amount ?? '';
                source.textContent = result.source || 'Enter unit price';
            } catch (failure) {
                if (!row.isConnected || sequence !== state.quoteSequence || state.manual) return;
                source.textContent = 'Enter unit price';
                setError(failure.message);
            }
            updateTotals();
        }

        function addItem(product) {
            if (lines.rows.length >= 100) { setError('A purchase order can contain up to 100 items.'); return; }
            const row = template.cloneNode(true);
            const qty = row.querySelector('[data-po-qty]');
            const price = row.querySelector('[data-po-price]');
            const description = row.querySelector('[data-po-description]');
            rowState.set(row,{productId:product?.id || '', manual:false, quoteSequence:0});
            qty.disabled = price.disabled = false;
            if (product) {
                row.querySelector('[data-po-name]').textContent = product.name;
                row.querySelector('[data-po-code]').textContent = product.code;
            } else {
                description.disabled = description.hidden = false;
                description.required = true;
                description.placeholder = 'Item description';
            }
            lines.append(row);
            closeFinder();
            search.value = '';
            updateTotals();
            if (product) quote(row);
            (product ? qty : description).focus();
        }

        function highlight(scroll = false) {
            const buttons = [...results.querySelectorAll('[data-product]')];
            buttons.forEach((button,index) => button.classList.toggle('selected',index === activeIndex));
            if (scroll) buttons[activeIndex]?.scrollIntoView({block:'nearest'});
        }

        function setView(view) {
            results.dataset.view = view;
            all('[data-po-view]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.poView === view)));
            $('[data-po-finder-keys]').textContent = view === 'grid'
                ? 'Arrow keys select · Enter add · Esc close'
                : '↑ ↓ select · Enter add · Esc close';
        }

        function drawProducts(options, parent) {
            products = options;
            activeIndex = 0;
            $('[data-po-finder-title]').textContent = parent ? 'Choose a variant · ' + parent.name : 'Find a product';
            $('[data-po-back]').hidden = !parent;
            $('[data-po-custom]').hidden = Boolean(parent);
            results.replaceChildren();
            for (const [index,item] of options.entries()) {
                const button = document.createElement('button');
                button.type = 'button';
                button.dataset.product = index;
                const name = document.createElement('span');
                name.className = 'piw-product-name';
                const title = document.createElement('strong');
                title.textContent = item.name;
                const code = document.createElement('small');
                code.textContent = item.code;
                name.append(title,code);
                const detail = document.createElement('span');
                detail.className = 'po-product-group';
                detail.textContent = item.group || '';
                const action = document.createElement('span');
                action.className = 'piw-buying-rate';
                action.textContent = item.variants?.length || item.amount == null ? '' : money.format(item.amount);
                const add = document.createElement('span');
                add.className = 'piw-add';
                add.textContent = item.variants?.length ? '›' : '+';
                add.setAttribute('aria-hidden','true');
                button.append(name,detail,action,add);
                results.append(button);
            }
            if (!options.length) {
                const empty = document.createElement('p');
                empty.className = 'piw-no-products';
                empty.textContent = 'No products found.';
                results.append(empty);
            }
            highlight();
        }

        async function findProducts() {
            clearTimeout(pendingSearch);
            const sequence = ++searchSequence;
            finder.hidden = false;
            search.setAttribute('aria-expanded','true');
            resultNote.textContent = 'Searching…';
            products = [];
            results.replaceChildren();
            try {
                const result = await read({search:search.value.trim()});
                if (sequence !== searchSequence) return;
                drawProducts(result.options || []);
                resultNote.textContent = result.moreProducts ? 'Showing the first 30 results. Refine your search for more.' : products.length + ' results';
            } catch (failure) {
                if (sequence === searchSequence) resultNote.textContent = failure.message;
            }
        }

        function closeFinder() {
            clearTimeout(pendingSearch);
            ++searchSequence;
            finder.hidden = true;
            search.setAttribute('aria-expanded','false');
        }

        function pick(index) {
            const product = products[index];
            if (!product) return;
            if (product.variants?.length) {
                drawProducts(product.variants,product);
                resultNote.textContent = product.variants.length + ' variants';
                results.querySelector('button')?.focus();
            } else {
                addItem(product);
            }
        }

        async function showSupplier() {
            const id = supplier.value;
            all('[data-po-supplier]').forEach(el => el.value = '');
            if (!id) return;
            $('[data-po-supplier="name"]').value = supplier.selectedOptions[0].text;
            try {
                const result = await read({supplierId:id});
                if (supplier.value !== id) return;
                all('[data-po-supplier]').forEach(el => el.value = result.supplier?.[el.dataset.poSupplier] || '');
            } catch (failure) {
                if (supplier.value === id) setError(failure.message);
            }
        }

        form.addEventListener('click', event => {
            const button = event.target.closest('button');
            if (!button || saving) return;
            if (button.matches('[data-po-find]')) { search.focus(); findProducts(); }
            else if (button.matches('[data-po-close]')) { closeFinder(); search.focus(); }
            else if (button.matches('[data-po-back]')) { search.focus(); findProducts(); }
            else if (button.matches('[data-po-view]')) setView(button.dataset.poView);
            else if (button.matches('[data-po-custom]')) addItem();
            else if (button.matches('[data-product]')) pick(Number(button.dataset.product));
            else if (button.matches('[data-po-remove]')) { button.closest('tr').remove(); updateTotals(); search.focus(); }
        });

        form.addEventListener('input', event => {
            const input = event.target;
            const row = input.closest('tr');
            if (input === search) {
                clearTimeout(pendingSearch);
                ++searchSequence;
                products = [];
                results.replaceChildren();
                pendingSearch = setTimeout(findProducts,180);
            } else if (input.matches('[data-po-qty],[data-po-price]')) {
                const state = rowState.get(row);
                if (input.matches('[data-po-price]')) {
                    state.manual = true;
                    row.querySelector('[data-po-source]').textContent = '';
                } else {
                    clearTimeout(state.quoteTimer);
                    if (state.productId && !state.manual) {
                        ++state.quoteSequence;
                        row.querySelector('[data-po-price]').value = '';
                        state.quoteTimer = setTimeout(() => quote(row),180);
                    }
                }
                updateTotals();
            }
        });

        form.addEventListener('keydown', event => {
            const vertical = event.key === 'ArrowDown' || event.key === 'ArrowUp';
            const horizontal = event.key === 'ArrowLeft' || event.key === 'ArrowRight';
            const onProduct = event.target.matches('[data-product]');
            const grid = results.dataset.view === 'grid';
            if (event.key === 'Escape' && !finder.hidden) { event.preventDefault(); closeFinder(); search.focus(); }
            else if (event.key === '/' && !event.target.matches('input,select,textarea')) { event.preventDefault(); search.focus(); }
            else if (event.key === 'F8') { event.preventDefault(); form.requestSubmit(); }
            else if ((vertical && (event.target === search || onProduct)) || (grid && horizontal && onProduct)) {
                event.preventDefault();
                if (finder.hidden) { findProducts(); return; }
                if (!products.length) return;
                const current = onProduct ? Number(event.target.dataset.product) : activeIndex;
                const direction = event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1 : -1;
                if (grid) {
                    const columns = getComputedStyle(results).gridTemplateColumns.split(' ').length;
                    const next = current + direction * (vertical ? columns : 1);
                    if (next >= 0 && next < products.length) activeIndex = next;
                } else {
                    activeIndex = (current + direction + products.length) % products.length;
                }
                highlight(true);
                if (onProduct) results.querySelector('.selected')?.focus();
            } else if (event.key === 'Enter' && event.target === search) {
                event.preventDefault();
                if (!finder.hidden && products.length) pick(activeIndex);
                else findProducts();
            }
        });

        form.addEventListener('submit', async event => {
            event.preventDefault();
            if (saving) return;
            setError('');
            if (!lines.rows.length) { setError('Add at least one order item.'); search.focus(); return; }
            const draft = {
                requestId, vendorPartyId:supplier.value, orderDate:byName('orderDate').value,
                deliveryDate:byName('deliveryDate').value, orderName:byName('orderName').value,
                lines:[...lines.rows].map(row => {
                    const state = rowState.get(row);
                    return { productId:state.productId, description:row.querySelector('[data-po-description]').value.trim(),
                        quantity:row.querySelector('[data-po-qty]').value, unitAmount:row.querySelector('[data-po-price]').value,
                        useCatalogPrice:Boolean(state.productId && !state.manual) };
                })
            };
            saving = saveButton.disabled = true;
            try {
                const result = await json(await fetch(form.dataset.save,{method:'POST',cache:'no-store',
                    body:new URLSearchParams({moquiSessionToken:form.dataset.token,payloadJson:JSON.stringify(draft)}),
                    headers:{Accept:'application/json'}}));
                if (!result.orderId) throw Error('The purchase order could not be saved.');
                const url = new URL(form.dataset.orderUrl,location.href);
                url.searchParams.set('orderId',result.orderId);
                location.assign(url.href);
            } catch (failure) {
                setError(failure.message);
                saving = saveButton.disabled = false;
            }
        });

        supplier.addEventListener('change',showSupplier);
        const due = byName('deliveryDate');
        const date = byName('orderDate');
        date.addEventListener('change', () => { due.min = date.value; });
        due.min = date.value;
        $('[data-po-currency]').textContent = currency === 'INR' ? '(₹)' : '(' + currency + ')';
        if (supplier.value) showSupplier();
        updateTotals();
    }

    window.zenithPurchaseOrder = function () {
        for (const form of document.querySelectorAll('[data-po-workspace]:not([data-po-ready])')) {
            form.dataset.poReady = 'true';
            bind(form);
        }
    };
    window.zenithPurchaseOrder();
})();
