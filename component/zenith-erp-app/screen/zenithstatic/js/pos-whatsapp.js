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
            + '<p style="line-height:1.6">The saved bill PDF will be sent from your shop’s connected WhatsApp account. If this bill has a customer number, that number will be used.</p>'
            + '<form><label for="posWhatsAppPhone">Customer WhatsApp number</label>'
            + '<input id="posWhatsAppPhone" type="tel" autocomplete="tel" inputmode="tel" placeholder="Number with country code" style="width:100%;box-sizing:border-box;padding:12px;margin:8px 0 12px;border:1px solid #94a3b8;border-radius:6px;font:inherit"/>'
            + '<p role="status" aria-live="polite" style="line-height:1.6"></p>'
            + '<div style="display:flex;gap:12px;justify-content:flex-end"><button type="button" data-close style="padding:10px 16px;font:inherit">Cancel</button>'
            + '<button type="submit" style="padding:10px 16px;border:0;border-radius:6px;background:#168543;color:white;font:inherit;font-weight:700">Send PDF</button></div></form>';
        const form = dialog.querySelector('form');
        const phone = dialog.querySelector('input');
        const status = dialog.querySelector('[role=status]');
        const submit = dialog.querySelector('[type=submit]');
        const close = dialog.querySelector('[data-close]');
        phone.value = options.phone || '';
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
                    const token = options.token || window.moqui?.webrootVue?.moquiSessionToken || document.querySelector('input[name=moquiSessionToken]')?.value;
                    request = fetch(options.url, {method:'POST',credentials:'same-origin',signal:AbortSignal.timeout(30000),
                        headers:{'Content-Type':'application/x-www-form-urlencoded'},
                        body:new URLSearchParams({transactionId:options.transactionId,phone:phone.value,moquiSessionToken:token || ''})})
                        .then(async response => {
                            if (response.redirected || !response.ok) throw new Error('Sharing was refused. Check your login and bill access, then try again.');
                            return response.json();
                        });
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
        form.onsubmit = event => { event.preventDefault(); send(); };
        (document.fullscreenElement || document.body).append(dialog);
        dialog.showModal(); phone.focus();
        if (inFlight.has(options.transactionId)) send();
    }
    window.PosWhatsApp = {open};
    document.addEventListener('click', event => {
        const button = event.target.closest('[data-pos-whatsapp]');
        if (!button) return;
        event.preventDefault();
        open({transactionId:button.dataset.transactionId,url:button.dataset.shareUrl,phone:button.dataset.phone});
    });
})();
