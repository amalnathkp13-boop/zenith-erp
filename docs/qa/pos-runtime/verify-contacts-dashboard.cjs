// Contacts dashboard: the counts, the map and its town list, who is new, what is missing, and that every number opens
// exactly the people it counted. Disposable tenants only.
const {randomUUID}=require('node:crypto');

module.exports=async function({a,foreign,base,check}) {
    const suffix=randomUUID().slice(0,6), shopper='Map '+suffix+' {{7*7}} O\'Neil & "Co"', supplier='Mill '+suffix, outsider='Outside '+suffix;
    const phone='5'+String(Date.now()).slice(-9), contacts=base+'/apps/zenith/Contacts/';
    const send=async(path,form,actor=a)=>{
        const response=await actor.c.request.post(contacts+path,{form:{moquiSessionToken:actor.t,...form},maxRedirects:0});
        check('saved '+path,response.status()>=300&&response.status()<400,{status:response.status()});
        return new URL(response.headers().location,contacts).searchParams.get('partyId');
    };
    const address=(partyId,city,actor)=>send('EditContact/createPostalAddress',{partyId,address1:'Test street',city,countryGeoId:'IND',contactMechPurposeId:'PostalPrimary'},actor);
    // The list, through its own export, so the check covers both.
    const listed=async query=>{
        const text=await (await a.c.request.get(contacts+'FindContact/export?format=csv&'+query)).text();
        return text.trim().split('\n').slice(1);
    };
    const page=await a.c.newPage(), errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    const read=async shell=>{
        await page.goto(base+'/'+shell+'/zenith/Contacts/ContactsDashboard',{waitUntil:'domcontentloaded'});
        await page.locator('.zc-dash .zc-card.is-new').waitFor();
        return page.evaluate(()=>{
            const number=element=>element?Number(element.textContent.replace(/\D/g,'')):0, data=document.querySelector('.zc-map')?.dataset;
            const missing=key=>{const link=document.querySelector('.zc-details a[href*="pick='+key+'"]');return number(link&&{textContent:link.textContent==='Check'?link.closest('li').querySelector('span').firstChild.textContent:link.textContent});};
            return {all:number(document.querySelector('.is-all strong')),customers:number(document.querySelector('.is-customers strong')),suppliers:number(document.querySelector('.is-suppliers strong')),
                isNew:number(document.querySelector('.is-new strong')),thisMonth:number([...document.querySelectorAll('.zc-month b')].pop()),noPhone:missing('noPhone'),noTown:missing('noTown'),noGst:missing('noGst'),samePhone:missing('samePhone'),
                towns:data?JSON.parse(data.towns):[],recent:document.querySelector('.zc-recent')?.innerText||'',text:document.querySelector('.zc-dash').innerText,html:document.querySelector('.zc-dash').outerHTML};
        });
    };
    try {
        const before=await read('apps');
        const buyer=await send('Customers/createPerson',{firstName:shopper,contactNumber:phone,roleTypeId:'Customer'});
        const mill=await send('Vendors/createOrganization',{organizationName:supplier,roleTypeId:'Supplier'});
        const other=await send('Customers/createPerson',{firstName:outsider,contactNumber:phone,roleTypeId:'Customer'},foreign);
        check('created the three test contacts',!!buyer&&!!mill&&!!other,{buyer,mill,other});
        await address(buyer,' gobi ');await address(mill,'Nowhere Nagar {{7*7}}');await address(other,'Gobi',foreign);

        for(const shell of ['apps','qapps']) {
            const now=await read(shell), town=key=>now.towns.find(item=>item.k===key)||{a:0,c:0,s:0,p:[]};
            check(shell+' cards count this shop\'s new customer and supplier once each',now.all===before.all+2&&now.customers===before.customers+1&&now.suppliers===before.suppliers+1,
                {before:[before.all,before.customers,before.suppliers],now:[now.all,now.customers,now.suppliers]});
            check(shell+' new contacts use the real date each one was added',now.isNew===before.isNew+2&&now.thisMonth===before.thisMonth+2&&now.recent.includes(shopper)&&now.recent.includes(supplier)&&now.recent.includes('Today'),{isNew:now.isNew,thisMonth:now.thisMonth});
            check(shell+' another shop\'s contact never appears',!now.html.includes(outsider)&&now.samePhone===before.samePhone);
            check(shell+' a name with quotes and braces is shown as typed',now.text.includes(shopper));
            check(shell+' a short town name joins its town on the map',town('gobichettipalayam').c===(before.towns.find(item=>item.k==='gobichettipalayam')?.c||0)+1&&town('gobichettipalayam').lat>11,town('gobichettipalayam'));
            check(shell+' an unknown town is counted without a made-up position',town('nowherenagar').s===1&&town('nowherenagar').lat===null,town('nowherenagar'));
            check(shell+' missing phone, town and GST counts move only for the supplier',now.noPhone===before.noPhone+1&&now.noTown===before.noTown&&now.noGst===before.noGst+1,{now:[now.noPhone,now.noTown,now.noGst],before:[before.noPhone,before.noTown,before.noGst]});

            await page.locator('.zc-map[data-ready=true]').waitFor();
            await page.locator('.zc-town[data-town=gobichettipalayam]').click();
            const person=page.locator('.zc-towns .zc-people li').filter({hasText:shopper});
            check(shell+' tapping a town lists its people with a call button',await person.count()===1&&await person.locator('.zc-reach').getAttribute('href')==='tel:+91'+phone);
            await page.locator('.zc-back').click();
            await page.locator('.zc-seg [data-kind=s]').click();
            check(shell+' Suppliers leaves only towns with a supplier',await page.locator('.zc-town[data-town=gobichettipalayam]').count()===(town('gobichettipalayam').s?1:0)&&await page.locator('.zc-town[data-town=nowherenagar]').isVisible());
        }

        await send('Customers/createPerson',{firstName:'Gulf '+suffix,countryCode:'971',contactNumber:'501234567',roleTypeId:'Customer'});
        await send('Customers/createPerson',{firstName:'Landline '+suffix,countryCode:'91',contactNumber:'24567890',roleTypeId:'Customer'});
        await send('Customers/createPerson',{firstName:'Tollfree '+suffix,countryCode:'91',contactNumber:'18005550100',roleTypeId:'Customer'});
        const now=await read('apps');
        for(const key of ['isNew','noPhone','noTown','noGst','samePhone']) {
            const people=await listed('pick='+key);
            check('the list behind '+key+' has exactly the people counted',people.length===now[key]&&!people.some(line=>line.includes(outsider)),{listed:people.length,counted:now[key]});
        }
        const reach=name=>page.locator('.zc-recent li').filter({hasText:name+' '+suffix}).locator('.zc-reach').evaluateAll(links=>links.map(link=>link.getAttribute('href')));
        check('a phone keeps its own country, and a landline or toll-free number is dialled as it is',
            (await reach('Gulf')).join()==='tel:+971501234567,https://wa.me/971501234567'&&(await reach('Landline')).join()==='tel:24567890'&&(await reach('Tollfree')).join()==='tel:18005550100',[await reach('Gulf'),await reach('Landline'),await reach('Tollfree')]);
        const gobi=now.towns.find(item=>item.k==='gobichettipalayam');
        check('a town opens its own people, and the contact type still applies',(await listed('pick=town&town=gobichettipalayam')).length===gobi.a&&
            (await listed('pick=town&town=gobichettipalayam&contactTypeFilter=customer')).length===gobi.c&&(await listed('pick=town&town=notatown')).length===0);
        for(const shell of ['apps','qapps']) {
            await page.goto(base+'/'+shell+'/zenith/Contacts/FindContact?pick=town&town=nowherenagar',{waitUntil:'domcontentloaded'});
            const note=await page.locator('.zac-pick').filter({hasText:'Show all contacts'}).innerText();
            check(shell+' the list says what it is showing, with the town as typed',note.startsWith('Showing contacts in Nowhere Nagar {{7*7}}.'),note);
        }

        await page.goto(contacts+'ContactsDashboard?showSettings=1',{waitUntil:'domcontentloaded'});
        await page.locator('#zc-settings [name=w_map]').uncheck();
        await Promise.all([page.waitForURL(/ContactsDashboard$|ContactsDashboard\?(?!showSettings)/),page.locator('#zc-settings button').click()]);
        check('Customize hides one part and keeps the rest',await page.locator('.zc-map').count()===0&&await page.locator('.zc-groups').count()===1);
        await page.goto(contacts+'ContactsDashboard?showSettings=1',{waitUntil:'domcontentloaded'});
        await page.locator('#zc-settings [name=w_map]').check();
        await Promise.all([page.waitForURL(/ContactsDashboard$|ContactsDashboard\?(?!showSettings)/),page.locator('#zc-settings button').click()]);
        check('Customize brings it back',await page.locator('.zc-map').count()===1);
        check('no page errors',errors.length===0,errors);
    } finally { await page.close(); }
};
