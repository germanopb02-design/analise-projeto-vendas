# Proposta de arquitetura — Stories com Baileys 7.3.0 isolado

> Documento de proposta. **Nada implementado.** Baseado na avaliação
> isolada em `migration-eval/` (ver MIGRATION-EVAL.md e resultados abaixo).

## 1. Situação atual (v6)

- `storyBaileysService.js` é o **único** consumidor de `@whiskeysockets/baileys`
  no todo o app (verificado por grep em `src/`): Conversas/Grupos/Vendas usam
  WhatsApp Web via Playwright (`instanceManager`), não Baileys.
- O serviço já é um singleton por conta com socket próprio, authDir próprio
  (`data/story-sessions/<accId>`), eventos próprios e guarda de publicação
  (`storyPublishGuard`) que já cede rota ao conversationMonitor.
- `loadBaileys()` usa `import()` dinâmico — o app é CJS e sobrevive à troca
  ESM↔CJS sem refactor.

## 2. Restrição descoberta: conflito de sessão (440)

Smoke tests de hoje provaram: **duas sockets com as mesmas credenciais não
coexistem**. Quando a cópia v7 conectou, as sessões v6 originais do app
receberam `DisconnectReason 440 — Stream Errored (conflict)` e caíram; o app
reconectou automaticamente em ~4s sem logout e sem perda de sessão.

Implicações:
- Validação v7 exige **parar a sessão v6 da conta** antes de conectar a v7
  (ou aceitar flapping de ~segundos durante o teste).
- Em produção, a troca v6→v7 deve ser **atômica por conta**: desconectar v6,
  conectar v7, validar, só então liberar publicação. Sem estado intermediário
  com as duas versões vivas.
- O app já tem `story-baileys-disconnect`/`reset` — reutilizáveis como
  primitiva de "drenar antes de trocar".

## 3. Arquitetura proposta: "story socket v7 sidecar"

Em vez de migrar o pacote Baileys do app inteiro (impacto zero hoje, mas
acopla Stories a qualquer breaking change futura do Baileys principal),
proposta em duas opções:

### Opção A — Pacote paralelo (recomendada)

```
node_modules/@whiskeysockets/baileys   → v6.7.24 (inalterado, nada usa hoje
                                         exceto storyBaileysService)
node_modules/baileys                    → 7.3.0 ( Stories v7 )
```

- `package.json`: adicionar `"baileys": "7.3.0"` como dependência **adicional**;
  manter `@whiskeysockets/baileys` enquanto a v6 do Stories existir.
- Novo `storyBaileysV7Service.js` (ou flag `engine:'v7'` no serviço atual):
  - mesmo contrato público de `storyBaileysService` (connect/disconnect/
    status/groups/publishStoryForGroup);
  - `loadBaileysV7()` → `import('baileys')`;
  - `publishStoryForGroup` reescrito para `sendMessage('status@broadcast',
    {image|video, caption}, {statusJidList, statusMentions})`;
  - **top-5 menções**: selecionar grupos (ex.: por audiência/recência) —
    `MAX_STATUS_MENTIONS=5` é limite duro do protocolo;
  - `statusJidList`: reconstruir como **audiência** (PNs dos participantes,
    cap defensivo) — semanticamente correto na v7;
  - notices de menção (`sendStatusMentionNotices`) são automáticas — não
    implementar nada extra;
  - manter `executeUSyncQuery` chunking APENAS se o gargalo de 500+ JIDs
    persistir (a API existe em v7 — `socket.js` — mas o comportamento
    interno mudou; revalidar antes de portar o patch).
- Seleção de engine por conta via config (`stories.engine: 'v6'|'v7'`),
  permitindo migração gradual conta a conta e rollback por flag.
- Suspensão atual (`storyBaileysSuspended`) permanece até a prova real.

### Opção B — Troca direta do pacote

Subir `@whiskeysockets/baileys` para 7.x (o alias escopado publica 7.x) e
reescrever `publishStoryForGroup`. Menos arquivos, mas quebra o isolamento:
qualquer regressão v7 afeta o único consumidor (Stories) — que por sorte é
justamente o módulo em avaliação. Se no futuro outro módulo usar Baileys,
esta opção acopla tudo.

**Recomendação: Opção A** — preserva rollback instantâneo (flag/config),
permite A/B por conta e não toca no pacote que a v6 usa.

## 4. O que muda no comportamento do produto

| Aspecto | v6 atual | v7 proposto |
|---|---|---|
| Menção de grupos | `contextInfo.mentionedJid` (nunca comprovada) | `statusMentions` oficial + notificação por grupo |
| Limite de menções | nenhum (mas rejeitado) | **5 grupos por Story** |
| Audiência (`statusJidList`) | membros de grupo (errado) | PNs autorizados (correto) |
| Mídia | upload manual precário | `prepareWAMessageMedia` oficial |
| PN/LID | lid-only descartado | `phoneNumber`+`lid` nativos |

**Decisão de produto pendente**: com teto de 5 menções, o lote atual de
12 grupos precisará de (a) priorização dos 5 mais relevantes por Story, ou
(b) múltiplos Stories por execução (uma por grupo/grupo de 5). Definir com
o usuário antes da integração.

## 5. Checklist de validação antes de integrar (ordem)

1. Smoke v7 das sessões das 2 contas pareadas — **feito** (ambas conectam,
   grupos e PN/LID OK).
2. Conta sem sessão (...832): pareamento v7 do zero quando/quando necessário.
3. **Publicação real controlada** (única prova que falta): 1 conta, audiência
   mínima, `statusMentions` = 1 grupo; verificar stanza aceita, notificação
   de menção recebida nos grupos, e ausência de bad-request.
4. Re-teste do chunking USync se audiência >~200 JIDs.
5. Regressão: reconexão, queda de rede, `loggedOut`, reset de sessão.
6. Só então: implementar Opção A atrás de flag, manter `storyBaileysSuspended`
   até evidência, e só liberar o circuito `broadcast` após sucesso real.

## 6. Riscos residuais

- **Menção nativa ainda não comprovada no servidor** — implementação oficial
  ≠ aceitação garantida; único teste que decide é a publicação real.
- Conflito 440: qualquer teste v7 com app rodando derruba a sessão v6 da
  conta por segundos — agendar janelas ou aceitar flapping.
- v7 é ESM e pacote novo: `import()` dinâmico já resolve; `require('baileys')`
  em scripts CJS precisará de `.mjs`.
- `creds.registered=false` nas sessões v6: v7 conectou mesmo assim, mas
  comportamento em re-pareamento/expiração precisa observação.
- App State Sync: formato de arquivos compatível na leitura; escrita de
  novas chars (`device-list`, `lid-mapping`, `creds.json.bak`) observada na
  cópia — inócua, mas documenta divergência de formato.
