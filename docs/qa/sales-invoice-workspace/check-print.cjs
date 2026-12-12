// Read-only UI/PDF checks on an existing synthetic issued invoice.
module.exports=async function checkInvoicePrint({p,ctx,base,id,check}) {
    for(const shell of ['apps','qapps']) {
        await p.goto(`${base}/${shell}/zenith/sales/EditInvoice?invoiceId=${id}`,{waitUntil:'networkidle'});
        await p.locator('#sales-invoice-workspace[data-ready=true]').waitFor();
        await p.locator('#preview-quote').click();
        await p.locator('#preview-dialog').waitFor();
        const src=await p.locator('#print-document iframe[title="Invoice PDF"]').getAttribute('src');
        check(shell+' A4 preview uses the canonical invoice PDF',new URL(src).pathname.startsWith('/fop/')&&new URL(src).pathname.endsWith('/zenith/sales/InvoicePrint')&&new URL(src).searchParams.get('invoiceId')===id,{id});
        const pdf=await ctx.request.get(src);
        check(shell+' A4 preview returns a PDF',pdf.status()===200&&(await pdf.body()).subarray(0,5).toString()==='%PDF-',{id,status:pdf.status()});
        await p.locator('#preview-print-format').selectOption('thermal');
        check(shell+' format selector retains thermal preview',await p.locator('#preview-dialog.receipt-preview').count()===1&&await p.locator('#print-document .receipt-items').count()===1&&await p.locator('#print-document iframe').count()===0,{id});
        await p.evaluate(()=>{window.__originalInvoicePrint=window.print;window.print=()=>{window.__invoicePrinted=true;};});
        try {
            await p.locator('#print-button').click();
            await p.waitForFunction(()=>window.__invoicePrinted===true);
            check(shell+' thermal print invokes the print dialog',true,{id});
        } finally {await p.evaluate(()=>{window.print=window.__originalInvoicePrint;delete window.__originalInvoicePrint;delete window.__invoicePrinted;});}
        await p.locator('#preview-print-format').selectOption('pdf');
        check(shell+' switching back restores the canonical PDF',await p.locator('#print-document iframe[title="Invoice PDF"]').count()===1,{id});
        await p.locator('[data-close="preview-dialog"]').last().click();
    }
};
