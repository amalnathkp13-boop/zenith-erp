(function () {
    'use strict';
    var root=document.getElementById('receiptEditor');
    if(!root||root.dataset.bound)return;
    root.dataset.bound='1';
    var form=root.querySelector('#receiptEditorForm'),frame=root.querySelector('iframe'),dirty=false,submitting=false;
    var options=JSON.parse(root.querySelector('[data-re-initial]').value),initial=JSON.parse(root.querySelector('[data-re-template]').value);
    var fallback=JSON.parse(root.querySelector('[data-re-fallback]').value);
    var upiSampleData=root.querySelector('[data-re-upi-samples]');
    var upiSamples=upiSampleData?JSON.parse(upiSampleData.value):null;
    var upiShop=form.elements.upiShopId,upiInput=form.elements.newReceiptUpiId;
    var previewPayment=root.querySelector('[data-re-upi-preview]'),upiStatus=root.querySelector('[data-re-upi-setting-status]');
    var saveUpiButton=root.querySelector('[data-re-upi-save]'),removeUpiButton=root.querySelector('[data-re-upi-remove]'),savingUpi=false;
    var upiIdPattern=/^[A-Za-z0-9._-]{2,150}@[A-Za-z][A-Za-z0-9.-]{1,63}$/;
    function currentUpiShop(){return upiShop?.selectedOptions?.[0]||upiShop;}
    function showUpiStatus(message,error){
        upiStatus.textContent=message;
        upiStatus.classList.toggle('re-upi-error',Boolean(error));
    }
    function updateUpiSaveButton(){
        if(saveUpiButton)saveUpiButton.disabled=savingUpi||!upiInput.value.trim();
    }
    function showSavedUpi(){
        if(!upiStatus)return;
        var shop=currentUpiShop();
        var configured=shop?.dataset.configured==='true';
        if(upiInput)upiInput.placeholder=shop?.dataset.maskedUpiId||'name@bank';
        if(removeUpiButton)removeUpiButton.hidden=!configured;
        showUpiStatus(configured?'UPI ID saved. Receipt QR is on.':upiShop?'No UPI ID saved for this shop.':'No shops available.');
        updateUpiSaveButton();
    }
    async function saveUpi(remove){
        if(savingUpi)return;
        var id=upiInput.value.trim();
        if(!remove&&!id)return;
        if(!remove&&!upiIdPattern.test(id)){
            upiInput.setAttribute('aria-invalid','true');
            showUpiStatus('Enter a UPI ID like name@bank.',true);
            upiInput.focus();
            return;
        }
        var shop=currentUpiShop();
        var payload=new URLSearchParams({
            moquiSessionToken:form.elements.moquiSessionToken.value,
            templateId:form.elements.templateId.value,
            receiptDesign:form.elements.receiptDesign.value,
            upiShopId:upiShop.value
        });
        if(remove)payload.set('removeUpi','Y');
        else payload.set('newReceiptUpiId',id);
        var controls=[upiShop,upiInput,saveUpiButton,removeUpiButton];
        savingUpi=true;
        controls.forEach(function(control){control.disabled=true;});
        showUpiStatus('Saving…');
        try{
            var response=await fetch(saveUpiButton.dataset.reUpiSave,{method:'POST',body:payload});
            if(!response.ok||response.redirected)throw new Error('Could not save the UPI setting. Refresh the page and try again.');
            var result=await response.json();
            if(!result.success)throw new Error(result.error||'Could not save the UPI setting.');
            shop.dataset.configured=String(result.configured);
            shop.dataset.maskedUpiId=result.maskedUpiId||'';
            upiInput.value='';
            upiInput.removeAttribute('aria-invalid');
            showSavedUpi();
            var url=new URL(window.location.href);
            url.searchParams.set('upiShopId',upiShop.value);
            window.history.replaceState(window.history.state,'',url);
            refresh();
        } catch(error){
            showUpiStatus(error instanceof SyntaxError?'Could not save the UPI setting. Refresh the page and try again.':error.message,true);
        } finally{
            savingUpi=false;
            controls.forEach(function(control){control.disabled=false;});
            updateUpiSaveButton();
        }
    }
    root.querySelectorAll('[data-re-option]').forEach(function(input){var value=options[input.dataset.reOption];if(input.type==='checkbox')input.checked=value===true;else input.value=value==null?'':value;});
    function values(){
        var selected={};
        root.querySelectorAll('[data-re-option]').forEach(function(input){selected[input.dataset.reOption]=input.type==='checkbox'?input.checked:input.value;});
        return selected;
    }
    function applyUpiPreview(data){
        if(!previewPayment)return;
        var shop=currentUpiShop();
        var enabled=shop&&(shop.dataset.configured==='true'||upiIdPattern.test(upiInput?.value.trim()||''));
        var payment=previewPayment.value, status=root.querySelector('[data-re-upi-status]');
        if(payment==='full'){data.payments=[{method:'UPI',amount:108}];data.change=0;}
        if(payment==='split'){data.payments=[{method:'Cash',amount:68},{method:'UPI',amount:40}];data.change=0;}
        if(enabled&&upiSamples[payment])data.paymentQr=Object.assign({sample:true},upiSamples[payment]);
        status.textContent=payment==='cash'?'Cash receipts print without a QR.'
            :data.paymentQr?'Sample QR for layout review.'
            :'QR printing is off for this shop.';
    }
    function refresh(){
        options=values();form.elements.optionsJson.value=JSON.stringify(options);
        var template=Object.assign({},initial);
        Array.from(form.elements).forEach(function(input){if(Object.prototype.hasOwnProperty.call(template,input.name))template[input.name]=input.value;});
        if(root.dataset.design!=='normal')['headerText','footerText','termsText'].forEach(function(key){template[key]=template[key]||fallback[key]||'';});
        var data={success:true,options:options,store:{name:template.companyName||'Company name',address:[template.addressLine1,template.addressLine2,template.city,template.state,template.pincode].filter(Boolean).join(', '),phone:template.phone,email:template.email,taxReg:template.taxRegistrationNumber},
            bill:{number:'SAMPLE-0001',date:'31/10/2026 10:30 AM',customer:'Sample customer',customerPhone:'0000000000',cashier:'Sample cashier'},
            items:[{name:'Sample cup',qty:2,uom:'Nos',rate:25,total:50,tax:2.5},{name:'Sample rice',qty:1.25,uom:'kg',rate:40,total:50,tax:5}],
            summary:{subtotal:100,tax:7.5,taxBreakdown:[{name:'CGST',amount:3.75},{name:'SGST',amount:3.75}],total:108,roundOff:0.5},payments:[{method:'Cash',amount:110}],change:2,
            isCredit:root.dataset.design==='credit',edited:root.dataset.design==='revised',outstanding:root.dataset.design==='credit'?108:0};
        if(root.dataset.output==='kotBill')data.bill.numbers={invoice:'POS/FY 2026-27/00042',daily:3};
        ['headerText','footerText','termsText','receiptWidth','showLogo','logoUrl','showTaxBreakdown','showDiscount','showCustomerInfo','showPaymentDetails','showItemTax'].forEach(function(key){data.store[key]=template[key];});
        if(data.isCredit){data.payments=[];data.change=0;}
        applyUpiPreview(data);
        frame.style.width=template.receiptWidth==='58mm'?'230px':'320px';
        root.querySelector('[data-re-preview-width]').value=template.receiptWidth||'80mm';
        if(root.dataset.output==='kotTicket'){
            frame.srcdoc=window.KitchenPrint.kotHtml({
                store:data.store,options:options,number:'SAMPLE-0001',date:data.bill.date,items:data.items
            });
        }else if(root.dataset.output==='kotSales'){
            frame.srcdoc=window.KitchenPrint.salesHtml({store:data.store,options,date:'14-11-2026',terminal:'Sample counter',
                billCount:3,products:[{name:'Sample tea',qty:4,net:60},{name:'Sample dosa',qty:3,net:150}],
                qty:7,subtotal:210,additionalFee:10,discount:5,tax:10.5,roundOff:0.5,total:231});
        }else{
            frame.srcdoc=window.PosReceiptLayout.render(data,true,data.edited)+'</body></html>';
        }
    }
    frame.addEventListener('load',function(){
        if(!frame.contentDocument)return;
        frame.style.height=(frame.contentDocument.documentElement.scrollHeight+15)+'px';
        var failed=Array.from(frame.contentDocument.images).some(function(img){return img.complete&&!img.naturalWidth;});
        root.querySelector('[data-re-error]').textContent=failed?'The logo could not load. Check its URL and image access.':'';
    });
    form.addEventListener('input',function(event){
        if(event.target.dataset.reOption==='openingPreset'){
            var preset=event.target.value;if(preset!=='custom'&&preset!=='none')root.querySelector('[data-re-option=openingMessage]').value=preset;
        }
        if(event.target===upiShop){
            if(upiInput){
                upiInput.value='';
                upiInput.removeAttribute('aria-invalid');
            }
            showSavedUpi();
        }
        if(event.target===upiInput&&upiInput.hasAttribute('aria-invalid')){
            upiInput.removeAttribute('aria-invalid');
            showSavedUpi();
        }
        if(event.target===upiInput)updateUpiSaveButton();
        if(event.target!==previewPayment&&event.target!==upiShop&&event.target!==upiInput)dirty=true;
        refresh();
    });
    root.querySelector('[data-re-preview-width]').addEventListener('change',function(event){form.elements.receiptWidth.value=event.target.value;dirty=true;refresh();});
    form.addEventListener('change',refresh);
    form.addEventListener('submit',function(event){
        if(savingUpi){event.preventDefault();return;}
        submitting=true;
        form.elements.optionsJson.value=JSON.stringify(values());
    });
    if(saveUpiButton){
        saveUpiButton.addEventListener('click',function(){saveUpi(false);});
        upiInput.addEventListener('keydown',function(event){
            if(event.key==='Enter'){event.preventDefault();saveUpi(false);}
        });
        removeUpiButton.addEventListener('click',function(){
            if(confirm('Turn off the receipt QR for this shop?'))saveUpi(true);
        });
    }
    function hasUnsavedChanges(){return dirty||Boolean(upiInput?.value.trim())||savingUpi;}
    root.querySelectorAll('[data-re-leave]').forEach(function(link){link.addEventListener('click',function(event){if(hasUnsavedChanges()&&!confirm('Discard unsaved receipt changes?'))event.preventDefault();else submitting=true;});});
    window.addEventListener('beforeunload',function(event){if(root.isConnected&&hasUnsavedChanges()&&!submitting){event.preventDefault();event.returnValue='';}});
    var remove=root.querySelector('[data-re-delete]');
    if(remove)remove.addEventListener('click',function(){if(confirm('Delete this receipt template? Existing bills will not be deleted.')){submitting=true;root.querySelector('#receiptDeleteForm').submit();}});
    root.querySelector('[data-re-test]').addEventListener('click',function(){frame.contentWindow.focus();frame.contentWindow.print();});
    root.querySelector('[data-re-preview]').addEventListener('click',function(){root.querySelector('.re-preview').scrollIntoView({behavior:'smooth'});});
    if(root.dataset.write!=='true')form.querySelectorAll('input,select,textarea').forEach(function(input){input.disabled=true;});
    showSavedUpi();
    refresh();
})();
