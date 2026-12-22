const {session,base,assert}=require('./client.cjs');
const fs=require('node:fs'),path=require('node:path');
const out=process.env.PUR008_OUT;
assert(out,'PUR008_OUT required');
(async()=>{
    const a=await session();
    try {
        await a.helper('scope',{org:'PP_QA_A'});
        const before=await a.state(),results=[];
        for(const reviewCase of ['arithmetic','legacy','missingPreferences','missingMapping']) {
            const result=await a.helper('reviewAssertions',{reviewCase});
            assert(result.passed);
            assert.deepEqual(await a.state(),before,reviewCase+': controls roll back, original invoices, drafts and stock stay unchanged');
            results.push({reviewCase,...result});
            console.log(reviewCase+': '+result.checks.length+' checks passed, committed state unchanged');
        }
        const original=before.invoices.find(i=>i.vendorInvoiceNumber==='PUR008-BASELINE');
        const result=await a.call('reconcile',{invoiceId:original.invoiceId});
        assert(!result.errors);
        const replay=await a.call('updateReturn',{invoiceId:result.result.returns[0].invoiceId,updates:{statusId:'InvoiceFinalized'}});
        assert(!replay.errors);
        assert.deepEqual(await a.state(),before,'Posted replay creates no stock movement, duplicate credit or source edit');
        for(const shell of ['apps','qapps']) {
            const response=await a.c.get(`${base}/${shell}/zenith/Purchase/Dashboard/snapshot`);
            assert.equal(response.status(),200);
            const data=await response.json(),bill=data.bills.find(i=>i.id===original.invoiceId);
            assert(bill);
            assert.equal(Number(bill.balance),944);
            assert.equal(Number(bill.amount),1180);
            results.push({check:shell+' dashboard retains original 1180 and reports 944 outstanding',passed:true});
        }
        assert.deepEqual(await a.state(),before,'Dashboard reads leave all issued records and stock unchanged');
        fs.mkdirSync(out,{recursive:true});
        fs.writeFileSync(path.join(out,'review.json'),JSON.stringify({passed:true,results,
            limitation:'Configured GL and supplier-credit application need the accountant-approved workflow; positive new posting is not certified.'},null,2));
    } finally {await a.c.dispose();}
})().catch(e=>{console.error(e);process.exitCode=1;});
