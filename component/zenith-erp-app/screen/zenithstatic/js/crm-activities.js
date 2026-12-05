(function () {
  'use strict';
  let drawer;
  window.zawRefresh = function () {
    const current = document.getElementById('ActivityWorkspaceDrawer');
    if (!current || current === drawer) return;
    drawer = current;
    drawer.setAttribute('role', 'dialog');
    drawer.setAttribute('aria-modal', 'true');
    drawer.setAttribute('aria-label', 'Activity details');
    const close = drawer.querySelector('[data-zaw-close]');
    if (close) close.focus();
  };
  document.addEventListener('keydown', function (event) {
    const current = document.getElementById('ActivityWorkspaceDrawer');
    if (!current || current.getBoundingClientRect().width === 0) return;
    if (document.querySelector('.modal.in,[role="dialog"]:not(#ActivityWorkspaceDrawer)')) return;
    if (event.key === 'Escape') {
      const close = current.querySelector('[data-zaw-close]');
      if (close) { event.preventDefault(); close.click(); }
    }
    if (event.key === 'Tab') {
      const focusable = [...current.querySelectorAll('a[href],button,input,select,textarea')].filter(el => !el.disabled && el.getClientRects().length);
      const first = focusable[0], last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || !current.contains(document.activeElement))) { event.preventDefault(); if(last) last.focus(); }
      else if (!event.shiftKey && (document.activeElement === last || !current.contains(document.activeElement))) { event.preventDefault(); if(first) first.focus(); }
    }
  });
  window.zawRefresh();
}());
