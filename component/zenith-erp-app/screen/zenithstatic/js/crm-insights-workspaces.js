(function () {
 'use strict';
 let prior;
 window.zrwRefresh=function () {
  const drawer=document.getElementById('SegmentWorkspaceDetail');
  if(!drawer || drawer===prior)return;
  prior=drawer;drawer.setAttribute('role','dialog');drawer.setAttribute('aria-modal','true');drawer.setAttribute('aria-label','Segment details');const close=drawer.querySelector('[data-zrw-close]');if(close)close.focus();
 };
 document.addEventListener('keydown',function(e){
  const drawer=document.getElementById('SegmentWorkspaceDetail');if(!drawer)return;
  if(document.querySelector('.modal.in,[role="dialog"]:not(#SegmentWorkspaceDetail)'))return;
  if(e.key==='Escape'){e.preventDefault();drawer.querySelector('[data-zrw-close]').click();}
  if(e.key==='Tab'){const all=[...drawer.querySelectorAll('a[href],button,input,select,textarea')].filter(el=>!el.disabled && el.getClientRects().length);const first=all[0],last=all[all.length-1];if(e.shiftKey && (document.activeElement===first || !drawer.contains(document.activeElement))){e.preventDefault();if(last)last.focus();}else if(!e.shiftKey && (document.activeElement===last || !drawer.contains(document.activeElement))){e.preventDefault();if(first)first.focus();}}
 });
 window.zrwRefresh();
}());
