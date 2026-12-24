/* Shared website visibility. This does not change permissions or business services. */
(function () {
    'use strict';
    if (window.ZenithSubmoduleVisibility) return;
    var previous = new WeakMap();
    function hiddenPaths() {
        var config = document.getElementById('zenith-saas-cfg');
        if (!config) return [];
        try {
            var paths = JSON.parse(config.getAttribute('data-hidden-submodules') || '[]');
            return Array.isArray(paths) && paths.every(function (path) { return typeof path === 'string' && /^\/[A-Za-z][A-Za-z0-9-]*\/[A-Za-z][A-Za-z0-9-]*$/.test(path); }) ? paths : [];
        } catch (_) {
            return [];
        }
    }
    function isHidden(value) {
        var url;
        try { url = new URL(value, location.origin + '/apps/zenith/'); } catch (_) { return false; }
        if (url.origin !== location.origin) return false;
        var path = url.pathname.replace(/^\/(?:apps|qapps|vapps|fop(?:\/apps)?)\/zenith(?=\/|$)/i, '')
            .replace(/\.(?:qvt|vuet|html|pdf)$/i, '').toLowerCase();
        return hiddenPaths().some(function (root) {
            root = root.toLowerCase();
            return path === root || path.indexOf(root + '/') === 0;
        });
    }
    function apply(root) {
        if (!root || !root.querySelectorAll) return;
        var links = Array.from(root.querySelectorAll('a[href]'));
        if (root.matches && root.matches('a[href]')) links.unshift(root);
        links.forEach(function (link) {
            if (isHidden(link.href)) {
                if (!previous.has(link)) previous.set(link, [link.style.getPropertyValue('display'), link.style.getPropertyPriority('display')]);
                if (link.style.getPropertyValue('display') !== 'none' || link.style.getPropertyPriority('display') !== 'important')
                    link.style.setProperty('display', 'none', 'important');
            } else if (previous.has(link)) {
                var style = previous.get(link);
                if (style[0]) link.style.setProperty('display', style[0], style[1]);
                else link.style.removeProperty('display');
                previous.delete(link);
            }
        });
    }
    window.ZenithSubmoduleVisibility = { isHidden:isHidden, apply:apply };
    new MutationObserver(function (changes) {
        if (changes.some(function (change) { return change.type === 'attributes' && change.target.id === 'zenith-saas-cfg'; })) {
            apply(document);
            return;
        }
        changes.forEach(function (change) {
            if (change.type === 'attributes') apply(change.target);
            else change.addedNodes.forEach(function (node) { if (node.nodeType === 1) apply(node); });
        });
    }).observe(document.documentElement, { childList:true, subtree:true, attributes:true,
        attributeFilter:['href','data-hidden-submodules'] });
    window.addEventListener('zenith:nav-config', function () { apply(document); });
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { apply(document); });
    else apply(document);
})();
