// Shared server-side builder. Saved URLs are snapshots, never reconstructed after edits.
return { campaign, destination, content, term ->
 def uri=new URI(destination?.toString()?.trim() ?: '')
 if(!(uri.scheme?.toLowerCase(Locale.ROOT) in ['http','https']) || !uri.host || uri.userInfo)throw new IllegalArgumentException('Enter an HTTP(S) destination with a host and no embedded credentials.')
 def keys=['utm_source','utm_medium','utm_campaign','utm_content','utm_term','crm_campaign_id'] as Set
 def retained=(uri.rawQuery ?: '').tokenize('&').findAll { pair -> !keys.contains(URLDecoder.decode(pair.split('=',2)[0],'UTF-8')) }
 def values=[utm_source:campaign.leadSourceId.toString().toLowerCase(Locale.ROOT),utm_medium:campaign.medium,utm_campaign:campaign.campaignKey,crm_campaign_id:campaign.campaignId]
 if(content?.toString()?.trim())values.utm_content=content.toString().trim()
 if(term?.toString()?.trim())values.utm_term=term.toString().trim()
 def encoded=values.collect {k,v -> URLEncoder.encode(k.toString(),'UTF-8')+'='+URLEncoder.encode((v ?: '').toString(),'UTF-8')}
 def base=uri.toString().split('[?#]',2)[0]
 def output=base+'?'+(retained+encoded).join('&')+(uri.rawFragment!=null ? '#'+uri.rawFragment : '')
 if(output.length()>8000)throw new IllegalArgumentException('The generated link is too long.')
 output
}
