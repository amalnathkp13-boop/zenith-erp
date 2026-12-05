// Exercise the production payment-entry functions with a held network response.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(process.env.POS_PAYMENT_SOURCE||path.resolve(__dirname,'../../../component/zenith-erp-app/screen/zenithstatic/js/pos-terminal.js'),'utf8');
const entry=source.slice(source.indexOf('        function loadPaymentCart()'),source.indexOf('        if (smRoot) {',source.indexOf('        function openPaymentPanel(')));
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return{promise,resolve};};
const tick=()=>new Promise(setImmediate);
async function run(){
 let checks=0;
 function fixture({saved=true,pending=false}={}){
  const edits=deferred(),network=deferred();
  const events=[];
  const context={Promise,Error,paymentPanelPending:false,TX:'SYN_TX',af:{isConnected:true},
   lastCartData:saved?{success:true,items:[{qty:1}],pay:100}:null,
   taxModeError:()=>'',OPT:{whenIdle:()=>{events.push('flush');return pending?edits.promise:Promise.resolve();}},
   refreshCatalog:()=>{events.push('catalog');return network.promise;},
   post:params=>{events.push(params.action);return network.promise;},
   renderCart:data=>{context.lastCartData=data;},
   showToast:message=>events.push(message),
   smRoot:{setAttribute:()=>events.push('busy'),removeAttribute:()=>events.push('ready'),set innerHTML(v){events.push(v);}}};
  vm.createContext(context);vm.runInContext(entry,context);
  return{context,events,edits,network};
 }
 let f=fixture();f.context.openPaymentPanel(()=> 'entry');await tick();
 assert(f.events.includes('entry'),'saved-cart payment entry must open without a catalogue response');checks++;
 assert(!f.events.includes('catalog'),'opening an entry must not duplicate the commit-time price check');checks++;
 f=fixture({pending:true});f.context.openPaymentPanel(()=> 'entry');await tick();
 assert(!f.events.includes('entry'),'entry must wait for pending quantity/rate edits');checks++;
 f.edits.resolve();await tick();assert(f.events.includes('entry'),'entry opens once edits are persisted');checks++;
 f=fixture({saved:false});f.context.openPaymentPanel(()=> 'entry');await tick();
 assert(f.events.includes('refresh')&&!f.events.includes('entry'),'a server-rendered cart is hydrated before entry');checks++;
 f.network.resolve({success:true,items:[{qty:1}],pay:100});await tick();assert(f.events.includes('entry'));checks++;
 f=fixture();f.context.taxModeError=()=> 'Retry the tax switch';f.context.openPaymentPanel(()=> 'entry');await tick();
 assert(f.events.includes('Retry the tax switch')&&!f.events.includes('entry'));checks++;
 f=fixture({pending:true});f.context.openPaymentPanel(()=> 'entry');f.context.openPaymentPanel(()=> 'duplicate');f.edits.resolve();await tick();
 assert.equal(f.events.filter(x=>x==='entry'||x==='duplicate').length,1);checks++;
 f=fixture({pending:true});f.context.openPaymentPanel(()=> 'entry');f.context.af.isConnected=false;f.edits.resolve();await tick();
 assert(!f.events.includes('entry'),'navigation cannot open a stale panel');checks++;
 console.log(JSON.stringify({passed:true,checks}));
}
run().catch(error=>{console.error(error);process.exitCode=1;});
