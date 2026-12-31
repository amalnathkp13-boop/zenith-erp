import java.text.Normalizer

// The caller authorizes the organization before invoking this voice-only search.
def input = voiceProductTerm.toString().trim().take(100)
def consonants = [
    'க':'k','ங':'ng','ச':'s','ஞ':'ny','ட':'t','ண':'n','த':'th','ந':'n','ப':'p',
    'ம':'m','ய':'y','ர':'r','ல':'l','வ':'v','ழ':'zh','ள':'l','ற':'r','ன':'n',
    'ஜ':'j','ஶ':'sh','ஷ':'sh','ஸ':'s','ஹ':'h',
    'ക':'k','ഖ':'kh','ഗ':'g','ഘ':'gh','ങ':'ng','ച':'ch','ഛ':'ch','ജ':'j','ഝ':'jh','ഞ':'ny',
    'ട':'t','ഠ':'th','ഡ':'d','ഢ':'dh','ണ':'n','ത':'th','ഥ':'th','ദ':'d','ധ':'dh','ന':'n',
    'പ':'p','ഫ':'ph','ബ':'b','ഭ':'bh','മ':'m','യ':'y','ര':'r','ല':'l','വ':'v','ശ':'sh',
    'ഷ':'sh','സ':'s','ഹ':'h','ള':'l','ഴ':'zh','റ':'r'
]
def vowels = [
    'அ':'a','ஆ':'aa','இ':'i','ஈ':'ii','உ':'u','ஊ':'uu','எ':'e','ஏ':'ee',
    'ஐ':'ai','ஒ':'o','ஓ':'oo','ஔ':'au','ா':'aa','ி':'i','ீ':'ii','ு':'u',
    'ூ':'uu','ெ':'e','ே':'ee','ை':'ai','ொ':'o','ோ':'oo','ௌ':'au','்':'',
    'അ':'a','ആ':'aa','ഇ':'i','ഈ':'ii','ഉ':'u','ഊ':'uu','ഋ':'ri','എ':'e','ഏ':'ee',
    'ഐ':'ai','ഒ':'o','ഓ':'oo','ഔ':'au','ാ':'aa','ി':'i','ീ':'ii','ു':'u','ൂ':'uu',
    'ൃ':'ri','െ':'e','േ':'ee','ൈ':'ai','ൊ':'o','ോ':'oo','ൌ':'au','ൗ':'au','്':'',
    'ം':'m','ൺ':'n','ൻ':'n','ർ':'r','ൽ':'l','ൾ':'l','ൿ':'k'
]
def normalize = { String text ->
    Normalizer.normalize(text ?: '', Normalizer.Form.NFC).toLowerCase(Locale.ROOT)
        .replaceAll(/[^\p{L}\p{N}\p{M}]/, '')
}
def soundsLike = { String key ->
    // The Indic blocks share positions for these consonants and vowel signs.
    key=key.replaceAll(/[\u0900-\u097F\u0A80-\u0AFF\u0C00-\u0CFF]/) { String letter ->
        int code=letter.charAt(0)
        String peer=String.valueOf((char)(0x0D00 + (code & 0x7F)))
        consonants.containsKey(peer) || vowels.containsKey(peer) ? peer : letter
    }
    def roman = new StringBuilder()
    for (int i=0; i<key.length(); i++) {
        String chr=key.substring(i,i+1)
        String base=consonants[chr]
        if (base) {
            String next=i+1<key.length() ? key.substring(i+1,i+2) : ''
            if (vowels.containsKey(next) && next ==~ /[ாிீுூெேைொோௌ்ാിീുൂൃെേൈൊോൌൗ്]/) {
                roman.append(base).append(vowels[next])
                i++
            } else roman.append(base).append('a')
        } else roman.append(vowels.get(chr,chr))
    }
    Normalizer.normalize(roman.toString(),Normalizer.Form.NFD).replaceAll(/\p{M}/,'')
        .replaceAll(/zh/,'l').replaceAll(/(?:th|dh|d)/,'t').replaceAll(/b/,'p')
        .replaceAll(/c(?=[ie])/,'s').replaceAll(/c/,'k')
        .replaceAll(/([a-z])\1+/,'$1')
}
def distance = { String left, String right, int max ->
    if (Math.abs(left.length()-right.length())>max) return max+1
    int[] previous=new int[right.length()+1]
    int[] current=new int[right.length()+1]
    for (int j=0;j<=right.length();j++) previous[j]=j
    for (int i=1;i<=left.length();i++) {
        current[0]=i
        int low=i
        for (int j=1;j<=right.length();j++) {
            int replacement=left.charAt(i-1)==right.charAt(j-1) ? 0 : 1
            current[j]=Math.min(Math.min(current[j-1]+1,previous[j]+1),previous[j-1]+replacement)
            low=Math.min(low,current[j])
        }
        if (low>max) return max+1
        int[] swap=previous
        previous=current
        current=swap
    }
    previous[right.length()]
}
def query=normalize(input)
if (!query || query ==~ /[0-9]+/) return []
// Speech recognition can spell the sound or write the local word for tea.
def teaNames=['t','ti','tee','tea','டீ','டி','தேநீர்','தேனீர்','టీ','టే',
    'ടീ','ടി','ചായ','ಟೀ','ಚಹಾ','टी','चाय'] as Set
def phoneticQuery=soundsLike(query)
// The recognizer can write a Tamil item in Gujarati and drop unstressed vowels.
def gujaratiQuery=query =~ /[\u0A80-\u0AFF]/
def consonantQuery=gujaratiQuery.find() ? phoneticQuery.replaceAll(/[aeiou]/,'') : ''
def teaQuery=teaNames.contains(query) || phoneticQuery=='ti'
def similarity = { String left, String right, BigDecimal scale ->
    if (!left || !right) return 0G
    if (left==right) return scale
    int length=Math.max(left.length(),right.length())
    if (Math.min(left.length(),right.length())>=4) {
        int max=length>=9 ? 2 : 1
        int edits=distance(left,right,max)
        if (edits<=max) return scale * (1G - (edits as BigDecimal)/length)
    }
    left.length()>=3 && right.contains(left) ? 0.65G : 0G
}
def results=[]
def productFind=ec.entity.find('mantle.product.Product')
    .condition([ownerPartyId:voiceProductOrganization, productTypeEnumId:'PtAsset'])
if (voicePurchaseProducts) {
    productFind.condition('inventoryTracked','Y')
    def cf = ec.entity.conditionFactory
    def EC = org.moqui.entity.EntityCondition
    productFind.condition(cf.makeCondition([cf.makeCondition('enableSerialTracking',EC.EQUALS,null),
        cf.makeCondition('enableSerialTracking',EC.NOT_EQUAL,'Y')],EC.OR))
} else {
    productFind.conditionDate('salesIntroductionDate','salesDiscontinuationDate',ec.user.nowTimestamp)
}
def catalog=productFind.selectFields(['productId','pseudoId','productName','printName','amountUomId']).iterator()
try {
    def product
    while ((product=catalog.next()) != null) {
        def score=[product.productId,product.pseudoId].any { normalize(it?.toString())==query } ? 1G : 0G
        if (score<1G) {
            for (def name in [product.productName, product.printName].findAll().unique()) {
                def key=normalize(name.toString().take(100))
                score=[score,similarity(query,key,1G)].max()
                if (score==1G) break
                if (phoneticQuery.length()>=2 || teaQuery) {
                    def phoneticName=soundsLike(key)
                    if (teaQuery && (teaNames.contains(key) || phoneticName=='ti')) {
                        score=[score,0.98G].max()
                    } else if (phoneticQuery==phoneticName) {
                        score=[score,0.97G].max()
                    } else if (query.length()>=4 && key.length()>=4) {
                        score=[score,similarity(phoneticQuery,phoneticName,0.97G)].max()
                        if (score<0.80G && consonantQuery.length()>=6) {
                            def consonantName=phoneticName.replaceAll(/[aeiou]/,'')
                            if (consonantName.length()>=6 && distance(consonantQuery,consonantName,1)<=1)
                                score=0.80G
                        }
                    }
                }
            }
        }
        if (score>=0.65G) results.add(product.getMap()+[voiceScore:(score as BigDecimal).setScale(4, java.math.RoundingMode.HALF_UP)])
    }
} finally {
    catalog.close()
}
return results.sort { a,b -> (b.voiceScore <=> a.voiceScore) ?: (a.productId <=> b.productId) }.take(12)
