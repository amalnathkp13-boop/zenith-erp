(function () {
 'use strict';
 let timer, lastDrawer, csvReadVersion = 0;
 function notifyCsv(drawer, message) {
  drawer.querySelector('[data-zcw-csv-feedback]').textContent = message;
 }
 function invalidateCsvPreview(drawer) {
  const results = drawer.querySelector('#CrmContactCsvResults');
  if (results) results.hidden = true;
 }
 function setCsvContents(input, text) {
  input.value = text;
  input.dispatchEvent(new Event('input', {bubbles: true}));
 }
 async function loadCsvFile(picker) {
  const drawer = picker.closest('#CrmContactImport');
  const contents = drawer && drawer.querySelector('textarea[name="csvContent"]');
  if (!contents) return;
  setCsvContents(contents, '');
  const version = ++csvReadVersion;
  const file = picker.files[0];
  if (!file) return;
  const setMessage = message => {
   contents.setCustomValidity(message);
   notifyCsv(drawer, message);
  };
  if (file.size > 100000) {
   setMessage('Choose a CSV of 100 KB or less, or paste its contents.');
   return;
  }
  setMessage('Reading CSV file.');
  try {
   const text = await file.text();
   if (version === csvReadVersion && contents.isConnected) setCsvContents(contents, text);
  } catch (error) {
   if (version === csvReadVersion && contents.isConnected) setMessage('Could not read this file. Choose it again or paste its contents.');
  }
 }
 document.addEventListener('input', function (event) {
  const input = event.target;
  if (!input.matches('#CrmContactImport textarea[name="csvContent"], #CrmContactImport textarea[name="csvMapping"]')) return;
  const drawer = input.closest('#CrmContactImport');
  invalidateCsvPreview(drawer);
  if (input.name === 'csvContent') {
   csvReadVersion++;
   input.setCustomValidity('');
   notifyCsv(drawer, '');
  }
 });
 // Quasar handles submit itself, so check the file result before its submit listener runs.
 document.addEventListener('submit', function (event) {
  const form = event.target;
  if (!form.closest('#CrmContactImport')) return;
  const contents = form.elements.namedItem('csvContent');
  const invalidFile = contents && !contents.reportValidity();
  if (invalidFile || form.closest('#CrmContactCsvResults[hidden]')) {
   event.preventDefault();
   event.stopImmediatePropagation();
  }
 }, true);
 const offsetKey = 'crm-contact-offset';
 function refresh() {
  const root=document.getElementById('crm-contacts-workspace');if(!root)return;
  const drawer=root.querySelector('.zcw-drawer');
  if(drawer && drawer!==lastDrawer){lastDrawer=drawer;drawer.setAttribute('role','dialog');drawer.setAttribute('aria-modal','true');drawer.setAttribute('aria-label','Contact workspace');const first=drawer.querySelector('[data-zcw-close],a,button,input,select');if(first)first.focus();}
  if(!drawer){try{const stored=JSON.parse(sessionStorage.getItem(offsetKey)||'null');if(stored && stored.path===location.pathname){window.scrollTo(0,stored.y);sessionStorage.removeItem(offsetKey);}}catch(ignore){}}
  const search=root.querySelector('#zcw-search');
  if(search && new URL(location.href).searchParams.has('searchText') && !drawer){search.focus();search.setSelectionRange(search.value.length,search.value.length);}
 }
 window.zcwRefresh=refresh;
 document.addEventListener('input',function(e){
  if(e.target.id!=='zcw-search' || e.isComposing)return;
  clearTimeout(timer);const form=e.target.form;timer=setTimeout(function(){if(form && form.isConnected)form.requestSubmit();},350);
 });
 document.addEventListener('change',function(e){
  if(e.target.matches('#crm-contacts-workspace .zcw-filters select'))e.target.form.requestSubmit();
  if (e.target.matches('[data-zcw-csv]')) loadCsvFile(e.target);
 });
 document.addEventListener('click',function(e){if(e.target.closest('#crm-contacts-workspace .zcw-row')){try{sessionStorage.setItem(offsetKey,JSON.stringify({path:location.pathname,y:window.scrollY}));}catch(ignore){}}});
 document.addEventListener('keydown',function(e){
  const drawer=document.querySelector('#crm-contacts-workspace .zcw-drawer');if(!drawer)return;
  if(e.key==='Escape'){const close=drawer.querySelector('[data-zcw-close],a[href]');if(close){e.preventDefault();close.click();}}
  if(e.key==='Tab'){const all=[...drawer.querySelectorAll('a[href],button,input,select,textarea')].filter(el=>!el.disabled && el.getClientRects().length);const first=all[0],last=all[all.length-1];if(e.shiftKey && (document.activeElement===first || !drawer.contains(document.activeElement))){e.preventDefault();if(last)last.focus();}else if(!e.shiftKey && (document.activeElement===last || !drawer.contains(document.activeElement))){e.preventDefault();if(first)first.focus();}}
 });
 refresh();
}());
