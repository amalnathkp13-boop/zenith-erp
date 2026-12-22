(function () {
 'use strict';
 function buildCampaignUrl(campaign, destination, content, term) {
  const url=new URL(destination);
  if(!['http:','https:'].includes(url.protocol) || !url.hostname || url.username || url.password)throw new Error('Enter a valid HTTP(S) destination without embedded credentials.');
  if(!campaign.id || !campaign.source || !campaign.medium || !campaign.key)throw new Error('Choose a campaign with a configured source and medium.');
  ['utm_source','utm_medium','utm_campaign','utm_content','utm_term','crm_campaign_id'].forEach(key=>url.searchParams.delete(key));
  url.searchParams.set('utm_source',campaign.source.toLowerCase());url.searchParams.set('utm_medium',campaign.medium);url.searchParams.set('utm_campaign',campaign.key);url.searchParams.set('crm_campaign_id',campaign.id);
  if(content && content.trim())url.searchParams.set('utm_content',content.trim());if(term && term.trim())url.searchParams.set('utm_term',term.trim());
  return url.href;
 }
 if(typeof module!=='undefined' && module.exports)module.exports={buildCampaignUrl};
 if(typeof document==='undefined')return;
 let lastDrawer;
 function refresh(){
  const root=document.getElementById('crm-campaign-workspace');if(!root)return;
  const form=root.querySelector('#TrackingLinkForm');
  if(form){
   const selected=form.querySelector('[name="trackingCampaignId"] option:checked');const preview=form.querySelector('[data-zsw-preview]');const feedback=form.querySelector('[data-zsw-feedback]');
   const destination=form.querySelector('[name="destinationUrl"]').value.trim();
   if(!selected.value || !destination){preview.value='';feedback.textContent=selected.value || destination ? 'Choose a campaign and enter a destination URL.' : '';}
   else try{preview.value=buildCampaignUrl({id:selected.value,source:selected.dataset.source,medium:selected.dataset.medium,key:selected.dataset.key},destination,form.querySelector('[name="utmContent"]').value,form.querySelector('[name="utmTerm"]').value);feedback.textContent='Ready to copy or save.';}
   catch(error){preview.value='';feedback.textContent=error instanceof TypeError ? 'Enter a full destination URL that starts with https://.' : error.message;}
  }
  const drawer=root.querySelector('#CampaignWorkspaceDetail');if(drawer && drawer!==lastDrawer){lastDrawer=drawer;drawer.setAttribute('role','dialog');drawer.setAttribute('aria-modal','true');drawer.setAttribute('aria-label','Campaign details');const close=drawer.querySelector('[data-zsw-close]');if(close)close.focus();}
 }
 window.zswRefresh=refresh;
 document.addEventListener('input',e=>{if(e.target.closest('#TrackingLinkForm'))refresh();});
 document.addEventListener('change',e=>{if(e.target.closest('#TrackingLinkForm'))refresh();});
 document.addEventListener('submit',e=>{if(e.target.id==='TrackingLinkForm' && !e.target.querySelector('[data-zsw-preview]').value){e.preventDefault();refresh();}});
 document.addEventListener('click',async function(e){
  const button=e.target.closest('[data-zsw-copy],[data-zsw-copy-saved]');if(!button || !button.closest('#crm-campaign-workspace'))return;
  const saved=button.hasAttribute('data-zsw-copy-saved');const area=saved ? button.parentElement.querySelector('textarea') : button.form.querySelector('[data-zsw-preview]');const feedback=saved ? document.querySelector('[data-zsw-detail-feedback]') : button.form.querySelector('[data-zsw-feedback]');
  if(!area.value){feedback.textContent='Build a valid link before copying.';return;}
  try{await navigator.clipboard.writeText(area.value);feedback.textContent='Link copied.';}catch(error){area.focus();area.select();feedback.textContent='Clipboard access failed. The URL is selected; copy it manually.';}
 });
 document.addEventListener('keydown',function(e){
  const drawer=document.getElementById('CampaignWorkspaceDetail');if(!drawer || document.querySelector('.modal.in,[role="dialog"]:not(#CampaignWorkspaceDetail)'))return;
  if(e.key==='Escape'){e.preventDefault();drawer.querySelector('[data-zsw-close]').click();}
  if(e.key==='Tab'){const all=[...drawer.querySelectorAll('a[href],button,input,textarea,select')].filter(el=>!el.disabled && el.getClientRects().length);const first=all[0],last=all[all.length-1];if(e.shiftKey && document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey && document.activeElement===last){e.preventDefault();first.focus();}}
 });
 refresh();
}());
