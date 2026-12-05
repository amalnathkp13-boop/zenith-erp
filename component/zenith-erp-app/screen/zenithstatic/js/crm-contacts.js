(function () {
 'use strict';
 let timer, lastDrawer;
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
  if(e.target.matches('[data-zcw-csv]')){
   const file=e.target.files && e.target.files[0];if(!file)return;
   if(file.size>100000){e.target.setCustomValidity('Choose a CSV under 100 KB.');e.target.reportValidity();return;}
   e.target.setCustomValidity('');const reader=new FileReader();reader.onload=function(){const input=document.querySelector('#CrmContactImport textarea[name="csvContent"]');if(input){input.value=String(reader.result);input.dispatchEvent(new Event('input',{bubbles:true}));}};reader.readAsText(file);
  }
 });
 document.addEventListener('click',function(e){if(e.target.closest('#crm-contacts-workspace .zcw-row')){try{sessionStorage.setItem(offsetKey,JSON.stringify({path:location.pathname,y:window.scrollY}));}catch(ignore){}}});
 document.addEventListener('keydown',function(e){
  const drawer=document.querySelector('#crm-contacts-workspace .zcw-drawer');if(!drawer)return;
  if(e.key==='Escape'){const close=drawer.querySelector('[data-zcw-close],a[href]');if(close){e.preventDefault();close.click();}}
  if(e.key==='Tab'){const all=[...drawer.querySelectorAll('a[href],button,input,select,textarea')].filter(el=>!el.disabled && el.getClientRects().length);const first=all[0],last=all[all.length-1];if(e.shiftKey && (document.activeElement===first || !drawer.contains(document.activeElement))){e.preventDefault();if(last)last.focus();}else if(!e.shiftKey && (document.activeElement===last || !drawer.contains(document.activeElement))){e.preventDefault();if(first)first.focus();}}
 });
 refresh();
}());
