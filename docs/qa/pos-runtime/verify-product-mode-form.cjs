const { randomUUID } = require('node:crypto');
const path = require('node:path');

// Readiness is the editor DOM and its assertions, independent of decorative resources.
async function saveProduct(page,form,submit,target,label,out) {
  const formId=await form.getAttribute('id');
  const secrets=await form.locator('[name=moquiSessionToken]').evaluateAll(inputs=>inputs.map(input=>input.value).filter(Boolean));
  const redact=text=>secrets.reduce((value,secret)=>value.replaceAll(secret,'[redacted]'),text);
  const safeUrl=value=>{
    const url=new URL(value,page.url());
    const query=new URLSearchParams();
    for(const key of ['productId','productSaved'])if(url.searchParams.has(key))query.set(key,url.searchParams.get(key));
    return url.origin+url.pathname+(query.size?'?'+query:'');
  };
  const fields=['productName','pseudoId','uqcEnumId','sellingPrice','mrpAmount','openingStock','modePricesJson'];
  const evidence={request:null,response:null};
  const isSave=request=>request.method()==='POST'&&/\/(?:createProduct|updateProduct)$/.test(new URL(request.url()).pathname);
  const onRequest=request=>{
    if(!isSave(request))return;
    const body=new URLSearchParams(request.postData()||'');
    evidence.request={url:safeUrl(request.url()),fields:Object.fromEntries(fields.map(key=>[key,body.get(key)]))};
  };
  const onResponse=async response=>{
    if(!isSave(response.request()))return;
    const result=evidence.response={url:safeUrl(response.url()),status:response.status(),bodyPending:true};
    try {
      const body=await response.json();
      result.screenUrl=typeof body.screenUrl==='string'?safeUrl(body.screenUrl):null;
      result.errors=body.errors||[];
      result.validationErrors=body.validationErrors||[];
    } catch {result.bodyUnavailable=true;}
    finally {result.bodyPending=false;}
  };
  page.on('request',onRequest);
  page.on('response',onResponse);
  try {
    await Promise.all([page.waitForURL(target,{waitUntil:'domcontentloaded'}),submit.click()]);
  } catch(error) {
    evidence.url=safeUrl(page.url());
    evidence.form=await page.evaluate(id=>{
      const form=document.getElementById(id);
      return form?({
        valid:form.checkValidity(),busy:(form.closest('#productEditor')||form).getAttribute('aria-busy'),
        status:form.querySelector('[data-pe-status]')?.textContent||form.closest('#productEditor')?.querySelector('[data-pe-status]')?.textContent||'',
        invalid:[...form.elements].filter(input=>input.validity&&!input.validity.valid)
          .map(input=>({field:input.name||input.dataset.peModeId,message:input.validationMessage}))
      }):null;
    },formId).catch(()=>null);
    if(out){
      const screenshot=path.join(out,'product-save-failure-'+label.replace(/[^a-z0-9-]/gi,'-')+'.png');
      await page.screenshot({path:screenshot,timeout:5000}).then(()=>{evidence.screenshot=screenshot;}).catch(()=>{});
    }
    throw new Error(redact(label+': '+error.message+'\nProduct save evidence: '+JSON.stringify(evidence)));
  } finally {
    page.off('request',onRequest);
    page.off('response',onResponse);
  }
}

module.exports = async ({a,base,check,out}) => {
  const page=await a.c.newPage();
  try {
    for (const shell of ['apps','qapps']) {
      await page.setViewportSize({width:shell==='apps'?1366:390,height:840});
      await page.goto(base+'/'+shell+'/zenith/Inventory/FindProduct',{waitUntil:'domcontentloaded'});
      await (shell==='apps'?page.locator('#CreateProductDialog-button'):page.getByRole('button',{name:'New Product',exact:true})).click();
      const form=page.locator('#CreateProductForm');
      await form.locator('input[name=productName]').waitFor();
      await page.locator('#CreateProductForm[data-bound=true]').waitFor();
      check(shell+' product creation only requires Name and Unit',
        (await form.locator('[required]').evaluateAll(fields=>fields.map(f=>f.name))).join(',')==='productName,uqcEnumId');
      const itemCode=form.getByLabel('Item code',{exact:true});
      check(shell+' first page accepts an optional Item code and starts with Pieces',
        await itemCode.isEditable()&&await itemCode.inputValue()===''&&
        await form.locator('select[name=uqcEnumId]').inputValue()==='PCS');
      // A noisy picture stays large as a JPEG, so this proves the form shrinks it under the server's form limit.
      const picture=await page.evaluate(()=>{
        const canvas=document.createElement('canvas');canvas.width=1600;canvas.height=1200;
        const paint=canvas.getContext('2d'),pixels=paint.createImageData(1600,1200);
        for(let i=0;i<pixels.data.length;i+=65536)crypto.getRandomValues(pixels.data.subarray(i,i+65536));
        paint.putImageData(pixels,0,0);
        return canvas.toDataURL('image/jpeg',.9).split(',')[1];
      });
      await form.locator('[data-pe-photo-file]').setInputFiles({name:'qa-photo.jpg',mimeType:'image/jpeg',buffer:Buffer.from(picture,'base64')});
      await form.locator('[data-pe-photo-preview]:not([hidden])').waitFor();
      const suffix=randomUUID().slice(0,8);
      const name='Mode form QA '+suffix;
      const customCode='00QA-'+suffix;
      await itemCode.fill(customCode);
      const nameField=form.locator('input[name=productName]');
      const print=form.locator('input[name=printName]');
      await nameField.fill(name);
      check(shell+' print name follows product name initially',await print.inputValue()===name);
      await print.fill('Thermal '+name);
      await nameField.fill(name+' Updated');
      check(shell+' product rename preserves a manually edited print name',await print.inputValue()==='Thermal '+name);
      await form.locator('select[name=uqcEnumId]').selectOption('PCS',{force:true});
      await form.getByText('More details',{exact:true}).click();
      const mrp=form.locator('input[name=mrpAmount]');
      const selling=form.locator('input[name=sellingPrice]');
      const prices=form.locator('[data-pe-mode-id]');
      check(shell+' sales modes load as fixed rows',await prices.count()>=2&&await form.locator('.pe-mode-prices select').count()===0);
      await mrp.fill('100');
      await selling.fill('100');
      await prices.first().fill('100');
      await selling.fill('110');
      check(shell+' equal custom price stays fixed while inherited price follows Selling Price',
        await prices.first().inputValue()==='100'&&await prices.nth(1).inputValue()===''&&
        await prices.nth(1).getAttribute('placeholder')==='110');
      if(out) await page.screenshot({path:path.join(out,'product-create-'+shell+'.png')});
      await page.route('**/FindProduct/createProduct',route=>route.abort(),{times:1});
      const submit=form.locator('#CreateProductForm_submitButton');
      await submit.click();
      await form.locator('[data-pe-status][data-error=true]').waitFor();
      check(shell+' failed save leaves the typed product and override available',
        await nameField.inputValue()===name+' Updated'&&await itemCode.inputValue()===customCode&&await prices.first().inputValue()==='100');
      await saveProduct(page,form,submit,'**/EditProduct?*',shell+' first create',out);
      const edit=page.locator('#productEditorForm');
      await edit.locator('input[name=productName]').waitFor();
      await page.locator('#productEditor[data-bound=true]').waitFor();
      const code=await edit.locator('[name=pseudoId]').inputValue();
      const barcode=await edit.locator('[data-pe-current-barcode]').inputValue();
      const stored=edit.locator('[data-pe-mode-id]').first();
      check(shell+' first save keeps the custom Item Code, matching Barcode and price override',
        code===customCode&&barcode===customCode&&await stored.inputValue()==='100'&&
        await edit.locator('input[name=printName]').inputValue()==='Thermal '+name);
      check(shell+' first save keeps the photo added on the New Product form',
        await edit.locator('[data-pe-image]').evaluate(async image=>{await image.decode();return image.naturalWidth>0&&!image.hidden;}));
      await edit.locator('details:has([data-pe-mode-id]) > summary').click();
      await stored.fill('');
      await saveProduct(page,edit,page.locator('button[type=submit][form=productEditorForm]'),
        url=>url.searchParams.get('productSaved')==='Y',shell+' clear override',out);
      check(shell+' clearing an override persists Selling Price inheritance after save',
        await stored.inputValue()===''&&await stored.getAttribute('placeholder')==='110');
      await page.goto(base+'/'+shell+'/zenith/Inventory/FindProduct',{waitUntil:'domcontentloaded'});
      await (shell==='apps'?page.locator('#CreateProductDialog-button'):page.getByRole('button',{name:'New Product',exact:true})).click();
      const blank=page.locator('#CreateProductForm[data-bound=true]');
      await blank.getByText('More details',{exact:true}).click();
      const duplicateName='Duplicate Item Code QA '+suffix;
      await blank.locator('[name=productName]').fill(duplicateName);
      await blank.locator('[name=uqcEnumId]').selectOption('PCS',{force:true});
      await blank.getByLabel('Item code',{exact:true}).fill('  '+customCode+'  ');
      await blank.locator('#CreateProductForm_submitButton').click();
      const duplicateStatus=blank.locator('[data-pe-status][data-error=true]');
      await duplicateStatus.waitFor();
      check(shell+' rejects an existing Item Code after trimming and keeps the form open',
        (await duplicateStatus.innerText()).includes('already used in this organization')&&
        await blank.locator('[name=productName]').inputValue()===duplicateName);
      await blank.getByLabel('Item code',{exact:true}).fill('');
      await blank.locator('[name=productName]').fill('Blank MRP QA '+randomUUID().slice(0,8));
      await blank.locator('[name=uqcEnumId]').selectOption('PCS',{force:true});
      for(const input of await blank.locator('[data-pe-mode-id]').all()) await input.fill('4.5');
      await saveProduct(page,blank,blank.locator('#CreateProductForm_submitButton'),'**/EditProduct?*',
        shell+' corrected blank-code create',out);
      const saved=page.locator('#productEditorForm');
      await saved.locator('details:has([data-pe-mode-id]) > summary').click();
      await saved.locator('[data-pe-mode-id]').first().waitFor();
      const generatedCode=await saved.locator('[name=pseudoId]').inputValue();
      check(shell+' a blank Item Code generates a code and matching Barcode on first save',
        generatedCode.startsWith('ZC-')&&await saved.locator('[data-pe-current-barcode]').inputValue()===generatedCode);
      check(shell+' creates a product with blank MRP, tax and stock and decimal mode prices',
        await saved.locator('[name=mrpAmount]').inputValue()===''&&
        await saved.locator('[data-pe-mode-id]').evaluateAll(inputs=>inputs.every(input=>Number(input.value)===4.5)));
    }
  } finally { await page.close(); }
};

module.exports.saveProduct=saveProduct;
