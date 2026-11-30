/* Free WhatsApp (wa.me) click-to-send. One copy of phone normalization + message builders.
   Loaded on /apps (ZenithApp.xml) and /qapps (qapps.xml). No external dependencies. */
(function (root) {
  var md = { b: function (s) { return '*' + s + '*'; }, i: function (s) { return '_' + s + '_'; }, nl: '\n' };

  function normalizePhone(raw) {
    if (!raw) return null;
    var d = String(raw).replace(/[^0-9]/g, '');
    if (d.length === 11 && d.charAt(0) === '0') d = d.slice(1);
    if (d.length === 10) d = '91' + d;
    return d.length >= 8 ? d : null;
  }

  function header(d) {
    var t = '';
    if (d.store) t += md.b(d.store) + md.nl;
    if (d.storeAddr) t += d.storeAddr + md.nl;
    if (d.storePhone) t += 'Ph: ' + d.storePhone + md.nl;
    return t;
  }

  var builders = {
    invoice: function (d) {
      var cs = d.cs || '₹';
      var t = header(d) + md.nl + 'Invoice ' + md.b(d.no || '') + md.nl;
      if (d.date) t += 'Date: ' + d.date + md.nl;
      t += 'Amount: ' + cs + (d.amount || '0');
      if (d.tax) t += md.nl + 'Tax: ' + cs + d.tax;
      return t + md.nl + md.nl + md.i('Thank you for your business.');
    },
    quote: function (d) {
      var cs = d.cs || '₹';
      var t = header(d) + md.nl + 'Quotation ' + md.b(d.no || '') + md.nl;
      if (d.total) t += 'Total: ' + cs + d.total + md.nl;
      if (d.valid) t += 'Valid till ' + d.valid + md.nl;
      return t + md.nl + md.i("Reply to confirm and we'll process your order.");
    }
  };

  function build(kind, d) { var f = builders[kind]; return f ? f(d || {}) : ''; }

  function _dispatch(channel, p) {
    if (channel === 'wame') {
      var url = 'https://wa.me/' + p.phone + '?text=' + encodeURIComponent(p.text);
      var w = window.open(url, '_blank');
      if (!w) window.location.assign(url);   // popup blocked -> same tab
    }
    // future: channel === 'cloudapi' -> POST to a Moqui service (call sites unchanged)
  }

  function send(phone, text) {
    var p = normalizePhone(phone);
    if (!p) {
      var typed = window.prompt('Enter customer WhatsApp number (with country code, e.g. 91XXXXXXXXXX):');
      p = normalizePhone(typed);
      if (!p) { if (root.showToast) root.showToast('Add a valid WhatsApp number first', '#c62828'); return; }
    }
    _dispatch('wame', { phone: p, text: text });
  }

  function sendFrom(el) {
    if (!el) return;
    var ds = el.dataset, d = {};
    Object.keys(ds).forEach(function (k) { if (/^wa[A-Z]/.test(k)) d[k.slice(2).toLowerCase()] = ds[k]; });
    // d now has: kind, phone, store, storeaddr, storephone, no, date, amount, tax, total, valid, cs
    d.storeAddr = d.storeaddr; d.storePhone = d.storephone;
    var kind = d.kind;
    send(d.phone, build(kind, d));
  }

  var api = { normalizePhone: normalizePhone, md: md, build: build, send: send, sendFrom: sendFrom, _dispatch: _dispatch };
  root.ZWhats = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
