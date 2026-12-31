(function () {
    'use strict';
    if (window.zenithPurchaseToStock) return;
    window.zenithPurchaseToStock = true;
    const formatQty = new Intl.NumberFormat('en-IN', {maximumFractionDigits: 6}).format;
    const short = (expected, actual) => Math.max(0, Math.round((expected - actual) * 1e6) / 1e6);
    const missingReason = (reason, note) => !reason || (reason === 'other' && !note.trim());
    const selectedReason = (select, value) => Array.from(select.options).find(option => option.value === value)?.textContent;

    function prepare(form) {
        const find = key => form.querySelector('[data-' + key + ']');
        const rows = Array.from(form.querySelectorAll('[data-grn-line]'));
        const modal = find('grn-dialog'), reason = find('shortage-reason'), note = find('shortage-note');
        const money = new Intl.NumberFormat('en-IN', {style:'currency', currency:form.dataset.currency}).format;
        let current;
        function refresh() {
            let units = 0, total = 0, products = 0;
            for (const row of rows) {
                const qty = Number(row.querySelector('[data-qty]').value);
                const missing = short(row.dataset.available, qty);
                const reasonInput = row.querySelector('[data-reason]');
                if (!missing) {
                    reasonInput.value = '';
                    row.querySelector('[data-note]').value = '';
                }
                const button = row.querySelector('[data-edit-shortage]');
                button.hidden = !missing;
                button.textContent = 'Short by ' + formatQty(missing) + ' · ' +
                    (reasonInput.value ? selectedReason(reason, reasonInput.value) + ' · Edit reason' : 'Select reason');
                const amount = qty * Number(row.querySelector('[data-cost]').value);
                row.querySelector('[data-line-total]').textContent = money(amount);
                units += qty;
                if (qty > 0) products++;
                total += amount;
            }
            const charges = Array.from(form.querySelectorAll('[data-charge]')).reduce((sum, input) => sum + Number(input.value), 0);
            find('grn-quantity').textContent = formatQty(units);
            if (find('grn-count')) find('grn-count').textContent = products + (products === 1 ? ' product' : ' products');
            find('grn-total').textContent = money(total);
            find('grn-charges').textContent = money(charges);
            find('grn-value').textContent = money(total + charges);
        }
        function open(row) {
            current = row;
            find('shortage-context').textContent = row.dataset.label + ' · ' +
                formatQty(short(row.dataset.available, row.querySelector('[data-qty]').value)) + ' not included';
            reason.value = row.querySelector('[data-reason]').value;
            note.value = row.querySelector('[data-note]').value;
            find('dialog-error').textContent = '';
            modal.showModal();
            reason.focus();
        }
        form.addEventListener('input', event => {
            if (event.target.matches('[data-qty], [data-cost], [data-charge]')) refresh();
        });
        form.addEventListener('click', event => {
            if (event.target.closest('[data-full-delivery]')) {
                for (const row of rows) row.querySelector('[data-qty]').value = row.dataset.available;
                refresh();
            }
            if (event.target.closest('[data-edit-shortage]')) open(event.target.closest('[data-grn-line]'));
        });
        find('save-shortage').addEventListener('click', () => {
            if (missingReason(reason.value, note.value)) {
                find('dialog-error').textContent = 'Choose a reason and add notes if you select Other.';
                (reason.value ? note : reason).focus();
                return;
            }
            current.querySelector('[data-reason]').value = reason.value;
            current.querySelector('[data-note]').value = note.value.trim();
            modal.close();
            refresh();
        });
        form.addEventListener('submit', event => {
            if (modal.open) { event.preventDefault(); return; }
            if (event.submitter?.value === 'approvePo' && !window.confirm('Approve this order? Stock changes after Inventory confirms the delivery.'))
                event.preventDefault();
            if (event.submitter?.value !== 'send') return;
            const row = rows.find(row => !row.querySelector('[data-edit-shortage]').hidden &&
                missingReason(row.querySelector('[data-reason]').value, row.querySelector('[data-note]').value));
            if (row) { event.preventDefault(); open(row); }
        });
        refresh();
    }

    function review(form) {
        const find = key => form.querySelector('[data-' + key + ']');
        const modal = find('review-dialog'), confirmation = find('confirm-dialog');
        if (!modal) return;
        const rows = Array.from(form.querySelectorAll('[data-review-line]')).filter(row => Number(row.dataset.available) > 0);
        const actual = find('actual'), reason = find('review-reason'), note = find('review-note');
        const tracking = Array.from(modal.querySelectorAll('[data-tracking-field]'));
        const serials = find('serial-numbers');
        const usesSerials = () => current.dataset.serial === 'true' && Number(actual.value) > 0;
        const reviews = new Map();
        const confirm = find('confirm-review'), post = find('post');
        const expected = rows.reduce((sum, row) => sum + Number(row.dataset.available), 0);
        let current, submitting = false;
        const accepted = () => Array.from(reviews.values()).reduce((sum, value) => sum + Number(value.actual), 0);
        const difference = () => short(current.dataset.available, actual.value);
        function updateShortage() {
            find('review-serials').hidden = !usesSerials();
            const missing = difference();
            find('review-shortage').hidden = missing === 0;
            find('review-missing').textContent = 'Short by ' + formatQty(missing);
            if (!missing) { reason.value = ''; note.value = ''; }
        }
        function refresh() {
            for (const row of rows) {
                const value = reviews.get(row.dataset.seq);
                row.querySelector('[data-review-label]').textContent = value ? 'Edit review' : 'Review goods';
                row.querySelector('[data-reviewed-qty]').textContent = value ? formatQty(Number(value.actual)) : '—';
                const missing = value ? short(row.dataset.available, value.actual) : 0;
                row.querySelector('[data-shortfall]').textContent = !value ? '' : missing
                    ? 'Short by ' + formatQty(missing) + ' · ' + selectedReason(reason, value.reason) : 'Reviewed';
            }
            find('stock-to-add').textContent = formatQty(accepted());
            find('pending-after').textContent = formatQty(short(expected, accepted()));
            find('review-count').textContent = reviews.size + ' of ' + rows.length + ' pending products reviewed';
            confirm.disabled = reviews.size !== rows.length;
            confirm.textContent = !confirm.disabled && accepted() === 0 ? 'Record shortage (no stock)' : 'Confirm receiving & add stock';
        }
        form.addEventListener('click', event => {
            if (event.target.closest('[data-review]')) {
                current = event.target.closest('[data-review-line]');
                const saved = reviews.get(current.dataset.seq) || {};
                actual.max = current.dataset.available;
                actual.step = current.dataset.serial === 'true' ? '1' : '0.000001';
                actual.value = saved.actual ?? actual.max;
                serials.value = saved.serialNumbersText || '';
                reason.value = saved.reason || '';
                note.value = saved.note || '';
                for (const input of tracking) input.value = saved[input.dataset.trackingField] || '';
                find('tracking').open = current.dataset.batch === 'true';
                find('review-product').textContent = current.dataset.label + ' · ' + formatQty(Number(actual.max)) + ' available';
                find('dialog-error').textContent = '';
                updateShortage();
                modal.showModal();
                actual.focus();
            }
            if (event.target.closest('[data-review-all]')) {
                if (!window.confirm('Confirm that all untracked goods arrived in full. This replaces their existing reviews. Review tracked goods separately.')) return;
                for (const row of rows) {
                    if (row.dataset.batch !== 'true' && row.dataset.serial !== 'true')
                        reviews.set(row.dataset.seq, {actual:row.dataset.available,before:row.dataset.before});
                }
                refresh();
            }
            if (event.target.closest('[data-confirm-review]')) {
                const amount = accepted();
                find('confirm-text').textContent = amount > 0
                    ? 'Add ' + formatQty(amount) + ' accepted units to ' + form.dataset.location + '. ' +
                        formatQty(short(expected, amount)) + ' units will remain pending.'
                    : 'Record shortages and keep all pending quantities open.';
                post.textContent = amount ? 'Confirm & add stock' : 'Record shortage';
                confirmation.showModal();
            }
        });
        actual.addEventListener('input', updateShortage);
        find('save-review').addEventListener('click', () => {
            const trackingValues = Object.fromEntries(tracking.map(input => [input.dataset.trackingField,input.value]));
            const serialNumbers = usesSerials() ? serials.value.split(/\r?\n/).map(number => number.trim()).filter(Boolean) : [];
            let error = '';
            if (!actual.value || !actual.checkValidity()) error = 'Enter a quantity from zero to the available amount.';
            else if (difference() && missingReason(reason.value, note.value)) error = 'Choose a reason and add notes if you select Other.';
            else if (usesSerials() && Number(actual.value) > 1000) error = 'Review up to 1,000 serial-tracked units per receipt.';
            else if (usesSerials() && (serialNumbers.length !== Number(actual.value) ||
                serialNumbers.some(number => number.length > 100) ||
                new Set(serialNumbers.map(number => number.toUpperCase())).size !== serialNumbers.length)) {
                error = 'Enter one unique serial number, up to 100 characters, for each accepted unit.';
            }
            else if (Number(actual.value) > 0 && current.dataset.batch === 'true' && !trackingValues.batchNumber.trim()) error = 'Enter the batch or lot number.';
            if (error) { find('dialog-error').textContent = error; return; }
            reviews.set(current.dataset.seq, {actual:actual.value,before:current.dataset.before,
                reason:reason.value,note:note.value.trim(),serialNumbersText:serialNumbers.join('\n'),...trackingValues});
            modal.close();
            refresh();
        });
        form.addEventListener('submit', event => {
            if (submitting || event.submitter !== post || !confirmation.open || reviews.size !== rows.length) {
                event.preventDefault(); return;
            }
            form.elements.namedItem('reviewJson').value = JSON.stringify(Object.fromEntries(reviews));
            submitting = true;
            post.disabled = true;
        });
        refresh();
    }

    function scan() {
        for (const form of document.querySelectorAll('[data-p2s-grn], [data-p2s-receiving]')) {
            if (form.dataset.p2sBound || !form.querySelector('[data-p2s-end]')) continue;
            form.dataset.p2sBound = 'true';
            form.addEventListener('click', event => event.target.closest('[data-dismiss]')?.closest('dialog')?.close());
            if (form.matches('[data-p2s-grn]')) prepare(form);
            else review(form);
        }
    }
    const editedRows = page => Array.from(page.querySelectorAll('[data-p2s-po-line]')).filter(row => row.querySelector('[data-save-line]')?.hidden === false);
    // Saving or removing a line reloads the page, so changes typed in the other lines must not be dropped.
    function keepOtherLines(event) {
        const row = event.target.closest('[data-p2s-po-line]'), page = row.closest('.p2s-po-page');
        const others = editedRows(page).filter(other => other !== row);
        if (event.submitter?.matches('[data-remove-po-line]')) {
            if (others.length) { event.preventDefault(); showUnsaved(page); }
            return;
        }
        if (!others.every(other => other.querySelector('form').reportValidity())) { event.preventDefault(); return; }
        event.target.elements.otherLinesJson.value = JSON.stringify(others.map(other => ({orderItemSeqId:other.dataset.seq,
            quantity:other.querySelector('[data-po-qty]').value, unitAmount:other.querySelector('[data-po-cost]').value})));
    }
    function showUnsaved(page) {
        const note = page.querySelector('[data-po-unsaved]');
        note.hidden = false;
        note.focus();
    }

    function refreshOrder(page) {
        const summary = page.querySelector('[data-po-summary]');
        const rows = Array.from(page.querySelectorAll('[data-p2s-po-line]')).filter(row => row.querySelector('[data-po-qty]'));
        if (!summary) return;
        const currency = new Intl.NumberFormat('en-IN', {style:'currency', currency:summary.dataset.currency}).format;
        let units = 0, total = 0, unsaved = false;
        for (const row of rows) {
            const qty = row.querySelector('[data-po-qty]'), price = row.querySelector('[data-po-cost]');
            const dirty = qty.value !== qty.defaultValue || price.value !== price.defaultValue;
            row.querySelector('[data-save-line]').hidden = !dirty;
            const amount = Number(qty.value) * Number(price.value);
            row.querySelector('[data-po-line-total]').textContent = currency(amount);
            units += Number(qty.value);
            total += amount;
            unsaved ||= dirty;
        }
        summary.querySelector('[data-po-total-qty]').textContent = formatQty(units);
        summary.querySelector('[data-po-grand-total]').textContent = currency(total);
        summary.querySelector('[data-po-count]').textContent = rows.length;
        page.querySelector('[data-po-count-label]').textContent = rows.length + (rows.length === 1 ? ' product' : ' products');
        page.querySelector('[data-po-units]').textContent = formatQty(units) + ' units';
        const place = summary.querySelector('[data-place-order]');
        if (place) place.disabled = !rows.length;
        const unsavedNote = page.querySelector('[data-po-unsaved]');
        if (unsavedNote) unsavedNote.hidden = !unsaved;
    }

    function patchOrderLine(page, saved) {
        const list = page.querySelector('[data-po-lines]');
        let row = Array.from(list.rows).find(item => item.dataset.seq === saved.seq);
        if (!row) {
            row = page.querySelector('[data-po-row-template]').content.firstElementChild.cloneNode(true);
            const form = row.querySelector('form');
            form.id = 'po-line-' + saved.seq;
            form.elements.orderItemSeqId.value = saved.seq;
            for (const input of row.querySelectorAll('[form]')) input.setAttribute('form', form.id);
            row.dataset.seq = saved.seq;
            row.dataset.product = saved.productId;
            list.querySelector('[data-po-empty]')?.remove();
            list.append(row);
        }
        row.querySelector('[data-po-label]').textContent = saved.label;
        row.querySelector('[data-po-code]').textContent =
            (saved.code ? 'Code: ' + saved.code : '') + (saved.expected ? ' · Expected ' + saved.expected : '');
        for (const [selector, value, label] of [
            ['[data-po-qty]',saved.quantity,'Quantity'],
            ['[data-po-cost]',saved.unitAmount,'Purchase price']
        ]) {
            const field = row.querySelector(selector);
            field.defaultValue = field.value = value;
            field.setAttribute('aria-label',label + ' for ' + saved.label);
        }
        row.querySelector('[data-remove-po-line]').setAttribute('aria-label','Remove ' + saved.label);
        refreshOrder(page);
    }

    async function addOrderProduct(event, form) {
        event.preventDefault();
        if (form.dataset.addPending) return;
        const page = form.closest('.p2s-po-page');
        const modal = form.querySelector('[data-purchase-product-dialog]');
        const error = modal.querySelector('[data-po-add-error]');
        const submit = modal.querySelector('button[type="submit"]');
        const data = new URLSearchParams(new FormData(form));
        error.hidden = true;
        const existing = Array.from(page.querySelectorAll('[data-p2s-po-line]'))
            .find(row => row.dataset.product === data.get('productId'));
        if (existing && Array.from(existing.querySelectorAll('[data-po-qty], [data-po-cost]'))
                .some(input => input.value !== input.defaultValue)) {
            error.textContent = 'Save your changes to this product’s order line before adding more.';
            error.hidden = false;
            return;
        }
        form.dataset.addPending = 'true';
        submit.disabled = true;
        submit.textContent = 'Adding…';
        try {
            const response = await fetch(form.dataset.addUrl, {
                method:'POST', body:data, cache:'no-store', headers:{Accept:'application/json'}
            });
            if (!response.headers.get('content-type')?.includes('application/json'))
                throw new Error('The order could not be verified. Reopen it before retrying.');
            const payload = await response.json();
            if (!response.ok || !payload.line?.seq)
                throw new Error(payload.error || payload.errors || 'The product could not be added.');
            patchOrderLine(page, payload.line);
            modal.close();
            const toast = form.querySelector('[data-po-add-status]');
            toast.hidden = false;
            toast.textContent = payload.line.label + ' added to order.';
            clearTimeout(form.poToastTimer);
            form.poToastTimer = setTimeout(() => { toast.hidden = true; }, 3500);
        } catch (failure) {
            error.textContent = failure instanceof TypeError
                ? 'The connection was interrupted. Reopen the order to check whether the product was added.' : failure.message;
            error.hidden = false;
        } finally {
            delete form.dataset.addPending;
            submit.disabled = false;
            submit.textContent = 'Add to order';
        }
    }

    function start() {
        scan();
        document.addEventListener('click', event => {
            const opener = event.target.closest('[data-p2s-open]');
            if (opener) document.getElementById(opener.dataset.p2sOpen)?.showModal();
            const closer = event.target.closest('[data-p2s-close]');
            if (closer) closer.closest('dialog')?.close();
        });
        document.addEventListener('input', event => {
            if (event.target.matches('[data-po-qty], [data-po-cost]')) refreshOrder(event.target.closest('.p2s-po-page'));
        });
        document.addEventListener('submit', event => {
            if (event.target.matches('form[data-add-url]')) {
                addOrderProduct(event, event.target);
                return;
            }
            if (event.target.matches('[data-p2s-po-line] form')) keepOtherLines(event);
            if (event.defaultPrevented) return;
            if (event.submitter?.matches('[data-remove-po-line]') && !window.confirm('Remove this product from the order?')) event.preventDefault();
            if (event.submitter?.matches('[data-cancel-grn]') && !window.confirm('Cancel this draft delivery?')) event.preventDefault();
            if (event.submitter?.matches('[data-cancel-po]') && !window.confirm('Cancel this purchase order?')) event.preventDefault();
            if (event.submitter?.matches('[data-complete-po]') &&
                !window.confirm('Mark this purchase order completed? Any unreceived balance will close.')) event.preventDefault();
            if (event.target.matches('[data-approve-po]') && !window.confirm('Approve this order? Approval does not change stock.')) event.preventDefault();
            if (event.submitter?.matches('[data-place-order], [data-save-draft]') &&
                editedRows(event.target.closest('.p2s-po-page')).length) {
                event.preventDefault();
                showUnsaved(event.target.closest('.p2s-po-page'));
            }
        });
        new MutationObserver(records => {
            if (records.some(record => Array.from(record.addedNodes).some(node => node.nodeType === 1))) scan();
        }).observe(document.body,{childList:true,subtree:true});
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',start,{once:true});
    else start();
})();
