const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '../../..');
const patch = path.join(root, 'docs/infra/framework-patches/patch-webroot-site-icons.sh');
const fragment = path.join(root, 'component/zenith-erp-app/template/branding/SiteIcons.html.ftl');
const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ideaerp-tab-icons-'));
const includes = path.join(directory, 'includes');
fs.mkdirSync(includes);
const headerPath = path.join(includes, 'Header.html.ftl');
const rootPath = path.join(directory, 'webroot.xml');
const originalRoot = `<screen require-authentication="false">
  <transition name="favicon.ico">
    <actions><script>
      iconList = sri.getThemeValues("STRT_SHORTCUT_ICON")
      if (!iconList || iconList[0] == "") iconList = ["/favicon.ico"]
      ec.web.sendResourceResponse("component://webroot/screen/webroot" + iconList[0])
    </script></actions>
    <default-response type="none"/>
  </transition>
  <subscreens default-item="qapps"/>
</screen>\n`;
const originalHeader = `<html><head>
<#list sri.getThemeValues("STRT_SHORTCUT_ICON") as icon>
<link rel="shortcut icon" href="\${icon}">
</#list>
<title>ideaERP</title>
</head>\n`;
const previousHeader = `<html><head>
<#-- IDEAERP-SITE-ICONS: shared by public pages, /apps and /qapps; independent of stored theme rows. -->
<link rel="icon" type="image/png" sizes="32x32" href="/zenithstatic/img/ideaerp-icon-32-v2.png">
<#if ec.web.request.requestURI?contains("/zenith/pos/Terminal")>
<link rel="manifest" href="/zenithstatic/pos-manifest.json?v=2">
<#else>
<link rel="manifest" href="/zenithstatic/manifest.json?v=2">
</#if>
<title>ideaERP</title>
</head>\n`;
const run = () => spawnSync('sh', [patch, includes, fragment], { encoding: 'utf8' });
try {
  for (const [name, header] of [['stock', originalHeader], ['previously branded', previousHeader]]) {
    fs.writeFileSync(headerPath, header);
    fs.writeFileSync(rootPath, originalRoot);
    let result = run();
    assert.equal(result.status, 0, result.stderr);
    const patchedRoot = fs.readFileSync(rootPath, 'utf8');
    const patchedHeader = fs.readFileSync(headerPath, 'utf8');
    assert(patchedRoot.includes('component://zenith-erp-app/screen/zenithstatic/img/ideaerp-favicon-v3.ico'), 'Root favicon must use the approved application icon');
    assert(!patchedRoot.includes('STRT_SHORTCUT_ICON'), 'Old theme rows cannot control the fallback');
    assert(patchedRoot.includes('<subscreens default-item="qapps"/>'));
    assert.equal((patchedHeader.match(/IDEAERP-SITE-ICONS:/g) || []).length, 1);
    assert(patchedHeader.includes('href="/favicon.ico?v=3"'));
    assert(patchedHeader.includes('ideaerp-favicon-32-v3.png'));
    assert(patchedHeader.includes('rel="mask-icon"'));
    assert(!patchedHeader.includes('ideaerp-icon-32-v2.png'));
    assert(patchedHeader.includes('<title>ideaERP</title>'));
    result = run();
    assert.equal(result.status, 0, result.stderr);
    assert.equal(fs.readFileSync(headerPath, 'utf8'), patchedHeader);
    assert.equal(fs.readFileSync(rootPath, 'utf8'), patchedRoot);
    console.log('PASS ' + name + ' head/root upgrade and idempotence');
  }
  for (const broken of ['header', 'root']) {
    fs.writeFileSync(headerPath, broken === 'header' ? '<html><head>' : originalHeader);
    fs.writeFileSync(rootPath, broken === 'root' ? '<screen><transition name="favicon.ico">' : originalRoot);
    const before = [fs.readFileSync(headerPath), fs.readFileSync(rootPath)];
    assert.notEqual(run().status, 0, 'Truncated ' + broken + ' must fail');
    assert.deepEqual(fs.readFileSync(headerPath), before[0]);
    assert.deepEqual(fs.readFileSync(rootPath), before[1]);
    console.log('PASS truncated ' + broken + ' leaves both files unchanged');
  }
} finally { fs.rmSync(directory, { recursive: true, force: true }); }
