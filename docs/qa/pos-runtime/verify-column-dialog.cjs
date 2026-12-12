const path=require('node:path');
module.exports=async function({a,base,check,out}) {
 const page=await a.c.newPage();page.setDefaultTimeout(60000);await page.setViewportSize({width:1440,height:1000});
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 try {
  for(const shell of ['apps','qapps']) {
   await page.goto(`${base}/${shell}/zenith/pos/PosTransactions`);await page.waitForLoadState('networkidle');
   const workspace=page.locator('#idea-pos-register');
   await workspace.locator('#tbody tr').first().waitFor({state:'visible'});
   const columns=workspace.getByRole('button',{name:'Columns',exact:true});await columns.click();
   const dialog=workspace.locator('dialog[open]');await dialog.waitFor();
   await page.waitForTimeout(300);
   const samples=[];
   for(const point of [[100,200],[1000,600],[600,300],[650,400],[700,500],[500,250],[700,500],[100,200]]) {
    await page.mouse.move(...point);await page.waitForTimeout(100);samples.push(await dialog.boundingBox());
   }
   const initial=samples[0];
   check(`${shell} Column Fields stays viewport-fixed during pointer movement`,samples.every(rect=>rect&&['x','y','width','height'].every(key=>Math.abs(rect[key]-initial[key])<1)),{samples});
   check(`${shell} list-card hover never creates a modal containing block`,await workspace.locator('.work').evaluate(el=>getComputedStyle(el).transform)==='none');
   await dialog.getByLabel('Customer',{exact:true}).uncheck();
   const save=dialog.getByRole('button',{name:'Apply',exact:true});await save.focus();
   check(`${shell} Column Fields Save remains keyboard-focusable`,await save.evaluate(el=>el===document.activeElement));
   await page.screenshot({path:path.join(out,`${shell}-transaction-columns-stable.png`),timeout:90000});
   await page.keyboard.press('Enter');await dialog.waitFor({state:'hidden'});
   check(`${shell} keyboard Apply hides the selected transaction column`,await workspace.locator('thead').getByRole('button',{name:/^Customer/}).count()===0);
   await columns.click();await dialog.waitFor();
   check(`${shell} column selection survives reopening the dialog`,!await dialog.getByLabel('Customer',{exact:true}).isChecked());
   await dialog.getByRole('button',{name:'Restore defaults',exact:true}).click();
   await dialog.getByRole('button',{name:'Apply',exact:true}).click();await dialog.waitFor({state:'hidden'});
   check(`${shell} Restore defaults brings back all readable transaction headers`,await workspace.locator('thead th').count()===10&&await workspace.locator('thead').getByRole('button',{name:/^Customer/}).isVisible()&&await workspace.locator('thead').getByRole('button',{name:/^Bill Number/}).isVisible());
  }
  check('repeated Column Fields hover and saves produce no browser errors',errors.length===0,{errors});
 } finally {await page.close();}
};
