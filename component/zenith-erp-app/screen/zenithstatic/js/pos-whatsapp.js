(function () {
    'use strict';
    if (window.PosWhatsApp) return;
    const inFlight = new Map();
    function open(options) {
        if (document.getElementById('posWhatsAppDialog')) return;
        const origin = document.activeElement;
        const dialog = document.createElement('dialog');
        dialog.id = 'posWhatsAppDialog';
        dialog.setAttribute('role', 'dialog');
        dialog.setAttribute('aria-labelledby', 'posWhatsAppTitle');
        dialog.style.cssText = 'width:440px;max-width:calc(100vw - 24px);max-height:calc(100dvh - 24px);overflow:auto;margin:auto;padding:24px;border:1px solid #dbe3ee;border-radius:14px;background:#fff;color:#172033;box-shadow:0 18px 60px #17203340;font-family:inherit';
        dialog.innerHTML = '<h2 id="posWhatsAppTitle" style="font-size:22px;margin:0 0 12px">Send bill PDF on WhatsApp</h2>'
            + '<p data-explanation style="line-height:1.6">Checking the saved recipient and WhatsApp delivery options…</p>'
            + '<form><label for="posWhatsAppPhone">Customer WhatsApp number</label>'
            + '<input id="posWhatsAppPhone" type="tel" autocomplete="tel" inputmode="tel" placeholder="Number with country code" style="width:100%;box-sizing:border-box;padding:12px;margin:8px 0 12px;border:1px solid #94a3b8;border-radius:6px;font:inherit"/>'
            + '<p role="status" aria-live="polite" style="line-height:1.6"></p>'
            + '<a id="posWhatsAppManual" hidden target="_blank" rel="noopener noreferrer" style="display:none;margin:12px 0;color:#168543;font-weight:700">Open WhatsApp (bill text)</a>'
            + '<div style="display:flex;gap:12px;justify-content:flex-end"><button type="button" data-close style="padding:10px 16px;font:inherit">Cancel</button>'
            + '<button type="submit" style="padding:10px 16px;border:0;border-radius:6px;background:#168543;color:white;font:inherit;font-weight:700">Send PDF</button></div></form>';
        const form = dialog.querySelector('form');
        const phone = dialog.querySelector('input');
        const status = dialog.querySelector('[role=status]');
        const submit = dialog.querySelector('[type=submit]');
        const close = dialog.querySelector('[data-close]');
        const explanation = dialog.querySelector('[data-explanation]');
        const manual = dialog.querySelector('#posWhatsAppManual');
        const token = options.token || window.moqui?.webrootVue?.moquiSessionToken || document.querySelector('input[name=moquiSessionToken]')?.value;
        function post(fields) {
            return fetch(options.url, {method:'POST',credentials:'same-origin',signal:AbortSignal.timeout(30000),
                headers:{'Content-Type':'application/x-www-form-urlencoded'},
                body:new URLSearchParams({transactionId:options.transactionId,moquiSessionToken:token || '',...fields})})
                .then(response => {
                    if (response.redirected || !response.ok) throw new Error('Sharing was refused. Check your login and bill access, then try again.');
                    return response.json();
                });
        }
        phone.value = options.phone || '';
        submit.disabled = true;
        let pending = false, queued = false;
        close.onclick = () => dialog.close();
        dialog.addEventListener('close', () => { dialog.remove(); if (origin?.isConnected) origin.focus(); }, {once:true});
        async function send() {
            if (pending || queued) return;
            pending = submit.disabled = true;
            close.textContent = 'Close and continue billing';
            status.textContent = 'Preparing and queuing the bill PDF… You can close this dialog and continue billing; closing does not cancel delivery.';
            try {
                let request = inFlight.get(options.transactionId);
                if (!request) {
                    request = post({phone:phone.value});
                    request.recipientPhone = phone.value;
                    inFlight.set(options.transactionId,request);
                }
                const result = await request;
                if (!result.queued) throw new Error(result.reason || 'The PDF could not be queued. Check Integrations → WhatsApp with your administrator.');
                queued = true;
                status.textContent = 'Bill PDF queued for WhatsApp delivery. Your administrator can check Sent / Failed in Integrations → WhatsApp.';
                submit.hidden = true; phone.disabled = true; close.textContent = 'Done';
            } catch (error) {
                status.textContent = ['TimeoutError','AbortError','TypeError'].includes(error.name)
                    ? 'Delivery could not be confirmed. Check Integrations → WhatsApp before retrying; the PDF may already be queued.'
                    : error.message || 'Unable to share. Try again.';
            } finally { inFlight.delete(options.transactionId); pending = submit.disabled = false; }
        }
        form.onsubmit = event => { event.preventDefault(); if (!submit.disabled && !submit.hidden) send(); };
        (document.fullscreenElement || document.body).append(dialog);
        dialog.showModal(); phone.focus();
        if (inFlight.has(options.transactionId)) {
            phone.value = inFlight.get(options.transactionId).recipientPhone || phone.value;
            phone.readOnly = true;
            send();
        } else post({prepareOnly:'Y'}).then(result => {
            if (!dialog.isConnected) return;
            if (!result.success) throw new Error(result.reason || 'Bill not found.');
            phone.value = result.recipientPhone || phone.value;
            phone.readOnly = result.phoneLocked === true;
            explanation.textContent = phone.readOnly
                ? 'This bill uses the saved customer number shown below. Change the customer on the bill to use a different recipient.'
                : 'Confirm the customer’s WhatsApp number below. Nothing sends until you choose an action.';
            if (result.serverAllowed) {
                explanation.textContent += ' Send PDF uses your shop’s connected WhatsApp account.';
                submit.disabled = false;
            } else {
                document.getElementById('posWhatsAppTitle').textContent = 'Share bill on WhatsApp';
                explanation.textContent += ' Server PDF delivery is not enabled. Free WhatsApp sharing opens the bill text for you to review and send; it does not attach a PDF.';
                submit.hidden = true;
                manual.hidden = false; manual.style.display = 'inline-block';
                const updateLink = () => {
                    let digits = phone.value.replace(/[^0-9]/g,'');
                    if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
                    if (digits.length === 10) digits = '91' + digits;
                    if (/^[1-9][0-9]{9,14}$/.test(digits)) {
                        manual.href = 'https://wa.me/' + digits + '?text=' + encodeURIComponent(result.manualText);
                        manual.removeAttribute('aria-disabled');
                    } else { manual.removeAttribute('href'); manual.setAttribute('aria-disabled','true'); }
                };
                phone.addEventListener('input', updateLink); updateLink();
                manual.onclick = event => { if (!manual.hasAttribute('href')) { event.preventDefault(); status.textContent = 'Enter a valid WhatsApp number with country code.'; } };
            }
        }).catch(error => { if (dialog.isConnected) status.textContent = error.message || 'Unable to check sharing options. Close and try again.'; });
    }
    window.PosWhatsApp = {open};
    document.addEventListener('click', event => {
        const button = event.target.closest('[data-pos-whatsapp]');
        if (!button) return;
        event.preventDefault();
        open({transactionId:button.dataset.transactionId,url:button.dataset.shareUrl,phone:button.dataset.phone});
    });
})();
