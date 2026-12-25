/* Scoped presentation helpers. Native Moqui forms still own validation and submission. */
(function () {
  'use strict';
  if (window.__inventoryDialogLayout) return;
  window.__inventoryDialogLayout = true;
  var scheduled = false;
  var dialogs = [
    ['NewCatalogueDialog', 'NewCatalogueForm', 'Back', 'Organize products for faster browsing'],
    ['NewAdjDialog', 'NewAdjForm', 'Cancel', 'Record a change to warehouse stock'],
    ['NewGatePassDialog', 'NewGatePassForm', 'Cancel', 'Record movement through the security gate'],
    ['RegisterSerialDialog','RegisterSerialForm','Cancel','Record a serial identity; receive stock in Receiving'],
    ['ExpiryAlertSettingsDialog','ExpiryAlertSettingsForm','Cancel','Choose when expiry alerts notify your team'],
    ['SaveViewDialog','SaveViewForm','Cancel','Save the current filters as a named view'],
    ['ColumnsDialog','ColumnsForm','Cancel','Choose the optional columns to display'],
    ['ReorderHoursDialog','ReorderHoursForm','Cancel','Set default reorder-check hours (IST)'],
    ['SerialListForm_sfdialog','SerialListForm_NewFind','Cancel','Save this search for later'],
    ['SerialListForm_hdialog','SerialListForm_NewFind','Cancel','Search and save a find for later']
  ];
  function scan() {
    scheduled = false;
    dialogs.map(function(config){return config[0];}).concat(['StockLevelForm_hdialog','TransferListForm_hdialog']).forEach(function (id) {
      var dialog = document.getElementById(id);
      if (!dialog) return;
      if (dialog.classList.contains('modal') && !dialog.__inventoryDialogA11y && window.jQuery) {
        dialog.__inventoryDialogA11y = true;
        var title = dialog.querySelector('.modal-title');
        if (title) { title.id = dialog.id + '-heading'; dialog.setAttribute('aria-labelledby', title.id); }
        dialog.setAttribute('role', 'dialog');
        window.jQuery(dialog).on('shown.bs.modal', function () { dialog.setAttribute('aria-hidden', 'false'); dialog.setAttribute('aria-modal', 'true'); })
          .on('hidden.bs.modal', function () { dialog.setAttribute('aria-hidden', 'true'); dialog.removeAttribute('aria-modal'); });
        if (dialog.classList.contains('in')) { dialog.setAttribute('aria-hidden', 'false'); dialog.setAttribute('aria-modal', 'true'); }
      }
    });
    dialogs.forEach(function (config) {
      var trigger=document.getElementById(config[0]+'-button');if(trigger)trigger.querySelectorAll('i,.material-icons').forEach(function(icon){icon.setAttribute('aria-hidden','true');});
      var dialog = document.getElementById(config[0]);
      if (!dialog) return;
      if(!['NewCatalogueDialog','NewAdjDialog','NewGatePassDialog'].includes(config[0]))dialog.classList.add('inv-report-dialog');
      var form = dialog.querySelector('#' + config[1]);
      if(form&&dialog.classList.contains('inv-report-dialog'))form.classList.add('inv-report-form');
      var submit = form && form.querySelector('button[type="submit"]');
      if (!submit) return;
      var footer = submit.closest('.q-ma-sm,.big-row-item') || submit.parentElement;
      footer.classList.add('inv-dialog-footer');
      var cancel = dialog.querySelector('.cat-dialog-back,.inv-dialog-cancel');
      if (!cancel) {
        cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.className = 'inv-dialog-cancel';
        cancel.textContent = config[2];
        cancel.addEventListener('click', function () {
          var close = dialog.querySelector('.modal-header .close,.q-card__actions > button');
          if (close) close.click();
        });
      }
      // Move the existing Back control, preserving its renderer-owned close handler.
      if (cancel.parentElement !== footer) footer.insertBefore(cancel, submit);
      var header = dialog.querySelector('.modal-header,.q-card__actions');
      if (header && !header.querySelector('.inv-dialog-subtitle')) {
        var subtitle = document.createElement('p');
        subtitle.className = 'inv-dialog-subtitle';
        subtitle.textContent = config[3];
        header.appendChild(subtitle);
      }
    });
    document.querySelectorAll('[id$="_SelColsDialog"]').forEach(function(dialog){
      dialog.classList.add('inv-column-dialog');
      var names={cancel:'Hide column',north:'Move to previous display group',expand_less:'Move up',expand_more:'Move down',south:'Move to next display group'};
      dialog.querySelectorAll('button').forEach(function(button){var icon=button.querySelector('.q-icon,.material-icons');if(icon&&names[icon.textContent.trim()])button.setAttribute('aria-label',names[icon.textContent.trim()]);});
    });
    var aging=document.getElementById('AgingFilter');
    if(aging){var card=aging.closest('.zenith-card'),csv=card&&card.querySelector('a[href*="exportCsv"]'),submit=aging.querySelector('button[type="submit"]');if(csv&&submit){var actions=submit.closest('.q-ma-sm')||submit.parentElement;actions.classList.add('aging-filter-actions');if(csv.parentElement!==actions)actions.insertBefore(csv,submit);}}
    improveRelogin();
    var stockFilter = document.getElementById('StockLevelForm_hdialog');
    if (stockFilter) {
      var clear = Array.from(stockFilter.querySelectorAll('button,a')).find(function (control) { return control.textContent.trim() === 'Clear Parameters'; });
      var find = stockFilter.querySelector('button[type="submit"]');
      if (clear && find) {
        var actions = find.closest('.q-ma-sm') || find.parentElement;
        actions.classList.add('inv-find-actions');
        if (clear.parentElement !== actions) actions.insertBefore(clear, find);
      }
    }
    var add = document.getElementById('AddProductForm');
    if (!add) return;
    var submit = add.querySelector('button[type="submit"]');
    if (!submit) return;
    var footer = submit.closest('.q-ma-sm,.big-row-item') || submit.parentElement;
    footer.classList.add('cat-selection-footer');
    var count = footer.querySelector('.cat-selection-count');
    if (!count) {
      count = document.createElement('output');
      count.className = 'cat-selection-count';
      count.setAttribute('aria-live', 'polite');
      footer.insertBefore(count, submit);
    }
    var quasar = add.querySelectorAll('.q-checkbox[role="checkbox"]');
    var selected = quasar.length ? add.querySelectorAll('.q-checkbox[aria-checked="true"]').length : add.querySelectorAll('input[type="checkbox"]:checked').length;
    var text = selected + ' selected';
    if (count.textContent !== text) count.textContent = text;
  }
  function improveRelogin(){
    var vm=window.moqui&&window.moqui.webrootVue;
    if(!vm)return;
    if(!vm.__dialogLayoutBound){
      vm.__dialogLayoutBound=true;
      var open=vm.reLoginShowDialog;
      vm.reLoginShowDialog=function(){if(!this.reLoginShow)this.__dialogMessage='';this.reLoginPassword=null;return open.apply(this,arguments);};
      vm.$watch('reLoginShow',function(shown){if(!shown)vm.reLoginPassword=null;});
      var error=window.moqui.handleAjaxError;
      window.moqui.handleAjaxError=function(xhr){
        var login=this&&/\/rest\/login(?:\?|$)/.test(this.url||''),response=xhr&&xhr.responseJSON;
        if(login&&!response){try{response=JSON.parse(xhr.responseText);}catch(ignore){/* Non-JSON failures keep the native error handler. */}}
        var rejected=login&&response&&response.loggedIn===false;
        if(xhr&&(xhr.status===401||rejected)&&vm.reLoginCheckShow){
          vm.__dialogMessage=rejected?'Sign-in was not accepted. Check your sign-in details and try again.':'Please sign in to continue.';
          vm.reLoginPassword=null;vm.reLoginCheckShow();schedule();return;
        }
        return error.apply(this,arguments);
      };
    }
    if(!vm.reLoginShow)return;
    var input=document.querySelector('.q-dialog input[name="password"]'),dialog=input&&input.closest('.q-dialog');
    if(!dialog)return;
    dialog.classList.add('inv-relogin-dialog');
    if(!dialog.__inventoryFocusBound){
      dialog.__inventoryFocusBound=true;
      dialog.addEventListener('keydown',function(event){
        if(event.key!=='Tab')return;
        var controls=Array.from(dialog.querySelectorAll('button,input,select,textarea,a[href],[tabindex]')).filter(function(control){return !control.disabled&&control.tabIndex>=0&&control.getClientRects().length;});
        var first=controls[0],last=controls[controls.length-1];
        if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}
        else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
      });
      var form=input.closest('form'),submit=form.querySelector('button[type="submit"]'),reload=form.querySelector('button:not([type="submit"])');
      if(submit&&reload)form.insertBefore(reload,submit);
    }
    var title=dialog.querySelector('h5,.q-card__actions .text-h6');if(title&&title.textContent!=='Sign in to continue')title.textContent='Sign in to continue';
    var note=dialog.querySelector('.inv-auth-message');
    if(!note){note=document.createElement('p');note.className='inv-auth-message';note.setAttribute('role','alert');input.closest('form').before(note);}
    var text=vm.__dialogMessage||'Please sign in to continue.';if(note.textContent!==text)note.textContent=text;
    input.setAttribute('autocomplete','current-password');
  }
  function schedule() {
    if (!scheduled) { scheduled = true; requestAnimationFrame(scan); }
  }
  document.addEventListener('change', schedule);
  document.addEventListener('click', schedule);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', schedule);
  else schedule();
  new MutationObserver(schedule).observe(document.documentElement, {childList: true, subtree: true, attributes: true, attributeFilter: ['aria-checked']});
})();
