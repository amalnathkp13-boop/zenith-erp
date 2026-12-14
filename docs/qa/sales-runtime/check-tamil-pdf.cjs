// Read-only canonical PDF regression on the synthetic Sales fixture.
const fs = require('node:fs'), path = require('node:path'), cp = require('node:child_process');
module.exports = async function ({ctx, check, base, out, q}) {
    const snapshot = () => JSON.stringify(q("SELECT * FROM invoice WHERE invoice_id='SALES_QA_TAMIL'")) +
        JSON.stringify(q("SELECT * FROM invoice_item WHERE invoice_id='SALES_QA_TAMIL'"));
    const before = snapshot();
    for (const shell of ['apps', 'qapps']) {
        const response = await ctx.request.get(`${base}/fop/${shell}/zenith/sales/InvoicePrint?invoiceId=SALES_QA_TAMIL`);
        const bytes = await response.body();
        check(shell+' Tamil invoice generates a canonical PDF',response.status()===200 && bytes.subarray(0,5).toString()==='%PDF-');
        const file = path.join(out,shell+'-tamil-invoice.pdf');
        fs.writeFileSync(file,bytes);
        const pdf = JSON.parse(cp.execFileSync(process.env.SALES_QA_PYTHON || 'python3',
            [path.join(__dirname,'inspect-pdf.py'),file,'--text'],{encoding:'utf8',timeout:30000}));
        check(shell+' PDF embeds Tamil glyphs for normal descriptions and bold customer text',
            // FOP 2.11 maps some shaped syllables to PUA in its text layer (upstream FOP-3345).
            // Check stable Tamil clusters in all three fields; rendered wrapping is reviewed separately.
            pdf.text.split('தமிழ்').length>=4 && pdf.text.includes('பால்') &&
            !pdf.text.includes('###') && pdf.text.includes('<b>literal</b>') && pdf.text.includes('100.00') &&
            pdf.embeddedFonts.some(name => name.includes('NotoSansTamil')));
    }
    check('printing Tamil invoice changes no saved billing data',snapshot()===before);
};
