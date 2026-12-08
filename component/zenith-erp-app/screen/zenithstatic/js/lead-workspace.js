/* Optional keyboard enhancement; URLs and native forms remain the source of state. */
(function () {
'use strict';
if (window.__zlwKeyboard) { window.__zlwKeyboard.refresh(); return; }
var current = null, observed = null;
// Bootstrap appends its backdrop to body. A dialog inside the fixed record panel
// must share that root to escape the panel's stacking context; keep a placeholder
// so the existing native dialog returns to its original screen after closing.
if (window.jQuery) {
  window.jQuery(document).on('show.bs.modal.zlw', '#crm-leads-workspace .modal', function () {
    if (this.__zlwHome) return;
    this.__zlwHome = document.createComment('lead dialog position');
    this.parentNode.insertBefore(this.__zlwHome, this);
    this.setAttribute('data-zlw-portal', 'true');
    document.body.appendChild(this);
  });
  window.jQuery(document).on('hidden.bs.modal.zlw', '.modal[data-zlw-portal]', function () {
    var home = this.__zlwHome;
    if (home && home.isConnected) {home.parentNode.insertBefore(this, home);home.remove();}
    else this.remove();
    this.__zlwHome = null;
    this.removeAttribute('data-zlw-portal');
  });
}
// Repeated native Quasar forms keep the server's required marker but do not
// consistently attach the input rule. Keep this narrow field check next to the
// activity being completed; the backend remains authoritative for every write.
function validateCompletion(event) {
  var form = event.target;
  if (!form.matches('#crm-lead-detail form[name^="WorkspaceCompleteForm"]')) return;
  var input = form.querySelector('input[name="outcome"]');
  if (!input || input.value.trim()) return;
  event.preventDefault();event.stopImmediatePropagation();
  var error = form.querySelector('.zlw-field-error');
  if (!error) {
    error = document.createElement('span');error.className='help-block zlw-field-error';
    error.id=form.id+'-outcome-error';error.setAttribute('role','alert');
    (input.closest('.q-field') || input).insertAdjacentElement('afterend',error);
  }
  error.textContent='Outcome is required before completing this activity.';
  input.setAttribute('aria-invalid','true');
  var descriptions=(input.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
  if(descriptions.indexOf(error.id)===-1)descriptions.push(error.id);
  input.setAttribute('aria-describedby',descriptions.join(' '));input.focus();
}
function clearCompletionError(event) {
  var input=event.target;
  if (!input.matches('#crm-lead-detail form[name^="WorkspaceCompleteForm"] input[name="outcome"]') || !input.value.trim()) return;
  var error=input.form.querySelector('.zlw-field-error');
  if(error){
    var descriptions=(input.getAttribute('aria-describedby') || '').split(/\s+/).filter(function(id){return id && id!==error.id;});
    if(descriptions.length)input.setAttribute('aria-describedby',descriptions.join(' '));else input.removeAttribute('aria-describedby');
    error.remove();
  }
  input.removeAttribute('aria-invalid');
}
function remember(event) {
  var savedViews = event.target.closest('#crm-leads-workspace a[href="#zlw-saved-views"],#crm-pipeline-workspace a[href="#zpw-saved-views"]');
  if (savedViews) {
    event.preventDefault();event.stopPropagation();
    var target = document.getElementById(savedViews.getAttribute('href').slice(1));
    var details = target && target.closest('details');
    if (details) {details.open = true;target.scrollIntoView({block:'nearest'});}
  }

  var link = event.target.closest('#crm-leads-workspace [data-lead-id] a');
  var close = event.target.closest('#crm-leads-workspace [data-close-record]');
  if (close) try { sessionStorage.setItem('zlwRestoreFocus','Y'); } catch (_) {}
  if (link) try { sessionStorage.setItem('zlwReturnLead', link.closest('[data-lead-id]').dataset.leadId); } catch (_) {}
}
function refresh() {
  var root = document.getElementById('crm-leads-workspace');
  var panel = root && root.querySelector('#crm-lead-detail');
  if (!panel) {
    var shouldRestore=false; try {shouldRestore=sessionStorage.getItem('zlwRestoreFocus')==='Y';} catch (_) {}
    if (root && (current || shouldRestore)) {
      var id; try { id = sessionStorage.getItem('zlwReturnLead'); } catch (_) {}
      var trigger = id && Array.from(root.querySelectorAll('[data-lead-id]')).find(function (row) { return row.dataset.leadId === id; });
      var returnLink = trigger && trigger.querySelector('a');
      if (returnLink && returnLink.isConnected) {returnLink.focus({preventScroll:true});try{sessionStorage.removeItem('zlwRestoreFocus');}catch(_){}}
    }
    current = null; return;
  }
  if (window.ResizeObserver && observed!==root) {observed=root;new ResizeObserver(refresh).observe(root);}
  var rect = root.getBoundingClientRect();
  var nav = document.querySelector('#zq-subnav') || document.querySelector('#z-subnav');
  var top = Math.max(nav ? nav.getBoundingClientRect().bottom + 8 : 80, 8);
  var bottom=12;document.querySelectorAll('#z-footer,#zq-footer,footer').forEach(function(footer){var r=footer.getBoundingClientRect();if(getComputedStyle(footer).position==='fixed'&&r.top>top)bottom=Math.max(bottom,innerHeight-r.top+8);});
  panel.style.setProperty('--zlw-panel-bottom', bottom+'px');
  panel.style.setProperty('--zlw-panel-top', top + 'px');
  panel.style.setProperty('--zlw-panel-right', Math.max(8, window.innerWidth - rect.right) + 'px');
  panel.style.setProperty('--zlw-panel-width', Math.max(260,rect.width) + 'px');
  panel.classList.add('is-fixed');
  panel.setAttribute('role','dialog'); panel.setAttribute('aria-labelledby','zlw-record-title');
  // qapps can mount the panel wrapper before the record header. Keep focus pending
  // until its real close control exists; the mutation observer retries after mounting.
  var closeControl = panel.querySelector('[data-close-record]');
  if (panel !== current && closeControl && closeControl.isConnected) {current=panel;closeControl.focus({preventScroll:true});}
}
function key(event) {
  var panel = current; if (!panel || !panel.isConnected) return;
  // Existing native dialogs own their keyboard interaction while open.
  if (document.querySelector('.q-dialog,.modal.in,.modal.show')) return;
  if (event.key === 'Escape') {var close=panel.querySelector('[data-close-record]');if(close){event.preventDefault();close.click();}}
  if (event.key === 'Tab' && panel.contains(document.activeElement)) {
    var items = Array.from(panel.querySelectorAll('a[href],button,input:not([type=hidden]),select,textarea,[tabindex="0"]')).filter(function (el) {return !el.disabled && el.getClientRects().length;});
    if (!items.length) return;
    if (event.shiftKey && document.activeElement === items[0]) {event.preventDefault();items[items.length-1].focus();}
    if (!event.shiftKey && document.activeElement === items[items.length-1]) {event.preventDefault();items[0].focus();}
  }
}
// Capture before Quasar handles internal fragment links as SPA navigation.
document.addEventListener('click',remember,true);
document.addEventListener('submit',validateCompletion,true);document.addEventListener('input',clearCompletionError);document.addEventListener('keydown',key);
window.addEventListener('resize',refresh);
var queued=false;new MutationObserver(function(){if(queued)return;queued=true;requestAnimationFrame(function(){queued=false;refresh();});}).observe(document.body,{childList:true,subtree:true});
window.__zlwKeyboard={refresh:refresh};refresh();
}());
