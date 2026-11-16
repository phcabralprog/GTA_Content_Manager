const test=require('node:test');const assert=require('node:assert/strict');
const {windowsBetween}=require('../src/utils/time');
const {verificationStatus,shouldInsertDiscoveryMetric,isEligibleDiscoveryClip,minimumViewsForLanguage,accountSlugForLanguage,accountSlugsForLanguage,selectTopClips,fetchTopCategoryClips}=require('../src/services/discovery');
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
test('seleciona os três clipes com mais views dentro das últimas cinco horas',()=>{
  const start=new Date('2026-11-16T10:00:00Z'),end=new Date('2026-11-16T15:00:00Z');
  const clips=[
    {id:'old',view_count:99999,created_at:'2026-11-16T09:59:59Z'},
    {id:'a',view_count:100,created_at:'2026-11-16T11:00:00Z'},
    {id:'b',view_count:500,created_at:'2026-11-16T12:00:00Z'},
    {id:'c',view_count:300,created_at:'2026-11-16T13:00:00Z'},
    {id:'d',view_count:200,created_at:'2026-11-16T14:00:00Z'}
  ];
  assert.deepEqual(selectTopClips(clips,3,start,end).map(x=>x.id),['b','c','d']);
});
test('consulta uma única página limitada por categoria',async()=>{const original=twitch.getClipsPage;let params;twitch.getClipsPage=async(value)=>{params=value;return{data:[{id:'1',view_count:10,created_at:'2026-11-16T14:00:00Z'}]}};try{const out=await fetchTopCategoryClips({gameId:'42',start:new Date('2026-11-16T10:00:00Z'),end:new Date('2026-11-16T15:00:00Z'),limit:3});assert.equal(params.gameId,'42');assert.equal(params.first,3);assert.equal(out.length,1)}finally{twitch.getClipsPage=original}});
