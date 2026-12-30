(function () {
    'use strict';
    const unitAliases = {
        kg: 'kg|kgs|kilo|kilos|kilogram|kilograms|கிலோ|கிலோகிராம்|கிலோக்கள்|కిలో|కిలోలు|కేజీ|కేజీలు|ಕಿಲೋ|ಕೆಜಿ|ಕಿಲೋಗ್ರಾಂ|കിലോ|കിലോഗ്രാം|કિલો|કિલોગ્રામ|કીલો|किलो|किलोग्राम|केजी',
        g: 'g|gm|gms|gram|grams|கிராம்|గ్రాము|గ్రాములు|ಗ್ರಾಂ|ಗ್ರಾಮ್|ഗ്രാം|ગ્રામ|ग्राम',
        l: 'l|ltr|liter|liters|litre|litres|லிட்டர்|లీటర్|లీటర్లు|ಲೀಟರ್|ലിറ്റർ|लीटर|लिटर',
        ml: 'ml|milliliter|milliliters|millilitre|millilitres|மில்லி|மில்லிலிட்டர்|మిల్లీలీటర్|ಮಿಲಿಲೀಟರ್|മില്ലി|മില്ലിലിറ്റർ|मिलीलीटर|एमएल',
        each: 'each|no|nos|pc|pcs|piece|pieces|unit|units|item|items|துண்டு|துண்டுகள்|பீஸ்|எண்ணிக்கை|ముక్క|ముక్కలు|పీసులు|ತುಂಡು|ಪೀಸ್|പീസ്|കഷണം|पीस|नग',
        pack: 'pack|packs|packet|packets|பாக்கெட்|பேக்கெட்|பொட்டலம்|ప్యాకెట్|ప్యాకెట్లు|ಪ್ಯಾಕೆಟ್|ಪ್ಯಾಕೆಟ್ಟು|പാക്കറ്റ്|പാക്കറ്റുകൾ|पैकेट|पैकेट्स',
        cup: 'cup|cups|கப்|కప్పు|కప్పులు|ಕಪ್|ಕಪ್ಪು|കപ്പ്|कप',
        bottle: 'bottle|bottles|பாட்டில்|సీసా|బాటిల్|ಬಾಟಲಿ|കുപ്പി|बोतल',
        m: 'm|meter|metre|meters|metres|மீட்டர்|మీటర్|ಮೀಟರ್|മീറ്റർ|मीटर',
        cm: 'cm|centimeter|centimetre|சென்டிமீட்டர்|సెంటీమీటర్|ಸೆಂಟಿಮೀಟರ್|സെന്റിമീറ്റർ|सेंटीमीटर',
    };
    const quantityWords = [
        [0.25, 'quarter|a quarter|கால்|paavu|పావు|ಕಾಲು|കാൽ|पाव'],
        [0.5, 'half|half a|arai|அரை|అర|ಅರ್ಧ|ಅರೆ|അര|आधा|आधी'],
        [0.75, 'three quarters|முக்கால்|ముప్పావు|ಮುಕ್ಕಾಲು|മുക്കാൽ|पौना'],
        [1, 'one|oru|ஒன்று|ஒரு|ஒண்ணு|ఒక|ఒకటి|ಒಂದು|ഒന്ന്|ഒരു|एक'],
        [1.5, 'one and a half|ஒன்றரை|ஒண்ணரை|ఒకటిన్నర|ಒಂದೂವರೆ|ഒന്നര|डेढ़|डेढ़'],
        [2, 'two|rendu|irandu|இரண்டு|ரெண்டு|ரண்டு|రెండు|ಎರಡು|രണ്ട്|രണ്ടു|दो'],
        [2.5, 'two and a half|இரண்டரை|ரெண்டரை|రెండున్నర|ಎರಡೂವರೆ|രണ്ടര|ढाई'],
        [3, 'three|moonu|மூன்று|மூணு|మూడు|ಮೂರು|മൂന്ന്|മൂന്നു|तीन'],
        [4, 'four|நான்கு|நாலு|నాలుగు|ನಾಲ್ಕು|നാല്|നാലു|चार'],
        [5, 'five|ஐந்து|அஞ்சு|ఐదు|ಐದು|അഞ്ച്|അഞ്ചു|पाँच|पांच'],
        [6, 'six|ஆறு|ఆరు|ಆರು|ആറ്|छह'],
        [7, 'seven|ஏழு|ఏడు|ಏಳು|ഏഴ്|सात'],
        [8, 'eight|எட்டு|ఎనిమిది|ಎಂಟು|എട്ട്|आठ'],
        [9, 'nine|ஒன்பது|తొమ్మిది|ಒಂಬತ್ತು|ഒമ്പത്|नौ'],
        [10, 'ten|பத்து|పది|ಹತ್ತು|പത്ത്|दस'],
        [100, 'hundred|நூறு|వంద|ನೂರು|നൂറ്|सौ'],
        [500, 'five hundred|ஐநூறு|ஐந்நூறு|அஞ்சூறு|ఐదు వందలు|ಐನೂರು|അഞ്ഞൂറ്|पाँच सौ|पांच सौ'],
        [1000, 'one thousand|thousand|ஆயிரம்|వెయ్యి|ಸಾವಿರ|ആയിരം|हज़ार|हजार'],
    ];
    const unitLabels = {kg:'kg', g:'g', l:'L', ml:'ml', each:'pieces', pack:'packets', cup:'cups', bottle:'bottles', m:'m', cm:'cm'};
    const catalogUnits = {OTH_ea:'each', OTH_pk:'pack', OTH_pack:'pack', OTH_packet:'pack', WT_kg:'kg', WT_g:'g',
        VLIQ_L:'l', VLIQ_ml:'ml', VLIQ_cup:'cup', OTH_bottle:'bottle', LEN_m:'m', LEN_cm:'cm'};
    const aliases = new Map(Object.entries(unitAliases).flatMap(([unit, names]) => names.split('|').map(name => [name.normalize('NFC'), unit])));
    const quantities = new Map(quantityWords.flatMap(([amount, names]) => names.split('|').map(name => [name.normalize('NFC'), amount])));
    const pattern = names => Array.from(names, word => word.replace(/[.*+?^$\x7B\x7D()|[\]\\]/g, '\\$&'))
        .sort((a,b) => b.length - a.length).join('|');
    const numberPattern = '(?:[0-9]+(?:\\.[0-9]+)?|\\.[0-9]+)(?:\\s*/\\s*[0-9]+)?';
    const spokenQuantity = '(?:' + numberPattern + '|' + pattern(quantities.keys()) + ')';
    const spokenUnit = '(?:' + pattern(aliases.keys()) + ')';
    const front = new RegExp('^(' + spokenQuantity + ')\\s*(' + spokenUnit + ')\\s+(?:of\\s+)?(.+)$', 'u');
    const back = new RegExp('^(.+?)\\s+(' + spokenQuantity + ')\\s*(' + spokenUnit + ')$', 'u');
    const countOnly = new RegExp('^(' + pattern(quantities.keys()) + ')\\s+(.+)$', 'u');
    const countAtEnd = new RegExp('^(.+?)\\s+(' + spokenQuantity + ')$', 'u');
    const fractionGlyphs = {'¼':' 1/4 ', '½':' 1/2 ', '¾':' 3/4 '};
    const colloquialHalf = new RegExp('(^|\\s)(?:அரைக்|அரக்|அர|ara|అரை|అరై|అరే|આરે)(?=\\s*' +
        spokenUnit + '(?=\\s|$|[,.;!?।]))', 'gu');
    const digitStart = '\u0966\u09e6\u0a66\u0ae6\u0b66\u0be6\u0c66\u0ce6\u0d66';
    function asciiDigits(value) {
        return value.replace(/[\u0966-\u096f\u09e6-\u09ef\u0a66-\u0a6f\u0ae6-\u0aef\u0b66-\u0b6f\u0be6-\u0bef\u0c66-\u0c6f\u0ce6-\u0cef\u0d66-\u0d6f]/gu, digit => {
            const code = digit.charCodeAt(0);
            for (const zero of digitStart) {
                const offset = code - zero.charCodeAt(0);
                if (offset >= 0 && offset <= 9) return String(offset);
            }
            return digit;
        });
    }
    // Purchase amounts are often written 1,200 or 1,25,000. A leading zero or a short group (0,500 or 45,50) is a decimal comma.
    const ungroup = text => text.replace(/(?<!\d|\d[.,])[1-9]\d{0,2}(?:,\d{2,3})*,\d{3}(?!\d|,\d)/g, amount => amount.replace(/,/g, ''));
    function parseAmount(value) {
        const text = asciiDigits(String(value).trim()).replace(/,/g, '.');
        const fraction = /^(\d+)\s*\/\s*(\d+)$/.exec(text);
        if (fraction) return Number(fraction[1]) / Number(fraction[2]);
        return quantities.get(text) ?? (/^(?:\d+|\d+\.\d+|\.\d+)$/.test(text) ? Number(text) : NaN);
    }
    function normalizeMeasurements(text) {
        return text.replace(/[¼½¾]/g, mark => fractionGlyphs[mark])
            .replace(/[⁄∕]/g, '/').replace(colloquialHalf, '$1அரை');
    }
    function parseLine(input) {
        const words = normalizeMeasurements(asciiDigits(input.normalize('NFC').toLowerCase()))
            .replace(/(\d),(\d)/g, '$1.$2').replace(/[,;:!?]+/g, ' ')
            .replace(/[.]$/, '').replace(/\s+/g, ' ').trim()
            .replace(/^(?:please|ஒரு நிமிஷம்) +/u, '')
            .replace(/ +(?:please|கொடுங்க|கொடுங்கள்|வேணும்|వ్వండి|ఇవ్వండి|കൊടുക്കൂ|ಕೊಡಿ|दीजिए)$/u, '');
        let match = front.exec(words);
        if (match) return {term:match[3], quantity:parseAmount(match[1]), unit:aliases.get(match[2])};
        match = back.exec(words);
        if (match) return {term:match[1], quantity:parseAmount(match[2]), unit:aliases.get(match[3])};
        match = countOnly.exec(words);
        if (match) return {term:match[2], quantity:parseAmount(match[1]), unit:''};
        match = countAtEnd.exec(words);
        if (match) return {term:match[1], quantity:parseAmount(match[2]), unit:'', wholeTerm:words};
        return {term:words, quantity:null, unit:''};
    }
    const maxRows = 12;
    const maxRecordingSeconds = 20;
    const explicitBreak = /[\r\n;!?।]+|(?<!\d),|,(?!\d)|\.(?=\s)|(?<![\p{L}\p{N}\p{M}])(?:next[ \t]+item|next|அடுத்தது|அடுத்து|తర్వాత|അടുത്തത്|ಮುಂದೆ|ಮುಂದಿನದು|अगला|फिर)(?=\s|$|[.,;!?।])/u;
    const quantityAfterPause = new RegExp('(?:[,.]\\s+|[\\r\\n]+[ \\t]*)(?=' + spokenQuantity +
        '(?:\\s*' + spokenUnit + ')?[ \\t]*(?:$|[,;.!?।\\r\\n]| +next\\b))', 'gu');
    const connector = '(?:and|மற்றும்|அப்புறம்|மற்றுமொரு|మరియు|പിന്നെ|കൂടാതെ|ಮತ್ತು|और)';
    const leadingConnector = new RegExp('^' + connector + '\\s+', 'u');
    const trailingConnector = new RegExp('\\s+' + connector + '$', 'u');
    const amountAndUnit = new RegExp('(?:^|\\s)(' + spokenQuantity + '\\s*' + spokenUnit + ')(?=\\s|$)', 'gu');
    const bareMeasure = new RegExp('^' + spokenQuantity + '\\s*' + spokenUnit + '$', 'u');
    const joiningWords = new RegExp('\\s+' + connector + '\\s+', 'gu');

    function splitMeasuredItems(text) {
        const measures = Array.from(text.matchAll(amountAndUnit), match => {
            const start = match.index + match[0].length - match[1].length;
            return {start, end:start + match[1].length};
        });
        if (measures.length < 2) return [text];
        const prefix = measures[0].start === 0;
        const boundaries = prefix ? measures.slice(1).map(m => m.start) : measures.slice(0, -1).map(m => m.end);
        const ends = [0, ...boundaries, text.length];
        const parts = ends.slice(1).map((end, index) =>
            text.slice(ends[index], end).trim().replace(leadingConnector, '').replace(trailingConnector, ''));
        // A run that mixes quantity positions can yield a measurement without a product.
        // Keep it editable as one line when we cannot identify a complete line on either side.
        return parts.every(part => part && !bareMeasure.test(part) &&
            parseLine(part).quantity !== null) ? parts : [text];
    }
    function splitCountItems(text) {
        for (const match of text.matchAll(joiningWords)) {
            const left = text.slice(0, match.index);
            const right = text.slice(match.index + match[0].length);
            if (parseLine(left).quantity !== null && parseLine(right).quantity !== null) {
                return [left, ...splitCountItems(right)];
            }
        }
        return [text];
    }
    function parseTranscript(transcript) {
        const text = normalizeMeasurements(asciiDigits(transcript.normalize('NFC').toLowerCase()));
        const joined = text.replace(quantityAfterPause, (separator, offset) => {
            const previous = parseLine(text.slice(0, offset).split(explicitBreak).at(-1));
            return previous.term && previous.quantity === null ? ' ' : separator;
        });
        return joined.split(explicitBreak).map(part => part.trim())
            .filter(Boolean).flatMap(part => {
                const segments = splitMeasuredItems(part);
                return segments.length === 1 ? splitCountItems(part) : segments;
            }).map(parseLine);
    }


    const vendorPrefix = /^(?:vendor|supplier|சப்ளையர்|விற்பனையாளர்|సప్లయర్|വിതരണക്കാരൻ|ಸರಬರಾಜುದಾರ|सप्लायर)\s+(.+)$/iu;
    const purchaseRate = /(?:^|\s)(?:at|unit\s+price|price|rate|vilai|விலை|ரேட்|ரேட்டு|ధర|రేటు|വില|ದರ|ಬೆಲೆ|दर|रेट)(?:\s*[:=]\s*|\s+)(?:₹\s*|rs\.?\s*)?(.+)$/iu;
    const priceTens = new Map([
        ['twenty',20],['thirty',30],['forty',40],['fifty',50],['sixty',60],['seventy',70],['eighty',80],['ninety',90],
        ['இருபது',20],['முப்பது',30],['நாற்பது',40],['ஐம்பது',50],['அறுபது',60],['எழுபது',70],['எண்பது',80],
        ['தொண்ணூறு',90],['நூறு',100],['nooru',100],['இருநூறு',200],['முந்நூறு',300],['ஐந்நூறு',500],
        ['இருபத்தைந்து',25],['முப்பத்தைந்து',35],['நாற்பத்தைந்து',45],['ஐம்பத்தைந்து',55],
        ['அறுபத்தைந்து',65],['எழுபத்தைந்து',75],['எண்பத்தைந்து',85],['தொண்ணூற்றைந்து',95]
    ]);
    const tamilPricePrefixes = new Map([
        ['இருபத்து',20],['இருபத்தி',20],['irupathi',20],['முப்பத்து',30],['முப்பத்தி',30],['muppathi',30],
        ['நாற்பத்து',40],['நாற்பத்தி',40],['narpathi',40],['ஐம்பத்து',50],['ஐம்பத்தி',50],['aimpathi',50],
        ['அறுபத்து',60],['அறுபத்தி',60],['arubathi',60],['எழுபத்து',70],['எழுபத்தி',70],['ezhubathi',70],
        ['எண்பத்து',80],['எண்பத்தி',80],['enbathi',80],['தொண்ணூற்று',90],['தொண்ணூற்றி',90],['thonnootri',90],
        ['நூற்று',100],['நூற்றி',100],['nootru',100],['nootri',100],['noothi',100],
        ['இருநூற்று',200],['இருநூற்றி',200],['irunootri',200],
        ['முந்நூற்று',300],['முந்நூற்றி',300],['munnootri',300],['ஐந்நூற்று',500],['ஐந்நூற்றி',500],['ainootri',500]
    ]);
    const tamilPriceOnes = new Map([['onnu',1],['naalu',4],['anju',5],['aaru',6],['ezhu',7],['ettu',8],['onbathu',9]]);
    const prefixedPrice = new RegExp('^(' + pattern(tamilPricePrefixes.keys()) + ')\\s*(.+)$','u');

    function spokenPurchasePrice(input) {
        const text = input.trim().replace(/\s*(?:₹|rs|rupees?|ரூபாய்|ரூபா|రూపాయలు|രൂപ|ರೂಪಾಯಿ|रुपये)$/iu,'');
        const amount = tamilPriceOnes.get(text) ?? parseAmount(text);
        if (Number.isFinite(amount)) return amount;
        const prefixed = prefixedPrice.exec(text);
        if (prefixed) {
            const base = tamilPricePrefixes.get(prefixed[1]);
            const rest = spokenPurchasePrice(prefixed[2]);
            if (Number.isInteger(rest) && rest > 0 && rest < (base < 100 ? 10 : 100)) return base + rest;
        }
        const whole = priceTens.get(text);
        if (whole !== undefined) return whole;
        const tens = /^([a-z]+)[ -]([a-z]+)$/.exec(text);
        if (tens) {
            const first = priceTens.get(tens[1]);
            const second = quantities.get(tens[2]);
            if (first && Number.isInteger(second) && second > 0 && second < 10) return first + second;
        }
        const hundreds = /^([a-z]+) hundred(?: (?:and )?([a-z]+(?:[ -][a-z]+)?))?$/.exec(text);
        if (hundreds) {
            const count = quantities.get(hundreds[1]);
            const remainder = hundreds[2] ? spokenPurchasePrice(hundreds[2]) : 0;
            if (Number.isInteger(count) && count > 0 && count < 10 && remainder >= 0 && remainder < 100) {
                return count * 100 + remainder;
            }
        }
        return NaN;
    }
    const purchaseCurrency = new RegExp('(?:^|\\s)(?:₹\\s*(' + spokenQuantity + ')|(' + spokenQuantity +
        ')\\s*(?:rupees?|ரூபாய்|ரூபா|రూపాయలు|രൂപ|ರೂಪಾಯಿ|रुपये))$','iu');
    const purchasePriceUnit = new RegExp('\\s+(?:per\\s+|/\\s*)(' + spokenUnit + ')$','iu');
    const quantityOnly = new RegExp('^' + spokenQuantity + '(?:\\s*' + spokenUnit + ')?$','u');
    function purchaseParts(parts) {
        const grouped = [];
        for (const part of parts) {
            const prior = grouped.at(-1);
            if (prior && !(purchaseRate.test(prior) || purchaseCurrency.test(prior))) {
                const priorItem = parseLine(prior);
                const unit = purchasePriceUnit.exec(part);
                const amount = unit ? part.slice(0,unit.index) : part;
                const standalonePrice = (purchaseRate.exec(amount) || purchaseCurrency.exec(amount))?.index === 0;
                if (priorItem.term && (standalonePrice || (priorItem.quantity === null && quantityOnly.test(part)))) {
                    grouped[grouped.length - 1] += ' ' + part;
                    continue;
                }
            }
            grouped.push(part);
        }
        return grouped;
    }
    function parsePurchaseTranscript(transcript) {
        const segments = ungroup(normalizeMeasurements(asciiDigits(transcript.normalize('NFC').toLowerCase())))
            .replace(/\b(?:rs|inr)\.\s+/giu,'rs ')
            .replace(/(?<![\p{L}\p{N}\p{M}])(?:நெக்ஸ்ட்|நெக்ஸ்டு|నెక్స్ట్)(?![\p{L}\p{N}\p{M}])/gu,';')
            .split(explicitBreak).map(part => part.trim()).filter(Boolean);
        const supplier = vendorPrefix.exec(segments[0] || '');
        if (supplier) segments.shift();
        const lines = purchaseParts(segments).flatMap(part => {
            const rateUnit = purchasePriceUnit.exec(part);
            const withPrice = rateUnit ? part.slice(0,rateUnit.index) : part;
            const price = purchaseRate.exec(withPrice) || purchaseCurrency.exec(withPrice);
            if (!price || price.index === 0) return parseTranscript(part);
            const items = parseTranscript(withPrice.slice(0,price.index).trim());
            const amount = spokenPurchasePrice(price[1] || price[2]);
            if (!Number.isFinite(amount) && items.every(item => item.quantity === null)) return parseTranscript(part);
            // A price from an ambiguous group must not be attached to a different item.
            if (items.length === 1 && Number.isFinite(amount) && amount >= 0) {
                items[0].unitPrice = amount;
                if (rateUnit) items[0].priceUnit = aliases.get(rateUnit[1]);
            }
            return items;
        });
        return {vendorTerm:supplier?.[1].replace(/[.,:]+$/u,'') || '', lines};
    }

    function vendorSearchTerms(term) {
        const words = term.toLowerCase().normalize('NFC').match(/[\p{L}\p{M}\p{N}]+/gu) || [];
        if (!words.length) return [];
        const first = words[0];
        const alternatives = words.length > 1 ? [words.slice(1).join(' ')] : [];
        if (/^[a-z]{4,}$/.test(first)) alternatives.push(first.slice(0,2));
        return [...new Set(alternatives)].filter(word => word.length >= 2 && word !== term.toLowerCase());
    }

    const vendorNameKey = value => String(value || '').normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu,'');
    function rankVendorSuggestions(term, results) {
        const query = vendorNameKey(term);
        const distance = (candidate) => {
            const name = vendorNameKey(candidate);
            const row = Array.from({length:name.length + 1},(_,index) => index);
            for (let i=0;i<query.length;i++) {
                let diagonal = row[0];
                row[0] = i+1;
                for (let j=0;j<name.length;j++) {
                    const previous = row[j+1];
                    row[j+1] = Math.min(previous+1,row[j]+1,diagonal+Number(query[i]!==name[j]));
                    diagonal = previous;
                }
            }
            return row.at(-1);
        };
        return [...new Map(results.map(vendor => [vendor.value,vendor])).values()]
            .map(vendor => ({vendor, distance:distance(vendor.name)}))
            .filter(match => match.distance <= Math.max(1,Math.floor(query.length * 0.32)))
            .sort((first,second) => first.distance-second.distance || first.vendor.name.localeCompare(second.vendor.name))
            .slice(0,6).map(match => match.vendor);
    }

    function cartQuantity(amount, unit, catalogUnit, precision = 3, limit = 100000) {
        const target = catalogUnits[catalogUnit];
        if (!Number.isFinite(amount) || amount <= 0 || amount > limit) return null;
        const conversions = {'g/kg':0.001, 'kg/g':1000, 'ml/l':0.001, 'l/ml':1000, 'cm/m':0.01, 'm/cm':100};
        const ratio = !unit || unit === target ? 1 : conversions[unit + '/' + target];
        const quantity = Number((amount * ratio).toFixed(9));
        if (!(quantity > 0 && quantity <= limit) || Number(quantity.toFixed(precision)) !== quantity) return null;
        if (['each','pack','cup','bottle'].includes(target) && !Number.isInteger(quantity)) return null;
        return quantity;
    }


    function closestProduct(products) {
        const ordered = Array.from(products).filter(p => Number.isFinite(p.voiceScore))
            .sort((a,b) => b.voiceScore - a.voiceScore);
        const [best, runnerUp] = ordered;
        if (!best || best.voiceScore < 0.80 || (runnerUp && best.voiceScore - runnerUp.voiceScore < 0.07)) return null;
        return best;
    }

    if (typeof module === 'object' && module.exports) {
        module.exports = {parseLine, parseTranscript, parsePurchaseTranscript, cartQuantity, closestProduct, vendorSearchTerms, rankVendorSuggestions};
        return;
    }
    const previousVoice = window.ZenithVoiceBilling;
    if (previousVoice?.open) return;
    window.ZenithVoiceBilling = {open:openVoiceSearch};
    let activeDialog;

    async function encodeWave(recording, signal) {
        const decoder = new AudioContext();
        try {
            const audio = await decoder.decodeAudioData(await recording.arrayBuffer());
            signal.throwIfAborted();
            const rate = 16000;
            const frames = Math.min(rate * maxRecordingSeconds, Math.floor(audio.duration * rate));
            if (frames < rate / 4) throw new Error('Say the items before stopping.');
            const offline = new OfflineAudioContext(1, frames, rate);
            const source = offline.createBufferSource();
            source.buffer = audio;
            source.connect(offline.destination);
            source.start();
            const samples = (await offline.startRendering()).getChannelData(0);
            const wav = new ArrayBuffer(44 + samples.length * 2);
            const view = new DataView(wav);
            const tag = (offset, value) => {
                for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i));
            };
            tag(0, 'RIFF'); view.setUint32(4, wav.byteLength - 8, true); tag(8, 'WAVE'); tag(12, 'fmt ');
            view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
            view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true);
            view.setUint16(32, 2, true); view.setUint16(34, 16, true);
            tag(36, 'data'); view.setUint32(40, samples.length * 2, true);
            for (let i = 0; i < samples.length; i++) {
                const sample = Math.max(-1, Math.min(1, samples[i]));
                view.setInt16(44 + i * 2, sample * (sample < 0 ? 32768 : 32767), true);
            }
            const bytes = new Uint8Array(wav);
            let binary = '';
            for (let i = 0; i < bytes.length; i += 8192) {
                binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
            }
            return btoa(binary);
        } finally {
            await decoder.close();
        }
    }

    function openVoiceSearch(trigger) {
        if (activeDialog) return;
        const search = document.getElementById(trigger.dataset.searchId);
        if (!search || search.disabled) return;
        const purchase = trigger.dataset.voicePurchase === 'true';
        const title = purchase ? 'Voice purchase entry' : 'Voice billing';
        const destination = purchase ? 'purchase' : 'bill';
        const prompt = purchase
            ? 'Say the product, quantity, and unit price. Say “next” between items. Example: rice 2 kg rate 80.'
            : 'Say each product, quantity and unit. Pause or say “next” between items.';
        const entryForm = purchase ? search.form : null;
        const dialog = document.createElement('dialog');
        dialog.className = 'z-voice-dialog' + (purchase ? ' z-voice-purchase' : '');
        dialog.setAttribute('aria-labelledby', 'z-voice-title');
        dialog.innerHTML = '<div class="z-voice-heading"><h2 id="z-voice-title">' + title + '</h2>'
            + '<button type="button" data-voice-close aria-label="Close ' + title.toLowerCase() + '">×</button></div>'
            + '<div class="z-voice-recording"><button type="button" data-voice-record>Record</button>'
            + '<span aria-live="polite" data-voice-status>' + prompt + '</span></div>'
            + '<label for="z-voice-transcript">Transcript</label><div class="z-voice-transcript">'
            + '<textarea id="z-voice-transcript" maxlength="900" rows="2"></textarea>'
            + '<button type="button" data-voice-parse disabled>Update items</button></div>'
            + (purchase ? '<div class="z-voice-vendor"><label>Find vendor<input data-voice-vendor-term maxlength="100" autocomplete="off"/></label>'
                + '<label>Vendor<select data-voice-vendor><option value="">Choose a vendor</option></select></label></div>'
                + '<p class="z-voice-vendor-note" data-voice-vendor-note role="status">You can start with “supplier” and the name, then say “next”.</p>' : '')
            + '<div class="z-voice-items" data-voice-items></div>'
            + '<div class="z-voice-actions"><button type="button" data-voice-new>Add a row</button>'
            + '<span data-voice-count aria-live="polite"></span>'
            + '<button type="button" data-voice-add disabled>Add to bill</button></div>'
            + '<p class="z-voice-message" role="status" data-voice-message></p>';
        (document.fullscreenElement || document.body).appendChild(dialog);
        activeDialog = dialog;
        dialog.showModal();
        const status = dialog.querySelector('[data-voice-status]');
        const transcript = dialog.querySelector('#z-voice-transcript');
        const record = dialog.querySelector('[data-voice-record]');
        const parse = dialog.querySelector('[data-voice-parse]');
        const rows = dialog.querySelector('[data-voice-items]');
        const addRow = dialog.querySelector('[data-voice-new]');
        const count = dialog.querySelector('[data-voice-count]');
        const add = dialog.querySelector('[data-voice-add]');
        const closeButton = dialog.querySelector('[data-voice-close]');
        const message = dialog.querySelector('[data-voice-message]');
        const lifetime = new AbortController();
        const vendorTerm = dialog.querySelector('[data-voice-vendor-term]');
        const vendor = dialog.querySelector('[data-voice-vendor]');
        const vendorNote = dialog.querySelector('[data-voice-vendor-note]');
        const currentVendor = entryForm?.elements.vendorPartyId.value
            ? {value:entryForm.elements.vendorPartyId.value, name:entryForm.querySelector('.dp-vendor').value} : null;
        const vendors = new Map();
        let vendorTimer, vendorRequest;
        if (currentVendor) {
            vendorTerm.value = currentVendor.name;
            vendor.add(new Option(currentVendor.name,currentVendor.value,true,true));
            vendors.set(currentVendor.value,currentVendor);
        }
        const mode = () => trigger.dataset.salesMode === 'pos'
            ? document.getElementById('cartInlineAddForm')?.elements.salesModeId.value
            : document.getElementById(trigger.dataset.salesMode)?.value;
        let recorder, stream, timer;
        let recording = false, adding = false, uncertain = false, reviewedTranscript = '';
        const items = [];
        const stopMic = () => {
            clearTimeout(timer);
            stream?.getTracks().forEach(track => track.stop());
            stream = undefined;
        };
        const observer = new MutationObserver(() => { if (!trigger.isConnected) close(false); });
        observer.observe(document.body, {childList:true, subtree:true});
        function close(restoreFocus) {
            if (lifetime.signal.aborted || (adding && restoreFocus)) return;
            lifetime.abort();
            items.forEach(cancelLookup);
            observer.disconnect();
            if (recorder?.state === 'recording') recorder.stop();
            stopMic();
            dialog.close();
            dialog.remove();
            activeDialog = null;
            if (restoreFocus && trigger.isConnected) trigger.focus();
        }
        function cancelLookup(item) {
            clearTimeout(item.timer);
            item.request?.abort();
        }
        function queueVendorLookup() {
            clearTimeout(vendorTimer);
            vendorRequest?.abort();
            const term = vendorTerm.value.trim();
            vendors.clear();
            vendor.replaceChildren(new Option('Choose a vendor',''));
            vendorNote.textContent = term ? 'Finding vendors…' : 'Enter the vendor name.';
            refreshActions();
            if (!term) return;

            vendorTimer = setTimeout(async () => {
                const request = vendorRequest = new AbortController();
                try {
                    const signal = AbortSignal.any([request.signal,lifetime.signal,AbortSignal.timeout(6000)]);
                    const lookup = async value => {
                        const url = new URL(trigger.dataset.vendorSearchUrl,location.origin);
                        url.searchParams.set('term',value);
                        const response = await fetch(url,{signal});
                        const matches = await response.json();
                        if (!response.ok || !Array.isArray(matches)) throw new Error();
                        return matches;
                    };
                    const direct = await lookup(term);
                    const suggested = direct.length === 0;
                    const matches = suggested ? rankVendorSuggestions(term,
                        (await Promise.all(vendorSearchTerms(term).map(lookup))).flat()) : direct;
                    if (signal.aborted) return;
                    for (const match of matches) {
                        vendors.set(match.value,match);
                        vendor.add(new Option(match.name + (match.detail ? ' · ' + match.detail : ''),match.value));
                    }
                    const exact = direct.filter(match => vendorNameKey(match.name) === vendorNameKey(term));
                    if (exact.length === 1) vendor.value = exact[0].value;
                    vendorNote.textContent = !matches.length ? 'Vendor not found. Try the saved name.'
                        : vendor.value ? '' : suggested ? 'Possible matches. Choose the vendor to confirm.' : 'Choose the correct vendor.';
                } catch {
                    if (request.signal.aborted || lifetime.signal.aborted) return;
                    vendorNote.textContent = 'Vendor lookup failed. Edit the name to try again.';
                }
                refreshActions();
            },140);
        }
        const normalized = value => String(value || '').normalize('NFC').toLowerCase().trim().replace(/\s+/g,' ');
        function checkedLine(item) {
            const product = item.matches.get(item.product.value);
            if (!product || item.mode !== mode() || item.searching) return null;
            const quantity = purchase
                ? cartQuantity(parseAmount(ungroup(asciiDigits(item.quantity.value.trim()))), item.unit.value, product.unitId, 6, 9999999)
                : cartQuantity(parseAmount(item.quantity.value), item.unit.value, product.unitId);
            if (quantity === null) return null;
            const line = {product, quantity, unitLabel:unitLabels[catalogUnits[product.unitId]] || product.unitId};
            if (purchase) {
                const price = ungroup(asciiDigits(item.unitPrice.value.trim())).replace(',','.');
                if (!/^(?:\d{1,12}(?:\.\d{1,6})?|\.\d{1,6})$/.test(price)) return null;
                line.unitPrice = Number(price);
            }
            return line;
        }
        function refreshActions() {
            const busy = recording || adding || uncertain;
            const dirty = transcript.value !== reviewedTranscript;
            const ready = items.filter(checkedLine).length;
            count.textContent = items.length ? ready + ' of ' + items.length + ' ready' : '';
            add.disabled = busy || dirty || !items.length || ready !== items.length || (purchase && !vendors.has(vendor.value));
            add.textContent = items.length > 1 ? 'Add ' + items.length + ' items to ' + destination : 'Add to ' + destination;
            if (purchase) vendor.disabled = vendorTerm.disabled = busy;
            parse.disabled = busy || !dirty;
            addRow.disabled = busy || items.length >= maxRows;
            closeButton.disabled = adding;
            transcript.readOnly = busy;
            for (const item of items) item.fieldset.disabled = busy;
        }
        function paintRow(item) {
            const product = item.matches.get(item.product.value);
            const unit = unitLabels[catalogUnits[product?.unitId]] || product?.unitId || '';
            if (purchase && item.priceUnit && !item.priceEdited) {
                const inStockUnits = product && cartQuantity(1,item.priceUnit,product.unitId,6,9999999);
                item.unitPrice.value = inStockUnits ? String(Number((item.spokenPrice / inStockUnits).toFixed(6))) : '';
            }
            const ready = checkedLine(item);
            item.review.textContent = item.searching ? 'Finding products…'
                : item.error || (ready ? (item.closest === product.id ? 'Closest match. ' : '') + 'Adds ' + ready.quantity + ' ' + ready.unitLabel + ' of ' + product.name + '.'
                    + (purchase ? ' Unit price ' + ready.unitPrice + ' per ' + unit + '.' : '')
                : product && item.mode !== mode() ? 'Search again after changing sales mode.'
                : product && !item.quantity.value.trim() ? (item.closest ? 'Closest match. Enter the quantity.' : 'Enter the quantity.')
                : product && purchase && cartQuantity(parseAmount(ungroup(asciiDigits(item.quantity.value.trim()))),item.unit.value,product.unitId,6,9999999) !== null
                    ? 'Enter a unit price per ' + unit + '.'
                : product ? 'Use a valid quantity in ' + unit + ' for this product.'
                : item.matches.size ? 'Choose the catalog product.' : '');
            refreshActions();
        }
        function queueLookup(item) {
            cancelLookup(item);
            const entered = item.term.value.trim();
            item.error = '';
            item.closest = '';
            item.matches.clear();
            item.product.replaceChildren(new Option('Choose a product', ''));
            item.searching = !!entered;
            paintRow(item);
            if (entered) item.timer = setTimeout(() => findProducts(item, entered), 140);
        }
        async function findProducts(item, entered) {
            const request = item.request = new AbortController();
            const searchMode = mode();
            try {
                const signal = AbortSignal.any([request.signal,lifetime.signal,AbortSignal.timeout(6000)]);
                const url = new URL(trigger.dataset.searchUrl,location.origin);
                if (purchase) url.searchParams.set('term',entered);
                const response = await fetch(url, purchase ? {signal} : {
                    method:'POST', signal,
                    body:new URLSearchParams({
                        term:entered, sessionId:trigger.dataset.session,
                        moquiSessionToken:trigger.dataset.token, salesModeId:searchMode || '', voiceLookup:'Y'
                    })
                });
                const data = await response.json();
                const products = Array.isArray(data) ? data : data.success && data.products;
                if (!response.ok || !Array.isArray(products)) throw new Error('Product lookup failed');
                if (request.signal.aborted || item.term.value.trim() !== entered) return;
                item.mode = searchMode;
                for (const row of products) {
                    const product = purchase ? {...row,id:row.value} : Array.isArray(data)
                        ? {id:row.productId, name:row.productName, code:row.pseudoId, printName:row.printName, price:row.mrpAmount,
                            pricePending:row.pricePending, requiresVariant:row.variantCount != null, unitId:row.unitId, voiceScore:row.voiceScore}
                        : row;
                    if (!product.unitId || (!purchase && (product.requiresVariant || product.pricePending || product.price == null))) continue;
                    item.matches.set(product.id, product);
                    item.product.add(new Option(product.name + (product.code ? ' · ' + product.code : ''), product.id));
                }
                const options = Array.from(item.matches.values());
                const exactFor = text => options.filter(product =>
                    [product.id, product.code, product.name, product.printName].some(value => normalized(value) === normalized(text)));
                const whole = item.wholeTerm ? exactFor(item.wholeTerm) : [];
                const exact = exactFor(entered);
                if (whole.length === 1) {
                    item.product.value = whole[0].id;
                    item.term.value = item.wholeTerm;
                    if (!item.quantityEdited) item.quantity.value = '';
                } else if (exact.length === 1) {
                    item.product.value = exact[0].id;
                } else if (exact.length === 0) {
                    const best = closestProduct(options);
                    if (best) {
                        item.product.value = best.id;
                        item.closest = best.id;
                    }
                }
                if (!item.matches.size) item.error = purchase ? 'No stock-tracked match. Try the product name or SKU.' : 'No billable match. Try the product name or SKU.';
            } catch {
                if (request.signal.aborted || lifetime.signal.aborted) return;
                item.error = 'Product search is unavailable. Edit the product name to retry.';
            }
            item.searching = false;
            paintRow(item);
        }
        function appendRow(line = {}) {
            const fieldset = document.createElement('fieldset');
            fieldset.className = 'z-voice-item';
            fieldset.innerHTML = '<legend></legend><div class="z-voice-fields">'
                + '<label class="z-voice-product-search">Find product<input data-voice-term maxlength="100" autocomplete="off"/></label>'
                + '<label class="z-voice-product-pick">Matching product<select data-voice-product><option value="">Choose a product</option></select></label>'
                + '<label>Quantity<input data-voice-quantity inputmode="decimal" autocomplete="off" maxlength="16"/></label>'
                + '<label>Unit<select data-voice-unit><option value="">Product unit</option></select></label>'
                + (purchase ? '<label class="z-voice-price">Unit price<input data-voice-price inputmode="decimal" autocomplete="off" maxlength="20"/></label>' : '')
                + '</div>'
                + '<div class="z-voice-item-footer"><p aria-live="polite" data-voice-review></p>'
                + '<button type="button" data-voice-remove>Remove</button></div>';
            const get = key => fieldset.querySelector('[data-voice-' + key + ']');
            const item = {fieldset, term:get('term'), product:get('product'), quantity:get('quantity'), wholeTerm:line.wholeTerm, quantityEdited:false,
                unit:get('unit'), unitPrice:get('price'), priceUnit:line.priceUnit,
                spokenPrice:line.unitPrice, priceEdited:false, review:get('review'), matches:new Map()};
            item.term.value = line.term || '';
            item.quantity.value = Number.isFinite(line.quantity) ? String(line.quantity) : '';
            for (const [id, label] of Object.entries(unitLabels)) item.unit.add(new Option(label, id));
            item.unit.value = line.unit || '';
            if (purchase) {
                item.unitPrice.value = !line.priceUnit && Number.isFinite(line.unitPrice) ? String(line.unitPrice) : '';
                item.unitPrice.addEventListener('input',() => { item.priceEdited = true; paintRow(item); });
            }
            item.term.addEventListener('input', () => { item.wholeTerm = ''; queueLookup(item); });
            item.quantity.addEventListener('input', () => { item.quantityEdited = true; paintRow(item); });
            item.unit.addEventListener('change', () => paintRow(item));
            item.product.addEventListener('change', () => { item.closest = ''; paintRow(item); });
            get('remove').addEventListener('click', () => {
                const index = items.indexOf(item);
                cancelLookup(item);
                items.splice(index, 1);
                fieldset.remove();
                numberRows();
                (items[index] || items[index - 1])?.term.focus();
                if (!items.length) addRow.focus();
                refreshActions();
            });
            items.push(item);
            rows.append(fieldset);
            numberRows();
            queueLookup(item);
            return item;
        }
        function numberRows() {
            items.forEach((item, i) => {
                item.fieldset.querySelector('legend').textContent = 'Item ' + (i + 1);
                item.fieldset.querySelector('[data-voice-remove]').setAttribute('aria-label','Remove item ' + (i + 1));
            });
        }
        function fillFromTranscript() {
            const purchaseDraft = purchase ? parsePurchaseTranscript(transcript.value) : null;
            const parsed = purchase ? purchaseDraft.lines : parseTranscript(transcript.value);
            if (parsed.length > maxRows) {
                message.textContent = 'Review up to ' + maxRows + ' items at a time. Shorten the transcript and update the review.';
                refreshActions();
                return;
            }
            items.splice(0).forEach(cancelLookup);
            rows.replaceChildren();
            reviewedTranscript = transcript.value;
            if (purchaseDraft?.vendorTerm) {
                vendorTerm.value = purchaseDraft.vendorTerm;
                queueVendorLookup();
            }
            message.textContent = '';
            parsed.forEach(appendRow);
            refreshActions();
            if (!recording) focusVoiceReview();
        }
        function focusVoiceReview() {
            const missing = items.find(item => item.term.value.trim() && !item.quantity.value.trim());
            const missingPrice = purchase && items.find(item => !item.unitPrice.value.trim());
            if (purchase && !vendor.value) vendorTerm.focus();
            else if (missing) missing.quantity.focus();
            else if (missingPrice) missingPrice.unitPrice.focus();
            else if (items.length) items[0].product.focus();
            else transcript.focus();
        }
        function recordState(active) {
            recording = active;
            refreshActions();
        }

        window.addEventListener('pagehide', () => close(false), {signal:lifetime.signal});
        dialog.addEventListener('cancel', event => { event.preventDefault(); close(true); });
        dialog.addEventListener('keydown', event => { event.stopPropagation(); });
        closeButton.addEventListener('click', () => close(true));
        transcript.addEventListener('input', () => {
            message.textContent = transcript.value !== reviewedTranscript ? 'Select Update items to review the edited transcript.' : '';
            refreshActions();
        });
        if (purchase) {
            vendorTerm.addEventListener('input',queueVendorLookup);
            vendor.addEventListener('change',() => {
                if (vendor.value) vendorNote.textContent = '';
                refreshActions();
            });
            lifetime.signal.addEventListener('abort',() => {
                clearTimeout(vendorTimer);
                vendorRequest?.abort();
            },{once:true});
        }
        parse.addEventListener('click', fillFromTranscript);
        addRow.addEventListener('click', () => appendRow().term.focus());
        add.addEventListener('click', async () => {
            refreshActions();
            if (add.disabled || !search.isConnected || search.disabled) return;
            const detail = {lines:items.map(checkedLine), session:trigger.dataset.session, mode:mode()};
            if (purchase) detail.vendor = vendors.get(vendor.value);
            adding = true;
            record.disabled = true;
            message.textContent = 'Adding items…';
            refreshActions();
            search.dispatchEvent(new CustomEvent(purchase ? 'zenith:voice-purchase-add' : 'zenith:voice-add', {detail}));
            try {
                const result = await detail.completion;
                if (result?.success) {
                    adding = false;
                    close(true);
                    return;
                }
                uncertain = !!result?.uncertain;
                message.textContent = result?.error || (purchase ? 'The purchase entry is unavailable. Try again.' : 'The cart is unavailable. Try again.');
            } catch {
                uncertain = true;
                message.textContent = 'Could not confirm the add. Close this review and check the ' + destination + ' before adding again.';
            } finally {
                adding = false;
                record.disabled = uncertain || !supported;
                refreshActions();
            }
        });



        const supported = navigator.mediaDevices?.getUserMedia && window.MediaRecorder &&
            window.AudioContext && window.OfflineAudioContext;
        if (!supported) {
            record.disabled = true;
            status.textContent = 'Microphone access needs HTTPS or localhost. You can still type the items.';
        }
        (supported ? record : transcript).focus();
        record.addEventListener('click', async () => {
            if (recorder?.state === 'recording') {
                recorder.stop();
                return;
            }
            record.disabled = true;
            recordState(true);
            status.textContent = 'Waiting for microphone permission…';
            try {
                const microphone = await navigator.mediaDevices.getUserMedia({audio:true});
                if (lifetime.signal.aborted) {
                    microphone.getTracks().forEach(track => track.stop());
                    return;
                }
                stream = microphone;
                const chunks = [];
                recorder = new MediaRecorder(stream);
                recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
                recorder.onerror = () => {
                    stopMic();
                    if (!lifetime.signal.aborted) status.textContent = 'Microphone recording stopped. Try again.';
                };
                recorder.onstop = async () => {
                    stopMic();
                    if (lifetime.signal.aborted) return;
                    record.disabled = true;
                    record.textContent = 'Record again';
                    status.textContent = 'Transcribing…';
                    let reviewed = false;
                    try {
                        const audio = new Blob(chunks, {type:recorder.mimeType});
                        if (!audio.size || audio.size > 4_000_000) throw new Error('Record a short list of items and try again.');
                        const voiceAudio = await encodeWave(audio, lifetime.signal);
                        const response = await fetch(trigger.dataset.url, {
                            method:'POST',
                            signal:AbortSignal.any([lifetime.signal, AbortSignal.timeout(30000)]),
                            headers:{'Content-Type':'application/json'},
                            body:JSON.stringify({
                                moquiSessionToken:trigger.dataset.token,
                                sessionId:trigger.dataset.session,
                                voiceAudio
                            })
                        });
                        const result = await response.json().catch(() => null);
                        if (!response.ok || !result?.success) {
                            throw new Error(result?.error || 'Voice search is unavailable. Type the items instead.');
                        }
                        transcript.value = result.text || '';
                        fillFromTranscript();
                        status.textContent = transcript.value
                            ? 'Review each item before adding.'
                            : 'No speech recognized. Try again or add a row.';
                        reviewed = true;
                    } catch (error) {
                        if (!lifetime.signal.aborted) status.textContent = error instanceof Error && error.message
                            ? error.message : 'Voice search is unavailable. Try typing the items.';
                    } finally {
                        if (!lifetime.signal.aborted) {
                            record.disabled = false;
                            recordState(false);
                            if (reviewed) focusVoiceReview();
                        }
                    }
                };
                recorder.start();
                timer = setTimeout(() => { if (recorder.state === 'recording') recorder.stop(); }, maxRecordingSeconds * 1000);
                status.textContent = 'Listening…';
                record.textContent = 'Stop recording';
                record.disabled = false;
            } catch (error) {
                stopMic();
                if (lifetime.signal.aborted) return;
                record.disabled = false;
                recordState(false);
                status.textContent = error.name === 'NotAllowedError'
                    ? 'Microphone permission was denied. You can type the items here.'
                    : 'Could not open the microphone. Type the items or try again.';
            }
        });
    }
    if (!previousVoice) document.addEventListener('click', event => {
        const trigger = event.target.closest?.('[data-voice-billing]');
        if (trigger) openVoiceSearch(trigger);
    });
})();
