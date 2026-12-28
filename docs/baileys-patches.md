# Patches locais do Baileys — registro e re-aplicação

O projeto depende de **7 patches locais** — 5 em
`node_modules/baileys/lib/Socket/messages-send.js` e 2 em
`node_modules/baileys/lib/Utils/group-status.js` — que **não existem no
upstream 7.3.0** (verificado por diff contra o tarball oficial
`baileys-7.3.0.tgz` do registry.npmjs.org). Uma atualização/reinstall do
pacote `baileys` os remove em silêncio. A integridade é verificada por
`tests/baileysPatchesIntegrity.test.js` (roda na suíte `node --test
tests/*.test.js` e é checada pelo `build.ps1` antes de empacotar).

Versão de referência: **baileys 7.3.0** (declarada em `package.json`).

> **Correção de documentação (auditoria):** `statusSetting` e o ACK
> obrigatório de `status@broadcast` **também são patches locais** — não
> existem no upstream. Versões anteriores deste documento os listavam
> como "upstream oficial" por engano.

## Patch 1 — `awaitServerAck` (ACK real por notice)

- **O que faz:** `relayMessageInternal` aceita `awaitServerAck` e o
  propaga a `sendWithAckTracking(stanza, !!awaitServerAck, true)`.
  Em `sendStatusMentionNotices`, cada notice de menção é enviado com
  `awaitServerAck: true` — sem isso "enviada" era apenas escrita local
  no socket, sem confirmação do servidor.
- **Por quê:** o outcome de cada notice precisa de ACK real para
  distinguir aceita/rejeitada/incerta (timeout).
- **Marcadores:** `awaitServerAck` na assinatura de
  `relayMessageInternal`; `awaitServerAck: true` nas opções do relay
  dentro de `sendStatusMentionNotices`;
  `sendWithAckTracking(stanza, !!awaitServerAck, true)`.

## Patch 2 — `onStatusPublished` (persistência entre Status e notices)

- **O que faz:** após o ACK do Status (`status@broadcast`) e ANTES de
  disparar as notices, chama `options.onStatusPublished?.(fullMsg.key)`.
  O serviço persiste `statusKey`/`statusId` nesse instante.
- **Por quê:** se o processo cair durante o envio das notices, a
  retomada reenvia só as pendentes — o Status publicado nunca é
  republicado.
- **Adicional:** em falha de notice, o erro recebe
  `noticeErr.statusKey = fullMsg.key` e `noticeErr.statusPublished =
  true` para o chamador registrar a etapa real.
- **Marcadores:** `options.onStatusPublished?.(fullMsg.key)` antes de
  `sendStatusMentionNotices(fullMsg.key, statusMentions, ...)`;
  `noticeErr.statusKey`/`noticeErr.statusPublished` no catch.

## Patch 3 — `statusMentionOutcomeHook` / `statusMentionResults` / `resendStatusMentionNotices`

- **O que faz:**
  - `sendStatusMentionNotices(statusKey, targets, onOutcome)` — cada
    notice resolve para um outcome próprio que **nunca rejeita a
    promise interna**, então `onOutcome` dispara no instante em que
    CADA ACK chega (não só no fim do lote). Falhas viram
    `STATUS_MENTION_NOTICE_FAILED` com `err.outcomes` e
    `err.failedTargets`.
  - `fullMsg.statusMentionResults = await
    sendStatusMentionNotices(...)` — outcomes por alvo na mensagem
    retornada.
  - `resendStatusMentionNotices` exportado no socket — reenvio
    idempotente de notices para retomada de operações
    `status_published` sem republicar o Status.
- **Por quê:** confirmação real por grupo e retomada segura após
  queda do processo.
- **Marcadores:** assinatura `(statusKey, targets, onOutcome)`;
  `options.statusMentionOutcomeHook`; `fullMsg.statusMentionResults`;
  `resendStatusMentionNotices:`; `err.code =
  'STATUS_MENTION_NOTICE_FAILED'`; `err.outcomes`/`err.failedTargets`.

## Patch 4 — ACK obrigatório do Status (`status@broadcast`)

- **O que faz:** em `sendWithAckTracking`, o upstream só aguarda o ACK
  quando `mutation` é true (`await (mutation ? Promise.all([sending,
  waitForAck(entry)]) : sending)`). O patch adiciona
  `const awaitAck = mutation || jid === 'status@broadcast'` — o Status
  passa a aguardar o ACK real do servidor e rejeições de ACK
  (`ack.attrs.error`) rejeitam o envio.
- **Por quê:** sem isso o `sendMessage` retornava assim que a stanza foi
  escrita no socket — "publicado" não comprovava aceite do servidor.
- **Marcadores:** `awaitAck = mutation || jid === 'status@broadcast'`;
  `await (awaitAck ? Promise.all([sending, waitForAck(entry)]) :
  sending)`; emissão de `message.ack` quando `awaitAck`.

## Patch 5 — `statusSetting` (`<meta status_setting>`)

- **O que faz:** `sendMessage` aceita `options.statusSetting`, valida
  contra `STATUS_SETTING_VALUES` (`allowlist`, `denylist`, `contacts`,
  `closefriends`, `customlist`) e emite `<meta status_setting="...">`
  no stanza do Status (mesmo `<meta>` das `mentioned_users` quando
  ambos existem). Restrito a `status@broadcast`.
- **Por quê:** o app declara a privacidade pretendida no próprio post,
  como o WA Web faz em `buildStatusMetaNode`.
- **Marcadores:** `STATUS_SETTING_VALUES`; validação
  `statusSetting can only be sent with a status@broadcast status`;
  `attrs: statusSetting ? { status_setting: statusSetting } : {}`.

## Patch 6 — `key.participant` na notice de menção (autoria do Status)

- **Onde:** `lib/Socket/messages-send.js` (`sendStatusMentionNotices`)
  e `lib/Utils/group-status.js` (`generateStatusMentionMessage`).
- **O que faz:** a `protocolMessage.key` da notice passa a incluir
  `participant` = referência do autor do Status. Para Status próprio
  (`fromMe`) o valor é o **sentinela literal `'status_me'`** — valor
  exato capturado em notices reais de clientes oficiais (o destinatário
  resolve o autor como "o remetente desta notice"). Para Status de
  terceiros cai no fallback `me.lid`/`me.id` normalizado (mesmo
  critério de `meForStatus`). `sendStatusMentionNotices` injeta o
  participant em `effectiveStatusKey`, cobrindo também a retomada
  (`resendStatusMentionNotices`), onde o `statusKey` persistido não o
  carrega. `generateStatusMentionMessage` faz o passthrough de
  `statusKey.participant` para a key.
- **Por quê:** notices `groupStatusMentionMessage` capturadas de
  clientes oficiais do WhatsApp carregam `key.participant`; o upstream
  7.3.0 (e o master) omitem o campo. Sem ele o destinatário não resolve
  o autor do Status e a menção não renderiza — exatamente o sintoma
  observado (Story publicado, ACK ok, zero notificação no grupo).
- **Evidência:** struct capturada via `incomingMentions` — notice real
  com `keyHasParticipant: true` e `keyParticipantDomain: 'status_me'`
  (sentinela literal, sem '@' — por isso a primeira extração por
  domínio retornou null), `hasTimestampMs: false` (JaWa diverge do
  real aqui: o WhatsApp oficial NÃO envia `timestampMs`).
- **Marcadores:** `mentionAuthorJid = statusKey?.participant ||
  jidNormalizedUser(authState.creds.me.lid || authState.creds.me.id)`;
  `effectiveStatusKey = mentionAuthorJid && !statusKey?.participant`;
  `participant: mentionAuthorJid` em messages-send.js;
  `statusKey.participant ? { participant: statusKey.participant } : {}`
  em group-status.js.

## Patch 7 — `messageContextInfo` na notice de menção (messageSecret)

- **Onde:** `lib/Utils/group-status.js` (`generateStatusMentionMessage`).
- **O que faz:** a notice retornada inclui
  `messageContextInfo: { messageSecret: randomBytes(32) }` além do
  wrapper `groupStatusMentionMessage`/`statusMentionMessage`. O
  upstream 7.3.0 retorna o wrapper puro, sem `messageContextInfo`.
- **Por quê:** toda mensagem reportável do WhatsApp carrega
  `messageSecret`; sem ele o `relayMessageInternal` também omite o nó
  `<reporting>` da stanza. Notices reais captadas de clientes
  oficiais têm `hasMessageSecret: true` e
  `hasReportingTokenVersion: false` — por isso `reportingTokenVersion`
  foi REMOVIDO desta notice (era o único desvio restante vs. tráfego
  real; ver `_gui-evidence/mention-notification-investigation`).
- **Marcadores:** `messageContextInfo: { messageSecret:
  randomBytes(32) }` (literal exato — falha se rtv for readicionado).

## O que NÃO é patch (upstream oficial 7.3.0)

- `statusMentions` / `<mentioned_users>` / `MAX_STATUS_MENTIONS = 5`
- `statusJidList` → audiência + resolução PN→LID (`getLIDForPN`)
- `awaitServerAck` na assinatura de `relayMessageInternal` e
  `sendWithAckTracking(stanza, !!awaitServerAck, true)` (a API existe
  upstream — o que é local é o notice de menção passar
  `awaitServerAck: true` e os patches 2–7)
- `generateStatusMentionMessage` / `groupStatusMentionMessage` /
  `getStatusMentionMetaAttrs` — **as funções são upstream, mas o
  CORPO de `generateStatusMentionMessage` tem 2 patches locais**
  (patches 6 e 7 acima): participant na key e messageContextInfo.
  Versões anteriores deste documento as listavam como "upstream puro"
  por engano.

## Como re-aplicar após upgrade do Baileys

1. Rodar `node --test tests/baileysPatchesIntegrity.test.js` — a falha
   indica exatamente qual marcador estrutural sumiu.
2. Comparar com a versão de referência (7.3.0, tarball do registry) e
   re-aplicar as modificações descritas acima em `messages-send.js` e
   `group-status.js`.
3. Rodar a suíte completa + os testes de ops (`storyV7Ops.test.js`,
   `storyV7Service.test.js`) antes de qualquer publicação real.

## Re-aplicação reproduzível (npm ci / reinstall)

Os arquivos patcheados ficam versionados em `patches/baileys/lib/...`
(espelho de `node_modules/baileys/lib/...`). Após qualquer `npm ci` ou
reinstall que sobrescreva o pacote:

```powershell
.\scripts\Apply-BaileysPatches.ps1
```

O `build.ps1` executa esse script automaticamente antes da verificação
de marcadores — um reinstall não quebra mais o build nem perde os patches.
ATENÇÃO: os arquivos em `patches/` são específicos do **baileys 7.3.0** —
só são válidos enquanto `package.json` mantiver essa versão. Um upgrade
de versão exige re-derivar os patches (diff contra o tarball oficial).

## Avalia��o de risco por patch (auditoria de blast radius)

Crit�rio: cada patch foi avaliado quanto a (a) escopo de c�digo afetado,
(b) se pode alterar o comportamento de mensagens NORMAIS (DM/grupo),
(c) se interfere no fluxo de Status, (d) cobertura de teste.

| # | Patch | Escopo | Efeito em msgs normais | Cobertura |
|---|-------|--------|------------------------|-----------|
| 1 | `awaitServerAck` nas notices | s� `sendStatusMentionNotices` | nenhum � notices de Status apenas | storyV7Ops (ACK ok/falha/timeout) |
| 2 | `onStatusPublished` + `statusKey` no erro | s� o caminho `statusMentions` de sendMessage | nenhum � gated por `statusMentions.length` | storyV7Ops (retomada sem republicar) |
| 3 | `statusMentionOutcomeHook`/`statusMentionResults`/`resendStatusMentionNotices` | idem patch 2 + novo m�todo de socket | nenhum � m�todo novo, n�o altera existentes | storyV7Ops (resume, dedup de notices) |
| 4 | ACK obrigat�rio de `status@broadcast` | `sendWithAckTracking` com condi��o `jid === 'status@broadcast'` | nenhum � jid literal, DM/grupo intactos | storyV7Service (timeout ? status_uncertain) |
| 5 | `statusSetting` no `<meta>` | validado e restrito a `status@broadcast` | nenhum � rejeita uso fora de Status | storyV7Service/ops (status_setting no payload) |
| 6 | `key.participant` na notice | `generateStatusMentionMessage` + `sendStatusMentionNotices` | nenhum � s� notices de men��o | integridade + ops (paridade com captura real) |
| 7 | `messageContextInfo.messageSecret` | `generateStatusMentionMessage` | nenhum � s� notices de men��o | integridade (literal exato, rtv banido) |

**Conclus�o da auditoria:** todos os 7 patches est�o confinados aos
caminhos de Status/men��o (`status@broadcast`, `statusMentions`,
`sendStatusMentionNotices`, `generateStatusMentionMessage`). Nenhum
toca `relayMessageInternal` para JIDs comuns, nem o encrypt/decrypt de
DM/grupo, nem o fluxo de recebimento. O �nico ponto compartilhado �
`sendWithAckTracking` (patch 4), mitigado pela condi��o de jid literal.
`tests/baileysPatchesIntegrity.test.js` garante que os arquivos
instalados permanecem id�nticos aos versionados em `patches/` �
qualquer drift (npm ci, upgrade, edi��o manual) falha o build.
