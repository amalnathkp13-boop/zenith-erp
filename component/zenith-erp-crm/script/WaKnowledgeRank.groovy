// Rank short organization-owned articles using term overlap weighted by document frequency.
def terms = { text -> (text.toString().toLowerCase(Locale.ROOT).split(/[^\p{L}\p{N}]+/).findAll { it.size() > 1 }) as Set }
def queryTerms = terms(queryText)
def candidates = articles.collect { a -> [title:a.title,content:a.content,tokens:terms(a.title + ' ' + a.content),titleTokens:terms(a.title),embeddingJson:a.embeddingJson] }
def scores = queryTerms.collectEntries { t -> [(t):Math.log(1d + candidates.size() / (1d + candidates.count { it.tokens.contains(t) }))] }
def semantic={ a ->
 def q=getBinding().variables.queryVector
 if (!(q instanceof List) || !a.embeddingJson) return 0d
 try {
  def v=new groovy.json.JsonSlurper().parseText(a.embeddingJson)
  if (!(v instanceof List) || v.size()!=q.size() || !q || v.any { !(it instanceof Number) } || q.any { !(it instanceof Number) }) return 0d
  double dot=0d,qn=0d,vn=0d
  for(int i=0;i<q.size();i++) { dot+=q[i]*v[i]; qn+=q[i]*q[i]; vn+=v[i]*v[i] }
  def score=qn>0 && vn>0 ? dot/Math.sqrt(qn*vn) : 0d
  return Double.isFinite(score) && score>=0.3d ? score*3d : 0d
 } catch(Exception ignored) { return 0d }
}
return candidates.collect { a -> [article:a,score:semantic(a)+queryTerms.sum(0d) { t ->
    a.tokens.contains(t) ? scores[t] * (a.titleTokens.contains(t) ? 2 : 1) : 0d
}] }.findAll { it.score > 0 }.sort { a,b -> b.score <=> a.score ?: a.article.title <=> b.article.title }
        .take(3).collect { [title:it.article.title,content:it.article.content.take(2000)] }
