<#-- IDEAERP-SITE-ICONS: shared by public pages, /apps and /qapps; independent of stored theme rows. -->
    <meta name="theme-color" content="#016bf7">
    <meta name="application-name" content="ideaERP">
    <meta name="apple-mobile-web-app-title" content="ideaERP">
    <link rel="icon" type="image/png" sizes="32x32" href="/zenithstatic/img/ideaerp-icon-32-v2.png">
    <link rel="apple-touch-icon" sizes="180x180" href="/zenithstatic/img/ideaerp-icon-180-v2.png">
    <#if ec.web.request.requestURI?contains("/zenith/pos/Terminal")>
    <link rel="manifest" href="/zenithstatic/pos-manifest.json?v=2">
    <#else>
    <link rel="manifest" href="/zenithstatic/manifest.json?v=2">
    </#if>
