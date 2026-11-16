const test = require('node:test');
const assert = require('node:assert/strict');
const { TwitchClient } = require('../src/integrations/twitch/client');

function response(status, body, headers={}) { return new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json',...headers}}); }
function clientWith(sequence, sleeps=[]) {
  const calls=[];const fetch=async(url,options)=>{calls.push({url:String(url),options});const next=sequence.shift();if(next instanceof Error)throw next;return next};
  return { client:new TwitchClient({clientId:'id',clientSecret:'secret',fetch,sleep:async ms=>sleeps.push(ms),maxRetries:3,timeoutMs:1000}),calls };
}
const token=()=>response(200,{access_token:'abc',expires_in:3600});

test('obtém e reutiliza app access token sem expor segredo em query Helix',async()=>{
  const {client,calls}=clientWith([token(),response(200,{data:[]}),response(200,{data:[]})]);
  await client.request('games',{name:'Grand Theft Auto VI'});await client.request('games',{name:'x'});
  assert.equal(calls.filter(c=>c.url.includes('oauth2')).length,1);
  assert.ok(!calls[1].url.includes('secret'));
});

test('401 renova token uma vez e repete a chamada',async()=>{
  const {client,calls}=clientWith([token(),response(401,{message:'invalid'}),response(200,{access_token:'new',expires_in:3600}),response(200,{data:[{id:'1'}]})]);
  const out=await client.request('games',{id:'1'});assert.equal(out.data[0].id,'1');assert.equal(calls.length,4);
});

test('429 respeita Ratelimit-Reset e tenta novamente',async()=>{
  const sleeps=[];const reset=Math.floor(Date.now()/1000)+1;const {client}=clientWith([token(),response(429,{message:'slow'},{'Ratelimit-Reset':String(reset)}),response(200,{data:[]})],sleeps);
  await client.request('games',{id:'1'});assert.equal(sleeps.length,1);assert.ok(sleeps[0]>=0);
});

test('5xx usa tentativas limitadas',async()=>{
  const sleeps=[];const {client,calls}=clientWith([token(),response(503,{}),response(502,{}),response(200,{data:[]})],sleeps);
  await client.request('games',{id:'1'});assert.equal(calls.length,4);assert.equal(sleeps.length,2);
});

test('busca categorias mais assistidas com limite oficial',async()=>{
  const {client,calls}=clientWith([token(),response(200,{data:[{id:'1',name:'Just Chatting'}]})]);
  const out=await client.getTopGames(500);
  const url=new URL(calls.at(-1).url);assert.equal(url.pathname,'/helix/games/top');assert.equal(url.searchParams.get('first'),'100');assert.equal(out[0].id,'1');
});

test('lote de IDs aceita no máximo 100',async()=>{
  const {client}=clientWith([]);await assert.rejects(()=>client.getClipsByIds(Array(101).fill('x')),/1 a 100/);
});

test('busca de clipes exige a categoria global',async()=>{
  const {client}=clientWith([]);await assert.rejects(()=>client.getClipsPage({}),/gameId/);
});

test('paginação envia cursor after e first máximo 100',async()=>{
  const {client,calls}=clientWith([token(),response(200,{data:[],pagination:{cursor:'next'}})]);
  await client.getClipsPage({gameId:'1',startedAt:'2026-01-01T00:00:00Z',endedAt:'2026-01-01T01:00:00Z',after:'prev',first:500});
  const url=new URL(calls.at(-1).url);assert.equal(url.searchParams.get('after'),'prev');assert.equal(url.searchParams.get('first'),'100');
});
