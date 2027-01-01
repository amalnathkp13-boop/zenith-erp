/* Home dashboard: the switchable graph, links for the current mount and the saved layout.
   Shared by the server renderer and the Quasar SPA. */
(function () {
  'use strict';
  var initialized = new WeakSet();
  var number = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });
  var paise = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  function rupees(value) { return '₹' + paise.format(value).replace(/\.00$/, ''); }
  function short(value) {
    return value >= 1e7 ? number.format(value / 1e7) + 'Cr' : value >= 1e5 ? number.format(value / 1e5) + 'L' : value >= 1000 ? number.format(value / 1000) + 'K' : number.format(value);
  }
  function node(tag, attributes, children) {
    var element = document.createElementNS('http://www.w3.org/2000/svg', tag);
    Object.keys(attributes).forEach(function (key) { element.setAttribute(key, attributes[key]); });
    element.append.apply(element, [].concat(children === undefined ? [] : children));
    return element;
  }
  function label(x, y, text, anchor, name) { return node('text', { x: x, y: y, 'text-anchor': anchor || 'middle', class: name || '' }, text); }
  // A drawing area with three grid lines at round amounts. The left margin holds the amounts, the bottom 28px the dates.
  function area(width, height, values, left) {
    var max = Math.max.apply(null, values), step = Math.pow(10, Math.floor(Math.log10(max)));
    var top = [1, 2, 3, 4, 5, 6, 8, 10].find(function (n) { return n * step >= max; }) * step;
    var plot = { left: left, y: function (value) { return height - 28 - Math.max(value, 0) / top * (height - 58); } };
    plot.grid = [0, top / 2, top].flatMap(function (value) {
      return [node('line', { x1: left, x2: width - 4, y1: plot.y(value), y2: plot.y(value), class: 'grid' }), label(left - 10, plot.y(value) + 4, short(value), 'end')];
    });
    return plot;
  }
  function bar(x, width, top, base, name) {
    var height = base - top, round = Math.min(4, height);
    return height > 0 ? node('path', { class: name, d: 'M' + x + ',' + base + 'v' + (round - height) + 'q0,' + -round + ' 4,' + -round + 'h' + (width - 8) + 'q4,0 4,' + round + 'V' + base + 'z' }) : node('g', {});
  }
  // The exact amounts of one hour or day. It opens on hover, tap and keyboard focus.
  function amounts(width, height, x, slot, title, rows) {
    var longest = Math.max.apply(null, rows.map(function (row) { return (row[0] + row[1]).length; }).concat([title.length]));
    var box = { width: Math.max(134, 46 + longest * 7), height: 28 + rows.length * 19, gap: width < 600 ? 8 : 14 };
    var from = Math.max(0, x - slot / 2), left = Math.max(0, x + box.gap + box.width < width ? x + box.gap : x - box.gap - box.width);
    return node('g', { class: 'point', tabindex: 0, role: 'img', 'aria-label': title + ': ' + rows.map(function (row) { return row[0] + ' ' + row[1]; }).join(', ') }, [
      node('rect', { x: from, y: 0, width: Math.min(width, x + slot / 2) - from, height: height - 26, class: 'hit' }),
      node('g', { class: 'box' }, [node('line', { x1: x, x2: x, y1: 24, y2: height - 28 }), node('rect', { x: left, y: 26, width: box.width, height: box.height, rx: 8 }), label(left + 12, 45, title, 'start', 'value')].concat(rows.flatMap(function (row, index) {
        var y = 64 + index * 19;
        return [node('circle', { cx: left + 16, cy: y - 4, r: 4, class: 'dot ' + row[2] }), label(left + 26, y, row[0], 'start'), label(left + box.width - 12, y, row[1], 'end', 'value')];
      })))
    ]);
  }
  var draw = {
    sales: function (data, width, height) {
      if (!data.total && !data.totalBefore) return 'No sales in these dates yet.';
      var before = data.before || [], count = data.labels.length;
      var plot = area(width, height, data.now.concat(before), 46), y = plot.y;
      var gap = (width - 62) / Math.max(1, count - 1), x = function (index) { return 50 + index * gap; };
      var path = function (values) { return values.map(function (value, index) { return x(index).toFixed(1) + ',' + y(value).toFixed(1); }).join(' '); };
      var now = data.now.filter(function (value) { return value !== null; }), peak = now.indexOf(Math.max.apply(null, now));
      var every = Math.ceil(count / Math.floor((width - 46) / 62)), parts = plot.grid;
      if (now.length) parts.push(node('polygon', { class: 'fill', points: x(0) + ',' + y(0) + ' ' + path(now) + ' ' + x(now.length - 1) + ',' + y(0) }));
      if (before.length) parts.push(node('polyline', { class: 'before', points: path(before) }));
      parts.push(node('polyline', { class: 'now', points: path(now) }));
      if (count <= 31) now.forEach(function (value, index) { parts.push(node('circle', { cx: x(index), cy: y(value), r: 4, class: 'mark' })); });
      if (now[peak] > 0) parts.push(label(Math.min(Math.max(x(peak), 76), width - 36), y(now[peak]) - 12, rupees(now[peak]), 'middle', 'value'));
      data.labels.forEach(function (text, index) { if (index % every === 0) parts.push(label(x(index), height - 8, text, index === count - 1 ? 'end' : 'middle')); });
      return parts.concat(data.labels.map(function (text, index) {
        var rows = [];
        if (index < now.length) rows.push([data.nowName, rupees(now[index]), 'is-now']);
        if (before.length) rows.push([data.beforeName, rupees(before[index]), 'is-before']);
        return rows.length ? amounts(width, height, x(index), gap, text, rows) : node('g', {});
      }));
    },
    money: function (data, width, height) {
      if (!data.got.concat(data.spent).some(function (value) { return value > 0; })) return 'No money came in or went out in the last 7 days.';
      var plot = area(width, height, data.got.concat(data.spent), 46), y = plot.y, slot = (width - 50) / 7, size = Math.min(36, slot * 0.38);
      var middle = function (index) { return 46 + slot * (index + 0.5); };
      return plot.grid.concat(data.labels.flatMap(function (text, index) {
        return [bar(middle(index) - size - 1, size, y(data.got[index]), y(0), 'is-in'), bar(middle(index) + 1, size, y(data.spent[index]), y(0), 'is-out'), label(middle(index), height - 8, text)];
      }), data.labels.map(function (text, index) {
        return amounts(width, height, middle(index), slot, text, [['In', rupees(data.got[index]), 'is-in'], ['Out', rupees(data.spent[index]), 'is-out']]);
      }));
    },
    credit: function (data, width, height) {
      var max = Math.max.apply(null, data.map(function (age) { return age.amount; }));
      if (!max) return 'No customer owes you money.';
      var slot = width / 4, size = Math.min(120, slot * 0.66), base = height - 46;
      return [node('line', { x1: 0, x2: width, y1: base, y2: base, class: 'grid' })].concat(data.flatMap(function (age, index) {
        var middle = slot * (index + 0.5), top = base - age.amount * (height - 76) / max;
        return [age.amount > age.late ? bar(middle - size / 2, size, top, base, 'is-due') : '', bar(middle - size / 2, size, base - (base - top) * age.late / (age.amount || 1), base, 'is-late'), label(middle, top - 9, rupees(age.amount), 'middle', 'value'), label(middle, height - 26, age.label),
          label(middle, height - 8, age.customers + (age.customers === 1 ? ' customer' : ' customers'))];
      }));
    }
  };
  function boot() {
    var root = document.getElementById('homeDashboard');
    if (!root || initialized.has(root)) return;
    var status = root.querySelector('#homeLayoutStatus');
    if (!status) return; // Wait for the complete SPA fragment, including when the graph is hidden.
    initialized.add(root);
    var config;
    try { config = JSON.parse(root.dataset.config); } catch (error) { status.textContent = 'Dashboard settings could not be loaded.'; return; }
    if (config.redirect && /^\/apps\/zenith\//.test(config.redirect)) {
      window.location.replace(config.redirect.replace('/apps/', location.pathname.startsWith('/qapps/') ? '/qapps/' : '/apps/'));
      return;
    }
    var panes = Array.from(root.querySelectorAll('[data-pane]')), buttons = Array.from(root.querySelectorAll('[data-graph]')), drawn = 0;
    function show(name) {
      panes.forEach(function (pane) { pane.hidden = pane.dataset.pane !== name; });
      buttons.forEach(function (button) { button.setAttribute('aria-pressed', String(button.dataset.graph === name)); });
      var plot = root.querySelector('[data-pane=' + name + '] .home-plot');
      if (!plot) return;
      var width = Math.round(plot.clientWidth), height = width < 600 ? 236 : 262;
      drawn = width;
      if (!width) return;
      var result = config[name] ? draw[name](config[name], width, height) : 'This graph could not be loaded. Reload to try again.';
      if (typeof result === 'string') {
        var empty = document.createElement('p'); empty.className = 'home-empty'; empty.textContent = result; plot.replaceChildren(empty);
      } else plot.replaceChildren(node('svg', { viewBox: '0 0 ' + width + ' ' + height, width: width, height: height, role: 'group', 'aria-label': buttons.find(function (button) { return button.dataset.graph === name; }).lastChild.textContent }, result));
    }
    buttons.forEach(function (button) { button.addEventListener('click', function () { show(button.dataset.graph); }); });
    if (panes.length) {
      // Draw at the real width, so text keeps its size on every screen.
      new ResizeObserver(function () {
        var pane = panes.find(function (item) { return !item.hidden; }), plot = pane && pane.querySelector('.home-plot');
        if (plot && plot.clientWidth && Math.round(plot.clientWidth) !== drawn) show(pane.dataset.pane);
      }).observe(panes[0].parentNode);
    }
    // Keep raw HTML links on the current mount; the POS terminal intentionally uses /apps.
    if (location.pathname.startsWith('/qapps/')) {
      root.querySelectorAll('a[href^="/apps/"]').forEach(function (link) {
        if (!link.pathname.endsWith('/pos/Terminal')) link.setAttribute('href', link.getAttribute('href').replace('/apps/', '/qapps/'));
      });
      config.saveUrl = config.saveUrl.replace('/apps/', '/qapps/');
      root.querySelectorAll('form[action^="/apps/"]').forEach(function (form) { form.action = form.getAttribute('action').replace('/apps/', '/qapps/'); });
      root.querySelectorAll('[formaction^="/apps/"]').forEach(function (button) { button.setAttribute('formaction', button.getAttribute('formaction').replace('/apps/', '/qapps/')); });
    }
    // Moqui can carry same-named dashboard parameters into module links. They belong to this page.
    root.querySelectorAll('a[href]').forEach(function (link) {
      var target = new URL(link.href, location.href);
      if (target.origin !== location.origin || /\/zenith(?:\/Dashboard)?\/?$/.test(target.pathname)) return;
      ['showSettings', 'dashDate', 'dashDateTo', 'dateMode'].forEach(function (key) { target.searchParams.delete(key); });
      link.href = target.pathname + target.search + target.hash;
    });
    var widgets = Array.from(root.querySelectorAll('.dash-widget'));
    if (!widgets.length) status.textContent = 'All dashboard sections are hidden. Use Customize to show them again.';
    var wrap = document.createElement('div'); wrap.className = 'home-widgets';
    if (widgets.length) widgets[0].before(wrap);
    var find = function (key) { return widgets.find(function (widget) { return widget.dataset.wkey === key; }); };
    var order = (config.order || 'kpis,activity,snapshot,insights,actions,modules').split(',');
    order.concat(widgets.map(function (widget) { return widget.dataset.wkey; })).forEach(function (key) {
      var widget = find(key);
      if (widget && widget.parentNode !== wrap) wrap.appendChild(widget);
    });
    // Recent bills and Needs attention share a row unless the user chose other sizes or hid one of them.
    var sizes = find('snapshot') && find('insights') ? { snapshot: 'half', insights: 'half' } : {};
    (config.sizes || '').split(',').forEach(function (pair) { var parts = pair.split(':'); if (parts[1]) sizes[parts[0]] = parts[1]; });
    widgets.forEach(function (widget) { if (/^(half|third)$/.test(sizes[widget.dataset.wkey])) widget.dataset.size = sizes[widget.dataset.wkey]; });
    if (panes.length) show('sales');
    // The graph moves the page down after the browser has jumped to the module grid, so jump again.
    if (location.hash === '#dashAllModules' && document.readyState !== 'complete') {
      window.addEventListener('load', function () { document.getElementById('dashAllModules').scrollIntoView(); });
    }
    var timer, saveQueue = Promise.resolve();
    function save() {
      clearTimeout(timer);
      timer = setTimeout(function () {
        if (!root.isConnected) return;
        var ordered = Array.from(wrap.children);
        var body = new URLSearchParams({ order: ordered.map(function (w) { return w.dataset.wkey; }).join(','), sizes: ordered.map(function (w) { return w.dataset.wkey + ':' + (w.dataset.size || 'full'); }).join(','), moquiSessionToken: config.token });
        status.textContent = 'Saving layout…';
        saveQueue = saveQueue.then(function () {
          return fetch(config.saveUrl, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: body, credentials: 'same-origin' })
            .then(function (response) { if (!response.ok) throw new Error('Save failed'); return response.json(); })
            .then(function (result) { if (!result.saved) throw new Error('Save failed'); status.textContent = 'Layout saved.'; })
            .catch(function () { status.textContent = 'Layout could not be saved. Reload and try again.'; });
        });
      }, 250);
    }
    root.classList.toggle('home-customizing', Boolean(config.customize));
    if (config.customize) widgets.forEach(function (widget) {
      var controls = document.createElement('div'); controls.className = 'home-widget-controls';
      [['Move up', -1], ['Move down', 1], ['Resize', 0]].forEach(function (action) {
        var button = document.createElement('button'); button.type = 'button'; button.textContent = action[0];
        button.setAttribute('aria-label', action[0] + ' ' + widget.dataset.wkey);
        button.addEventListener('click', function () {
          if (action[1] < 0 && widget.previousElementSibling) wrap.insertBefore(widget, widget.previousElementSibling);
          if (action[1] > 0 && widget.nextElementSibling) wrap.insertBefore(widget.nextElementSibling, widget);
          if (!action[1]) { var next = { full: 'half', half: 'third', third: 'full' }[widget.dataset.size || 'full']; if (next === 'full') delete widget.dataset.size; else widget.dataset.size = next; }
          save(); button.focus();
        });
        controls.appendChild(button);
      });
      widget.prepend(controls);
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
  new MutationObserver(boot).observe(document.documentElement, { childList: true, subtree: true });
})();
