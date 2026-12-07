(function () {
  'use strict';
  let drawer;
  window.zawRefresh = function () {
    const current = document.getElementById('ActivityWorkspaceDrawer');
    if (!current || current === drawer) return;
    const close = current.querySelector('[data-zaw-close]');
    if (!close) return;
    drawer = current;
    drawer.setAttribute('role', 'dialog');
    drawer.setAttribute('aria-modal', 'true');
    drawer.setAttribute('aria-label', 'Activity details');
    requestAnimationFrame(function () {
      if (current.isConnected && document.getElementById('ActivityWorkspaceDrawer') === current) close.focus();
    });
  };
  document.addEventListener('keydown', function (event) {
    const current = document.getElementById('ActivityWorkspaceDrawer');
    if (!current || current.getBoundingClientRect().width === 0) return;
    if ([...document.querySelectorAll('.modal.in,[role="dialog"]:not(#ActivityWorkspaceDrawer)')]
      .some(el => !current.contains(el) && el.getClientRects().length && el.getBoundingClientRect().width > 0)) return;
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
  // Both shells may insert the drawer after the bootstrap image has loaded.
  new MutationObserver(window.zawRefresh).observe(document.body, { childList: true, subtree: true });
  window.zawRefresh();
}());
