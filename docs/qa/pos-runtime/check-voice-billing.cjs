const assert = require('node:assert/strict');
const {parseLine, parseTranscript, parsePurchaseTranscript, cartQuantity, closestProduct, vendorSearchTerms, rankVendorSuggestions} = require('../../../component/zenith-erp-app/screen/zenithstatic/js/voice-billing.js');

const cases = [
    ['குண்டு உளுந்து அரை கிலோ', 'குண்டு உளுந்து', 0.5, 'kg'],
    ['தொவரம்பருப்பு அர கிலோ', 'தொவரம்பருப்பு', 0.5, 'kg'],
    ['துவரம் பருப்பு அரக்கிலோ', 'துவரம் பருப்பு', 0.5, 'kg'],
    ['Thovaram Paruppu ara kilo', 'thovaram paruppu', 0.5, 'kg'],
    ['Thovaram Paruppu arai kilo', 'thovaram paruppu', 0.5, 'kg'],
    ['థోవరం పరుపు అరై కిలో', 'థోవరం పరుపు', 0.5, 'kg'],
    ['థోవరం పరుపు అரை కిలో', 'థోవరం పరుపు', 0.5, 'kg'],
    ['થોરમ પરૂપુ આરે કિલો', 'થોરમ પરૂપુ', 0.5, 'kg'],
    ['థోవరం పరుపు అరే కిలో', 'థోవరం పరుపు', 0.5, 'kg'],
    ['Thovaram Paruppu 1/2 kg', 'thovaram paruppu', 0.5, 'kg'],
    ['Thovaram Paruppu 1⁄2 kg', 'thovaram paruppu', 0.5, 'kg'],
    ['Thovaram Paruppu ½ kg', 'thovaram paruppu', 0.5, 'kg'],
    ['Thovaram Paruppu 500g', 'thovaram paruppu', 500, 'g'],
    ['Thovaram Paruppu ara', 'thovaram paruppu ara', null, ''],
    ['Amul butter ரெண்டு பாக்கெட்.', 'amul butter', 2, 'pack'],
    ['ఐదు వందలు గ్రాములు బియ్యం', 'బియ్యం', 500, 'g'],
    ['അരി അര കിലോ', 'അരി', 0.5, 'kg'],
    ['ಅಕ್ಕಿ ೨ ಕಿಲೋ', 'ಅಕ್ಕಿ', 2, 'kg'],
    ['चावल दो किलो', 'चावल', 2, 'kg'],
    ['ஒரு நிமிஷம் amul butter இரண்டு packet கொடுங்க', 'amul butter', 2, 'pack'],
    ['500g rice', 'rice', 500, 'g'],
    ['two cups of tea', 'tea', 2, 'cup'],
    ['Badam Pisin', 'badam pisin', null, ''],
];
for (const [text, term, quantity, unit] of cases) {
    assert.deepEqual(parseLine(text), {term, quantity, unit}, text);
}
assert.equal(cartQuantity(500, 'g', 'WT_kg'), 0.5);
assert.equal(cartQuantity(0.25, 'l', 'VLIQ_ml'), 250);
assert.equal(cartQuantity(2, 'pack', 'OTH_pk'), 2);
assert.equal(cartQuantity(1, '', 'OTH_ea'), 1);
assert.equal(cartQuantity(2, 'kg', 'OTH_ea'), null);
assert.equal(cartQuantity(0.5, 'each', 'OTH_ea'), null);
assert.equal(cartQuantity(0.0001, 'kg', 'WT_kg'), null);
assert.equal(cartQuantity(Infinity, 'kg', 'WT_kg'), null);
console.log('PASS voice billing parsing and catalog unit validation');

const batches = [
    ['குண்டு உளுந்து அரை கிலோ அடுத்து Amul butter ரெண்டு பாக்கெட்',
        [['குண்டு உளுந்து',0.5,'kg'],['amul butter',2,'pack']]],
    ['தொவரம்பருப்பு அர கிலோ பாசிப் பருப்பு 500 கிராம்',
        [['தொவரம்பருப்பு',0.5,'kg'],['பாசிப் பருப்பு',500,'g']]],
    ['Thovaram Paruppu ara kilo; Paasi Paruppu 500 g',
        [['thovaram paruppu',0.5,'kg'],['paasi paruppu',500,'g']]],
    ['Thovaram Paruppu, ara kilo', [['thovaram paruppu',0.5,'kg']]],
    ['Thovaram Paruppu ½ kg Paasi Paruppu 1 kg',
        [['thovaram paruppu',0.5,'kg'],['paasi paruppu',1,'kg']]],
    ['rice 500g sugar 2 kg', [['rice',500,'g'],['sugar',2,'kg']]],
    ['500g rice 2 kg sugar', [['rice',500,'g'],['sugar',2,'kg']]],
    ['one and a half kg mac and cheese and two packets of biscuits',
        [['mac and cheese',1.5,'kg'],['biscuits',2,'pack']]],
    ['T rendu', [['t',2,'']]],
    ['T. rendu', [['t',2,'']]],
    ['Tea, ரெண்டு', [['tea',2,'']]],
    ['டீ\nரெண்டு', [['டீ',2,'']]],
    ['Tea, two coffees', [['tea',null,''],['coffees',2,'']]],
    ['டீ ரெண்டு', [['டீ',2,'']]],
    ['தேநீர் இரண்டு', [['தேநீர்',2,'']]],
    ['టీ రెండు', [['టీ',2,'']]],
    ['Tea ரெண்டு; டீ', [['tea',2,''],['டீ',null,'']]],
    ['two tea and three coffee', [['tea',2,''],['coffee',3,'']]],
    ['tea 2 pieces, rice 0,5 kg\nAmul butter', [['tea',2,'each'],['rice',0.5,'kg'],['amul butter',null,'']]],
    ['అర కిలో బియ్యం తర్వాత दो किलो चावल', [['బియ్యం',0.5,'kg'],['चावल',2,'kg']]],
    ['അരി അര കിലോ; ಅಕ್ಕಿ ೨ ಕಿಲೋ', [['അരി',0.5,'kg'],['ಅಕ್ಕಿ',2,'kg']]],
    ['rice 1 kg; rice 500 g', [['rice',1,'kg'],['rice',500,'g']]],
    ['rice 1 kg; next item; sugar', [['rice',1,'kg'],['sugar',null,'']]],
    ['', []],
];
for (const [text, expected] of batches) {
    const actual = parseTranscript(text).map(({term,quantity,unit}) => [term, quantity, unit]);
    assert.deepEqual(actual, expected, text);
}
console.log('PASS multi-item regional transcripts, boundaries and quantities');
assert.deepEqual(parseLine('Badam Pisen 2'), {
    term:'badam pisen', quantity:2, unit:'', wholeTerm:'badam pisen 2'
});
assert.deepEqual(parseLine('Formula 2'), {
    term:'formula', quantity:2, unit:'', wholeTerm:'formula 2'
});
const recommended={id:'badam',voiceScore:0.92};
assert.equal(closestProduct([{id:'whole-badam',voiceScore:0.65},recommended]),recommended);
assert.equal(closestProduct([recommended,{id:'alternate',voiceScore:0.89}]),null);
assert.equal(closestProduct([{id:'unreliable',voiceScore:0.72}]),null);
console.log('PASS voice quantity without a unit and confidence thresholds');
const purchase = parsePurchaseTranscript(
    'Supplier Ravi Stores, next, Thovaram Paruppu arai kilo rate 140; Paasi Paruppu rendu kilo at Rs. 165.50'
);
assert.equal(purchase.vendorTerm, 'ravi stores');
assert.deepEqual(purchase.lines, [
    {term:'thovaram paruppu', quantity:0.5, unit:'kg', unitPrice:140},
    {term:'paasi paruppu', quantity:2, unit:'kg', unitPrice:165.5},
]);
assert.equal(parsePurchaseTranscript('அரிசி இரண்டு கிலோ விலை 80').lines[0].unitPrice, 80);
assert.equal(parsePurchaseTranscript('rice 500g ₹80').lines[0].unitPrice, 80);
assert.deepEqual(parsePurchaseTranscript('rice 500 g rate 80 per kilo').lines[0],
    {term:'rice', quantity:500, unit:'g', unitPrice:80, priceUnit:'kg'});
assert.equal(parsePurchaseTranscript('tea 2 pieces rate 0').lines[0].unitPrice, 0);
assert.equal(parsePurchaseTranscript('sugar 2 kg').lines[0].unitPrice, undefined);
assert.deepEqual(parsePurchaseTranscript('rice rate 70').lines[0],
    {term:'rice', quantity:null, unit:'', unitPrice:70});
assert.equal(parsePurchaseTranscript('sugar half kilo rate forty five').lines[0].unitPrice, 45);
assert.equal(parsePurchaseTranscript('rice 2 kilos rate one hundred and eighty').lines[0].unitPrice, 180);
assert.equal(parsePurchaseTranscript('rice 2 kilos rate aidy').lines[0].unitPrice, undefined);
assert.equal(parsePurchaseTranscript('rice 2 kilos rate aidy').lines[0].quantity, 2);
assert.equal(parsePurchaseTranscript('அரிசி இரண்டு கிலோ விலை எண்பது').lines[0].unitPrice, 80);
assert.equal(cartQuantity(500, 'g', 'WT_kg', 6, 9999999), 0.5);
for (const [spoken,price] of [['1,200',1200],['rs.1,200',1200],['12,500',12500],['1,25,000',125000],['1,200.50',1200.5],['45,50',45.5]]) {
    assert.equal(parsePurchaseTranscript('rice 2 kg rate ' + spoken).lines[0].unitPrice, price, spoken);
}
assert.equal(parsePurchaseTranscript('rice 1,200 kg rate 80').lines[0].quantity, 1200);
assert.equal(parsePurchaseTranscript('rice 0,500 kg rate 80').lines[0].quantity, 0.5);
assert.equal(parsePurchaseTranscript('rice 2 kg rate 1,200, next, sugar 1 kg rate 45').lines[0].unitPrice, 1200);
const paused = parsePurchaseTranscript('Supplier Ravi Stores.\nThovaram Paruppu\narai kilo\nrate nootri narpathi anju\nநெக்ஸ்ட்\nபாசிப் பருப்பு இரண்டு கிலோ, விலை: நூற்றி அறுபத்தைந்து');
assert.equal(paused.vendorTerm,'ravi stores');
assert.deepEqual(paused.lines,[
    {term:'thovaram paruppu', quantity:0.5, unit:'kg', unitPrice:145},
    {term:'பாசிப் பருப்பு', quantity:2, unit:'kg', unitPrice:165},
]);
assert.deepEqual(parsePurchaseTranscript('Supplier Ravi Stores\n2 kg rice\n₹80 per kg').lines,
    [{term:'rice', quantity:2, unit:'kg', unitPrice:80, priceUnit:'kg'}]);
assert.equal(parsePurchaseTranscript('rice 2 kg\nrate aidy').lines[0].unitPrice,undefined);
assert.equal(parsePurchaseTranscript('rice 2 kg\nrate aidy').lines.length,1);
const ravi = {value:'ravi',name:'Ravi Stores'};
const rai = {value:'rai',name:'Rai Stores'};
const unrelated = {value:'unrelated',name:'Central Bakery'};
assert.deepEqual(vendorSearchTerms('Ruvy Stores'),['stores','ru']);
assert.deepEqual(rankVendorSuggestions('Ruvy Stores',[unrelated,rai,ravi,ravi]),[ravi,rai]);
assert.deepEqual(rankVendorSuggestions('Unknown Vendor',[unrelated,ravi]),[]);
console.log('PASS purchase vendor suggestions, pauses, regional quantities, explicit prices and missing fields');
