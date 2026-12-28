export const labels={long_term:'Long-term',warm:'Warm',hot:'Hot',dormant:'Dormant',client:'Client',investor:'Investor',partnership:'Network'};
export function suggest(c){
 const text=[c.outreach_status,c.notes,c.partner_referrals,c.history,c.relationship,c.status].filter(Boolean).join(' ');
 for(const [key,pattern] of [
 ['client',/\b(existing client|current client|paid invoice|active customer)\b/i],
 ['investor',/\binvestor\b/i],['partnership',/\b(?:network|partnership)\b/i],
 ['dormant',/\b(dormant|do not contact|unsubscribed)\b/i],
 ['hot',/\b(proposal sent|quote requested|hot lead)\b/i],
 ['long_term',/\b(not interested|no interest|declined)\b/i],
 ['warm',/\b(interested|meeting scheduled|warm lead|follow[ -]up)\b/i]
 ]){
 const hit=text.match(pattern);
 if(hit)return [key,hit[0]];
 }
 return ['long_term','No clear stage in saved notes'];
}

export function months(text,period){
 const pattern=period==='long'?/long[ -]?term\s*[:=-]?\s*(\d+)\s*(?:mo\b|months?)/i:/warm\s*[:=-]?\s*(\d+)\s*(?:mo\b|months?)/i;
 const n=Number(text.match(pattern)?.[1]);
 return n>=1&&n<=120?String(n):'';
}
