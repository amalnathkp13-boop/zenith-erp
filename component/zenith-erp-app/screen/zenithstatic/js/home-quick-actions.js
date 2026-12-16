/* Personal shortcuts use server-approved IDs, destinations and icon themes. */
(function () {
  'use strict';
  var initialized = new WeakSet();
  function boot() {
    var root = document.getElementById('homeDashboard');
    if (!root || initialized.has(root)) return;
    var status = root.querySelector('#homeLayoutStatus');
    if (!status || !root.querySelector('#homeQuickActionForm')) return;
    var config;
    try { config = JSON.parse(root.dataset.config); } catch (error) { return; }
    if (!config.actionsSaveUrl) return;
    initialized.add(root);
    var saveUrl = location.pathname.startsWith('/qapps/') ? config.actionsSaveUrl.replace('/apps/', '/qapps/') : config.actionsSaveUrl;
    var quickForm = root.querySelector('#homeQuickActionForm');
    if (quickForm) {
      var quickSettings = root.querySelector('#homeQuickActionSettings');
      var quickFeedback = quickForm.querySelector('.home-qa-feedback');
      var quickFields = Array.from(quickForm.querySelectorAll('select'));
      var quickBusy = false;
      function closeQuickSettings() { quickSettings.open = false; quickSettings.querySelector('summary').focus(); }
      function saveQuickActions(reset) {
        if (quickBusy) return;
        var selected = quickFields.map(function (field) { return field.value; });
        var visible = selected.filter(Boolean);
        if (!reset && new Set(visible).size !== visible.length) { quickFeedback.textContent = 'Choose each shortcut only once.'; return; }
        quickBusy = true;
        quickForm.querySelectorAll('button,select').forEach(function (control) { control.disabled = true; });
        quickFeedback.textContent = 'Saving shortcuts…';
        var body = new URLSearchParams({ payload: JSON.stringify(selected), reset: reset ? 'Y' : '', moquiSessionToken: config.token });
        fetch(saveUrl, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: body, credentials: 'same-origin' })
          .then(function (response) { if (!response.ok) throw new Error('Shortcuts could not be saved. Reload and try again.'); return response.json(); })
          .then(function (result) {
            if (!result.saved || !Array.isArray(result.tiles) || !Array.isArray(result.selected)) throw new Error(result.error || 'Shortcuts could not be saved.');
            var tiles = root.querySelector('#homeQuickActionTiles');
            tiles.replaceChildren();
            result.tiles.forEach(function (tile) {
              var link = document.createElement('a');
              link.className = 'zdh-qc qa-tone-' + tile.tone; link.dataset.actionId = tile.id;
              link.href = location.pathname.startsWith('/qapps/') && !tile.url.endsWith('/pos/Terminal') ? tile.url.replace('/apps/', '/qapps/') : tile.url;
              var icon = document.createElement('span'); icon.className = 'material-icons qic'; icon.setAttribute('aria-hidden', 'true'); icon.textContent = tile.icon;
              link.append(icon, document.createTextNode(tile.label)); tiles.appendChild(link);
            });
            if (!result.tiles.length) { var empty = document.createElement('p'); empty.className = 'zdh-empty'; empty.textContent = 'No shortcuts selected. Use Customize quick actions to add one.'; tiles.appendChild(empty); }
            quickFields.forEach(function (field, index) {
              field.value = result.selected[index] || '';
              Array.from(field.options).forEach(function (option) { option.defaultSelected = option.value === field.value; });
            });
            quickFeedback.textContent = ''; status.textContent = 'Quick actions saved.'; closeQuickSettings();
          })
          .catch(function (error) { quickFeedback.textContent = error.message; })
          .finally(function () { quickBusy = false; quickForm.querySelectorAll('button,select').forEach(function (control) { control.disabled = false; }); });
      }
      quickForm.addEventListener('submit', function (event) { event.preventDefault(); saveQuickActions(false); });
      quickForm.querySelector('[data-qa-reset]').addEventListener('click', function () { saveQuickActions(true); });
      quickForm.querySelector('[data-qa-cancel]').addEventListener('click', function () { quickForm.reset(); quickFeedback.textContent = ''; closeQuickSettings(); });
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
  document.addEventListener('click', function (event) {
    document.querySelectorAll('#homeDashboard .home-qa-settings[open]').forEach(function (settings) {
      if (!settings.contains(event.target)) settings.open = false;
    });
  });
  document.addEventListener('keydown', function (event) {
    if (event.key !== 'Escape') return;
    document.querySelectorAll('#homeDashboard .home-qa-settings[open]').forEach(function (settings) {
      settings.open = false; settings.querySelector('summary').focus();
    });
  });
  new MutationObserver(boot).observe(document.documentElement, { childList: true, subtree: true });
})();
