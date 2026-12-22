const {request}=require('playwright');
const assert=require('node:assert/strict');
const base=process.env.PUR005_BASE||'http://127.0.0.1:18169';
assert.match(base,/^http:\/\/(127\.0\.0\.1|localhost):\d+$/);
async function session(user){
 assert(process.env.PUR005_PASSWORD,'Disposable QA credential required');
 const c=await request.newContext();
 const r=await c.get(base+'/apps/zenith/Purchase/FindPurchaseInvoice',{headers:{Authorization:'Basic '+Buffer.from(user+':'+process.env.PUR005_PASSWORD).toString('base64')},timeout:120000});
 const token=(await r.text()).match(/name="moquiSessionToken" value="([^"]+)"/)?.[1];assert(token,'Authenticated local CSRF token');
 return {c,token,
  async helper(action,values={}){const r=await c.post(base+'/apps/zenith/pos/PurchaseBillQa/'+action,{form:{moquiSessionToken:token,...values},timeout:120000});if(action==='invoke'&&r.status()===403)return {errors:'Request denied before service invocation',httpStatus:403};assert.equal(r.status(),200,'Guarded helper '+action);return r.json()},
  async call(op,values={}){return this.helper('invoke',{op,...values})},
  async state(){const r=await c.get(base+'/apps/zenith/pos/PurchaseBillQa/state');assert.equal(r.status(),200);return r.json()},
  async post(screen,action,values={},shell='apps'){return c.post(`${base}/${shell}/zenith/Purchase/${screen}/${action}`,{form:{moquiSessionToken:token,...values},maxRedirects:0,timeout:120000})}
 };
}
module.exports={session,base,assert};
