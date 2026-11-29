// Rank short organization-owned articles using term overlap weighted by document frequency.
def terms = { text -> (text.toString().toLowerCase(Locale.ROOT).split(/[^\p{L}\p{N}]+/).findAll { it.size() > 1 }) as Set }
def queryTerms = terms(queryText)
def candidates = articles.collect { a -> [title:a.title,content:a.content,tokens:terms(a.title + ' ' + a.content),titleTokens:terms(a.title)] }
def scores = queryTerms.collectEntries { t -> [(t):Math.log(1d + candidates.size() / (1d + candidates.count { it.tokens.contains(t) }))] }
return candidates.collect { a -> [article:a,score:queryTerms.sum(0d) { t ->
    a.tokens.contains(t) ? scores[t] * (a.titleTokens.contains(t) ? 2 : 1) : 0d
}] }.findAll { it.score > 0 }.sort { a,b -> b.score <=> a.score ?: a.article.title <=> b.article.title }
        .take(3).collect { [title:it.article.title,content:it.article.content.take(2000)] }
