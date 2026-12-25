/* A long counter name must fit after the session filters move into the list toolbar. */
module.exports=async function({a,base,check,out}) {
 const page=await a.c.newPage();try {
  for(const shell of ['apps','qapps'])for(const width of [1366,800,390,320]){
   await page.setViewportSize({width,height:844});
   await page.goto(`${base}/${shell}/zenith/pos/PosSessions`,{waitUntil:'domcontentloaded',timeout:90000});
   await page.locator('.zlc-toolbar .pos-session-filters[data-auto=true]').waitFor();
   await page.locator('.pos-session-filters select[name=terminalId]').evaluate(select=>{
    select.add(new Option('Synthetic long imported counter name for cashier handoff and drawer reconciliation','SYNTHETIC_FILTER_WIDTH'));
   });
   const geometry=await page.locator('.pos-session-filters').evaluate(form=>({viewport:innerWidth,
    controls:[...form.querySelectorAll('select')].map(select=>{const r=select.getBoundingClientRect();return{name:select.name,left:r.left,right:r.right,width:r.width};})}));
   check(`${shell} session filters with long counter label fit ${width}px`,geometry.controls.every(r=>r.width>0&&r.left>=-2&&r.right<=width+2),geometry);
   if(out&&width===390)await page.screenshot({path:require('node:path').join(out,`${shell}-session-filter-long-label.png`),fullPage:true});
  }
 }finally{await page.close();}
};
