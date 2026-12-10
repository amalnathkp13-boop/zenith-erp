/* Optional company-entry enhancement. Delegated events work in both Moqui renderers. */
(function () {
  'use strict';
  if (window.__zenithGstinAutofill) return;
  window.__zenithGstinAutofill = true;
  var states = new WeakMap();
  var pattern = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
  function number(input) { return input.value.trim().toUpperCase(); }
  function companyInput(target) {
    if (!target || target.name !== 'gstin' || !target.form ||
        !/\/(?:q?apps|vapps)\/zenith\/Contacts(?:\/|$)/.test(location.pathname)) return null;
    var form = target.form;
    var directoryCompany = form.id === 'zcd-createForm' && form.querySelector('[name="profileType"]')?.value === 'Organization';
    return form.querySelector('[name="organizationName"]') && (directoryCompany || /^(NewOrgForm|NewOrgDashForm)$/.test(form.id)) ? target : null;
  }
  function text(parent, tag, value) {
    var element = document.createElement(tag);
    element.textContent = value;
    parent.appendChild(element);
    return element;
  }
  function setValue(input, value) {
    var setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }
  function setup(input) {
    if (states.has(input)) return states.get(input);
    var panel = document.createElement('div');
    panel.setAttribute('data-gstin-panel', '');
    panel.className = 'gstin-autofill q-mt-sm';
    var button = text(panel, 'button', 'Get free GST CAPTCHA');
    button.type = 'button';
    button.className = 'btn btn-default btn-sm text-primary';
    var result = document.createElement('div');
    result.setAttribute('data-gstin-result', '');
    result.setAttribute('role', 'status');
    result.setAttribute('aria-live', 'polite');
    result.style.whiteSpace = 'normal';
    result.style.overflowWrap = 'anywhere';
    panel.appendChild(result);
    // q-input contains the native input. Place controls outside that component's managed subtree.
    var host = input.closest('.q-field') || input.closest('.input-group') || input;
    host.parentNode.insertBefore(panel, host.nextSibling);
    var state = { input: input, panel: panel, button: button, result: result, sequence: 0,
      timer: null, request: null, generated: new Map(), lastNumber: number(input) };
    states.set(input, state);
    button.addEventListener('click', function () { clearTimeout(state.timer); lookup(state); });
    text(result, 'small', 'Optional: retrieve registered company details, or enter them manually.');
    return state;
  }
  function clearGenerated(state) {
    state.generated.forEach(function (value, field) {
      if (field.value === value) setValue(field, '');
    });
    state.generated.clear();
  }
  function message(state, value) { state.result.replaceChildren(); text(state.result, 'p', value); }
  function render(state, data, initial) {
    if (data.code === 'CAPTCHA') {
      state.result.replaceChildren();
      text(state.result, 'p', data.message);
      if (!/^data:image\/(png|jpeg|gif);base64,[A-Za-z0-9+/=]+$/.test(data.image || '')) {
        message(state, 'The GST portal image is unavailable. Enter the details manually or try again.'); return;
      }
      var image = document.createElement('img'); image.src = data.image; image.alt = 'GST portal CAPTCHA';
      image.style.maxWidth = '100%'; image.style.display = 'block'; state.result.appendChild(image);
      var label = text(state.result, 'label', 'Characters in the image ');
      var answer = document.createElement('input'); answer.type = 'text'; answer.maxLength = 10;
      answer.autocomplete = 'off'; answer.spellcheck = false; answer.setAttribute('aria-label', 'GST CAPTCHA');
      answer.setAttribute('data-gstin-captcha', ''); answer.className = 'form-control q-mt-sm'; label.appendChild(answer);
      var submit = text(state.result, 'button', 'Fill company details'); submit.type = 'button';
      submit.className = 'btn btn-default btn-sm text-primary q-mt-sm'; submit.setAttribute('data-gstin-verify', '');
      function verify() { lookup(state, data.challengeId, answer.value); }
      submit.addEventListener('click', verify);
      answer.addEventListener('keydown', function (event) { if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); verify(); } });
      return;
    }
    if (data.code !== 'FOUND') { message(state, data.message || 'Lookup is unavailable. Enter the details manually.'); return; }
    if (data.gstin !== number(state.input)) { message(state, 'Lookup could not confirm this GSTIN. Enter the details manually.'); return; }
    state.result.replaceChildren();
    text(state.result, 'strong', data.legalName);
    if (data.tradeName) text(state.result, 'p', 'Trade name: ' + data.tradeName);
    text(state.result, 'p', 'GST status: ' + data.gstStatus);
    if (data.address) text(state.result, 'p', 'Registered address: ' + data.address);
    text(state.result, 'small', (data.cached ? 'Cached lookup' : 'Lookup') + ' from ' + data.source + ' at ' + data.checkedAt + '. Review before saving.');
    if (data.active !== true) { text(state.result, 'p', 'This registration is not active. Review it before using these details.'); return; }
    var form = state.input.form, name = form.querySelector('[name="organizationName"]');
    var pan = form.querySelector('[name="panNumber"], [name="pan"]');
    function apply(field, value) {
      setValue(field, value);
      state.generated.set(field, value);
    }
    function choice(value, kind, label) {
      if (!value || value.length > 120) return;
      var button = text(state.result, 'button', label);
      button.type = 'button'; button.className = 'btn btn-default btn-sm q-mt-sm q-mr-sm';
      button.setAttribute('data-gstin-apply', kind);
      button.addEventListener('click', function () {
        if (state.lastNumber === number(state.input) && state.input.isConnected) apply(name, value);
      });
    }
    if (name && !name.value && !initial.name && data.legalName.length <= 120) apply(name, data.legalName);
    if (pan && !pan.value && !initial.pan && /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(data.panNumber || '')) apply(pan, data.panNumber);
    choice(data.legalName, 'legal', 'Use legal name');
    if (data.tradeName && data.tradeName !== data.legalName) choice(data.tradeName, 'trade', 'Use trade name');
    if (data.legalName.length > 120) text(state.result, 'p', 'The legal name exceeds the 120-character contact-name limit. Review and enter a suitable name manually.');
  }
  async function lookup(state, challengeId, answer) {
    var gstin = number(state.input);
    if (!pattern.test(gstin)) { message(state, 'Enter a complete 15-character GSTIN.'); return; }
    var form = state.input.form;
    if (!form) return;
    var name = form.querySelector('[name="organizationName"]'), pan = form.querySelector('[name="panNumber"], [name="pan"]');
    var initial = { name: name ? name.value : '', pan: pan ? pan.value : '' };
    var sequence = ++state.sequence;
    if (state.request) state.request.abort();
    var controller = new AbortController(); state.request = controller;
    var timeout = setTimeout(function () { controller.abort(); }, challengeId ? 11000 : 18000);
    state.button.disabled = true;
    message(state, challengeId ? 'Checking the CAPTCHA and fetching company details...' : 'Loading the free GST portal CAPTCHA... You can continue entering other details.');
    try {
      var token = form.querySelector('[name="moquiSessionToken"]');
      var body = new URLSearchParams({ gstin: gstin, moquiSessionToken: token ? token.value : (window.moqui && window.moqui.webrootVue ? window.moqui.webrootVue.moquiSessionToken : '') });
      if (challengeId) { body.set('challengeId', challengeId); body.set('captcha', answer || ''); }
      var endpoint = challengeId ? '/lookupGstin' : '/startGstinLookup';
      var response = await fetch(location.pathname.replace(/\/$/, '') + endpoint, { method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8', 'Accept': 'application/json' },
        body: body.toString(), signal: controller.signal });
      if (!response.ok) throw new Error('Lookup unavailable');
      var data = await response.json();
      if (sequence !== state.sequence || gstin !== number(state.input) || !state.input.isConnected) return;
      render(state, data.lookup || {}, initial);
    } catch (ignored) {
      if (sequence === state.sequence && state.input.isConnected) message(state, 'Company lookup is unavailable. Enter the details manually or try again.');
    } finally {
      clearTimeout(timeout);
      if (sequence === state.sequence) { state.button.disabled = false; state.request = null; }
    }
  }
  document.addEventListener('reset', function (event) {
    var input = event.target.querySelector('[name="gstin"]'), state = input && states.get(input);
    if (!state) return;
    clearTimeout(state.timer); state.sequence++;
    if (state.request) state.request.abort();
    state.generated.clear(); state.lastNumber = input.defaultValue.trim().toUpperCase(); state.button.disabled = false;
    message(state, 'Optional: retrieve company details or enter them manually.');
  });
  document.addEventListener('focusin', function (event) { var input = companyInput(event.target); if (input) setup(input); });
  document.addEventListener('input', function (event) {
    var input = companyInput(event.target);
    if (!input) return;
    var state = setup(input), current = number(input);
    clearTimeout(state.timer);
    if (current === state.lastNumber) return;
    state.lastNumber = current; state.sequence++;
    if (state.request) state.request.abort();
    state.button.disabled = false;
    clearGenerated(state);
    message(state, 'Optional: retrieve company details or enter them manually.');
    if (pattern.test(current)) state.timer = setTimeout(function () { lookup(state); }, 320);
  }, true); // Quasar stops native input bubbling; observe it before the field component.

})();
