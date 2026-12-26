/* ZE-CONTACTS-EDIT-REDESIGN: tab switching for the redesigned EditContact form.
   A panel (field-group OR container-box) belongs to a tab if it has the class cpe-<tab>.
   Clicking a .cpe-tab[data-cpetab] shows all panels for that tab, hides the rest.
   Default (no JS) is handled by CSS: .cpe-panel:not(.cpe-profile){display:none}. Delegated on
   document so it survives the /qapps + /vapps SPA transclude (which strip inline <script>). */
(function () {
  if (window.__cpeTabs) return; window.__cpeTabs = 1;
  // All Contacts: Escape closes the custom New Contact menu and returns focus to its trigger.
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    var menu = document.querySelector('.zcontacts-page .cust-newcust.open');
    if (!menu) return;
    menu.classList.remove('open');
    var trigger = menu.querySelector('.cust-nc-trigger');
    if (trigger) { trigger.setAttribute('aria-expanded', 'false'); trigger.focus(); }
    e.preventDefault();
  });
  // Native page-size links retain pageIndex, which can put the new page beyond the last record.
  // Reset only All Contacts page-size navigation; keep the framework's search/filter parameters.
  document.addEventListener('click', function (e) {
    // Inline list filters are GET navigation. Preserve existing search/page-size values
    // instead of silently discarding them when type, status or disabled visibility changes.
    var filter = e.target.closest && e.target.closest('.zcontacts-page .sup-dd-item, .zcontacts-page .sup-switch-link');
    if (filter) {
      var next = new URL(filter.href, location.href), current = new URL(location.href);
      next.searchParams.forEach(function (value, key) { current.searchParams.set(key, value); });
      current.searchParams.set('pageIndex', '0');
      e.preventDefault(); e.stopImmediatePropagation(); location.href = current.href;
      return;
    }
    var link = e.target.closest && e.target.closest('a[href]');
    if (!link || !document.querySelector('.zac-page')) return;
    var url = new URL(link.href, location.href);
    if (url.pathname !== location.pathname || !url.searchParams.has('pageSize') ||
        url.searchParams.get('pageSize') === (new URL(location.href).searchParams.get('pageSize') || '20')) return;
    url.searchParams.set('pageIndex', '0');
    e.preventDefault(); e.stopImmediatePropagation(); location.href = url.href;
  }, true);
  document.addEventListener('click', function (e) {
    var tgt = e.target;
    // Persistent action-bar Save: proxy the click to the real (hidden) submit inside ContactDetailForm,
    // so the profile form submits from any tab — including the read-only Orders / Contact-Info tabs.
    var sv = tgt && tgt.closest ? tgt.closest('[data-cpesave]') : null;
    if (sv) {
      e.preventDefault();
      // Resolve the native form's actual submitter rather than a generated field ID.
      // Moqui/Quasar validation, CSRF and submit handling remain authoritative.
      var form = document.getElementById('ContactDetailForm') || document.querySelector('form[name="ContactDetailForm"]');
      var real = form && form.querySelector('button[type="submit"], input[type="submit"]');
      if (real) real.click();
      return;
    }
    // ZE-CONTACTS-SEARCH: the custom "Filters" button (All Contacts) proxy-opens the framework Find Options dialog.
    // Prefer the element we've already marked+hidden (.sup-fo-native); fall back to a text match. .click() fires even
    // on a display:none element, so the hidden native trigger still toggles the Bootstrap modal / Quasar q-dialog.
    var fBtn = tgt && tgt.closest ? tgt.closest('.sup-filters-btn:not([type="submit"])') : null;
    if (fBtn) {
      e.preventDefault();
      var fo = document.querySelector('.sup-fo-native');
      if (!fo) {
        var fc = document.querySelectorAll('button, a, .q-btn');
        for (var fi = 0; fi < fc.length; fi++) { var ft = (fc[fi].textContent || '').replace(/\s+/g, ' ').trim(); if (ft.indexOf('Find Options') !== -1 && ft.length < 40) { fo = fc[fi]; break; } }
      }
      if (fo) fo.click();
      return;
    }
    // ZE-CG-EDIT: Active toggle — flip the visual switch AND sync the hidden isActive field so the form always submits Y/N.
    var cgTog = tgt && tgt.closest ? tgt.closest('.cg-toggle') : null;
    if (cgTog) {
      e.preventDefault();
      var cgSw = cgTog.querySelector('.cg-toggle-sw'), cgLbl = cgTog.querySelector('.cg-toggle-lbl');
      var cgOn = cgSw ? cgSw.classList.toggle('on') : false;
      if (cgLbl) cgLbl.textContent = cgOn ? 'Yes' : 'No';
      cgTog.setAttribute('aria-checked', cgOn ? 'true' : 'false');
      var cgFrm = cgTog.closest('form'), cgHid = cgFrm ? cgFrm.querySelector('[name="isActive"]') : null;
      if (cgHid) { cgHid.value = cgOn ? 'Y' : 'N'; try { cgHid.dispatchEvent(new Event('change', { bubbles: true })); } catch (er) {} }
      return;
    }
    // ZE-CUST-FINAL: "+ New Customer" dropdown (Customers list) — toggle the menu; a menu item proxies its click to
    // the real (hidden) create-dialog trigger, which opens the Bootstrap modal (/apps) or the q-dialog (/qapps).
    var ncTrig = tgt && tgt.closest ? tgt.closest('.cust-nc-trigger') : null;
    if (ncTrig) { e.preventDefault(); var ncw = ncTrig.closest('.cust-newcust'); if (ncw) { var ncExpanded = ncw.classList.toggle('open'); if (ncTrig.hasAttribute('aria-expanded')) ncTrig.setAttribute('aria-expanded', String(ncExpanded)); } return; }
    var ncItem = tgt && tgt.closest ? tgt.closest('.cust-nc-item, .cust-nc-solo') : null;
    if (ncItem) {
      e.preventDefault();
      var ncw2 = ncItem.closest('.cust-newcust'); if (ncw2) { ncw2.classList.remove('open'); var ncBtn = ncw2.querySelector('.cust-nc-trigger[aria-expanded]'); if (ncBtn) ncBtn.setAttribute('aria-expanded', 'false'); }
      var supplierDialog = ncItem.getAttribute('data-supplier-dialog');
      if (supplierDialog) {
        var control = document.getElementById(supplierDialog)?.querySelector('button[data-toggle="modal"], .q-btn');
        if (control) control.click();
        return;
      }
      // container-dialog IGNORES button-class on BOTH surfaces, so match the real trigger (/apps <button data-target>,
      // /qapps .q-btn) by its button text within the hidden .cust-nc-src wrapper, then click it to open the dialog.
      // data-nctext lets a single-action CTA (e.g. Add Group) name its trigger; dropdown items fall back to the class.
      var ncLbl = ncItem.getAttribute('data-nctext') || (ncItem.classList.contains('cust-nc-org') ? 'Add Company' : 'Add Person');
      var ncReal = null, ncCand = document.querySelectorAll('.cust-nc-src button, .cust-nc-src .q-btn');
      for (var nci = 0; nci < ncCand.length; nci++) {
        if ((ncCand[nci].innerText || '').replace(/\s+/g, ' ').indexOf(ncLbl) !== -1) { ncReal = ncCand[nci]; break; }
      }
      if (ncReal) ncReal.click();
      setTimeout(cgPlaceholders, 450);  // the create dialog just opened — seed field placeholders (attr is a no-op here)
      return;
    }
    if (!(tgt && tgt.closest && tgt.closest('.cust-newcust'))) {
      var ncOpen = document.querySelectorAll('.cust-newcust.open');
      for (var nk = 0; nk < ncOpen.length; nk++) { ncOpen[nk].classList.remove('open'); var ncClose = ncOpen[nk].querySelector('.cust-nc-trigger[aria-expanded]'); if (ncClose) ncClose.setAttribute('aria-expanded', 'false'); }
    }
    var btn = tgt && tgt.closest ? tgt.closest('.cpe-tab') : null;
    if (!btn) return;
    var tab = btn.getAttribute('data-cpetab');
    if (!tab) return;
    e.preventDefault();
    var tabs = document.querySelectorAll('.cpe-tab');
    for (var i = 0; i < tabs.length; i++) { tabs[i].classList.toggle('on', tabs[i].getAttribute('data-cpetab') === tab); }
    for (var ti = 0; ti < tabs.length; ti++) {
      var selected = tabs[ti].getAttribute('data-cpetab') === tab;
      tabs[ti].setAttribute('aria-selected', String(selected));
      tabs[ti].tabIndex = selected ? 0 : -1;
    }
    var panels = document.querySelectorAll('.cpe-panel');
    for (var j = 0; j < panels.length; j++) {
      var show = panels[j].classList.contains('cpe-' + tab);
      panels[j].style.display = show ? (panels[j].classList.contains('cpe-grp') ? 'grid' : 'block') : 'none';
    }
    cpeColorBen();  /* re-colour after a tab switch — on /qapps the Banking q-select only exists post-transclude */
  });

  /* Beneficiary Status pill: colour the editable status control by its current value (Pending=amber,
     Verified=green, Rejected=muted) so it reads as a compact status pill while staying fully functional.
     The value-class is stamped on the native <select> AND its visible framework widget: /apps = the adjacent
     Select2 container (styled via CSS sibling selector); /qapps = the enclosing Quasar q-field. */
  function cpeColorBen() {
    var sels = document.querySelectorAll('select[name="bankBeneficiaryStatus"]');
    for (var i = 0; i < sels.length; i++) {
      var s = sels[i], v = (s.value || '').toLowerCase(), cls = v ? 'cpe-bs-' + v : 'cpe-bs-none';
      var targets = [s];
      var qf = s.closest ? s.closest('.q-field') : null; if (qf) targets.push(qf);
      for (var t = 0; t < targets.length; t++) {
        var el = targets[t];
        el.classList.add('cpe-bs');
        el.classList.remove('cpe-bs-pending', 'cpe-bs-verified', 'cpe-bs-rejected', 'cpe-bs-none');
        el.classList.add(cls);
      }
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', cpeColorBen); else cpeColorBen();
  document.addEventListener('change', function (e) {
    if (e.target && e.target.matches && e.target.matches('select[name="bankBeneficiaryStatus"]')) cpeColorBen();
  });
  document.addEventListener('submit', function (e) {
    if (!e.target.matches('.zcontacts-page .contacts-quick-search')) return;
    e.preventDefault();
    var url = new URL(location.href);
    url.searchParams.set('quickSearch', e.target.querySelector('[name="quickSearch"]').value);
    url.searchParams.set('pageIndex', '0');
    location.href = url.href;
  });

  // ZE-CG-ADD: seed placeholders on the "Add Customer Group" form (Moqui <text-line placeholder> is a no-op in this
  // build). Runs on load (/apps: inputs pre-exist in the hidden modal) + after the dialog opens (/qapps: portaled).
  function cgPlaceholders() {
    var m = { groupName: 'Enter group name', defaultDiscountPercent: 'Enter percentage', creditTermDays: 'Enter credit term in days', creditLimitDefault: 'Enter credit limit', paymentTerms: 'e.g. Net 30, Immediate', description: 'Enter description (optional)' };
    var forms = document.querySelectorAll('form[name="CreateGroupForm"], form[name="GroupForm"]');
    for (var f = 0; f < forms.length; f++) {
      for (var k in m) { var el = forms[f].querySelector('[name="' + k + '"]'); if (el && !el.getAttribute('placeholder')) el.setAttribute('placeholder', m[k]); }
    }
  }
  // ZE-CG-EDIT: on /apps, replace the isActive Y/N <drop-down> with a purple toggle switch synced to the select (the
  // select stays the REAL submitting control, so Active saves correctly). /qapps renders its own Y/N q-toggle.
  function cgActiveToggle() {
    if (!document.getElementById('content')) return;  // /apps only (Bootstrap page)
    var sels = document.querySelectorAll('form[name="GroupForm"] select[name="isActive"]');
    for (var i = 0; i < sels.length; i++) {
      var sel = sels[i];
      if (sel.getAttribute('data-cgtog')) continue;
      sel.setAttribute('data-cgtog', '1');
      var on = sel.value !== 'N';
      var tog = document.createElement('button');
      tog.type = 'button';
      tog.className = 'cg-toggle';
      tog.setAttribute('role', 'switch');
      tog.setAttribute('aria-label', 'Active');
      tog.setAttribute('aria-checked', on ? 'true' : 'false');
      tog.innerHTML = '<span class="cg-toggle-sw' + (on ? ' on' : '') + '"></span><span class="cg-toggle-lbl">' + (on ? 'Yes' : 'No') + '</span>';
      sel.style.display = 'none';
      var s2 = sel.parentNode.querySelector('.select2-container'); if (s2) s2.style.display = 'none';
      var fg = sel.closest('.form-group'), lb = fg ? fg.querySelector('label') : null; if (lb) lb.style.display = 'none';
      sel.parentNode.appendChild(tog);
      var activeLabel = sel.parentNode.querySelector('.zecg-active-label'); if (activeLabel) activeLabel.style.display = 'none';
    }
  }
  // ZE-CONTACTS-SEARCH: on any list that ships the custom "Filters" button (currently All Contacts), hide the
  // framework's own "Find Options" trigger so there's a single filters entry point. Scoped by .sup-filters-btn so it
  // never touches Find Options on other list screens. Marked (not removed) so the Filters proxy can still click it.
  function hideNativeFindOpts() {
    if (!document.querySelector('.sup-filters-btn')) return;
    var cand = document.querySelectorAll('button, a, .q-btn');
    for (var i = 0; i < cand.length; i++) {
      var c = cand[i];
      if (c.classList.contains('sup-filters-btn') || c.classList.contains('sup-fo-native')) continue;
      var t = (c.textContent || '').replace(/\s+/g, ' ').trim();
      if (t.indexOf('Find Options') !== -1 && t.length < 40) c.classList.add('sup-fo-native');
    }
  }
  // All Contacts selection is presentation-only: select the visible page, never call a bulk write service.
  function contactSelection() {
    var page = document.querySelector('.zac-page'), head = page && page.querySelector('#ContactListForm_table .thead .tr .th, #ContactListForm_table thead tr:last-child th');
    var size = page && page.querySelector('.zac-pagesize'), nav = page && page.querySelector('.form-list-nav');
    if (size && nav && size.parentElement !== nav) nav.insertBefore(size, nav.querySelector('.pagination'));
    if (!head || head.querySelector('.zac-select-all')) return;
    var all = document.createElement('input');
    all.type = 'checkbox'; all.className = 'zac-select-all'; all.setAttribute('aria-label', 'Select all contacts on this page');
    head.appendChild(all);
    // The framework always emits a summary row, even with no active filters. Hide only that empty row.
    var summaries = page.querySelectorAll('#ContactListForm_table .thead > tr:not(.form-list-nav-row), #ContactListForm_table thead > tr:not(.form-list-nav-row)');
    for (var si = 0; si < summaries.length; si++) {
      if (!summaries[si].textContent.trim()) summaries[si].hidden = true;
    }
  }
  document.addEventListener('change', function (e) {
    if (e.target.matches('.zac-pagesize')) {
      var url = new URL(location.href);
      url.searchParams.set('pageSize', e.target.value); url.searchParams.set('pageIndex', '0');
      location.href = url.href; return;
    }
    if (!e.target.matches('.zac-select, .zac-select-all')) return;
    var page = e.target.closest('.zac-page'), rows = page.querySelectorAll('.zac-select'), all = page.querySelector('.zac-select-all'), checked = 0;
    for (var i = 0; i < rows.length; i++) {
      if (e.target === all) rows[i].checked = all.checked;
      if (rows[i].checked) checked++;
    }
    if (all) { all.checked = rows.length > 0 && checked === rows.length; all.indeterminate = checked > 0 && checked < rows.length; }
  });
  function contactsTabs() {
    var tabs = document.querySelectorAll('.zcontacts-page .cpe-tab');
    for (var i = 0; i < tabs.length; i++) {
      tabs[i].setAttribute('role', 'tab');
      tabs[i].setAttribute('aria-selected', String(tabs[i].classList.contains('on')));
      tabs[i].tabIndex = tabs[i].classList.contains('on') ? 0 : -1;
    }
  }
  // Reference list selection is UI state only. It has no bulk operation or submit path.
  function contactsListSelection() {
    var cards = document.querySelectorAll('.zcontacts-page .contacts-list-card');
    for (var i = 0; i < cards.length; i++) {
      var card = cards[i], first = card.querySelector('.thead .tr:last-child .th, thead tr:last-child th');
      var search = card.querySelector('.contacts-quick-search');
      if (search && !search.querySelector('.sup-filterbar2')) {
        var page = card.closest('.zcontacts-page'), filters = page && page.querySelector('.sup-filterbar2');
        if (filters) {
          var labels = Array.from(filters.querySelectorAll('.sup-flabel'));
          labels.forEach(function (label) {
            var dropdown = label.nextElementSibling;
            if (!dropdown || !dropdown.matches('.sup-dd')) return;
            var group = document.createElement('div'); group.className = 'contacts-filter-field';
            label.before(group); group.appendChild(label); group.appendChild(dropdown);
          });
          search.appendChild(filters);
        }
      }
      if (first && !first.querySelector('.contacts-all-check')) {
        var all = document.createElement('input'); all.type = 'checkbox'; all.className = 'contacts-all-check';
        all.setAttribute('aria-label', 'Select all contacts on this page'); first.textContent = ''; first.appendChild(all);
      }
      var rows = card.querySelectorAll('.contacts-row-check');
      for (var j = 0; j < rows.length; j++) {
        var row = rows[j].closest('.tr, tr'), label = row && row.querySelector('.sup-name');
        if (label) { rows[j].setAttribute('aria-label', 'Select ' + label.textContent.trim()); label.title = label.textContent.trim(); }
      }
    }
  }
  document.addEventListener('change', function (e) {
    if (!e.target.matches('.contacts-row-check, .contacts-all-check')) return;
    var card = e.target.closest('.contacts-list-card'); if (!card) return;
    var all = card.querySelector('.contacts-all-check'), rows = card.querySelectorAll('.contacts-row-check'), count = 0;
    for (var i = 0; i < rows.length; i++) { if (e.target === all) rows[i].checked = all.checked; if (rows[i].checked) count++; }
    if (all) { all.checked = rows.length > 0 && count === rows.length; all.indeterminate = count > 0 && count < rows.length; }
  });
  document.addEventListener('keydown', function (e) {
    var tab = e.target.closest && e.target.closest('.zcontacts-page .cpe-tab');
    if (!tab || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    var tabs = Array.from(tab.parentElement.querySelectorAll('.cpe-tab'));
    var index = tabs.indexOf(tab);
    index = e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : (index + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
    e.preventDefault(); tabs[index].click(); tabs[index].focus();
  });
  function cgInit() { cgPlaceholders(); cgActiveToggle(); hideNativeFindOpts(); contactSelection(); contactsTabs(); contactsListSelection(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', cgInit); else cgInit();
  // /qapps renders screens AFTER DOMContentLoaded (async SPA transclude), so a load-time call is too early — re-run
  // when the DOM settles (idempotent; guarded by data-cgtog and the existing-placeholder check).
  if (window.MutationObserver) { var _cgT; new MutationObserver(function () { clearTimeout(_cgT); _cgT = setTimeout(cgInit, 200); }).observe(document.documentElement, { childList: true, subtree: true }); }
})();
