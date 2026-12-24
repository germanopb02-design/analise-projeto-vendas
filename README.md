# WhatsApp Multi Dispatcher (Electron + Playwright + Node.js)

Aplicativo desktop local para Windows voltado ao gerenciamento de múltiplas instâncias de WhatsApp Web com fila sequencial e proteções avançadas contra bloqueio.

---

## 🚀 Como Rodar o Projeto

### Cliente final (Windows)
Envie a **pasta inteira** do projeto e dê dois cliques em **`WhatsApp Multi.exe`**.
O `.exe` é o runtime do Electron empacotado na raiz (o código do app entra por `resources\app`). Não mova o `.exe` sozinho: os arquivos `.pak`/`.dll`/`icudtl.dat`/`locales`/`resources` ao lado dele e os diretórios `src`, `data`, `sessions` e `node_modules` fazem parte do aplicativo.

- O painel abre direto, sem janela preta.
- Em **Contas / Instâncias**, clique em **Adicionar Novo WhatsApp**, depois em **Abrir / QR Code** e escaneie o QR Code de cada número.
- Em **Fila e Mensagens**, cole os números (1 por linha, com DDD e país), ajuste a mensagem e clique em **Adicionar à Fila**.
- Clique em **Iniciar Fila** para começar o envio sequencial.

### Desenvolvimento
```bash
npm install
npm start
```
> O comando acima irá instalar o `electron` e o `playwright` com o binário do Chromium automaticamente via script `postinstall`.

---

## 🛠 Funcionalidades e Estrutura

- **Múltiplas Contas Ilimitadas**: Cada conta criada possui seu contexto persistente isolado em `./sessions/<id_da_conta>`, permitindo escanear o QR Code de cada número uma única vez.
- **Rotação Round-Robin**: Disparo sequencial alternando entre as contas marcadas como ativas.
- **Anti-Bloqueio e Digitação Humana**:
  - Digitação caractere por caractere com intervalo randômico (`minCharDelay` a `maxCharDelay`).
  - Intervalos randômicos entre mensagens (`minContactDelay` a `maxContactDelay`).
  - Intervalo extra na transição entre contas (`switchAccountDelay`).
  - Limites máximos por hora e dia configuráveis.
- **Suporte a Spintax e Variáveis**:
  - `{Olá|Oi|E aí}`: sorteia aleatoriamente um dos termos.
  - `{saudacao}`: insere automaticamente "bom dia", "boa tarde" ou "boa noite" conforme o horário.
- **Persistência Local**:
  - Configurações salvas em `./data/config.json`.
  - Fila salva em `./data/queue.json` com status persistido a cada envio.
