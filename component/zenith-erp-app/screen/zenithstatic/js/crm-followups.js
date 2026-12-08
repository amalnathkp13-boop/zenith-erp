(function () {
    'use strict';
    window.zenithFollowUps = function () {
        var drawer = document.getElementById('FollowUpDrawer');
        if (!drawer || drawer.dataset.focusReady) return;
        drawer.dataset.focusReady = 'true';
        drawer.setAttribute('role', 'dialog');
        drawer.setAttribute('aria-modal', 'true');
        drawer.setAttribute('aria-labelledby', 'zfu-drawer-title');
        drawer.tabIndex = -1;
        drawer.focus();
        drawer.addEventListener('keydown', function (event) {
            if (event.key === 'Escape') {
                event.preventDefault();
                drawer.querySelector('.zfu-close').click();
            }
            if (event.key !== 'Tab') return;
            var items = Array.from(drawer.querySelectorAll('a[href],button,input:not([type=hidden]),select,textarea,[tabindex="0"]'))
                .filter(function (item) { return !item.disabled && item.getClientRects().length; });
            var first = items[0], last = items[items.length - 1];
            if (event.shiftKey && (document.activeElement === first || document.activeElement === drawer)) {
                event.preventDefault(); last && last.focus();
            } else if (!event.shiftKey && (document.activeElement === last || document.activeElement === drawer)) {
                event.preventDefault(); first && first.focus();
            }
        });
    };
    var observer = new MutationObserver(window.zenithFollowUps);
    observer.observe(document.body, { childList: true, subtree: true });
    document.addEventListener('click', function (event) {
        var open = event.target.closest('.zfu-open,.zfu-primary');
        if (open) {
            sessionStorage.setItem('zfu-return-focus', open.getAttribute('href'));
            var row = open.closest('[data-activity-id]');
            sessionStorage.setItem('zfu-return-activity', row ? row.dataset.activityId : '');
        }
        var close = event.target.closest('.zfu-close,.zfu-backdrop');
        if (close) sessionStorage.setItem('zfu-restore-focus', 'yes');
    });
    function restoreFocus() {
        if (document.getElementById('FollowUpDrawer') || !document.querySelector('.zfu') || sessionStorage.getItem('zfu-restore-focus') !== 'yes') return;
        var href = sessionStorage.getItem('zfu-return-focus');
        var target = Array.from(document.querySelectorAll('.zfu a')).find(function (link) { return link.getAttribute('href') === href; });
        if (!target) {
            var id = sessionStorage.getItem('zfu-return-activity');
            var row = Array.from(document.querySelectorAll('.zfu [data-activity-id]')).find(function (item) { return item.dataset.activityId === id; });
            target = (row && row.querySelector('.zfu-open')) || document.querySelector('.zfu-primary');
        }
        if (!target) { target = document.querySelector('.zfu h3'); if (target) target.tabIndex = -1; }
        if (target) target.focus();
        sessionStorage.removeItem('zfu-restore-focus');
    }
    new MutationObserver(restoreFocus).observe(document.body, {childList:true,subtree:true});
    window.zenithFollowUps(); restoreFocus();
}());
