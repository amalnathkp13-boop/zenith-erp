/* Enhance only native product-entry forms; the existing transition still saves the line. */
(function () {
    'use strict';
    if (window.zenithProductEntryReady) return;
    window.zenithProductEntryReady = true;
    function validateReceiptCost(entry) {
        const input = entry.querySelector('[name="valuationRate"]'), form = entry.closest('form');
        if (!input || !form || entry.dataset.costValidation || !entry.querySelector('[data-product-entry-end]')) return;
        entry.dataset.costValidation = 'true';
        const error = document.createElement('p');
        error.className = 'text-danger text-negative';
        error.id = input.id + '-cost-error'; error.hidden = true; error.setAttribute('role','alert');
        (input.closest('.q-field') || input).insertAdjacentElement('afterend',error);
        input.setAttribute('aria-describedby',((input.getAttribute('aria-describedby') || '')+' '+error.id).trim());
        input.required = true;
        function validate() {
            const value = input.value.trim();
            const valid = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value) && Number.isFinite(Number(value)) && Number(value) >= 0;
            error.textContent = valid ? '' : 'Cost is required. Please enter a valid cost'; error.hidden = valid;
            input.setCustomValidity(error.textContent); input.setAttribute('aria-invalid',String(!valid));
            return valid;
        }
        input.addEventListener('input',validate);
        const block = event => {if(!validate()){event.preventDefault();event.stopImmediatePropagation();input.focus();}};
        form.addEventListener('submit',block,true);
        form.addEventListener('click',event=>{if(event.target.closest('[type="submit"]'))block(event);},true);
    }
    function setupReceiptSerials(entry) {
        const source = entry.querySelector('.zpe-source'), input = entry.querySelector('[name="serialNumbersText"]');
        const quantity = entry.querySelector('[name="quantityDiff"]'), form = entry.closest('form');
        if (!source || !input || !quantity || !form || entry.dataset.serialReceiptReady || !entry.querySelector('[data-product-entry-end]')) return;
        const group = input.closest('.form-group,.q-field');
        if (!group) return;
        entry.dataset.serialReceiptReady = 'true';group.dataset.directSerials = '';
        // Select2 appends its popup to body; keep this form's popup above its dialog.
        if (window.jQuery) window.jQuery(form).on('select2:open', function (event) {
            if (!entry.contains(event.target)) return;
            let layer = 1050;
            for (let parent = entry; parent && parent !== document.body; parent = parent.parentElement) {
                const value = Number.parseInt(window.getComputedStyle(parent).zIndex, 10);
                if (Number.isFinite(value)) layer = Math.max(layer, value);
            }
            document.querySelectorAll('body > .select2-container--open').forEach(popup => {popup.style.zIndex = String(layer + 1);});
        });
        const error = document.createElement('p');error.className='text-danger text-negative';error.hidden=true;error.setAttribute('role','alert');
        error.id=input.id+'-serial-error';input.setAttribute('aria-describedby',((input.getAttribute('aria-describedby') || '')+' '+error.id).trim());group.insertAdjacentElement('afterend',error);
        let product = source.value;
        const tracked = () => source.selectedOptions[0]?.dataset.serialTracking === 'Y';
        function validate() {
            let message='';
            if (tracked()) {
                const count=Number(quantity.value), numbers=input.value.split(/\r?\n/).map(value=>value.trim()).filter(Boolean);
                if (!Number.isInteger(count) || count<1 || count>1000) message='Receive serial-tracked goods in whole quantities of at most 1000 units per receipt.';
                else if (numbers.length!==count) message='Enter one unique serial number per received unit, one per line.';
                else if (new Set(numbers.map(value=>value.toUpperCase())).size!==numbers.length) message='Each received unit must have a unique serial number.';
                else if (numbers.some(value=>value.length>100 || /[\x00-\x1f\x7f]/.test(value))) message='Enter serial numbers of 1â€“100 characters without control characters.';
            }
            error.textContent=message;error.hidden=!message;input.setCustomValidity(message);input.setAttribute('aria-invalid',String(!!message));
            return !message;
        }
        function sync() {
            if (source.value!==product) {product=source.value;input.value='';input.dispatchEvent(new Event('input',{bubbles:true}));}
            group.hidden=!tracked();input.disabled=!tracked();input.required=tracked();
            if (!tracked()) {error.hidden=true;input.setCustomValidity('');input.setAttribute('aria-invalid','false');}
        }
        source.addEventListener('change',sync);input.addEventListener('input',validate);quantity.addEventListener('input',()=>{if(input.value)validate();});
        if (window.jQuery) window.jQuery(source).on('select2:select select2:clear',sync);
        const block=event=>{if(!validate()){event.preventDefault();event.stopImmediatePropagation();input.focus();}};
        form.addEventListener('submit',block,true);form.addEventListener('click',event=>{if(event.target.closest('[type=submit]'))block(event);},true);
        sync();
    }
    function setup(entry) {
        if (entry.dataset.directReceipt === 'true') {validateReceiptCost(entry);setupReceiptSerials(entry);return;}
        if (entry.dataset.ready) return;
        const source = entry.querySelector('.zpe-source');
        const host = entry.querySelector('.zpe-picker');
        // Streaming HTML may expose the catalog before the entry controls exist.
        // Mark ready only after the complete form has arrived, so every handler binds.
        if (!source || !host || !entry.querySelector('[data-product-entry-end]')) return;
        entry.dataset.ready = 'true';
        const field = name => entry.querySelector('[name="' + name + '"]');
        const selectedName = entry.querySelector('[data-selected-name]');
        const status = entry.querySelector('.zpe-price-status');
        const form = entry.closest('form');
        const options = Array.from(source.options).filter(option => option.value);
        const search = document.createElement('input');
        search.type = 'search'; search.placeholder = 'Search name or code'; search.setAttribute('aria-label','Find a product');
        const grid = document.createElement('div'); grid.className = 'zpe-grid'; grid.setAttribute('role','group'); grid.setAttribute('aria-label','Choose a product');
        const result = document.createElement('p'); result.className = 'zpe-result'; result.setAttribute('role','status');
        const more = document.createElement('button'); more.type = 'button'; more.className = 'zpe-more'; more.textContent = 'More products';
        if (entry.dataset.purchaseModal === 'true') {
            search.placeholder = 'Search by product name or code';
            const footer = document.createElement('div');
            footer.className = 'p2s-catalog-footer';
            footer.append(result, more);
            host.append(search, grid, footer);
        } else host.append(search,grid,result,more);
        source.classList.add('zpe-source-ready');
        const purchaseDialog = entry.querySelector('[data-purchase-product-dialog]');
        const pageSize = purchaseDialog ? 8 : 24;
        const familyIds = new Set(options.map(option => option.dataset.variantParent).filter(Boolean));
        const byId = new Map(options.map(option => [option.value,option]));
        let family = '';
        const back = document.createElement('button');
        back.type = 'button';
        back.className = 'zpe-more';
        back.textContent = 'Back to products';
        back.hidden = true;
        if (familyIds.size) search.before(back);
        back.addEventListener('click', () => { family = ''; limit = pageSize; render(); search.focus(); });
        let limit = pageSize, version = 0, timer;
        if (purchaseDialog) {
            for (const close of purchaseDialog.querySelectorAll('[data-close-product]'))
                close.addEventListener('click', () => purchaseDialog.close());
            search.addEventListener('keydown', event => {
                if (event.key === 'Enter') { event.preventDefault(); grid.querySelector('button')?.click(); }
            });
        }
        function setValues(values) {
            entry.dispatchEvent(new CustomEvent('zpe-values',{detail:values}));
            // Bootstrap widgets use DOM values; Quasar also receives the model patch above.
            for (const [key,value] of Object.entries(values)) {
                const input = field(key);
                if (input?.multiple) Array.from(input.options).forEach(option => {option.selected = Array.isArray(value) && value.includes(option.value);});
                else if (input) input.value = value == null ? '' : value;
            }
        }
        if (entry.dataset.transferTracking === 'true') {
            let trackingProduct = source.value;
            const serials = field('serialNumbers');
            const clear = entry.querySelector('[data-clear-serials]');
            function tracking(reset) {
                if (reset) setValues({batchNumber:'',serialNumbers:[]});
                entry.querySelectorAll('[data-tracking-options] option[data-product-id]').forEach(option => {
                    option.hidden = option.dataset.productId !== source.value;
                    option.disabled = option.hidden;
                    if (option.hidden) option.selected = false;
                });
                entry.querySelector('[data-serial-field]').hidden = source.selectedOptions[0]?.dataset.serialTracking !== 'Y';
                clear.hidden = !serials.selectedOptions.length;
            }
            source.addEventListener('change', () => {
                tracking(source.value !== trackingProduct);
                trackingProduct = source.value;
            });
            serials.addEventListener('change', () => {
                const ids = Array.from(serials.selectedOptions).map(option => option.value);
                setValues(ids.length ? {serialNumbers:ids,quantity:String(ids.length)} : {serialNumbers:[]});
                clear.hidden = !ids.length;
            });
            clear.addEventListener('click', () => {setValues({serialNumbers:[]});clear.hidden=true;serials.focus();});
            tracking(false);
        }
        if (entry.dataset.countTracking === 'true') {
            let countProduct = source.value;
            const assets = field('assetId');
            const help = entry.querySelector('[data-count-batch-help]');
            function countTracking(reset) {
                if (reset) setValues({assetId:'',countedSerialNumbers:'',actualQuantity:''});
                const batch = source.selectedOptions[0]?.dataset.batchTracking === 'Y';
                let choices = 0;
                assets.querySelectorAll('option[data-product-id]').forEach(option => {
                    option.hidden = !batch || option.dataset.productId !== source.value;
                    option.disabled = option.hidden;
                    if (option.hidden) option.selected = false;
                    else choices++;
                });
                assets.disabled = !batch;
                assets.required = batch;
                if (!batch || !assets.value) setValues({assetId:''});
                help.textContent = !source.value ? 'Choose a product to see its batches at this warehouse.' :
                    !batch ? 'This product counts all warehouse stock; no batch selection is needed.' :
                    choices ? 'Only registered batches for this product at this warehouse are listed. Choose the batch you counted.' :
                    'No registered batch exists here for this product. Receive or reconcile its lots before counting.';
            }
            source.addEventListener('change', () => {
                countTracking(source.value !== countProduct);
                countProduct = source.value;
            });
            countTracking(false);
        }
        function render() {
            const term = search.value.trim().toLocaleLowerCase();
            const matching = options.filter(option => (option.textContent + ' ' + (option.dataset.name||'') + ' ' + option.value).toLocaleLowerCase().includes(term));
            const matches = family ? options.filter(option => option.dataset.variantParent === family)
                : Array.from(new Set(matching.map(option => byId.get(option.dataset.variantParent) || option)));
            back.hidden = !family;
            grid.setAttribute('aria-label', family ? 'Choose a variant' : 'Choose a product');
            grid.replaceChildren();
            for (const option of matches.slice(0,limit)) {
                const button = document.createElement('button'); button.type = 'button'; button.className = 'zpe-product';
                button.dataset.productId = option.value; button.setAttribute('aria-pressed',String(source.value === option.value));
                const title = option.dataset.name || option.textContent;
                const tileFields = purchaseDialog
                    ? [['strong',title,''],['small','Code: ' + (option.dataset.code || option.value),'']]
                    : [['span',title.slice(0,1).toUpperCase(),'zpe-product-icon'],['strong',title,''],['small',option.dataset.code||'','']];
                for (const [tag,text,cls] of tileFields) {
                    const element = document.createElement(tag); element.textContent = text; element.className = cls; if(cls)element.setAttribute('aria-hidden','true'); button.append(element);
                }
                if (purchaseDialog) {
                    const footer = document.createElement('span'), price = document.createElement('span'), plus = document.createElement('span');
                    footer.className = 'p2s-product-footer';
                    price.textContent = familyIds.has(option.value) ? 'Choose a variant' : option.dataset.buyingPrice
                        ? new Intl.NumberFormat('en-IN', {style:'currency',currency:entry.dataset.currency}).format(Number(option.dataset.buyingPrice)) : 'Price on selection';
                    plus.className = 'p2s-tile-plus';
                    plus.textContent = familyIds.has(option.value) ? '›' : '+';
                    plus.setAttribute('aria-hidden','true');
                    footer.append(price, plus);
                    button.append(footer);
                }
                if(option.dataset.mrp && entry.dataset.currency === 'INR') {
                    const price = document.createElement('span'); price.textContent = 'MRP ' + new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format(Number(option.dataset.mrp)); button.append(price);
                }
                button.addEventListener('click',()=>{
                    if (familyIds.has(option.value)) {
                        family = option.value;
                        limit = pageSize;
                        render();
                        grid.querySelector('button')?.focus();
                        return;
                    }
                    if (purchaseDialog) {
                        field('quantity').value = '1';
                        field('requiredByDate').value = '';
                        purchaseDialog.querySelector('details').open = false;
                        const error = purchaseDialog.querySelector('[data-po-add-error]');
                        error.textContent = '';
                        error.hidden = true;
                    }
                    source.value = option.value; source.dispatchEvent(new Event('change',{bubbles:true}));
                    const values = {};
                    for(const key of ['description','itemDescription','partName']) if(field(key))values[key] = title;
                    for(const key of ['hsnSacCode','productTaxCode']) if(field(key))values[key] = option.dataset.taxCode||'';
                    if(field('quantity')&&!field('quantity').value)values.quantity='1';
                    setValues(values);
                    source.dispatchEvent(new Event('input',{bubbles:true}));
                    if(selectedName) selectedName.textContent = purchaseDialog ? title + ' · Code ' + (option.dataset.code || option.value) : title;
                    if (purchaseDialog) {
                        const existing = Array.from(document.querySelectorAll('[data-p2s-po-line]'))
                            .find(row => row.dataset.product === option.value);
                        const savedPrice = existing?.querySelector('[data-po-cost]')?.defaultValue;
                        if (savedPrice) {
                            field('unitAmount').value = savedPrice;
                            field('unitAmount').dispatchEvent(new Event('input',{bubbles:true}));
                        }
                    }
                    grid.querySelectorAll('[data-product-id]').forEach(tile=>tile.setAttribute('aria-pressed',String(tile===button)));
                    lookup(true);
                    if (purchaseDialog && !purchaseDialog.open) {
                        purchaseDialog.showModal();
                        field('quantity').focus();
                        field('quantity').select();
                    }
                });
                grid.append(button);
            }
            more.hidden = matches.length <= pageSize || (!purchaseDialog && matches.length <= limit);
            if (purchaseDialog) more.textContent = limit > pageSize ? 'Show fewer' : 'Show all products';
            result.textContent = !matches.length ? 'No matching products.' : purchaseDialog
                ? 'Showing ' + Math.min(matches.length, limit) + ' of ' + matches.length + ' products' : '';
        }
        async function lookup(reset) {
            if(entry.dataset.salesPrice !== 'true')return;
            const current = ++version;
            const priceKey = field('amount')?'amount':'unitAmount';
            const quantity = field('quantity')?.value || '1';
            if(!source.value||!field(priceKey)||!(Number(quantity)>0))return;
            const values = {[priceKey]:''};setValues(values);
            status.textContent = 'Checking priceâ€¦';
            const submit = entry.querySelector('[type=submit]');if(submit)submit.disabled=true;
            try {
                const url = new URL(entry.dataset.priceUrl,location.origin); url.search='';
                const params = new URLSearchParams({productId:source.value,quantity});
                if(entry.dataset.orderId)params.set('orderId',entry.dataset.orderId);else params.set('invoiceId',entry.dataset.invoiceId);
                const response = await fetch(url+'?'+params,{cache:'no-store'});if(!response.ok)throw Error('Price lookup');
                const price = await response.json();if(current!==version||!entry.isConnected)return;
                if(!price.description || price.currency!==entry.dataset.currency)throw Error('Price unavailable');
                const patch = {[priceKey]:price.unitAmount??''};
                if(reset&&field('taxPercentage')&&price.taxRate!=null)patch.taxPercentage=String(price.taxRate);
                setValues(patch);
                status.textContent = price.unitAmount==null?'Enter a unit price for this item.':'Unit price '+new Intl.NumberFormat('en-IN',{style:'currency',currency:price.currency,maximumFractionDigits:6}).format(Number(price.unitAmount));
            } catch(error) {
                if(current===version)status.textContent='Price unavailable. Enter the unit price or select the product again.';
            } finally {if(current===version&&submit)submit.disabled=false;}
        }
        source.addEventListener('invalid',event=>{event.preventDefault();search.focus();result.textContent='Choose a product before adding the item.';});
        search.addEventListener('input',()=>{family='';limit=pageSize;render();});
        more.addEventListener('click',()=>{
            limit = purchaseDialog ? (limit > pageSize ? pageSize : options.length) : limit + pageSize;
            render();
        });
        entry.addEventListener('input',event=>{
            if(event.target.name==='quantity' && entry.dataset.salesPrice==='true') {
                version++;clearTimeout(timer);timer=setTimeout(()=>lookup(false),180);
            }
        });
        entry.querySelector('[data-custom-item]')?.addEventListener('click',()=>{
            version++;clearTimeout(timer);source.value='';source.dispatchEvent(new Event('change',{bubbles:true}));
            const patch={};for(const key of ['description','itemDescription','partName','amount','unitAmount','hsnSacCode','productTaxCode'])if(field(key))patch[key]='';setValues(patch);
            if(selectedName)selectedName.textContent='Custom item';if(status)status.textContent='Enter the description and unit price.';
            const extra=entry.querySelector('details');if(extra)extra.open=true;
            const submit=entry.querySelector('[type=submit]');if(submit)submit.disabled=false;
            (field('description')||field('itemDescription'))?.focus();render();
        });
        render();
    }
    function scan(){document.querySelectorAll('.zpe-form').forEach(setup);}
    new MutationObserver(scan).observe(document.documentElement,{childList:true,subtree:true});
    if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',scan);else scan();
})();
