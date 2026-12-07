<#assign payrollCssVersion=ec.resource.getLocationReference('component://zenith-erp-app/screen/zenithstatic/css/payroll-workspace.css').getLastModified()?c>
<#assign payrollJsVersion=ec.resource.getLocationReference('component://zenith-erp-app/screen/zenithstatic/js/payroll-workspace.js').getLastModified()?c>
<div id="zenithPayrollWorkspace" data-entry="${payrollEntry?html}" data-period="${payrollPeriod?html}"
     data-workspace-data="${sri.buildUrl('workspaceData').url?html}" data-workspace-action="${sri.buildUrl('workspaceAction').url?html}"
     data-calculate-ctc="${sri.buildUrl('calculateCtc').url?html}">
    <input type="hidden" name="moquiSessionToken" value="${(ec.web.sessionToken!'')?html}"/>
    <div class="pw-controls">
        <span class="small muted">Payroll workspace</span>
        <div class="row"><select id="pw-period" aria-label="Payroll period"></select><button type="button" class="pw-small-button" onclick="ZenithPayroll.openHelp()">? Help</button></div>
    </div>
    <nav class="nav" id="pw-nav" aria-label="Payroll workspace sections"></nav>
    <div class="pw-main" id="pw-app" aria-live="polite"><p>Loading payroll…</p></div>
    <div class="modal-bg" id="pw-overlay"><section class="modal" id="pw-modal" role="dialog" aria-modal="true" aria-label="Payroll dialog"></section></div>
    <div class="toast" id="pw-toast" role="status"></div>
    <img alt="" aria-hidden="true" width="1" height="1" style="position:absolute;visibility:hidden"
         src="data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs="
         onload="var r=this.closest('#zenithPayrollWorkspace');var c=document.getElementById('payrollWorkspaceCss');if(!c){c=document.createElement('link');c.id='payrollWorkspaceCss';c.rel='stylesheet';document.head.appendChild(c);}c.href='/zenithstatic/css/payroll-workspace.css?v=${payrollCssVersion}';var s=document.createElement('script');s.src='/zenithstatic/js/payroll-workspace.js?v=${payrollJsVersion}';s.onload=function(){window.ZenithPayroll.mount(r);};s.onerror=function(){r.querySelector('#pw-app').textContent='Payroll assets could not be loaded. Reload to try again.';};document.head.appendChild(s);this.remove();"/>
</div>
