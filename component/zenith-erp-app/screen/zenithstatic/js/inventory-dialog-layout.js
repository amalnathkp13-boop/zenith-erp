/* Scoped presentation helpers. Native Moqui forms still own validation and submission. */
(function () {
  'use strict';
  if (window.__inventoryDialogLayout) return;
  window.__inventoryDialogLayout = true;
  var scheduled = false;
  var dialogs = [
    ['NewCatalogueDialog', 'NewCatalogueForm', 'Back', 'Organize products for faster browsing'],
    ['NewAdjDialog', 'NewAdjForm', 'Cancel', 'Record a change to warehouse stock'],
    ['NewGatePassDialog', 'NewGatePassForm', 'Cancel', 'Record movement through the security gate']
  ];
  function scan() {
    scheduled = false;
    ['NewCatalogueDialog','NewAdjDialog','NewGatePassDialog','StockLevelForm_hdialog','TransferListForm_hdialog'].forEach(function (id) {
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
      var dialog = document.getElementById(config[0]);
      if (!dialog) return;
      var form = dialog.querySelector('#' + config[1]);
      var submit = form && form.querySelector('button[type="submit"]');
      if (!submit) return;
      var footer = submit.closest('.q-ma-sm') || submit.parentElement;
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
    var footer = submit.closest('.q-ma-sm') || submit.parentElement;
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
  function schedule() {
    if (!scheduled) { scheduled = true; requestAnimationFrame(scan); }
  }
  document.addEventListener('change', schedule);
  document.addEventListener('click', schedule);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', schedule);
  else schedule();
  new MutationObserver(schedule).observe(document.documentElement, {childList: true, subtree: true, attributes: true, attributeFilter: ['aria-checked']});
})();
