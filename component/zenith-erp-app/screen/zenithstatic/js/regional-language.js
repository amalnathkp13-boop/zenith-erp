(function () {
    'use strict';
    if (window.ZenithLanguage) return;
    var catalog = window.ZenithLanguageCatalog;
    if (!catalog) return;
    var names = catalog.languages;
    var pending = false;
    function language() {
        var cfg = document.getElementById('z-language-config');
        var code = cfg && cfg.getAttribute('data-language');
        return names.some(function (item) { return item.code === code; }) ? code : 'en';
    }
    function translate(key, code) {
        var index = catalog.columns.indexOf(code || language());
        var row = Object.prototype.hasOwnProperty.call(catalog.messages, key) && catalog.messages[key];
        return index >= 0 && row ? row[index] : key;
    }
    function bind(element, key) {
        element.setAttribute('data-z-i18n', key);
        element.textContent = translate(key);
        return element;
    }
    function refresh() {
        pending = false;
        if (!document.getElementById('z-language-config')) return;
        var code = language();
        document.documentElement.lang = code;
        // Never walk arbitrary text nodes: names, product data, input values, totals and receipts
        // are not translation targets. Only authored/marked UI labels participate.
        document.querySelectorAll('[data-z-i18n]').forEach(function (element) {
            var key = element.getAttribute('data-z-i18n');
            var current = element.textContent.trim();
            var row = catalog.messages[key] || [];
            if (element.children.length || (current.toLowerCase() !== key.toLowerCase() && row.indexOf(current) < 0)) return;
            var text = translate(key, code);
            if (element.textContent !== text) element.textContent = text;
        });
        document.querySelectorAll('[data-z-i18n-placeholder]').forEach(function (element) {
            var text = translate(element.getAttribute('data-z-i18n-placeholder'), code);
            if (element.placeholder !== text) element.placeholder = text;
        });
        document.querySelectorAll('[data-z-language-link]').forEach(function (link) {
            link.title = translate('Language') + ' / Language';
            link.setAttribute('aria-label', link.title);
            var label = link.querySelector('.z-language-current');
            if (label) label.textContent = names.find(function (item) { return item.code === code; }).name;
        });
        ['z-app-toolbtns', 'zq-toolbtns'].forEach(function (id) {
            var host = document.getElementById(id);
            if (!host || host.querySelector('[data-z-language-link]')) return;
            var link = document.createElement('a');
            link.className = 'z-language-link';
            link.setAttribute('data-z-language-link', 'true');
            link.href = (location.pathname.indexOf('/qapps/') === 0 ? '/qapps' : '/apps') + '/zenith/MyLanguage';
            var icon = document.createElement('span'); icon.className = 'material-icons'; icon.textContent = 'translate'; icon.setAttribute('aria-hidden', 'true');
            var label = document.createElement('span'); label.className = 'z-language-current'; label.textContent = names.find(function (item) { return item.code === code; }).name;
            link.title = translate('Language') + ' / Language'; link.setAttribute('aria-label', link.title);
            link.appendChild(icon); link.appendChild(label); host.insertBefore(link, host.firstChild);
        });
        var page = document.getElementById('z-language-page');
        if (page) preview(page);
    }
    function preview(page) {
        var selected = page.querySelector('input[name="language"]:checked');
        if (!selected) return;
        page.querySelectorAll('[data-language-preview]').forEach(function (element) {
            var text = translate(element.getAttribute('data-language-preview'), selected.value);
            if (element.textContent !== text) element.textContent = text;
            element.lang = selected.value;
        });
    }
    function schedule() {
        if (pending) return;
        pending = true;
        window.requestAnimationFrame(refresh);
    }
    window.ZenithLanguage = { t: translate, bind: bind, refresh: schedule };
    document.addEventListener('change', function (event) {
        if (event.target.matches('#z-language-page input[name="language"]')) preview(event.target.closest('#z-language-page'));
    });
    function start() {
        refresh();
        // Observe added route fragments, not character changes. Updates below cannot create
        // a text-mutation loop and qapps navigation gets the current server account language.
        new MutationObserver(function (records) {
            if (records.some(function (record) { return Array.prototype.some.call(record.addedNodes, function (node) { return node.nodeType === 1; }); })) schedule();
        }).observe(document.body, {childList:true, subtree:true});
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
    else start();
})();
