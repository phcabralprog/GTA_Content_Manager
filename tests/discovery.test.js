const test=require('node:test');const assert=require('node:assert/strict');
const {windowsBetween}=require('../src/utils/time');
const {verificationStatus,shouldInsertDiscoveryMetric,isEligibleDiscoveryClip,minimumViewsForLanguage,accountSlugForLanguage,accountSlugsForLanguage}=require('../src/services/discovery');
const {fetchWindow}=require('../src/services/discovery');
const twitch=require('../src/integrations/twitch');

test('janelas temporais são contíguas, UTC e incluem resto',()=>{const w=windowsBetween('2026-01-01T00:00:00Z','2026-01-01T05:00:00Z',120);assert.equal(w.length,3);assert.equal(w[1].start.toISOString(),w[0].end.toISOString());assert.equal(w.at(-1).end.toISOString(),'2026-01-01T05:00:00.000Z')});
test('repetir o mesmo clipe e leitura é idempotente',()=>{assert.equal(shouldInsertDiscoveryMetric(100,100,true),false);assert.equal(shouldInsertDiscoveryMetric(100,101,true),true);assert.equal(shouldInsertDiscoveryMetric(null,100,false),true)});
test('clipe de outro jogo é marcado mismatch',()=>{assert.equal(verificationStatus('V','VI'),'mismatch');assert.equal(verificationStatus('VI','VI'),'confirmed');assert.equal(verificationStatus('V',null),'unverified')});
test('critério global exige 10 mil views dentro da janela móvel de 5h',()=>{
  const now=new Date('2026-11-16T15:00:00Z');
  assert.equal(isEligibleDiscoveryClip({view_count:10000,created_at:'2026-11-16T10:00:00Z',language:'en'},now,10000,5),true);
  assert.equal(isEligibleDiscoveryClip({view_count:9999,created_at:'2026-11-16T14:00:00Z',language:'pt'},now,10000,5),false);
  assert.equal(isEligibleDiscoveryClip({view_count:20000,created_at:'2026-11-16T09:59:59Z',language:'en'},now,10000,5),false);
  assert.equal(isEligibleDiscoveryClip({view_count:20000,created_at:'2026-11-16T14:00:00Z',language:'es'},now,10000,5),false);
  assert.equal(isEligibleDiscoveryClip({view_count:30000,created_at:'2026-11-16T14:00:00Z',language:'es'},now,10000,5,30000),true);
  assert.equal(isEligibleDiscoveryClip({view_count:50000,created_at:'2026-11-16T14:00:00Z',language:null},now,10000,5,30000),false);
});
test('idioma do clipe define a região sem depender do streamer',()=>{
  assert.equal(accountSlugForLanguage('pt'),'gta_todo_momento');
  assert.equal(accountSlugForLanguage('pt-BR'),'gta_todo_momento');
  assert.equal(accountSlugForLanguage('EN_us'),'gta_central');
  assert.equal(accountSlugForLanguage('es'),null);
  assert.equal(accountSlugForLanguage(null),null);
  assert.deepEqual(accountSlugsForLanguage('es'),['gta_central','gta_todo_momento']);
  assert.deepEqual(accountSlugsForLanguage(null),[]);
  assert.equal(minimumViewsForLanguage('pt',10000,30000),10000);
  assert.equal(minimumViewsForLanguage('fr',10000,30000),30000);
});
test('paginação de janela registra truncamento ao atingir limite',async()=>{const original=twitch.getClipsPage;let page=0;twitch.getClipsPage=async()=>({data:[{id:String(++page)}],pagination:{cursor:`p${page}`}});try{const out=await fetchWindow({gameId:'1',start:new Date('2026-01-01T00:00:00Z'),end:new Date('2026-01-01T01:00:00Z'),maxPages:2});assert.equal(out.pages,2);assert.equal(out.clips.length,2);assert.equal(out.truncated,true)}finally{twitch.getClipsPage=original}});
