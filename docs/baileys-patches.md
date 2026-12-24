# Patches locais do Baileys — registro e re-aplicação

O projeto depende de **3 patches locais** em
`node_modules/baileys/lib/Socket/messages-send.js` que **não existem no
upstream**. Uma atualização/reinstall do pacote `baileys` os remove em
silêncio. A integridade é verificada por
`tests/baileysPatchesIntegrity.test.js` (roda na suíte `node --test
tests/*.test.js` e é checada pelo `build.ps1` antes de empacotar).

Versão de referência: **baileys 7.3.0** (declarada em `package.json`).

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

## O que NÃO é patch (upstream oficial 7.3.0)

- `statusMentions` / `<mentioned_users>` / `MAX_STATUS_MENTIONS = 5`
- `statusJidList` → audiência + resolução PN→LID (`getLIDForPN`)
- `statusSetting` → `<meta status_setting>`
- `awaitAck` para `status@broadcast` (rejeição de ACK rejeita o envio)
- `generateStatusMentionMessage` / `groupStatusMentionMessage` /
  `getStatusMentionMetaAttrs` (em `Utils/group-status.js`)

## Como re-aplicar após upgrade do Baileys

1. Rodar `node --test tests/baileysPatchesIntegrity.test.js` — a falha
   indica exatamente qual marcador estrutural sumiu.
2. Comparar com a versão de referência (7.3.0) e re-aplicar as
   modificações descritas acima em `messages-send.js`.
3. Rodar a suíte completa + os testes de ops (`storyV7Ops.test.js`,
   `storyV7Service.test.js`) antes de qualquer publicação real.
