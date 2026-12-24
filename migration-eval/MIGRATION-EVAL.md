# Avaliação de migração Baileys v6.7.24 → v7.3.0 (ISOLADA)

> Pasta de avaliação. **Nada aqui está ligado ao app.** A instalação principal
> continua em `@whiskeysockets/baileys@6.7.24`. Esta pasta existe para
> verificar compatibilidade e prototipar `statusMentions` sem risco.

## 1. Versões

| Item | Valor |
|---|---|
| Instalado no app | `@whiskeysockets/baileys@6.7.24` (package.json: `^6.7.24`) |
| Última estável npm | `7.3.0` (verificado via `npm view baileys version`) |
| Avaliada aqui | `baileys@7.3.0` em `migration-eval/node_modules` |
| Publicação do pacote v7 | nome não-escopado `baileys` **e** alias `@whiskeysockets/baileys` (mesmas versões 7.x) |
| `statusMentions` | **só existe em v7.2.0+** — v6.7 relay **não tem** essa opção (confirmado no `.d.ts` instalado: v6 `relayMessage` aceita apenas `statusJidList`) |

## 2. O que `statusMentions` faz (docs + `.d.ts` v7.3.0)

```ts
// lib/Types/Message.d.ts — MiscMessageGenerationOptions
/** Users or groups to mention in a status sent to status@broadcast
 *  (at most 5). Each target also gets a mention notice.
 *  Include the people who should see the status in statusJidList. */
statusMentions?: string[];
/** mark the stanza as a group status (<meta is_group_status="true">);
 *  the jid must be a group */
groupStatus?: boolean;
```

- `statusMentions`: JIDs de **usuários ou grupos** mencionados nativamente.
  Cada alvo recebe uma **notificação de menção** separada da publicação.
  **Teto documentado: 5 por publicação.**
- `statusJidList`: continua sendo a **audiência autorizada** a ver o Status
  (quem recebe o broadcast). São conceitos distintos:
  - `statusJidList` = quem PODE ver.
  - `statusMentions` = quem é CITADO (gera notificação + selo de menção).
- A doc é explícita: *"Include the people who should see the status in
  statusJidList"* — menção não substitui audiência; os dois se complementam.

### Comparação com a implementação atual (v6.7.24)

| Aspecto | Atual (v6) | Documentado (v7.2+) |
|---|---|---|
| Audiência | `statusJidList` (união PN dos grupos, cap 500) | `statusJidList` (idem) |
| Menção | `contextInfo.mentionedJid` dentro da `imageMessage` | `statusMentions` no relay options |
| Notificação de menção | implícita/não garantida | **explícita** — cada alvo notificado |
| Limite de menções | nenhum documentado (usávamos todos os grupos) | **5 por publicação** |
| `groupStatus` | inexistente | marca `<meta is_group_status="true">` p/ postar como status de grupo |

**Por que o código atual usa `contextInfo.mentionedJid`**: era o único
mecanismo disponível no v6 — o relay do Baileys 6.7 não expõe
`statusMentions`, então a "menção" era só metadata na mensagem. Não há
confirmação de que o WhatsApp gere notificação de menção a partir dela —
e é plausível que parte do bad-request/HTTP 500 venha exatamente daí
(menção de dezenas de grupos num broadcast).

## 3. Compatibilidade verificada (v7.3.0, inspeção do pacote instalado)

| Item | Status |
|---|---|
| Módulo | **ESM puro** (`"type":"module"`, `main: lib/index.js`, sem bridge CJS) |
| Node mínimo | `>=20.0.0` — Electron 33 embute Node 20.x → **OK** |
| Carregamento no app | `import()` dinâmico já usado em `loadBaileys()` — **mesmo mecanismo serve** |
| `makeWASocket` | exportado (`lib/Socket/index.d.ts`) |
| `useMultiFileAuthState` | exportado (`lib/Utils/use-multi-file-auth-state.d.ts`) |
| `fetchLatestBaileysVersion` | exportado |
| `Browsers`, `DisconnectReason`, `jidNormalizedUser`, `jidDecode`, `makeCacheableSignalKeyStore`, `proto`, `getContentType`, `normalizeMessageContent`, `downloadMediaMessage`, `isJidGroup`, `isJidBroadcast` | todos exportados |
| `relayMessage(jid, msg, MessageRelayOptions)` | mesma assinatura; options agora incluem `statusMentions`, `groupStatus`, `scheduledTimestamp` |
| `groupFetchAllParticipating`, `groupMetadata` | presentes |
| Auth/sessões em disco | `useMultiFileAuthState` mantém o mesmo formato de arquivos (`creds.json` + chaves) — **sessões existentes devem ser reutilizáveis**, mas precisa de teste real de pareamento antes de migrar (ver riscos) |
| PN/LID | `Contact` agora expõe `lid` **e** `pn` (`lib/Types/Contact.d.ts`) e `GroupMetadata.addressingMode` — resolução LID nativa, sem depender do workaround de v6 |

## 4. Riscos de quebra (a validar na branch)

1. **ESM/CJS**: app é CJS; v7 é ESM puro. `import()` dinâmico resolve, mas
   qualquer `require('baileys')` em código de teste/ferramenta quebra.
   O pacote mudou de nome: `@whiskeysockets/baileys` → `baileys`
   (o alias escopado também publica 7.x — confirmar qual usar).
2. **Sessões existentes**: formato `useMultiFileAuthState` é o mesmo, mas
   mudanças internas de credenciais/`signal` podem invalidar sessões v6.
   **Não apagar `data/story-sessions/`** — testar com cópia ou aceitar
   re-pareamento (QR) se necessário.
3. **Eventos/mensagens**: `messages.upsert`, `connection.update`,
   `creds.update` mantêm nomes; estruturas internas de `proto` mudaram
   (protococktail) — código que toca `proto.Message` cru precisa revisão.
4. **Breaking changes v6→v7** (notas de migração oficiais): remoção de
   `buttonsMessage`/tipos legados, mudanças em `sendMessage` options,
   novo tratamento de LID. O app usa basicamente `relayMessage`,
   `groupFetchAllParticipating`, `groupMetadata`, `sendPresenceUpdate`,
   `readMessages` — superfície pequena, **baixo risco**, mas exige teste.
5. **Protobuf/pino**: v7 usa `protococktail` (proto) e pode ter pino como
   peer — verificar `npm ls` após install real.
6. **Anti-ban**: nenhuma mudança de comportamento pretendida; cadência e
   guards do app permanecem os mesmos.

## 5. Plano de teste da branch isolada (sem produção)

1. `cd migration-eval` — deps já instaladas (`baileys@7.3.0`).
2. Copiar `data/story-sessions/<accId>` para um diretório de teste
   **fora** de `data/` (ex.: `migration-eval/sessions-test/`).
3. Rodar `publish-story-v7.mjs` com uma conta de teste:
   - conectar (QR se a sessão não for aceita);
   - `statusJidList` pequeno (ex.: 5 JIDs) + `statusMentions` = 1 grupo;
   - verificar `relayMessage` retornar msgId e **não** lançar bad-request;
   - conferir no WhatsApp se a menção gerou notificação.
4. Matriz de cenários: menção 1 grupo / 5 grupos / >5 (deve truncar),
   PN vs LID, grupo inválido, sessão caída, timeout.
5. Comparar logs com os de v6 (`STATUS_BROADCAST_REFUSED` etc.).

## 6. Rollback

- A pasta `migration-eval/` é independente: apagar a pasta reverte 100%.
- A instalação principal (`node_modules/@whiskeysockets/baileys@6.7.24`)
  **não foi tocada**. Se a migração for aprovada depois, o caminho seguro é:
  1. bump `package.json` → `baileys@^7.3.0` (nome novo) **em branch/cópia**;
  2. ajustar `loadBaileys()` para o novo specifier;
  3. reescrever `publishStoryForGroup` para `statusMentions` (protótipo em
     `publish-story-v7.mjs`);
  4. testar pareamento com sessão copiada; se falhar, re-parear via QR;
  5. manter v6 disponível até validação completa — rollback = reverter
     `package.json` + `loadBaileys()` + restaurar `storyBaileysService.js`.

## 6.1 Resultados do compat-check (executado, sem conexão)

`compat-check.mjs` — `import()` dinâmico de `baileys@7.3.0` +
`useMultiFileAuthState` sobre **cópia** da sessão v6
(`sessions-test/acc_1797266118275`, 237 arquivos; originais intactos):

- `import()` dinâmico resolve e todos os exports usados pelo app existem
  (`makeWASocket`, `useMultiFileAuthState`, `fetchLatestBaileysVersion`,
  `DisconnectReason`, `jidNormalizedUser`, `isJidGroup`, `Browsers`).
- `useMultiFileAuthState` **lê o creds.json v6 sem erro**: `me.id` (PN),
  `me.lid`, chaves de sinal presentes, `state.keys` completo.
- Ressalvas (não bloqueantes, confirmar no smoke test):
  - `creds.registered === false` no arquivo v6 — o app v6 conecta mesmo
    assim; verificar se v7 trata igual.
  - `appStateSyncKey` não fica em creds.json (formato arquivo, correto).
- **Não testado ainda** (requer socket real → aguarda autorização):
  conexão, `connection.update`, `groupFetchAllParticipating`,
  `groupMetadata`/resolução LID, `relayMessage` com `statusMentions`.

## 6.2 Resultados do connect-check (executado, sessão COPIADA, sem publicação)

`connect-check.mjs` — Baileys **7.3.0** + `useMultiFileAuthState` sobre
`sessions-test/acc_1797266118275` (cópia; originais intactos):

- **Conexão: ABERTA** (`connection.update → open`) — a sessão v6 é aceita
  pelo v7 **sem re-pareamento**. `me.id` PN + `me.lid` resolvidos.
- WA web version negociada: `[2,3000,1060042243]`.
- `groupFetchAllParticipating`: **5 grupos** (mesmos do v6).
- **Participantes: BREAKTHROUGH** — no v7, `GroupParticipant` expõe
  `id` (@lid) **E** `phoneNumber` (@s.whatsapp.net) para TODOS os
  participantes amostrados (10/10 tinham phoneNumber). No v6 os
  participantes só-LID eram descartados (`lid=0`); no v7 a cobertura de
  audiência PN fica completa.
- `relayMessage`/`statusMentions`/`groupStatus`: **NÃO testados** —
  exigem publicação real → aguardam autorização expressa.

Veredito: compatibilidade de sessão e leitura **comprovada**; a menção
nativa (`statusMentions`) segue **não validada** — conexão OK ≠ menção OK.

## 7. Auditoria do código-fonte instalado (baileys@7.3.0, lib/)

Verificado diretamente no pacote em `migration-eval/node_modules/baileys`:

| Item | Evidência | Local |
|---|---|---|
| `MAX_STATUS_MENTIONS = 5` | constante exportada | `lib/Utils/group-status.js:8` |
| Validação no `sendMessage` | menções só com `status@broadcast`; alvos devem ser grupo/PN/LID; dedup; teto 5 — `Boom 400` caso contrário | `lib/Socket/messages-send.js:2338-2352` |
| Nó no stanza | `<meta><mentioned_users><to jid=.../></mentioned_users></meta>` | `messages-send.js:2547-2556` |
| Notificações | `sendStatusMentionNotices` após o ack: `groupStatusMentionMessage` p/ grupos (`is_group_status_mention=true`), `statusMentionMessage` p/ usuários (`is_status_mention=true`); falha numa notice só loga warn | `messages-send.js:726-743, 2616`; `group-status.js` |
| `statusJidList` | alimenta `participantsList` → `getUSyncDevices` → fan-out criptografado por dispositivo para `status@broadcast`; semanticamente = audiência autorizada | `messages-send.js:984, 1068, 1135` |
| Upload de mídia | `sendMessage({image})` → `generateWAMessage` → `prepareWAMessageMedia` (upload real) | `messages-send.js:2487-2488`; `Utils/messages.js:65` |
| PN/LID | `Contact`/`GroupParticipant` expõem `phoneNumber`+`lid`; resolução PN→LID nativa (`getLIDForPN`, `jidNormalizedUser`); `addressingMode` do grupo respeitado | `messages-send.js:1056-1073` |
| Retorno | `sendMessage` retorna `fullMsg` (com `key.id`) — não `msgId` string | `messages-send.js:2619` |

**Conclusão da auditoria:** `statusMentions` é implementação oficial, não
gambiarra — replica o fluxo WA Web (`WASmaxStatusPublishPostBroadcastStatusRPC`).
O protótipo `publish-story-v7.mjs` foi corrigido para usar `sendMessage`
(caminho que faz upload de mídia e aplica as validações); a versão anterior
usava `relayMessage` direto com `edit:'1'` — os mesmos defeitos do v6.

## 7.1 Teste offline de payload (`payload-check.mjs`)

24/24 verificações passando, sem socket/rede:
- classificação JID (`isJidGroup`/`isPnUser`/`isLidUser`/`isJidStatusBroadcast`);
- regras de validação replicadas do `sendMessage` (só broadcast, alvos
  grupo/usuário, dedup, teto 5);
- formato do nó `mentioned_users`;
- `generateStatusMentionMessage` gera `groupStatusMentionMessage` p/ grupo e
  `statusMentionMessage` p/ usuário, com `STATUS_MENTION_MESSAGE` e key do status;
- `getStatusMentionMetaAttrs` e roundtrip de `getStatusMention`.

## 8. Recomendação

- **Não migrar ainda.** O bug confirmado do dispatcher e o limite de 5
  menções já foram corrigidos/documentados na v6. A migração para v7 é a
  **única via documentada** para `statusMentions` real (notificação de
  menção), mas exige validação de sessão e smoke test antes de qualquer
  uso em produção.
- Ordem sugerida: (1) rodar `Diag. Web` nas contas para entender o
  `etapa: updates`; (2) executar a sonda `Testar Status` (no-mention) para
  isolar se o bad-request é da menção ou do broadcast; (3) só então decidir
  se a migração v7 é necessária.


## Rodada 3 � corre��es de ACK e audi�ncia (somente eval)

- `sendWithAckTracking`: envios para `status@broadcast` agora AGUARDAM o ACK e rejeitam em `error=` (antes era fire-and-forget � erro era engolido). Evento `message.ack` emitido para observabilidade.
- Resolu��o PN?LID: fallback USync quando o cache `lidMapping` est� frio (evita stanza misto ? ack 400).
- Valida��o de audi�ncia: erro se zero devices resolvidos ou se devices misturam `s.whatsapp.net`/`lid`.
- Novos arquivos: `lib/status-eval.mjs` (classificadores puros), `status-publish-v7.mjs` (publica��o controlada com vereditos), `eval-tests.test.mjs` (24 testes, todos passando).
- phash: Baileys omite em group/status e grupos funcionam; whatsmeow envia (`2:`+b64(sha256(jids ordenados))[:6]). Necessidade para status n�o comprovada � n�o adicionado; candidato se pr�ximo teste real falhar.
- Pendente: confirma��o visual do Status no aparelho das contas �386/�387 e resposta de um membro da audi�ncia.
