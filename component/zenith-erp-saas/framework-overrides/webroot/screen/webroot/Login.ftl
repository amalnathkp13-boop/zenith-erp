<link rel="stylesheet" href="/zenithstatic/css/ideaerp-auth.css?v=4">

<div id="browser-warning" class="hidden text-center" style="margin-bottom: 80px;">
    <h4 class="text-danger">Your browser is not supported, please use a recent version of one of the following:</h4>
    <div class="row" style="font-size: 4em;">
        <div class="col-sm-2"></div>
        <div class="col-sm-2"><a href="https://www.google.com/chrome/"><i class="fa fa-chrome"></i></a></div>
        <div class="col-sm-2"><a href="https://www.mozilla.org/firefox/"><i class="fa fa-firefox"></i></a></div>
        <div class="col-sm-2"><a href="https://www.apple.com/safari/"><i class="fa fa-safari"></i></a></div>
        <div class="col-sm-2"><a href="https://www.microsoft.com/windows/microsoft-edge"><i class="fa fa-edge"></i></a></div>
        <div class="col-sm-2"></div>
    </div>
</div>
<script>
    var UA = window.navigator.userAgent.toLowerCase();
    var isIE = UA && /msie|trident/.test(UA);
    if (isIE) $("#browser-warning").removeClass("hidden");
</script>

<main class="auth-layout">
    <aside class="auth-intro" aria-label="About ideaERP">
        <img class="auth-wordmark" src="/zenithstatic/img/ideaerp-wordmark.png?v=4" alt="ideaERP" width="230" height="77">
        <div class="auth-eyebrow"><img src="/zenithstatic/img/ideaerp-icon.svg?v=1" alt="" aria-hidden="true">YOUR BUSINESS WORKSPACE</div>
        <h1>Your business.<br><span>One clear view.</span></h1>
        <p class="auth-intro-copy">Bring your daily billing, stock, customers and accounts together in one workspace.</p>
        <ul class="auth-feature-list">
            <li><span class="auth-feature-dot" aria-hidden="true"></span>Billing &amp; sales</li>
            <li><span class="auth-feature-dot" aria-hidden="true"></span>Inventory &amp; purchase</li>
            <li><span class="auth-feature-dot" aria-hidden="true"></span>Customers &amp; accounts</li>
        </ul>
        <p class="auth-company">By Ideastone Technologies</p>
    </aside>
    <div class="login-card">
    <div class="login-logo">
        <h2>Welcome back</h2>
        <p>Sign in to your business workspace.</p>
    </div>

    <ul class="nav nav-tabs" role="tablist">
        <li role="presentation"><a href="#login" aria-controls="login" role="tab" data-toggle="tab">${ec.l10n.localize("Login")}</a></li>
        <#if authFlowList?has_content && !authFlowList.isEmpty()><li role="presentation"><a href="#sso" aria-controls="sso" role="tab" data-toggle="tab">${ec.l10n.localize("SSO")}</a></li></#if>
        <li role="presentation"><a href="#reset" aria-controls="reset" role="tab" data-toggle="tab">${ec.l10n.localize("Reset")}</a></li>
        <li role="presentation"><a href="#change" aria-controls="change" role="tab" data-toggle="tab">${ec.l10n.localize("Change")}</a></li>
    </ul>
<div class="tab-content">
    <div id="login" class="tab-pane active">
        <form method="post" action="${sri.buildUrl("login").url}" class="form-signin" id="login_form">
            <input type="hidden" name="initialTab" value="login">
            <input type="hidden" name="rememberMeSubmitted" value="Y">
            <label class="auth-label" for="login_form_organizationId">Organization ID</label>
            <input id="login_form_organizationId" name="organizationId" type="text" value="${(ec.web.sessionAttributes.zenithLoginOrgId!'')?html}"
                    required="required" class="form-control top"
                    placeholder="${ec.l10n.localize("Organization ID")}" aria-label="${ec.l10n.localize("Organization ID")}">
            <label class="auth-label" for="login_form_username">Username</label>
            <input id="login_form_username" name="username" autocomplete="username" type="text" value="${(username!"")?html}"
                    <#if username?has_content && secondFactorRequired>disabled="disabled"</#if>
                    required="required" class="form-control middle"
                    placeholder="${ec.l10n.localize("Username")}" aria-label="${ec.l10n.localize("Username")}">
            <#if secondFactorRequired>
                <label class="auth-label" for="login_form_code">Authentication code</label>
            <input id="login_form_code" name="code" type="text" inputmode="numeric" autocomplete="one-time-code"
                       required="required" class="form-control bottom"
                       placeholder="${ec.l10n.localize("Authentication Code")}" aria-label="${ec.l10n.localize("Authentication Code")}">
            <#else>
                <label class="auth-label" for="auth_password">Password</label>
            <input id="auth_password" autocomplete="current-password" type="password" name="password" required="required" class="form-control bottom"
                       placeholder="${ec.l10n.localize("Password")}" aria-label="${ec.l10n.localize("Password")}">
            </#if>
            <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:12px;">
                <label style="display:flex; align-items:center; cursor:pointer; font-size:14px; color:#64748b; margin:0; font-weight:400;">
                    <input type="checkbox" name="rememberMe" value="true" <#if (ec.web.sessionAttributes.zenithRememberMe!'') == 'Y'>checked</#if> style="width:auto !important; margin:0 8px 0 0 !important; padding:0 !important; accent-color:#016bf7;">
                    ${ec.l10n.localize("Remember me")}
                </label>
            </div>
            <button class="btn btn-lg btn-primary btn-block z-solid" type="submit">${ec.l10n.localize("Sign in")}</button>
            <#if expiredCredentials><p class="text-warning text-center">WARNING: Your password has expired</p></#if>
            <#if passwordChangeRequired><p class="text-warning text-center">WARNING: Password change required</p></#if>
        </form>
        <p class="auth-signup-link">
            New to ideaERP? <a href="/signup" style="color:#016bf7; font-weight:600; text-decoration:none;">Create an account</a>
        </p>
    </div>
    <#if authFlowList?has_content && !authFlowList.isEmpty()>
        <div id="sso" class="tab-pane">
            <#list authFlowList as authFlow>
                <form method="post" action="/sso/login" class="form-signin">
                    <input type="hidden" name="authFlowId" value="${authFlow.authFlowId}">
                    <button class="btn btn-lg btn-primary btn-block z-solid" type="submit">${authFlow.description}</button>
                </form>
            </#list>
        </div>
    </#if>
    <div id="reset" class="tab-pane">
        <form method="post" action="${sri.buildUrl("resetPassword").url}" class="form-signin" id="reset_form">
            <p class="text-muted text-center">${ec.l10n.localize("Enter your username to email a reset password")}</p>
            <input type="hidden" name="moquiSessionToken" value="${ec.web.sessionToken}">
            <input type="hidden" name="initialTab" value="reset">
            <label class="auth-label" for="reset_form_username">Username</label>
            <input id="reset_form_username" name="username" autocomplete="username" type="text" value="${(username!"")?html}"
                    <#if username?has_content && secondFactorRequired>disabled="disabled"</#if>
                    required="required" class="form-control"
                    placeholder="${ec.l10n.localize("Username")}" aria-label="${ec.l10n.localize("Username")}">
            <button class="btn btn-lg btn-danger btn-block z-solid" type="submit">${ec.l10n.localize("Email Reset Password")}</button>
        </form>
    </div>
    <div id="change" class="tab-pane">
        <form method="post" action="${sri.buildUrl("changePassword").url}" class="form-signin" id="change_form">
            <p class="text-muted text-center">${ec.l10n.localize("Enter details to change your password")}</p>
            <input type="hidden" name="moquiSessionToken" value="${ec.web.sessionToken}">
            <input type="hidden" name="initialTab" value="change">
            <label class="auth-label" for="change_form_username">Username</label>
            <input id="change_form_username" name="username" autocomplete="username" type="text" value="${(username!"")?html}"
                    <#if username?has_content && secondFactorRequired>disabled="disabled"</#if>
                    required="required" class="form-control top"
                    placeholder="${ec.l10n.localize("Username")}" aria-label="${ec.l10n.localize("Username")}">
            <#if secondFactorRequired>
                <input type="hidden" name="oldPassword" value="ignored">
                <label class="auth-label" for="change_form_code">Authentication code</label>
            <input id="change_form_code" name="code" type="text" inputmode="numeric" autocomplete="one-time-code"
                        required="required" class="form-control middle"
                        placeholder="${ec.l10n.localize("Authentication Code")}" aria-label="${ec.l10n.localize("Authentication Code")}">
            <#else>
                <label class="auth-label" for="auth_oldPassword">Current password</label>
            <input id="auth_oldPassword" autocomplete="current-password" type="password" name="oldPassword" required="required" class="form-control middle"
                        placeholder="${ec.l10n.localize("Old Password")}" aria-label="${ec.l10n.localize("Old Password")}">
            </#if>
            <label class="auth-label" for="auth_newPassword">New password</label>
            <input id="auth_newPassword" autocomplete="new-password" type="password" name="newPassword" required="required" class="form-control middle"
                    placeholder="${ec.l10n.localize("New Password")}" aria-label="${ec.l10n.localize("New Password")}">
            <label class="auth-label" for="auth_newPasswordVerify">Confirm new password</label>
            <input id="auth_newPasswordVerify" autocomplete="new-password" type="password" name="newPasswordVerify" required="required" class="form-control bottom"
                    placeholder="${ec.l10n.localize("New Password Verify")}" aria-label="${ec.l10n.localize("New Password Verify")}">
            <button class="btn btn-lg btn-danger btn-block z-solid" type="submit">${ec.l10n.localize("Change Password")}</button>
            <p class="text-muted text-center">Password must be at least ${minLength} characters
                with at least <strong>${minDigits} number<#if (minDigits > 1)>s</#if></strong>
                <#if (minOthers > 0)> and at least <strong>${minOthers} punctuation character<#if (minOthers > 1)>s</#if></strong></#if></p>
        </form>
    </div>
</div>

<#if secondFactorRequired>
    <p class="text-center">${ec.l10n.localize("An authentication code is required for your account, you have these options:")}</p>
    <ul class="form-signin" style="padding-left:40px;">
        <#list factorTypeDescriptions as factorType>
            <li>${factorType}</li>
        </#list>
    </ul>
    <#list sendableFactors as userAuthcFactor>
        <div class="text-center">
            <form method="post" action="${sri.buildUrl("sendOtp").url}" class="form-signin">
                <input type="hidden" name="factorId" value="${userAuthcFactor.factorId}">
                <input type="hidden" name="moquiSessionToken" value="${ec.web.sessionToken}">
                <input type="hidden" name="initialTab" class="initial-tab">
                <button class="btn btn-lg btn-primary" type="submit">${ec.l10n.localize("Send code to")} ${userAuthcFactor.factorOption!}</button>
            </form>
        </div>
    </#list>
</#if>

<#if (ec.web.sessionAttributes.get("moquiPreAuthcUsername"))?has_content>
    <form method="post" action="${sri.buildUrl("removePreAuth").url}" class="form-signin" id="remove_preauth_form">
        <input type="hidden" name="moquiSessionToken" value="${ec.web.sessionToken}">
        <button class="btn btn-lg btn-block" type="submit">${ec.l10n.localize("Change User")}</button>
    </form>
</#if>

    </div>
</main>
<footer class="auth-footer">ideaERP · Ideastone Technologies</footer>
<script>
$(function () {
    var googleSignIn = document.getElementById('auth-google-signin');
    if (googleSignIn) document.getElementById('login').appendChild(googleSignIn);

    $('.nav-tabs a').click(function(e) {
        e.preventDefault();
        $('.nav-tabs li').removeClass('active');
        $('.nav-tabs a').attr('aria-selected', 'false');
        $(this).attr('aria-selected', 'true');
        $('.tab-pane').removeClass('active');
        var targetId = $(this).attr('href');
        $(this).closest('li').addClass('active');
        $(targetId).addClass('active');
        window.location.hash = targetId;
        var tabName = targetId.slice(1);
        $('.initial-tab').val(tabName);
        <#if username?has_content && secondFactorRequired>
            if (tabName === "login") { $("#login_form_code").focus(); }
            else if (tabName === "change") { $("#change_form_code").focus(); }
            else if (tabName === "reset") { $("#reset_form_username").focus(); }
        <#else>
            if (tabName === "login") { $("#login_form_username").focus(); }
            else if (tabName === "change") { $("#change_form_username").focus(); }
            else if (tabName === "reset") { $("#reset_form_username").focus(); }
        </#if>
    });
    var initialTabHash = location.hash || '${initialTab!"#login"}';
    if (!$('.nav-tabs a[href="' + initialTabHash + '"]').length) { initialTabHash = "#login"; }
    $('.nav-tabs a[href="' + initialTabHash + '"]').click();
});
</script>
