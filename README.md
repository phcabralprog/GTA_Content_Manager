# GTA Content Manager — Top Categories

Aplicação web para descobrir clipes **reais** das cinco categorias com mais espectadores na Twitch, registrar leituras de visualizações e priorizar crescimento observado. A cada execução, o sistema consulta os três clipes mais vistos de cada categoria nas últimas cinco horas. Clipes em inglês ou português precisam de 10 mil visualizações; outros idiomas precisam de 30 mil. Inglês entra no perfil `GTA Central` (N. América), português em `GTA a Todo Momento` (Brasil), e os sinais excepcionais de outros idiomas aparecem nos dois perfis. Todo clipe aprovado pela peneira entra em um arquivo permanente; favoritos e ignorados continuam independentes.

Não há clipes de demonstração. Sem PostgreSQL e credenciais Twitch, a interface informa a indisponibilidade e os testes usam somente mocks identificados como testes.

## Requisitos

- Node.js LTS (22 ou superior)
- PostgreSQL 15 ou superior
- Aplicativo registrado no [Twitch Developer Console](https://dev.twitch.tv/console/apps), com Client ID e Client Secret

O projeto usa Express, JavaScript nativo, `pg`, migrações SQL, `node-cron`, sessão em PostgreSQL e OAuth Client Credentials da Twitch. Timestamps são armazenados em UTC; o painel exibe `America/Sao_Paulo`.

## Instalação

1. Instale dependências:

   ```powershell
   npm.cmd install
   ```

2. Crie um banco exclusivo:

   ```sql
   CREATE DATABASE gta_content_manager;
   ```

3. Copie `.env.example` para `.env`, ajuste `DATABASE_URL`, gere um `SESSION_SECRET` aleatório com pelo menos 32 caracteres e informe `TWITCH_CLIENT_ID` e `TWITCH_CLIENT_SECRET`. Nunca envie `.env` ao controle de versão.

4. Aplique as migrações versionadas. Faça backup antes de atualizar uma instalação existente, pois migrações de limpeza podem remover estruturas legadas:

   ```powershell
   npm.cmd run migrate
   ```

5. Crie ou redefina o administrador. As variáveis abaixo valem apenas para o processo e a senha não aparece nos logs:

   ```powershell
   $env:ADMIN_EMAIL="admin@exemplo.com"
   $env:ADMIN_PASSWORD="uma-senha-forte-com-12-ou-mais"
   npm.cmd run admin:create
   Remove-Item Env:ADMIN_EMAIL, Env:ADMIN_PASSWORD
   ```

6. Inicie:

   ```powershell
   npm.cmd run dev
   ```

Abra `http://localhost:3000`. Em produção, use HTTPS, `NODE_ENV=production`, `TRUST_PROXY=true` quando houver proxy confiável e um `APP_BASE_URL` HTTPS.

## Comandos

| Comando | Função |
|---|---|
| `npm.cmd run dev` | Servidor com reinício por alteração |
| `npm.cmd start` | Servidor e agendadores |
| `npm.cmd run migrate` | Migrações versionadas e idempotentes |
| `npm.cmd run admin:create` | Cria/redefine administrador |
| `npm.cmd test` | Testes unitários e mocks da Twitch |
| `npm.cmd run job:discover` | Descoberta síncrona pela CLI |
| `npm.cmd run job:metrics` | Atualização síncrona de métricas pela CLI |

Os botões do painel enfileiram o job e retornam HTTP 202; a execução continua em segundo plano e aparece na tabela de Jobs. Uma trava consultiva PostgreSQL impede duas execuções simultâneas do mesmo tipo, inclusive cron + botão.

## Como a coleta funciona

1. O backend consulta `/helix/games/top` e seleciona as cinco categorias com mais espectadores no momento da execução.
2. Para cada categoria, consulta `/helix/clips` com uma janela de cinco horas. A Twitch entrega os resultados por visualizações em ordem decrescente; o sistema também reordena e limita localmente aos três primeiros.
3. Os clipes selecionados passam pelas regras de idioma e visualizações antes de serem arquivados. A descoberta independe de aprovação do streamer e repete a janela móvel a cada ciclo.
4. `(platform, external_clip_id)` deduplica clipes. `created_at` e `first_seen_at` permanecem separados. Repetir a mesma leitura na descoberta não cria snapshot igual; cada refresh bem-sucedido cria uma leitura real.
5. O refresh consulta no máximo 100 IDs por chamada. Clipes ausentes preservam a última contagem e recebem status `missing`, nunca zero.
6. Ao passar pela peneira, o clipe recebe `qualified_at`, views no momento da aprovação, limite aplicado e janela da regra. Ele permanece no Arquivo mesmo depois de cinco horas ou se deixar de estar disponível na Twitch.

Criadores encontrados globalmente são registrados apenas para exibir nome e permitir filtro. Não existe aprovação ou classificação manual de streamer. A região é atribuída por clipe usando o idioma informado pela Twitch: `pt`/`pt-*` para Brasil, `en`/`en-*` para N. América e outros idiomas para ambos os perfis quando atingirem o limite especial. Clipes sem idioma não são salvos. Isso usa metadados da transmissão e não transcrição de áudio. Favoritos e itens ignorados continuam separados por perfil.

### Variáveis de coleta

- `DISCOVERY_INTERVAL_MINUTES`: intervalo do cron de descoberta (padrão: 60 minutos).
- `DISCOVERY_LOOKBACK_HOURS`: idade máxima do clipe na busca global (padrão: 5 horas).
- `DISCOVERY_MIN_VIEWS`: total atual mínimo de visualizações (padrão: 10.000).
- `DISCOVERY_OTHER_LANGUAGE_MIN_VIEWS`: mínimo para idiomas diferentes de português e inglês (padrão: 30.000).
- `DISCOVERY_TOP_CATEGORY_COUNT`: quantidade de categorias mais assistidas (padrão: 5).
- `DISCOVERY_CLIPS_PER_CATEGORY`: quantidade de clipes mais vistos por categoria (padrão: 3).
- `METRIC_POLL_INTERVAL_MINUTES`: frequência de atualização dos clipes que ainda atendem à janela global.
- `MAX_ACTIVE_CLIPS`: limite por ciclo.
- `METRIC_RETENTION_DAYS`: retenção dos snapshots (mínimo de sete dias).
- `TWITCH_TIMEOUT_MS` e `TWITCH_MAX_RETRIES`: timeout e tentativas limitadas.

Alterações nessas variáveis exigem reinício. Headers de rate limit são inspecionados; 401 renova o token, 429 respeita o reset e falhas transitórias usam backoff exponencial com jitter. Logs estruturados removem campos com nomes de token, segredo, senha ou autorização.

## ViralScore 1.0

O score não é probabilidade de viralizar no TikTok. Ele compara clipes da **mesma conta e faixa etária** (`<1h` e `1–5h`) por percentis, com pesos padrão:

- crescimento recente medido: 45%;
- aceleração entre intervalos: 20%;
- consistência de três intervalos: 15%;
- recência: 10%;
- `log(1 + views)`: 10%.

Com uma leitura, o resultado é `aguardando histórico`. Com componentes ausentes, ele é `provisional` e redistribui somente os pesos disponíveis. Com três intervalos válidos, aceleração e consistência, ele é `observed`. Intervalos menores que cinco minutos, tempo zero e quedas de contagem são insuficientes, não crescimento negativo. A resposta inclui crescimento absoluto, views/h, aceleração, média histórica explicitamente estimada, confiança, amostra, versão e última leitura. Coortes com menos de três itens recebem percentil neutro 50; empates usam posto médio.

## API

Rotas públicas: `GET /api/health`, `POST /api/auth/login`, `GET /api/auth/me`. As demais exigem sessão. Mutações autenticadas exigem `X-CSRF-Token`, devolvido pelo login e por `/api/auth/me`.

Principais grupos: `/api/accounts`, `/api/dashboard`, `/api/streamers`, `/api/clips`, `/api/jobs` e `/api/settings`. Listagens de clipes aceitam `account`, `scope` (`current` ou `archive`), `sort`, `language`, `streamer`, `from`, `to`, `minViews`, `minScore`, `confidence`, `page` e `limit` (máximo 100). Erros têm o formato `{ "error": { "code", "message", "details" } }`.

## Testes e validação

```powershell
npm.cmd test
```

A suíte cobre score com uma, duas e várias leituras; intervalo curto/zero; queda; outlier; empate; coortes; pesos; janela de cinco horas; seleção dos três maiores clipes; idempotência de leitura; categorias mais assistidas; token; 401; 429; 5xx; lote máximo; regionalização e integridade do schema. Os testes Twitch interceptam `fetch` e **não são integração real**.

Validação real, depois de configurar PostgreSQL e Twitch:

1. Execute migração e servidor; confira `/api/health`.
2. Execute “Descobrir agora” e acompanhe Configurações & Jobs.
3. Confirme as cinco categorias registradas nos detalhes do job, os clipes/URLs reais, idiomas, regiões e checkpoints.
4. Execute duas ou mais atualizações de métricas separadas no tempo e confira o gráfico, crescimento e confiança.
5. Repita a descoberta e confirme que os clipes não duplicam.

Referências operacionais: [Get Top Games](https://dev.twitch.tv/docs/api/reference/games#get-top-games), [Get Clips](https://dev.twitch.tv/docs/api/reference/clips), [OAuth Client Credentials](https://dev.twitch.tv/docs/authentication/getting-tokens-oauth/) e [rate limits](https://dev.twitch.tv/docs/api/guide).

As migrações, o PostgreSQL local, a autenticação da Twitch e os jobs reais de descoberta/métricas foram validados neste ambiente. A suíte automatizada continua usando mocks controlados para respostas da Twitch.

## Estrutura

```text
migrations/                 esquema, seeds e limpezas versionadas
public/                     SPA responsiva, sem dados falsos
scripts/                    migração, administrador e jobs CLI
src/config, src/db          configuração e PostgreSQL
src/integrations/twitch     OAuth, retries e Helix
src/services               coleta, métricas, score, regionalização e jobs
src/routes, src/middleware  REST, sessão, CSRF e erros
tests/                      unidades e mocks
```

## Segurança e limites

Senhas usam bcrypt (custo 12), cookies são `HttpOnly`/`SameSite=Lax`, sessões vivem no PostgreSQL, mutações usam CSRF, headers usam Helmet e login/API têm rate limit. Secrets nunca são retornados. A API Twitch ordena os clipes por visualizações e as categorias por espectadores; a seleção representa o momento de cada execução.

Descobrir um clipe público não concede direito de republicação. Esta Fase 1 não baixa mídia, edita vídeo, gera legendas, usa IA generativa nem publica no TikTok.

## Fases futuras (somente planejamento)

- Fase 2: direitos/licenças, arquivos autorizados e revisão.
- Fase 3: edição FFmpeg apenas de material autorizado.
- Fase 4: metadados e transcrição opcionais por IA.
- Fase 5: fluxo TikTok manual/oficial e conformidade.
- Fase 6: YouTube Data API com métricas de origem separadas.
