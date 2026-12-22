const {request}=require('playwright');const assert=require('node:assert/strict');
const base=process.env.PUR008_BASE||'http://127.0.0.1:18170';assert.match(base,/^http:\/\/(127\.0\.0\.1|localhost):\d+$/);
async function session(user='purchase.pricing.qa'){
 assert(process.env.PUR008_PASSWORD,'Disposable QA credential required');const c=await request.newContext();
 const r=await c.get(base+'/apps/zenith/Purchase/FindPurchaseInvoice',{headers:{Authorization:'Basic '+Buffer.from(user+':'+process.env.PUR008_PASSWORD).toString('base64')},timeout:120000});const token=(await r.text()).match(/name="moquiSessionToken" value="([^"]+)"/)?.[1];assert(token,'Authenticated local CSRF token');
 return {c,token,async helper(action,v={}){const r=await c.post(base+'/apps/zenith/pos/PurchaseReturnQa/'+action,{form:{moquiSessionToken:token,...v},timeout:120000});assert.equal(r.status(),200,'Helper '+action);return r.json()},async call(op,v={}){return this.helper('invoke',{op,values:JSON.stringify(v)})},async state(){return (await c.get(base+'/apps/zenith/pos/PurchaseReturnQa/state')).json()},async post(screen,action,v={},shell='apps'){return c.post(`${base}/${shell}/zenith/Purchase/${screen}/${action}`,{form:{moquiSessionToken:token,...v},maxRedirects:0,timeout:120000})}};
}
module.exports={session,base,assert};
