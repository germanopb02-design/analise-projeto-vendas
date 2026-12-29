# Notas de build — VENDAS

## Executável único e ícone
- `WhatsApp Vendas.exe` é uma cópia real de `node_modules\electron\dist\electron.exe`; nunca hardlink (o build modifica o binário).
- O ícone do painel é `assets/app-icon-256.png` (usado em `src/renderer/index.html`) e `assets/app-icon.ico` (janela, `src/main/main.js`), gerados por `scripts\Generate-AppIcon.ps1`.
- `build.ps1` embute o ícone no exe por padrão via `scripts\Set-ExeIcon.ps1` (`BeginUpdateResource`/`UpdateResource`). `-NoIcon` gera o exe padrão; `-WithIcon` continua aceito por compatibilidade.

## Smart App Control (SAC) — obrigatório para builds
- SAC está **On** nesta máquina: qualquer `electron.exe` com bytes alterados é bloqueado (eventos 3033/3077 em `Microsoft-Windows-CodeIntegrity/Operational`, "Enterprise signing level").
- O build por isso **assina o exe** com o certificado autoassinado local `CN=Vendas Local Build (Rafael)` (stores `Cert:\CurrentUser\My`, `Root` e `TrustedPublisher`), criado/garantido por `Ensure-BuildCert` no `build.ps1`. Não apagar esse certificado — sem ele o exe com ícone não abre.
- Defender/SAC segura o exe recém-escrito por alguns segundos; todas as escritas no binário passam por `Invoke-WithRetry` no `build.ps1`.

## Ferramentas
- Não há Node no PATH. Node portátil: `C:\Users\Rafael\Desktop\BOT FISH\runtime\node\node.exe`.
- Testes: `& "...\node.exe" --test "tests/*.test.js"` (177 testes; os arquivos `live-*`, `probe-*`, `*-ui-check.js` não rodam no glob e não devem ser executados em rotina — podem tocar instâncias reais).

## Regras permanentes da pasta
- Apenas UM `.exe` na raiz; nenhum `.lnk`; sem sobras de build.
- Isolamento de `data`/`sessions`/`media` entre VENDAS e LOJAS não pode ser tocado.

## Regra permanente de função da conta (fail-closed)
- `config.accounts[].role`: `'principal'` | `'divulgacao'` | ausente. `src/services/accountRoles.js` é a régua única (`canDivulgar`/`assertCanDivulgar`/`assertAccountCanDivulgar` → erro `ACCOUNT_ROLE_FORBIDDEN`).
- PRINCIPAL e contas SEM classificação nunca transmitem: dispatcher, filas, Stories (v6+v7 `publishStoryForGroup`), warmup, respostas/anexos/contato em conversa, join-group-links e automações de saída de grupo — todos filtram/bloqueiam por role.
- `principal:true` legado continua valendo como principal. Desmarcar Principal NÃO promove a divulgação (volta a sem classificação).
- Classificação UI: seletor `Função` no card da conta (`set-account-role` IPC). Novas contas nascem sem classificação = bloqueadas até classificar.
- Testes: `tests/accountRoles.test.js` (12 cenários). Fixtures de teste precisam de `role:'divulgacao'` nas contas que transmitem.
