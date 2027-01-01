(function(){
 'use strict';
 if(window.initProductCreation)return;
 const variantPresetsByUnit = {
  LTR:['250 ml','500 ml','1 L','2 L'],
  KGS:['250 g','500 g','1 kg','2 kg'],
  MTR:['25 cm','50 cm','1 m','2 m'],
  NOS:['1 unit','2 units','5 units','10 units'],
  PCS:['1 pc','2 pcs','5 pcs','10 pcs']
 };
 function bindVariants(form) {
  const editor = form.querySelector('[data-pe-variants]');
  if (!editor || editor.dataset.bound) return;
  editor.dataset.bound = 'true';
  if (!document.getElementById('peVariantsCss')) {
   const sheet = document.createElement('link');
   sheet.id = 'peVariantsCss';
   sheet.rel = 'stylesheet';
   sheet.href = editor.dataset.variantStyles;
   document.head.appendChild(sheet);
  }
  const enabled = editor.querySelector('[data-variant-toggle]');
  const type = editor.querySelector('[data-variant-type]');
  const content = editor.querySelector('[data-variant-content]');
  const rowList = editor.querySelector('[data-variant-rows]');
  const presets = editor.querySelector('[data-variant-presets]');
  const custom = editor.querySelector('[data-variant-custom]');
  const rowTemplate = editor.querySelector('[data-variant-template]').firstElementChild;
  const output = form.elements.namedItem('variantsJson');
  const unit = form.elements.namedItem('uqcEnumId');
  const productType = form.elements.namedItem('productTypeEnumId');
  const editable = editor.dataset.variantEditable === 'true';
  const rows = () => Array.from(rowList.children);
  let renderedPresets;
  function refreshPresets(showVariants, values) {
   const kindMatchesUnit = type.value === 'VtSize' || (type.value === 'VtWeight' && unit?.value === 'KGS');
   const labels = showVariants && editable && productType?.value === 'PtAsset' && kindMatchesUnit
    ? variantPresetsByUnit[unit?.value] : undefined;
   if (labels !== renderedPresets) {
    presets.querySelectorAll('[data-variant-preset]').forEach(button => button.remove());
    for (const label of labels || []) {
     const button = document.createElement('button');
     button.type = 'button';
     button.dataset.variantPreset = label;
     presets.appendChild(button);
    }
    renderedPresets = labels;
   }
   for (const button of presets.querySelectorAll('[data-variant-preset]')) {
    const label = button.dataset.variantPreset;
    const added = values.some(row => row.label.toLowerCase() === label.toLowerCase());
    button.toggleAttribute('data-added', added);
    button.textContent = (added ? '✓ ' : '+ ') + label;
    button.setAttribute('aria-label', (added ? 'Edit ' : 'Add ') + label);
    button.disabled = !added && values.length >= 40;
   }
   presets.hidden = !labels;
  }
  function refresh() {
   const showVariants = enabled.getAttribute('aria-checked') === 'true';
   content.hidden = !showVariants;
   type.closest('.pe-variant-kind').hidden = !showVariants;
   const heading = type.selectedOptions[0].textContent;
   editor.querySelector('[data-variant-label]').textContent = heading;
   custom.textContent = '+ Add custom ' + (type.value === 'VtCustom' ? 'variant' : heading.toLowerCase());
   const values = rows().map(row => {
    const value = key => row.querySelector('[data-' + key + ']')?.value.trim() || '';
    for (const input of row.querySelectorAll('input:not([readonly])')) {
     input.disabled = !showVariants || !editable;
     input.required = !input.disabled && (input.hasAttribute('data-label') || input.hasAttribute('data-price'));
    }
    return {id:row.dataset.id || null,label:value('label'),price:value('price'),cost:value('cost') || null,opening:value('opening') || null};
   });
   refreshPresets(showVariants, values);
   output.value = showVariants ? JSON.stringify({type:type.value,rows:values}) : '';
   custom.disabled = values.length >= 40;
  }
  function updateRows() {
   refresh();
   output.dispatchEvent(new Event('input', {bubbles:true}));
  }
  function addRow(label) {
   if (rows().length >= 40) return;
   const row = rowTemplate.cloneNode(true);
   const name = row.querySelector('[data-label]');
   name.value = label;
   rowList.appendChild(row);
   updateRows();
   (label ? row.querySelector('[data-price]') : name).focus();
  }
  async function deleteSavedVariant(row, button) {
   const root = form.closest('#productEditor');
   const alert = row.querySelector('[data-variant-delete-error]');
   if (root.getAttribute('aria-busy') === 'true') return;
   root.setAttribute('aria-busy','true');
   button.disabled = true;
   alert.hidden = true;
   try {
    const body = new URLSearchParams({
     moquiSessionToken: form.elements.namedItem('moquiSessionToken').value,
     productId: form.elements.namedItem('productId').value,
     variantId: row.dataset.id
    });
    const response = await fetch(editor.dataset.variantDeleteUrl,{
     method:'POST',body,credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json'}
    });
    const result = response.headers.get('Content-Type')?.includes('application/json') ? await response.json() : {};
    if (!response.ok || result.deleted !== true) throw Error(result.error || 'The variant could not be deleted. Try again.');
    row.remove();
    enabled.disabled = result.hasVariants;
    if (!result.hasVariants && rows().length === 0) enabled.setAttribute('aria-checked','false');
    refresh();
    if (document.activeElement === document.body) (content.hidden ? enabled : custom).focus();
   } catch (error) {
    alert.textContent = error instanceof TypeError ? 'Connection lost. Retry to check whether the variant was deleted.' : error.message;
    alert.hidden = false;
   } finally {
    button.disabled = false;
    root.removeAttribute('aria-busy');
   }
  }
  editor.addEventListener('click', event => {
   const button = event.target.closest('button');
   if (!button || button.disabled) return;
   const row = button.closest('[data-variant-row]');
   if (button === enabled) {
    enabled.setAttribute('aria-checked', String(enabled.getAttribute('aria-checked') !== 'true'));
    updateRows();
   } else if (button.hasAttribute('data-variant-details')) {
    const extra = row.querySelector('.pe-variant-extra');
    extra.hidden = !extra.hidden;
    button.setAttribute('aria-expanded', String(!extra.hidden));
   } else if (button.hasAttribute('data-variant-remove')) {
    if (!editable) return;
    if (row.dataset.id) {
     if (window.confirm('Delete this variant from the active catalogue?')) deleteSavedVariant(row, button);
    } else {
     row.remove();
     updateRows();
     custom.focus();
    }
   } else if (button.hasAttribute('data-variant-preset')) {
    const match = rows().find(row => row.querySelector('[data-label]').value.trim().toLowerCase() === button.dataset.variantPreset.toLowerCase());
    if (match) match.querySelector('[data-price]').focus();
    else addRow(button.dataset.variantPreset);
   } else if (button === custom) addRow('');
  });
  editor.addEventListener('input', event => {
   if (event.target !== output) refresh();
  });
  type.addEventListener('change', refresh);
  unit?.addEventListener('change', refresh);
  productType?.addEventListener('change', refresh);
  // Expand the affected settings group before the browser focuses an invalid field.
  form.addEventListener('invalid', event => {
   if (event.target.closest('.pe-variant-extra')) {
    const extra = event.target.closest('.pe-variant-extra');
    extra.hidden = false;
    extra.parentElement.querySelector('[data-variant-details]').setAttribute('aria-expanded','true');
   }
   for (let panel = event.target.closest('details'); panel; panel = panel.parentElement.closest('details')) panel.open = true;
  }, true);
  refresh();
 }
 function bindModePrices(form){
  bindVariants(form);
  const rows=[...form.querySelectorAll('[data-pe-mode-id]')];
  const selling=form.elements.namedItem('sellingPrice');
  const output=form.elements.namedItem('modePricesJson');
  function refresh(){
   const prices=Object.create(null);
   rows.forEach(input=>{
    prices[input.dataset.peModeId]=input.value===''?null:input.value;
    input.placeholder=selling.value===''?'—':selling.value;
    input.parentElement.querySelector('[data-pe-mode-status]').textContent=input.value!==''?'Override':(selling.value===''?'No price set':'Uses Selling Price');
   });
   output.value=JSON.stringify(prices);
  }
  form.addEventListener('input',event=>{if(event.target===selling||event.target.matches('[data-pe-mode-id]'))refresh();});
  refresh();
  return refresh;
 }
 // The server accepts about 200 KB per form, far less than a phone photo. Shrink the photo to fit with room for the other fields.
 async function readPhoto(file){
  if(!['image/png','image/jpeg'].includes(file.type))throw Error('Choose a JPG or PNG photo.');
  const url=URL.createObjectURL(file);
  try {
   const photo=new Image();
   photo.src=url;
   await photo.decode().catch(()=>{throw Error('Could not read that photo. Please choose it again.');});
   const canvas=document.createElement('canvas'),paint=canvas.getContext('2d');
   for(let side=800;;side=Math.round(side*.8)){
    const scale=Math.min(1,side/Math.max(photo.naturalWidth,photo.naturalHeight));
    canvas.width=Math.max(1,Math.round(photo.naturalWidth*scale));
    canvas.height=Math.max(1,Math.round(photo.naturalHeight*scale));
    paint.fillStyle='#fff';
    paint.fillRect(0,0,canvas.width,canvas.height);
    paint.drawImage(photo,0,0,canvas.width,canvas.height);
    const data=canvas.toDataURL('image/jpeg',.82);
    if(data.length<=120000||side<200)return data;
   }
  } finally {URL.revokeObjectURL(url);}
 }
 function bindCreatePhoto(form){
  const file=form.querySelector('[data-pe-photo-file]');
  if(!file)return ()=>false;
  const preview=form.querySelector('[data-pe-photo-preview]'),empty=form.querySelector('[data-pe-photo-empty]');
  const remove=form.querySelector('[data-pe-photo-remove]'),status=form.querySelector('[data-pe-status]');
  const value=form.elements.namedItem('imageData');
  let latest=0,reading=false;
  function show(data){
   value.value=data;
   if(data)preview.src=data;else preview.removeAttribute('src');
   preview.hidden=remove.hidden=!data;
   empty.hidden=!!data;
  }
  file.addEventListener('change',async()=>{
   const chosen=file.files[0];
   if(!chosen)return;
   const read=++latest;
   reading=true;status.dataset.error='false';status.textContent='';
   try {
    const data=await readPhoto(chosen);
    if(read===latest)show(data);
   } catch(error){
    if(read===latest){status.dataset.error='true';status.textContent=error.message;}
   } finally {
    if(read===latest){reading=false;file.value='';}
   }
  });
  remove.addEventListener('click',()=>{latest++;reading=false;show('');file.focus();});
  form.addEventListener('reset',()=>{latest++;reading=false;show('');});
  return ()=>reading;
 }
 function bindItemCode(form){
  const code=form.elements.namedItem('pseudoId');
  if(!code)return;
  code.addEventListener('input',()=>code.setCustomValidity(''));
  code.addEventListener('blur',()=>{code.value=code.value.trim();});
 }
 async function submitProduct(form,status,prepare,{action=form.action,onSaved}={}){
  const code=form.elements.namedItem('pseudoId');
  if(code){
   code.value=code.value.trim();
   const unchanged=form.dataset.peSave!=='create'&&code.value===code.defaultValue.trim();
   const valid=!code.value||unchanged||(code.value.length<=100&&!/[\u0000-\u001f\u007f-\u009f]/.test(code.value)&&!code.value.endsWith(','));
   code.setCustomValidity(valid?'':'Use up to 100 printable characters. Item Code cannot end with a comma.');
   if(!code.reportValidity())return;
  }
  const busyTarget=form.closest('#productEditor')||form;
  if(busyTarget.getAttribute('aria-busy')==='true')return;
  const operation=form.dataset.peSave;
  const removing=operation==='delete';
  busyTarget.setAttribute('aria-busy','true');
  status.dataset.error='false';
  status.textContent=removing?'Removing product…':'Saving product…';
  try {
   const body=new URLSearchParams(new FormData(form));
   if(prepare)prepare(body);
   const response=await fetch(action,{method:'POST',body,credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json','X-Requested-With':'XMLHttpRequest'}});
   let target=new URL(response.url,location.href),errors=[];
   const json=(response.headers.get('Content-Type')||'').includes('application/json');
   if(json){
    const result=await response.json();
    errors=[].concat(result.errors||[],result.validationErrors||[])
     .map(error=>typeof error==='string'?error:error.message||'').filter(Boolean);
    if(typeof result.screenUrl==='string')target=new URL(result.screenUrl,location.href);
   }
   const confirmed=removing?target.pathname.endsWith('/FindProduct'):
    target.pathname.endsWith('/EditProduct')&&
    (operation==='create'?target.searchParams.has('productId'):target.searchParams.get('productSaved')==='Y');
   if(response.ok&&!errors.length&&target.origin===location.origin&&confirmed){
    if(onSaved){onSaved();busyTarget.removeAttribute('aria-busy');}
    else location.assign(target.href);
    return;
   }
   if(!json){
    const html=new DOMParser().parseFromString(await response.text(),'text/html');
    errors=[...html.querySelectorAll('.alert-danger,.q-notification.bg-negative,.text-negative[role="alert"]')]
     .map(element=>element.textContent.trim()).filter(Boolean);
   }
   const failure=removing?'The product could not be removed. Check the product list before retrying.':
    'The product could not be saved. Check the values and try again.';
   throw Error(errors[0]||(response.status===401?'Your sign-in session expired. Sign in again before trying again.':failure));
  }catch(error){
   status.dataset.error='true';
   status.textContent=error instanceof TypeError?'Connection lost. Check the product list before retrying.':error.message;
   busyTarget.removeAttribute('aria-busy');
  }
 }
 function bindBarcodeConflict(root,form,status,hasOtherChanges){
  const button=root.querySelector('[data-pe-barcode-review]');
  if(!button)return;
  const code=form.elements.namedItem('pseudoId');
  const dialog=root.querySelector('[data-pe-barcode-dialog]');
  const message=dialog?.querySelector('[data-pe-barcode-message]');
  const confirm=dialog?.querySelector('[data-pe-barcode-confirm]');
  const cancel=dialog?.querySelector('[data-pe-barcode-cancel]');
  if(!code||!message||!confirm||!cancel)return;
  let review, activeRequest;
  function refreshButton(){button.disabled=!code.value.trim()||code.value.trim()===code.defaultValue.trim();}
  code.addEventListener('input',refreshButton);
  refreshButton();
  button.addEventListener('click',async()=>{
   if(button.disabled||root.getAttribute('aria-busy')==='true')return;
   const requested=code.value.trim();
   const request={};
   activeRequest=request;
   dialog.showModal();
   review=null;
   confirm.hidden=true;
   message.textContent='Checking item code…';
   try {
    const url=new URL(button.dataset.peBarcodeReview,location.href);
    url.searchParams.set('productId',form.elements.namedItem('productId').value);
    url.searchParams.set('pseudoId',requested);
    const response=await fetch(url,{credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json'}});
    const result=await response.json();
    if(!dialog.open||activeRequest!==request||code.value.trim()!==requested)return;
    if(!response.ok||result.error)throw Error(result.error||'The item code could not be checked.');
    if(!result.review){
     message.textContent=result.conflict?'This code is still assigned to another product or barcode and cannot be transferred here.':'This code is available. Use Save Changes to assign it.';
     return;
    }
    review=result.review;
    message.textContent=`Barcode ${review.code} is still assigned to ${review.sourceName}, whose current item code is ${review.sourceItemCode}. Transfer it to ${review.targetName}? Existing labels for ${review.code} will scan as ${review.targetName}.`;
    confirm.hidden=false;
   } catch(error){
    if(dialog.open&&activeRequest===request)message.textContent=error instanceof SyntaxError?'The item code could not be checked. Sign in again if your session expired.':error.message;
   }
  });
  cancel.addEventListener('click',()=>dialog.close());
  confirm.addEventListener('click',()=>{
   if(!review||review.code!==code.value.trim())return;
   const approved=review;
   dialog.close();
   submitProduct(form,status,body=>{
    for(const key of new Set(body.keys()))if(!['moquiSessionToken','productId'].includes(key))body.delete(key);
    body.set('pseudoId',approved.code);
    body.set('barcodeReviewToken',approved.token);
   },{action:confirm.dataset.peBarcodeConfirm,onSaved:()=>{
    code.defaultValue=approved.code;
    root.querySelector('[data-pe-current-barcode]').value=approved.code;
    refreshButton();
    status.dataset.dirty=String(hasOtherChanges());
    status.dataset.saved='true';
    status.textContent=hasOtherChanges()
     ? `Item code ${approved.code} saved. Other changes are unsaved.`
     : `Item code ${approved.code} saved.`;
   }});
  });
 }
 window.initProductCreation=function(){
  const form=document.getElementById('CreateProductForm');
  if(!form||form.dataset.bound)return;
  form.dataset.bound='true';
  const modal=form.closest('.modal');
  if(modal && window.jQuery) {
   const syncModalState = function() {
    const open=modal.classList.contains('in') || modal.classList.contains('show');
    modal.setAttribute('aria-hidden',String(!open));
    if(open) modal.setAttribute('aria-modal','true');
    else modal.removeAttribute('aria-modal');
   };
   window.jQuery(modal).on('shown.bs.modal hidden.bs.modal',syncModalState);
   syncModalState();
  }
  form.querySelector('[data-pe-cancel-create]')?.addEventListener('click',event=>{
   if(!modal || !window.jQuery?.fn?.modal)return;
   event.preventDefault();
   window.jQuery(modal).modal('hide');
   form.reset();
   custom=false;
   refresh();
   form.querySelector('[data-pe-tax-value]').textContent='Not set';
   form.querySelector('[data-variant-rows]')?.replaceChildren();
   const toggle=form.querySelector('[data-variant-toggle]');
   if(toggle?.getAttribute('aria-checked')==='true')toggle.click();
  });
  const refresh=bindModePrices(form);
  bindItemCode(form);
  const photoLoading=bindCreatePhoto(form);
  const unit=form.elements.namedItem('uqcEnumId'),unitLabels={NOS:'nos',KGS:'kg',MTR:'m',PCS:'pcs',LTR:'L'};
  if(unit){
   const showUnit=()=>form.querySelectorAll('[data-pe-unit-label]').forEach(label=>{label.textContent=unitLabels[unit.value]||'';});
   if(window.jQuery)window.jQuery(unit).on('change',showUnit);else unit.addEventListener('change',showUnit);
   form.addEventListener('reset',()=>setTimeout(showUnit));
   showUnit();
  }
  const name=form.elements.namedItem('productName'),print=form.elements.namedItem('printName');
  const taxPicker=form.querySelector('[data-pe-tax-picker]');
  if(taxPicker){
   taxPicker.addEventListener('toggle',()=>{if(taxPicker.open)taxPicker.querySelector('input:checked').focus();});
   taxPicker.addEventListener('change',event=>{taxPicker.querySelector('[data-pe-tax-value]').textContent=event.target.parentElement.textContent.trim();});
   taxPicker.addEventListener('click',event=>{if(event.target.name==='gstSlabId'&&event.detail)taxPicker.open=false;});
  }
  let custom=false;
  name.addEventListener('input',()=>{if(!custom)print.value=name.value;});
  print.addEventListener('input',()=>{custom=print.value.trim()!=='';});
  print.addEventListener('blur',()=>{if(!custom)print.value=name.value;});
  form.addEventListener('submit',event=>{
   event.preventDefault();refresh();
   if(photoLoading()){form.querySelector('[data-pe-status]').textContent='The photo is still loading. Try again in a moment.';return;}
   submitProduct(form,form.querySelector('[data-pe-status]'),body=>{if(!custom)body.set('printName','');});
  });
 };
 window.initProductEditor=function(){
  // A cached script can run while the page is still loading; binding then would stop halfway.
  if(document.readyState==='loading'){document.addEventListener('DOMContentLoaded',()=>window.initProductEditor(),{once:true});return;}
  const root=document.getElementById('productEditor');if(!root||root.dataset.bound)return;root.dataset.bound='true';
  const form=root.querySelector('#productEditorForm'),field=n=>form.elements.namedItem(n);
  const print=field('printName');
  const name=field('productName');
  let pendingImage=false,dirty=false;
  const itemCode=field('pseudoId');
  const refreshModePrices=bindModePrices(form);
  bindItemCode(form);
  const status=root.querySelector('[data-pe-status]');
  bindBarcodeConflict(root,form,status,()=>dirty);
  const type=field('productTypeEnumId');
  const unit=field('uqcEnumId');
  const inventory=root.querySelector('[data-pe-inventory]');
  const serviceNote=root.querySelector('[data-pe-service]');
  const hsn=root.querySelector('[data-pe-hsn]');
  const sac=root.querySelector('[data-pe-sac]');
  function refreshType(){
   const service=type.value==='PtService';
   inventory.hidden=service;
   serviceNote.hidden=!service;
   hsn.hidden=service;
   sac.hidden=!service;
   field('hsnCode').disabled=service;
   field('sacCode').disabled=!service;
   inventory.querySelectorAll('input').forEach(input=>{input.disabled=service;});
  }
  function markDirty(event){
   if(event?.target!==itemCode)dirty=true;
   status.dataset.error='false';
   status.dataset.saved='false';
   status.dataset.dirty='true';
   status.textContent='Unsaved changes';
  }
  type.addEventListener('change',refreshType);
  refreshType();
  unit.addEventListener('change',()=>{
   const label=unit.selectedOptions[0]?.textContent || '';
   root.querySelector('[data-pe-stock-unit]').textContent=unit.value?(label.match(/\(([^)]+)\)$/)?.[1]||label):'';
  });
  form.querySelectorAll('[data-pe-toggle]').forEach(toggle=>toggle.addEventListener('change',()=>{
   field(toggle.dataset.peToggle).value=toggle.checked?'Y':'N';
  }));
  form.addEventListener('input',markDirty);
  name.addEventListener('input',()=>{print.placeholder=name.value||'Uses product name';});
  form.addEventListener('invalid',event=>{
   const details=event.target.closest('details');
   if(details)details.open=true;
  },true);
  form.addEventListener('submit',e=>{
   e.preventDefault();
   if(pendingImage){status.textContent='Please wait for the image to finish loading.';return;}
   refreshModePrices();
   submitProduct(form,status,body=>{if(!print.value.trim())body.set('printName','');});
  });
  const discard=root.querySelector('#pe-discard-dialog');
  root.querySelectorAll('[data-pe-leave]').forEach(link=>link.addEventListener('click',event=>{
   if(!dirty&&itemCode.value.trim()===itemCode.defaultValue.trim())return;
   event.preventDefault();
   discard.querySelector('[data-pe-discard]').href=link.href;
   discard.showModal();
  }));
  root.querySelector('[data-pe-delete]')?.addEventListener('click',event=>{
   event.target.closest('dialog').close();
   submitProduct(root.querySelector('#productDeleteForm'),status);
  });
  const menu=root.querySelector('.pe-more');
  document.addEventListener('click',event=>{if(menu.open&&!menu.contains(event.target))menu.open=false;});
  menu.addEventListener('keydown',event=>{
   if(event.key==='Escape'){menu.open=false;menu.querySelector('summary').focus();}
  });
  root.querySelectorAll('[data-pe-open-dialog]').forEach(button=>button.addEventListener('click',()=>{
   if(menu.contains(button)){
    menu.open=false;
    menu.querySelector('summary').focus();
   }
   root.querySelector('#'+button.dataset.peOpenDialog).showModal();
  }));
  root.querySelectorAll('[data-pe-close-dialog]').forEach(button=>button.addEventListener('click',()=>button.closest('dialog').close()));
  const file=root.querySelector('[data-pe-file]'),image=root.querySelector('[data-pe-image]'),blank=root.querySelector('[data-pe-no-image]'),imageStatus=root.querySelector('[data-pe-image-status]'),drop=root.querySelector('[data-pe-drop]');
  const removeImage=root.querySelector('[data-pe-remove-image]');
  let imageRead=0;
  async function loadImage(f){
   if(!f||file.matches(':disabled'))return;
   const read=++imageRead;
   pendingImage=true;
   try {
    const data=await readPhoto(f);
    if(read!==imageRead)return;
    field('imageData').value=data;field('removeImage').value='N';
    image.src=data;image.hidden=false;blank.hidden=true;removeImage.hidden=false;
    markDirty();imageStatus.textContent='Image ready — Save Changes to keep it.';
   } catch(error){
    if(read===imageRead){imageStatus.textContent=error.message;file.value='';}
   } finally {if(read===imageRead)pendingImage=false;}
  }
  file.addEventListener('change',()=>loadImage(file.files[0]));
  drop.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();file.click();}});
  ['dragover','dragleave','drop'].forEach(type=>drop.addEventListener(type,e=>{e.preventDefault();drop.classList.toggle('pe-drag',type==='dragover');if(type==='drop')loadImage(e.dataTransfer.files[0]);}));
  removeImage.addEventListener('click',()=>{
   imageRead++;pendingImage=false;field('imageData').value='';field('removeImage').value='Y';
   image.hidden=true;image.removeAttribute('src');blank.hidden=false;file.value='';removeImage.hidden=true;
   markDirty();imageStatus.textContent='Image removed — Save Changes to keep it.';drop.focus();
  });
 };
 window.initProductEditor();
 window.initProductCreation();
})();
