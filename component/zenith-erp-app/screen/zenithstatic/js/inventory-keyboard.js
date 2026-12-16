/* Keyboard focus for Inventory dialogs; native forms own filtering and writes. */
(function () {
    'use strict';
    if (window.__inventoryKeyboardBoot) return;
    window.__inventoryKeyboardBoot = true;
    var filters = {
        stockLevels: 'StockLevelForm_hdialog',
        stockTransfers: 'TransferListForm_hdialog',
        stockAdjustments: 'AdjListForm_hdialog'
    };
    var launchers = new WeakMap();
    var dialogIds = Object.values(filters).concat(['NewAdjDialog', 'CreateFacilityDialog']);
    var triggerSelector = '#stockLevels .sl-filter,#stockLevels .sl-tools button[aria-label="Find Options"],#stockTransfers .st-filter,#stockTransfers .st-table-options button[aria-label="Find Options"],#stockAdjustments .sa-find';
    function visible(element) {
        var closedMenu = element.closest('details:not([open])');
        return element.isConnected && (!closedMenu || closedMenu.querySelector('summary')?.contains(element)) &&
            element.getClientRects().length > 0 && getComputedStyle(element).visibility !== 'hidden';
    }
    function inventoryDialog(element) {
        return element && (element.classList.contains('modal') || element.classList.contains('q-dialog')) && dialogIds.includes(element.id);
    }
    document.addEventListener('click', function (event) {
        var trigger = event.target.closest(triggerSelector);
        if (!trigger) return;
        var root = trigger.closest('#stockLevels,#stockTransfers,#stockAdjustments');
        var dialog = document.getElementById(filters[root.id]);
        if (!inventoryDialog(dialog)) return;
        var active = document.activeElement;
        // Header Filters may forward a click through the toolbar's hidden native launcher.
        launchers.set(dialog, active.matches(triggerSelector) && visible(active) ? active : trigger);
    }, true);
    document.addEventListener('keydown', function (event) {
        if (event.key !== 'Tab' || event.defaultPrevented) return;
        var dialog = event.target.closest('.modal.in,.q-dialog');
        if (!inventoryDialog(dialog)) return;
        // Select2/Selectivity popups own their keyboard navigation until dismissed.
        if (event.target.closest('.select2-dropdown,.selectivity-dropdown')) return;
        var controls = Array.from(dialog.querySelectorAll('a[href],button,input,select,textarea,[tabindex]'))
            .filter(function (element) { return element.tabIndex >= 0 && !element.disabled && visible(element); });
        if (!controls.length) return;
        var index = controls.indexOf(document.activeElement);
        if (index < 0 || event.shiftKey && index === 0 || !event.shiftKey && index === controls.length - 1) {
            event.preventDefault();
            event.stopPropagation();
            controls[event.shiftKey ? controls.length - 1 : 0].focus();
        }
    }, true);
    function bind() {
        if (!window.jQuery) return;
        window.jQuery(document).on('shown.bs.modal.inventoryKeyboard', function (event) {
            if (!inventoryDialog(event.target)) return;
            event.target.setAttribute('role', 'dialog');
            event.target.setAttribute('aria-modal', 'true');
            event.target.setAttribute('aria-hidden', 'false');
            if (!event.target.contains(document.activeElement)) event.target.focus();
        });
        window.jQuery(document).on('hidden.bs.modal.inventoryKeyboard', function (event) {
            if (!inventoryDialog(event.target)) return;
            event.target.setAttribute('aria-hidden', 'true');
            event.target.removeAttribute('aria-modal');
            var launcher = launchers.get(event.target);
            launchers.delete(event.target);
            if (!launcher) return;
            // Table options closes before opening its filter: return to the visible summary.
            if (!visible(launcher)) launcher = launcher.closest('details')?.querySelector('summary');
            if (launcher && visible(launcher)) launcher.focus();
        });
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
    else bind();
})();
