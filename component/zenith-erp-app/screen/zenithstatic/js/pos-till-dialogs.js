/* The POS and KOT tills use the same payment and close-session cards. */
(function () {
    'use strict';
    const CS = '₹';
    const fmt = n => Number(n).toLocaleString('en-IN', {maximumFractionDigits:2});
    const fmt2 = n => Number(n).toLocaleString('en-IN', {minimumFractionDigits:2,maximumFractionDigits:2});
    const esc = value => String(value).replace(/[&<>]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
    function cashQuickBtns(total) {
        var seen = {}, amounts = [], steps = [1, 10, 50, 100, 500, 1000];
        amounts.push(total); seen[total] = true;
        for (var i = 0; i < steps.length; i++) {
            var r = Math.ceil(total / steps[i]) * steps[i];
            if (r > total && !seen[r]) { amounts.push(r); seen[r] = true; }
            if (amounts.length >= 5) break;
        }
        var h = '';
        for (var i = 0; i < amounts.length; i++) {
            h += '<button type="button" class="pos-cash-quick" data-amt="'+amounts[i]+'" style="padding:10px 16px;border:1px solid #4caf50;border-radius:8px;background:#fff;color:#2e7d32;font-size:15px;font-weight:700;cursor:pointer">'
                + CS + fmt(amounts[i]) + '</button>';
        }
        return h;
    }

    function cashMarkup(total, submit) {
        return '<div class="pos-cash-panel" style="border:2px solid #4caf50;border-radius:10px;padding:14px;background:#e8f5e9">'
                + '<div style="text-align:center;font-size:17px;font-weight:700;color:#2e7d32;margin-bottom:6px" id="pos-cash-title">CASH PAYMENT</div>'
                + '<div style="text-align:center;font-size:24px;font-weight:800;color:#333;margin-bottom:14px">Bill: '+CS+fmt(total)+'</div>'
                + '<div style="display:flex;align-items:center;gap:10px;margin-bottom:10px">'
                + '<label for="pos-cash-received" style="min-width:80px;font-size:14px;font-weight:700;color:#2e7d32;text-align:right">Received</label>'
                + '<input id="pos-cash-received" name="cashAmount" type="number" class="pos-cash-input" value="" placeholder="Enter amount" step="0.01" min="0" autocomplete="off" style="flex:1;min-width:0;padding:14px 10px;border:2px solid #4caf50;border-radius:8px;font-size:22px;text-align:right;box-sizing:border-box;outline:none"/>'
                + '</div>'
                + '<div class="pos-cash-change" aria-live="polite" style="text-align:center;font-size:20px;font-weight:700;margin-bottom:12px;min-height:32px"></div>'
                + '<button type="' + (submit ? 'submit' : 'button') + '" class="pos-cash-confirm" disabled style="width:100%;padding:16px;background:#4caf50;color:#fff;border:none;border-radius:10px;font-size:17px;font-weight:700;cursor:pointer;margin-bottom:8px;opacity:0.5">&#128176; CONFIRM PAYMENT</button>'
                + '<div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:14px;justify-content:center">'
                + cashQuickBtns(total) + '</div>'
                + '<button type="button" class="pos-cash-cancel" style="display:block;width:100%;text-align:center;padding:12px;background:#f5f5f5;border:none;border-radius:8px;color:#666;font-size:14px;font-weight:600;cursor:pointer">&#10006; CANCEL</button>'
                + '</div>';
    }

    function updateCash(panel, total) {
        const input = panel.querySelector('.pos-cash-input');
        const change = panel.querySelector('.pos-cash-change');
        const confirm = panel.querySelector('.pos-cash-confirm');
        const diff = Math.round(Number(input.value) * 100) - Math.round(total * 100);
        const valid = input.value !== '' && input.validity.valid;
        change.textContent = !valid ? '' : diff < 0 ? '⚠ Short: '+CS+fmt(-diff/100)+' more needed'
            : diff === 0 ? '✔ Exact Amount' : 'Change: '+CS+fmt(diff/100);
        change.style.color = diff < 0 ? '#e53935' : diff === 0 ? '#2e7d32' : '#016bf7';
        change.style.fontSize = diff < 0 ? '20px' : diff === 0 ? '22px' : '26px';
        change.style.letterSpacing = diff > 0 ? '0.5px' : '';
        confirm.disabled = !valid || diff < 0;
        confirm.style.opacity = confirm.disabled ? '0.5' : '1';
        return !confirm.disabled;
    }

    function digitalMarkup(method, due, offline = false) {
        const isUpi = method === 'UPI';
        const icon = isUpi ? '&#128241;' : '&#128179;';
        const label = isUpi ? 'UPI Payment' : 'Card Payment';
        const where = isUpi ? 'UPI / QR app' : 'card machine';
        const accent = isUpi ? '#9c27b0' : '#2196f3';
        return '<div style="background:#fff;border-radius:14px;max-width:420px;width:100%;padding:20px;box-shadow:0 10px 40px rgba(0,0,0,0.4);font-family:inherit">'
            + '<div style="font-size:18px;font-weight:800;color:#222;margin-bottom:14px" id="pos-digital-title">' + icon + ' ' + label + '</div>'
            + '<div style="display:flex;justify-content:space-between;align-items:center;font-size:16px;margin-bottom:6px"><span style="color:#666">Amount</span><b style="color:#222;font-size:24px">&#8377; ' + due.toFixed(2) + '</b></div>'
            + '<div style="font-size:14px;color:#5d4037;line-height:1.6;margin:12px 0 18px;padding:11px 13px;background:#fff8e1;border:1px solid #ffe082;border-radius:9px">Take the payment on the <b>' + where + '</b> first. Press <b>Confirm</b> only after it shows <b>approved</b>. If it failed or you tapped by mistake, press <b>Cancel</b> &mdash; no bill is created.'
            + (offline ? ' POS cannot verify the payment provider while offline.' : '') + '</div>'
            + '<div data-pos-tender-row style="display:flex;gap:10px"><button type="button" id="posPayConfCancel" style="flex:1;padding:14px;font-size:15px;font-weight:700;border:1px solid #bbb;background:#f5f5f5;color:#444;border-radius:10px;cursor:pointer">Cancel</button>'
            + '<button type="button" id="posPayConfOk" style="flex:2;padding:14px;font-size:16px;font-weight:800;border:none;background:' + accent + ';color:#fff;border-radius:10px;cursor:pointer">Confirm Payment Received</button></div>'
            + '</div>';
    }

    function smsReceiptUrl(transactionId) {
        const route = document.getElementById('pos-terminal-root')?.dataset?.smsReceiptUrl;
        if (!route) return null;
        const address = new URL(route, window.location.href);
        address.searchParams.set('transactionId', transactionId);
        return address.href;
    }

    function openReceiptChoice(method, due, onChoice, completion) {
        if (document.getElementById('posPayConfirmOverlay')) return null;
        const dialog = document.createElement('dialog');
        dialog.id = 'posPayConfirmOverlay';
        dialog.setAttribute('aria-labelledby', 'pos-save-bill-title');
        dialog.setAttribute('aria-describedby', 'pos-save-bill-total');
        dialog.style.cssText = 'width:640px;max-width:calc(100vw - 24px);max-height:calc(100dvh - 24px);box-sizing:border-box;margin:auto;padding:0;border:0;border-radius:18px;background:white;color:#172033;box-shadow:0 16px 50px rgba(17,24,39,.25);font-family:inherit';
        const button = 'flex:1;min-width:0;min-height:52px;padding:12px 10px;border-radius:10px;font:inherit;font-weight:700;cursor:pointer;line-height:1.3;';
        const savedBill = 'Bill ' + completion.billNumber + ' is saved' + (completion.deviceSaved || completion.offline ? ' on this device' : '') + '.';
        const change = Number(completion.change) > 0 ? ' Change given: ' + CS + fmt2(completion.change) + '.' : '';
        dialog.innerHTML = '<style>'
            + '#posPayConfirmOverlay::backdrop{background:rgba(31,41,55,.6)}'
            + '#posPayConfirmOverlay button:disabled{opacity:.65;cursor:wait}'
            + '#posPayConfirmOverlay button:focus{outline:2px solid #2563eb!important;outline-offset:3px!important;box-shadow:0 0 0 5px #dbeafe}'
            + 'html:has(#posPayConfirmOverlay[open]) :is(#posCashTenderOverlay,#posCreditOverlay,#posOfflineDialog,.pos-cash-panel,.pos-split-panel),'
            + 'html:has(#posPayConfirmOverlay[open]) :is(#posCashTenderOverlay,#posOfflineDialog)::backdrop{visibility:hidden}'
            + '</style>'
            + '<div style="padding:clamp(20px,4vw,30px);text-align:center">'
            + '<div aria-hidden="true" style="display:grid;place-items:center;width:56px;height:56px;margin:0 auto 16px;border:1px solid #86d99b;border-radius:50%;background:#e2f7e8;color:#159536;font-size:30px">&#10003;</div>'
            + '<h2 id="pos-save-bill-title" style="font-size:clamp(24px,4vw,32px);font-weight:750;line-height:1.2;margin:0 0 12px;color:#111827">Payment Complete</h2>'
            + '<p id="pos-save-bill-total" style="font-size:16px;line-height:1.6;margin:0 0 10px;overflow-wrap:anywhere">' + esc(savedBill + change) + '</p>'
            + (completion.offline ? '<p style="font-size:14px;color:#64748b;margin:0 0 12px">This bill will sync automatically when the connection returns.</p>' : '')
            + (completion.onWhatsApp && !completion.offline ? '<button type="button" id="posPayWhatsApp" style="width:100%;padding:12px;border:1px solid #168543;border-radius:8px;background:#fff;color:#168543;font:inherit;font-weight:700">WhatsApp PDF (optional)</button>' : '')
            + (completion.smsUrl && !completion.offline ? '<p style="margin:10px 0 0"><a id="posPaySms" class="btn btn-default" href="' + esc(completion.smsUrl) + '" target="_blank" rel="noopener">SMS receipt (optional)</a></p>' : '')
            + '<p role="alert" hidden style="font-size:14px;color:#b91c1c;margin:0 0 12px"></p>'
            + '<div style="display:flex;gap:12px;border-top:1px solid #e2e8f0;padding-top:20px;margin-top:22px">'
            + '<button type="button" id="posPaySave" autofocus style="' + button + 'border:1px solid #174680;background:#fff;color:#174680">Save</button>'
            + '<button type="button" id="posPaySavePrint" style="' + button + 'border:1px solid #174680;background:#174680;color:#fff">Save &amp; print</button>'
            + '</div></div>';
        const save = dialog.querySelector('#posPaySave');
        const print = dialog.querySelector('#posPaySavePrint');
        const error = dialog.querySelector('[role=alert]');
        const share = dialog.querySelector('#posPayWhatsApp');
        const sms = dialog.querySelector('#posPaySms');
        if (share) share.onclick = () => completion.onWhatsApp();
        let pending = false, completed = false;
        async function choose(shouldPrint) {
            if (pending || completed) return;
            pending = save.disabled = print.disabled = true;
            error.hidden = true;
            try {
                if (await onChoice(shouldPrint) !== false) { completed = true; dialog.close(); }
            } catch (cause) {
                error.textContent = cause?.message || 'The bill is saved. Printing could not be started. Try printing from History.';
                error.hidden = false;
            } finally {
                pending = save.disabled = print.disabled = false;
            }
        }
        save.onclick = () => choose(false);
        print.onclick = () => choose(true);
        dialog.addEventListener('cancel', event => { if (pending) event.preventDefault(); });
        dialog.addEventListener('click', event => { if (event.target === dialog && !pending) dialog.close(); });
        dialog.addEventListener('keydown', event => {
            if (['ArrowLeft','ArrowRight','Left','Right'].includes(event.key)) {
                event.preventDefault();
                if (!pending) (document.activeElement === save ? print : save).focus();
            } else if (event.key === 'Enter') {
                event.preventDefault();
                if (!event.repeat) { if (document.activeElement === share) share.click(); else if (document.activeElement === sms) sms.click(); else choose(document.activeElement === print); }
            }
        });
        dialog.addEventListener('close', () => dialog.remove(), {once:true});
        (document.fullscreenElement || document.body).append(dialog);
        dialog.showModal();
        save.focus();
        return dialog;
    }

    function splitMarkup(total, formOpen = '', formClose = '') {
        const methods = [
            ['Cash', 'cash', '&#128176;'], ['UPI', 'upi', '&#128241;'], ['Card', 'card', '&#128179;']
        ];
        const rows = methods.map(([label, key, icon]) =>
            '<div class="pos-split-method" data-method="'+key+'">'
            + '<div class="pos-split-row"><label for="pos-split-'+key+'" class="pos-split-label"><span aria-hidden="true">'+icon+'</span> '+label+'</label>'
            + '<div class="pos-split-amount"><span aria-hidden="true">'+CS+'</span><input id="pos-split-'+key+'" type="number" name="'+key+'Amount" aria-label="'+label+' amount" value="0" step="0.01" min="0" inputmode="decimal" autocomplete="off"/></div>'
            + '<button type="button" class="pos-split-fill" data-fill="'+key+'" aria-label="Fill remaining with '+label+'">Fill remaining</button></div>'
            + (key === 'cash' ? '' : '<div class="pos-split-ref" hidden><label for="pos-split-'+key+'-ref">'+label+' reference <span>(optional)</span></label><input id="pos-split-'+key+'-ref" type="text" name="'+key+'Ref" placeholder="Enter '+label+' reference" autocomplete="off"/></div>')
            + '</div>'
        ).join('');
        return '<div class="pos-split-panel" role="group" aria-labelledby="pos-split-title">'
            + '<header class="pos-split-header"><span class="pos-split-kicker">CHECKOUT</span><h2 id="pos-split-title">Split payment</h2><p>Allocate the bill across payment methods.</p></header>'
            + formOpen
            + '<div class="pos-split-summary" aria-live="polite">'
            + '<div><span>Bill total</span><strong>'+CS+fmt2(total)+'</strong></div>'
            + '<div><span>Total entered</span><strong class="pos-split-entered">'+CS+'0.00</strong></div>'
            + '<div class="pos-split-balance"><span>Remaining balance</span><strong class="pos-split-remaining">'+CS+fmt2(total)+'</strong></div></div>'
            + '<div class="pos-split-methods">'+rows+'</div>'
            + '<p class="pos-split-hint" aria-live="polite">Enter the payment amounts to cover the bill.</p>'
            + '<div class="pos-split-actions"><button type="button" class="pos-split-cancel">Cancel</button><button type="submit" class="pos-split-confirm" disabled>Confirm split</button></div>'
            + formClose + '</div>';
    }

    function updateSplit(panel, total, options = {}) {
        const keys = ['cash', 'card', 'upi'];
        const inputs = keys.map(key => panel.querySelector('[name="'+key+'Amount"]'));
        const valid = inputs.every(input => input.value !== '' && input.validity.valid && Number.isFinite(Number(input.value)));
        const amounts = inputs.map(input => Math.round(Number(input.value || 0) * 100));
        const bill = Math.round(Number(total) * 100);
        const entered = amounts.reduce((sum, amount) => sum + amount, 0);
        const remaining = Math.max(0, bill - entered);
        const change = Math.max(0, entered - bill);
        const noncash = amounts[1] + amounts[2];
        const cashChange = change > 0 && noncash === 0 && !options.exact;
        const canConfirm = valid && bill > 0 && entered >= bill && noncash <= bill
            && (entered === bill || cashChange)
            && amounts.filter(amount => amount > 0).length >= (options.minMethods || 1);
        panel.querySelector('.pos-split-entered').textContent = CS + fmt2(entered / 100);
        const balance = panel.querySelector('.pos-split-balance');
        balance.classList.toggle('is-paid', remaining === 0 && canConfirm);
        balance.classList.toggle('is-change', cashChange && valid);
        balance.querySelector('span').textContent = cashChange ? 'Change due' : 'Remaining balance';
        panel.querySelector('.pos-split-remaining').textContent = CS + fmt2((cashChange ? change : remaining) / 100);
        keys.slice(1).forEach((key, index) => {
            panel.querySelector('[data-method="'+key+'"] .pos-split-ref').hidden = amounts[index + 1] <= 0;
        });
        panel.querySelector('.pos-split-hint').textContent = !valid ? 'Enter valid amounts with up to two decimal places.'
            : noncash > bill ? 'Card and UPI together cannot exceed the bill total.'
            : entered > bill && !cashChange ? 'Card and UPI splits must add up exactly to the bill total.'
            : remaining > 0 ? 'Add '+CS+fmt2(remaining / 100)+' to cover the bill.'
            : options.minMethods && amounts.filter(amount => amount > 0).length < options.minMethods ? 'Use at least two payment methods.'
            : change > 0 ? 'Return '+CS+fmt2(change / 100)+' in cash change.' : 'Ready to complete the bill.';
        panel.querySelector('.pos-split-confirm').disabled = !canConfirm;
        return canConfirm;
    }

    function bindSplit(panel, total, options = {}) {
        panel.addEventListener('input', event => {
            if (event.target.matches('.pos-split-amount input')) updateSplit(panel, total, options);
        });
        panel.addEventListener('focusin', event => {
            if (event.target.matches('.pos-split-amount input')) event.target.select();
        });
        panel.addEventListener('click', event => {
            const fill = event.target.closest('.pos-split-fill');
            if (!fill) return;
            const key = fill.dataset.fill;
            const others = ['cash', 'card', 'upi'].filter(method => method !== key)
                .reduce((sum, method) => sum + Math.round(Number(panel.querySelector('[name="'+method+'Amount"]').value || 0) * 100), 0);
            const input = panel.querySelector('[name="'+key+'Amount"]');
            input.value = (Math.max(0, Math.round(total * 100) - others) / 100).toFixed(2);
            updateSplit(panel, total, options);
            input.focus();
        });
        updateSplit(panel, total, options);
    }

    function creditMarkup(options) {
        var savedOnly = options && options.savedCustomersOnly;
        return '<div style="background:#fff;border-radius:16px;width:420px;max-width:90vw;max-height:90vh;overflow-y:auto;box-shadow:0 12px 48px rgba(0,0,0,0.3)">'
            + '<div style="padding:18px 20px;background:#e65100;color:#fff;text-align:center;font-size:18px;font-weight:700" id="pos-credit-title">&#128196; Credit / Pay Later</div>'
            + '<div style="padding:20px 24px">'
            + '<div style="font-size:13px;color:#666;margin-bottom:14px">'+(savedOnly ? 'Choose a customer saved in Contacts. Walk-in customers cannot receive credit.' : 'Choose a saved customer or add one below.')+' Record any amount paid now; the balance remains in Credit Bills.</div>'
            + '<label for="credit-name" style="font-size:13px;font-weight:600;color:#555;display:block;margin-bottom:4px">Customer Name *</label>'
            + '<div style="position:relative;margin-bottom:12px">'
            + '<input id="credit-name" type="text" autocomplete="off" placeholder="Type to search your saved customers&hellip;" style="width:100%;padding:11px 14px;border:2px solid #ffb74d;border-radius:8px;font-size:15px;box-sizing:border-box;outline:none"/>'
            + '<div id="credit-cust-results" style="display:none;position:absolute;top:100%;left:0;right:0;z-index:20;background:#fff;border:1px solid #ccc;border-radius:8px;box-shadow:0 6px 20px rgba(0,0,0,0.18);max-height:160px;overflow-y:auto;margin-top:4px"></div>'
            + '</div>'
            + '<label for="credit-phone" style="font-size:13px;font-weight:600;color:#555;display:block;margin-bottom:4px">Customer Phone *</label>'
            + '<input id="credit-phone" type="tel" inputmode="tel" autocomplete="off" placeholder="10 to 15 digits" style="width:100%;padding:11px 14px;border:2px solid #ffb74d;border-radius:8px;font-size:15px;box-sizing:border-box;outline:none"/>'
            + '<button id="credit-add-customer" type="button" '+(savedOnly?'hidden ':'')+'style="margin-top:7px;padding:0;border:0;background:none;color:#016bf7;font-weight:700;cursor:pointer">+ Add customer with this name and phone</button>'
            + '<div data-pos-tender-row style="display:flex;gap:10px;margin-top:15px"><label style="flex:1;font-size:13px;font-weight:600;color:#555">Paid now (₹)<input id="credit-upfront" type="number" min="0" step="0.01" inputmode="decimal" value="0" style="display:block;width:100%;margin-top:4px;padding:11px 14px;border:2px solid #ffb74d;border-radius:8px;font-size:15px;box-sizing:border-box"/></label>'
            + '<label style="flex:1;font-size:13px;font-weight:600;color:#555">Method<select id="credit-upfront-method" style="display:block;width:100%;margin-top:4px;padding:11px 14px;border:2px solid #ffb74d;border-radius:8px;font-size:15px;box-sizing:border-box"><option value="Cash">Cash</option><option value="Card">Card</option><option value="UPI">UPI</option></select></label></div>'
            + '<label style="display:block;margin-top:12px">Credit days for this bill<input id="credit-days" type="number" min="0" max="3650" step="1" placeholder="Customer term, e.g. 2 or 30" style="display:block;width:100%;padding:10px;border:1px solid #dbeaff;border-radius:8px;box-sizing:border-box"></label>'
            + '<p id="credit-date-preview" style="font-size:12px;color:#6b7280" aria-live="polite"></p>'
            + '<label style="display:block">Reason if overriding customer terms (manager)<input id="credit-terms-reason" maxlength="255" style="display:block;width:100%;padding:10px;border:1px solid #dbeaff;border-radius:8px;box-sizing:border-box"></label>'
            + '<div id="credit-due-preview" aria-live="polite" style="margin-top:9px;font-size:13px;font-weight:700;color:#c62828"></div>'
            + '<div data-pos-tender-row style="display:flex;gap:12px;margin-top:20px">'
            + '<button type="button" id="credit-cancel" style="flex:1;padding:14px;border:2px solid #ccc;border-radius:10px;font-size:15px;font-weight:700;cursor:pointer;background:#fff;color:#555">Cancel</button>'
            + '<button type="button" id="credit-confirm" style="flex:1;padding:14px;border:none;border-radius:10px;font-size:15px;font-weight:700;cursor:pointer;background:#e65100;color:#fff">Complete Credit Sale</button>'
            + '</div></div></div>';
    }

    function openClose({sessionId, summary:d, close, onClosed, warning}) {
        if (document.getElementById('posCloseSessionOverlay')) return;
        const dialog = document.createElement('dialog');
        dialog.className = 'pos-close-overlay';
        dialog.id = 'posCloseSessionOverlay';
        dialog.setAttribute('role','dialog');
        dialog.setAttribute('aria-labelledby','pos-close-title');
        var row = function(label, val, color) {
            return '<div style="display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid #eee">'
                + '<span style="color:#555;font-size:15px">'+label+'</span>'
                + '<span style="font-weight:700;font-size:15px;color:'+(color||'#333')+'">'+CS+fmt2(val)+'</span></div>';
        };
        var html = '<div style="background:#fff;border-radius:16px;padding:28px 32px;width:484px;max-width:100%;max-height:calc(100vh - 24px);max-height:calc(100dvh - 24px);overflow-y:auto;overscroll-behavior:contain;box-sizing:border-box;box-shadow:0 12px 40px rgba(0,0,0,0.3)">'
            + '<div style="text-align:center;font-size:22px;font-weight:800;color:#031a3c;margin-bottom:4px" id="pos-close-title">Close Session</div>'
            + '<div style="text-align:center;font-size:13px;color:#888;margin-bottom:18px">Session #'+esc(sessionId)+'</div>'
            + '<div style="background:#f5f5f5;border-radius:10px;padding:14px 16px;margin-bottom:16px">'
            + '<div style="font-size:13px;font-weight:700;color:#777;text-transform:uppercase;margin-bottom:8px">Session Summary</div>'
            + '<div style="display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid #eee">'
            + '<span style="color:#555;font-size:15px">Bills Completed</span>'
            + '<span style="font-weight:700;font-size:15px;color:#016bf7">'+Number(d.billCount)+'</span></div>'
            + row('Total Sales', d.totalSales, '#2e7d32')
            + '</div>'
            + '<div style="background:#f5f5f5;border-radius:10px;padding:14px 16px;margin-bottom:16px">'
            + '<div style="font-size:13px;font-weight:700;color:#777;text-transform:uppercase;margin-bottom:8px">Cash Breakdown</div>'
            + row('Opening Cash', d.openingCash)
            + row('Cash Received', d.cashReceived, '#2e7d32')
            + row('Change Given', d.changeGiven, '#e65100')
            + (Number(d.movementNet) ? row('Cash Movements (Net)', d.movementNet) : '')
            + '<div style="display:flex;justify-content:space-between;padding:10px 0 4px;border-top:2px solid #031a3c;margin-top:6px">'
            + '<span style="font-weight:800;font-size:17px;color:#031a3c">Expected Cash</span>'
            + '<span style="font-weight:800;font-size:17px;color:#031a3c">'+CS+fmt2(d.expectedCash)+'</span></div>'
            + '</div>'
            + (d.cardReceived > 0 || d.upiReceived > 0 ? '<div style="background:#f5f5f5;border-radius:10px;padding:14px 16px;margin-bottom:16px">'
                + '<div style="font-size:13px;font-weight:700;color:#777;text-transform:uppercase;margin-bottom:8px">Other Payments</div>'
                + (d.cardReceived > 0 ? row('Card', d.cardReceived, '#016bf7') : '')
                + (d.upiReceived > 0 ? row('UPI', d.upiReceived, '#7b1fa2') : '')
                + '</div>' : '')
            + '<div style="margin-bottom:16px">'
            + '<label for="pos-closing-cash" style="font-size:14px;font-weight:700;color:#333;display:block;margin-bottom:6px">Enter Closing Cash Amount</label>'
            + '<input id="pos-closing-cash" type="number" class="pos-close-cash" step="0.01" min="0" value="'+Math.max(0, Number(d.expectedCash)).toFixed(2)+'" style="width:100%;padding:14px 16px;border:2px solid #031a3c;border-radius:10px;font-size:22px;font-weight:700;text-align:right;box-sizing:border-box;outline:none;color:#031a3c"/>'
            + '<div class="pos-close-diff" aria-live="polite" style="text-align:right;margin-top:6px;font-size:14px;font-weight:600"></div>'
            + '</div>'
            + (warning ? '<p style="color:#8a4c10">'+esc(warning)+'</p>' : '')
            + '<p class="pos-close-error" role="alert" hidden style="color:#c62828"></p>'
            + '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">'
            + '<button type="button" class="pos-close-cancel" style="padding:14px;border:2px solid #999;border-radius:10px;font-size:16px;font-weight:700;cursor:pointer;background:#fff;color:#666">Cancel</button>'
            + '<button type="button" class="pos-close-confirm" style="padding:14px;border:none;border-radius:10px;font-size:16px;font-weight:700;cursor:pointer;background:#c62828;color:#fff">&#9724; CLOSE SESSION</button>'
            + '</div></div>';
        dialog.innerHTML = html;
        const panel = dialog.firstElementChild;
        panel.tabIndex = 0;
        const input = dialog.querySelector('.pos-close-cash');
        const difference = dialog.querySelector('.pos-close-diff');
        const cancel = dialog.querySelector('.pos-close-cancel');
        const confirm = dialog.querySelector('.pos-close-confirm');
        const error = dialog.querySelector('.pos-close-error');
        let closing = false;
        function update() {
            const valid = input.value !== '' && input.validity.valid;
            const diff = Math.round(Number(input.value)*100) - Math.round(Number(d.expectedCash)*100);
            difference.textContent = !valid ? '' : diff === 0 ? '✓ Exact match' : diff > 0 ? 'Excess: +'+CS+fmt2(diff/100) : 'Short: '+CS+fmt2(-diff/100);
            difference.style.color = diff === 0 ? '#2e7d32' : diff > 0 ? '#e65100' : '#c62828';
            confirm.disabled = !valid || closing;
        }
        input.addEventListener('input', update);
        input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); confirm.click(); } });
        dialog.addEventListener('keydown', e => {
            if (e.altKey || e.ctrlKey || e.metaKey || !['ArrowDown','ArrowUp','PageDown','PageUp'].includes(e.key)) return;
            e.preventDefault();
            e.stopPropagation();
            panel.scrollBy(0, (e.key.endsWith('Down') ? 1 : -1) * (e.key.startsWith('Page') ? panel.clientHeight : 48));
        });
        dialog.addEventListener('click', e => { if (e.target === dialog && !closing) dialog.close(); });
        dialog.addEventListener('cancel', e => { if (closing) e.preventDefault(); });
        dialog.addEventListener('close', () => dialog.remove());
        cancel.addEventListener('click', () => dialog.close());
        confirm.addEventListener('click', async () => {
            if (confirm.disabled) return;
            closing = true; update(); cancel.disabled = true; input.disabled = true;
            const label = confirm.textContent;
            confirm.textContent = 'Closing…'; error.hidden = true;
            let result;
            try { result = await close(input.value); }
            catch (failure) {
                error.textContent = failure.message; error.hidden = false;
                closing = false; cancel.disabled = false; input.disabled = false; confirm.textContent = label; update(); return;
            }
            dialog.close(); onClosed(result);
        });
        (document.fullscreenElement || document.body).append(dialog);
        dialog.showModal(); update(); input.focus(); input.select();
    }

    function showHandoff(userId, leave) {
        if (document.getElementById('pos-terminal-handoff')) return;
        const dialog = document.createElement('dialog');
        dialog.id = 'pos-terminal-handoff';
        dialog.setAttribute('aria-labelledby', 'pos-terminal-handoff-title');
        dialog.style.cssText = 'max-width:min(460px,90vw);padding:24px;border:1px solid #ddd;border-radius:14px;background:#fff;color:#18182c';
        dialog.innerHTML = '<h2 id="pos-terminal-handoff-title">Billing session closed</h2>'
            + '<p>User <strong></strong> opened this terminal. Your billing session has been closed and the counter is now assigned to that user.</p>'
            + '<button type="button" class="btn btn-primary">Leave billing</button>';
        dialog.querySelector('strong').textContent = userId;
        dialog.querySelector('button').addEventListener('click', leave);
        dialog.addEventListener('cancel', event => event.preventDefault());
        dialog.addEventListener('keydown', event => event.stopPropagation());
        dialog.addEventListener('keyup', event => event.stopPropagation());
        (document.fullscreenElement || document.body).append(dialog);
        dialog.showModal();
    }

    function showIdleClose(leave) {
        if (document.getElementById('pos-idle-closed')) return;
        const dialog = document.createElement('dialog');
        dialog.id = 'pos-idle-closed';
        dialog.setAttribute('aria-labelledby', 'pos-idle-closed-title');
        dialog.style.cssText = 'max-width:min(460px,90vw);padding:24px;border:1px solid #ddd;border-radius:14px;background:#fff;color:#18182c';
        dialog.innerHTML = '<h2 id="pos-idle-closed-title">Session closed automatically</h2>'
            + '<p>This billing session ended after one hour without cashier activity. Unpaid bills have been kept. The drawer cash can be reviewed in Sessions.</p>'
            + '<button type="button" class="btn btn-primary">Open billing</button>';
        dialog.querySelector('button').addEventListener('click', leave);
        dialog.addEventListener('cancel', event => event.preventDefault());
        dialog.addEventListener('keydown', event => event.stopPropagation());
        dialog.addEventListener('keyup', event => event.stopPropagation());
        (document.fullscreenElement || document.body).append(dialog);
        dialog.showModal();
    }

    window.PosTillDialogs = {cashMarkup, updateCash, digitalMarkup, openReceiptChoice, smsReceiptUrl, splitMarkup, updateSplit, bindSplit, creditMarkup, openClose, showHandoff, showIdleClose};
})();
