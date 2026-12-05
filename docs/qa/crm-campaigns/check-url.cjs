const assert=require('node:assert/strict');
const {buildCampaignUrl:build}=require('../../../component/zenith-erp-app/screen/zenithstatic/js/crm-campaigns.js');
const campaign={id:'QA_C',source:'Website',medium:'email',key:'qa-stable-key'};
const parsed=new URL(build(campaign,'https://example.invalid/path?keep=one&utm_source=old&utm_content=stale&utm_term=stale#section','தமிழ் offer',''));
assert.equal(parsed.searchParams.get('keep'),'one');assert.equal(parsed.hash,'#section');assert.equal(parsed.searchParams.get('utm_source'),'website');assert.equal(parsed.searchParams.get('utm_medium'),'email');assert.equal(parsed.searchParams.get('utm_campaign'),'qa-stable-key');assert.equal(parsed.searchParams.get('utm_content'),'தமிழ் offer');assert.equal(parsed.searchParams.has('utm_term'),false);
assert.equal(new URL(build(campaign,'https://example.invalid/?utm_campaign=x&utm_campaign=y','','')).searchParams.getAll('utm_campaign').length,1);
for(const destination of ['javascript:alert(1)','data:text/html,test','file:///tmp/test','not a URL','https://user:secret@example.invalid/'])assert.throws(()=>build(campaign,destination,'',''));
assert.equal(new URL(build(campaign,'http://example.invalid/','','')).protocol,'http:');
console.log('PASS campaign URLs: query, fragments, existing UTMs, Unicode, optional blanks, HTTP(S), malformed URLs and forbidden schemes/credentials');
