# Regras de menção nativa em Stories — referência

Documento de referência das regras implementadas/documentadas para o módulo
Spam Stories. Serve tanto para a v6 atual quanto para a migração v7.

## Conceitos distintos (não confundir)

| Conceito | O que é | Mecanismo |
|---|---|---|
| **Audiência** | Quem PODE ver o Status | `statusJidList` (JIDs dos destinatários do `status@broadcast`) |
| **Menção** | Grupo/usuário CITADO no Story | v6: `contextInfo.mentionedJid`; v7.2+: `statusMentions` |
| **Notificação de menção** | Alerta que o alvo da menção recebe | **só garantida no v7** via `statusMentions` |
| **Publicação confirmada** | `relayMessage` retornou msgId sem erro | sinal de aceite do servidor |
| **Falha de publicação** | `relayMessage` rejeitou (bad-request/HTTP 5xx) ou timeout | `STATUS_BROADCAST_REFUSED` / stage de erro |

## Regras implementadas (v6.7.24, este projeto)

1. **Teto de menções: 5 por publicação** (`STATUS_MENTION_MAX`).
   `publishStoryForGroup` trunca `groupJids` para os primeiros 5 e registra
   warn forense quando trunca (`actionTaken: 'mentionedJid truncado em 5'`).
   Antes enviava todos os grupos — dezenas de JIDs em `mentionedJid`, o que
   é incompatível com o limite documentado e é suspeita no bad-request.
2. **Audiência ≠ menção**: `statusJidList` continua sendo a união dos
   participantes PN dos grupos (cap `STATUS_JID_LIST_MAX=500`), com o JID
   da própria conta incluso.
3. **PN vs LID**: só PNs (`@s.whatsapp.net`) entram em `statusJidList` e
   nas menções de grupo. Participantes só-LID são contados e ignorados
   (`lid=0` no log = comportamento esperado em v6, que não resolve LID
   sem o mapping do v7).
4. **Sem substituição por legenda**: o texto do Story não escreve nomes
   de grupo como menção — menção é sempre nativa.
5. **Falha de notificação ≠ falha de publicação**: se `relayMessage`
   retornar msgId, a publicação é confirmada; uma falha posterior de
   notificação de menção não invalida o Story (não há como distinguir no
   v6 — no v7 `statusMentions` isola esse canal).
6. **Timeout de relay = resultado incerto**: nunca retry automático
   (anti-duplicata). Bad-request = recusa definitiva → corta o loop e
   abre circuito.

## Regras documentadas (v7.2.0+, para a migração)

1. `statusMentions` aceita **usuários ou grupos** (JIDs), **máx. 5**,
   cada um gera notificação de menção.
2. A doc é explícita: *"Include the people who should see the status in
   `statusJidList`"* — menção não amplia audiência.
3. `groupStatus: true` marca o stanza como status de grupo
   (`<meta is_group_status="true">`) — alternativa para postar como
   status do próprio grupo em vez de broadcast.
4. Resolução LID nativa: `GroupParticipant`/`Contact` expõem `lid` e `pn`;
   `GroupMetadata.addressingMode` indica o modo do grupo — elimina o
   workaround de v6 que ignorava participantes só-LID.
