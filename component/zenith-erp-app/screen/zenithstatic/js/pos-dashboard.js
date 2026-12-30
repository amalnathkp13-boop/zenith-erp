/* POS dashboard: a new chart interval applies at once, also after Quasar replaces the screen. */
document.addEventListener('change', function (event) {
    if (event.target.matches('.pos-dash-chart-controls [name="chartMode"]')) event.target.form.requestSubmit();
});
