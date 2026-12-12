// Exercise the shared register search with async responses, saved selection and untrusted display text.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const source = fs.readFileSync(path.resolve(__dirname,'../../../component/zenith-erp-app/screen/zenithstatic/js/sales-document-workspace.js'),'utf8');
const listeners = {};
const input = {value:'tail customer',addEventListener(name,fn){listeners[name]=fn;}};
const status = {textContent:''};
const select = {value:'saved-customer',options:[{value:'saved-customer',textContent:'Saved customer'}],innerHTML:''};
const root = {isConnected:true,dataset:{customerEndpoint:'/apps/zenith/sales/FindQuotation/workspaceLookup'},querySelector(selector){
    return selector === '[data-customer-search]' ? input : selector === '[data-customer-search-status]' ? status : select;
}};
let fail = false, requested;
const window = {};
vm.runInNewContext(fs.readFileSync(path.resolve(__dirname,'../../../component/zenith-erp-app/screen/zenithstatic/js/zenith-report-tools.js'),'utf8'),{window});
vm.runInNewContext(source,{
    window,Intl,URL,AbortController,setTimeout,clearTimeout,location:{origin:'http://localhost'},
    document:{getElementById(){return null;},querySelector(){return root;},body:{}},
    MutationObserver:class {observe(){}},
    fetch:async url => {requested=url;if(fail)throw Error('Unavailable');return {ok:true,json:async()=>[{id:'tail',name:'<img src=x onerror=alert(1)>'}]};},
});
(async()=>{
    listeners.input();await new Promise(resolve=>setTimeout(resolve,230));
    assert.equal(requested.searchParams.get('term'),'tail customer');
    assert.equal(requested.searchParams.get('kind'),'customer');
    assert(select.innerHTML.includes('value="saved-customer"'));
    assert.equal(select.value,'saved-customer');
    assert(select.innerHTML.includes('&lt;img') && !select.innerHTML.includes('<img'));
    const previous=select.innerHTML;
    fail=true;input.value='unavailable';listeners.input();await new Promise(resolve=>setTimeout(resolve,230));
    assert(status.textContent.includes('unavailable'));
    assert.equal(select.innerHTML,previous);
    console.log('PASS customer search: bounded-query parameters, escaped results, preserved selection and recoverable network errors');
})().catch(error=>{console.error(error);process.exitCode=1;});
