// Registro de contas publicando Story no momento. O socket Baileys é
// independente da página Chromium, então o accountLock da via Web NÃO
// protege o envio Baileys — este guard é a trava compartilhada que o
// dispatcher liga durante o lote e que main/conversationMonitor
// consultam para adiar varreduras de saída de grupos e backfills na
// conta que está publicando (evita disputar banda/socket no relay).
const publishing = new Set();

module.exports = {
  begin(accountId) {
    const id = String(accountId || '');
    if (id) publishing.add(id);
  },
  end(accountId) {
    publishing.delete(String(accountId || ''));
  },
  isPublishing(accountId) {
    return publishing.has(String(accountId || ''));
  },
  clear() {
    publishing.clear();
  }
};
