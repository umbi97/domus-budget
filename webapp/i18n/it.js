// Catalogo italiano. Ogni chiave presente in en.js deve esistere anche qui;
// tools/check-i18n.mjs lo verifica.

export default {
  // --- guscio dell'app -------------------------------------------------
  'app.tagline': 'Bilancio familiare privato: movimenti, fatture, contratti e statistiche.',
  'app.defaultBudgetName': 'Bilancio',

  'nav.add': 'Inserisci',
  'nav.movements': 'Movimenti',
  'nav.stats': 'Statistiche',
  'nav.settings': 'Impostazioni',

  'role.editor': 'Modifica',
  'role.viewer': 'Sola lettura',

  // --- indicatore di sincronizzazione ----------------------------------
  'sync.syncing': 'Sincronizzazione…',
  'sync.synced': 'Sincronizzato',
  'sync.readOnly': 'Sola lettura',
  'sync.conflict': 'Conflitti da risolvere',
  'sync.codeRequired': 'Codice richiesto',
  'sync.revoked': 'Accesso revocato',
  'sync.offline': 'Offline',
  'sync.unreachable': 'Server non raggiungibile',
  'sync.idle': '…',
  'sync.pending': { one: '{count} in attesa', other: '{count} in attesa' },

  // --- tipi di record e frequenze --------------------------------------
  'recordType.transaction': 'Entrata/Uscita',
  'recordType.invoice': 'Fattura',
  'recordType.contract': 'Contratto',

  'frequency.weekly': 'Ogni settimana',
  'frequency.monthly': 'Ogni mese',
  'frequency.annual': 'Ogni anno',

  // --- errori dello strato dati ----------------------------------------
  'error.noActiveBudget': 'nessun bilancio attivo',
  'error.readOnlyBudget': 'bilancio in sola lettura',

  // --- collegamento al server ------------------------------------------
  'pairing.invalidAddress': 'Indirizzo non valido.',
  'pairing.unreachable': 'Server non raggiungibile a questo indirizzo.',
  'pairing.notThisApp': 'A questo indirizzo risponde qualcos’altro, non {app}.',
  'pairing.invalidCode': 'Codice non valido.',
  'pairing.tooManyAttempts': {
    one: 'Troppi tentativi. Riprova fra {count} minuto.',
    other: 'Troppi tentativi. Riprova fra {count} minuti.',
  },
  'pairing.failed': 'Collegamento non riuscito. Riprova.',

  // --- vocabolario condiviso -------------------------------------------
  'common.close': 'Chiudi',
  'common.save': 'Salva',
  'common.cancel': 'Annulla',
  'common.delete': 'Elimina',
  'common.add': 'Aggiungi',
  'common.rename': 'Rinomina',
  'common.undo': 'Annulla',
  'common.today': 'Oggi',
  'common.yesterday': 'Ieri',
  'common.name': 'Nome',
  'common.notes': 'Note',
  'common.emptyValue': '—',
  'common.amountPlaceholder': '0{sep}00  (anche formule: 12{sep}5+3)',
  'common.invalidFormula': 'Formula non valida',

  // --- impostazioni: lingua e valuta -----------------------------------
  'settings.appearance.title': 'Lingua e valuta',
  'settings.appearance.hint': 'Impostazione solo di questo dispositivo: non cambia nulla per il resto della famiglia, e vale per tutti i bilanci che segui.',
  'settings.language.label': 'Lingua',
  'settings.currency.label': 'Valuta',
  'settings.currency.hint': 'Riguarda solo come vengono mostrati gli importi. Non viene convertito niente: i numeri già registrati restano identici.',

  // --- ricorrenze: scheda e avviso ---------------------------------------
  'recurrence.invoiceTitled': 'Fattura — {subject}',
  'recurrence.invoiceOf': 'Fattura di {name}',
  'recurrence.sheetTitle': 'Ricorrenza',
  'recurrence.expiringWithDate': 'Ripetizione in scadenza: l’ultima occorrenza è il {date}. Prolunga la fine ripetizione oppure concludi la ricorrenza.',
  'recurrence.expiringNoDate': 'Questa ricorrenza non registrerà altre occorrenze. Prolunga la fine ripetizione oppure concludila.',
  'recurrence.summary': '{type} · {frequency} · dal {date}. Le modifiche valgono solo per le occorrenze future; quelle già registrate non cambiano.',
  'recurrence.amountLabel': 'Importo',
  'recurrence.extendMonths': '+{count} mesi',
  'recurrence.extendYear': '+1 anno',
  'recurrence.noEnd': 'Senza scadenza',
  'recurrence.endLabel': 'Fine ripetizione (facoltativa)',
  'recurrence.endHint': 'Lascia vuoto per ripetere senza scadenza.',
  'recurrence.amountPositive': 'Inserisci un importo maggiore di zero.',
  'recurrence.endAfterStart': 'La fine deve essere successiva alla data di inizio.',
  'recurrence.updated': 'Ricorrenza aggiornata ✓',
  'recurrence.close': 'Concludi ricorrenza',
  'recurrence.suspend': 'Sospendi',
  'recurrence.resume': 'Riattiva',
  'recurrence.closed': 'Ricorrenza conclusa ✓',
  'recurrence.suspended': 'Ricorrenza sospesa ✓',
  'recurrence.resumed': 'Ricorrenza riattivata ✓',
  'recurrence.delete': 'Elimina ricorrenza',
  'recurrence.deleted': 'Ricorrenza eliminata ✓',
  'recurrence.deleteNote': 'I movimenti già registrati non verranno eliminati.',
  'recurrence.notice.title': {
    one: 'Una ripetizione sta per terminare',
    other: '{count} ripetizioni stanno per terminare',
  },
  'recurrence.notice.lastOn': 'ultima occorrenza il {date}',
  'recurrence.notice.noneLeft': 'nessuna occorrenza rimasta',
  'recurrence.notice.review': 'Rivedi',
  'recurrence.notice.later': 'Più tardi',
  'recurrence.notice.more': {
    one: 'Un’altra in Impostazioni → Ricorrenze.',
    other: 'Altre {count} in Impostazioni → Ricorrenze.',
  },

  // --- impostazioni: bilancio --------------------------------------------
  'settings.budget.title': 'Bilancio',
  'settings.budget.editor': '{host} · permesso di modifica.',
  'settings.budget.viewer': '{host} · sola lettura: puoi consultare tutto, ma non registrare né modificare. I codici di accesso si generano sulla macchina che ospita il bilancio.',
  'settings.budget.revoked': 'L’accesso di questo dispositivo è stato revocato: i dati non vengono più sincronizzati.',
  'settings.budget.noCode': 'Questo bilancio non ha ancora un codice di accesso: i dati restano su questo dispositivo e non vengono sincronizzati.',
  'settings.budget.enterCode': 'Inserisci codice',
  'settings.budget.switch': 'Cambia bilancio',

  // --- impostazioni: membri ----------------------------------------------
  'settings.members.title': 'Membri della famiglia',
  'settings.members.empty': 'Aggiungi i membri che partecipano al bilancio. Serve almeno un membro per registrare i movimenti.',
  'settings.members.none': 'Nessun membro registrato in questo bilancio.',
  'settings.members.nameAria': 'Nome del membro {name}',
  'settings.members.renameAria': 'Rinomina {name}',
  'settings.members.newPlaceholder': 'Nome del nuovo membro',
  'settings.members.added': '{name} aggiunto ✓',
  'settings.members.renamed': 'Nome aggiornato ✓',

  // --- impostazioni: categorie -------------------------------------------
  'settings.categories.title': 'Categorie',
  'settings.categories.count': {
    one: '{count} sottocategoria', other: '{count} sottocategorie',
  },
  'settings.categories.notSynced': 'Le categorie diventano modificabili dopo la prima sincronizzazione con il server.',
  'settings.categories.hint': 'Le modifiche valgono per tutta la famiglia. Rinominare una categoria aggiorna anche i movimenti già registrati.',
  'settings.categories.newPlaceholder': 'Nuova categoria',
  'settings.categories.newAria': 'Nome della nuova categoria',
  'settings.categories.duplicate': 'Esiste già una categoria con questo nome',
  'settings.categories.duplicateInline': 'Esiste già una categoria con questo nome.',
  'settings.categories.nameEmpty': 'Il nome non può essere vuoto.',
  'settings.categories.added': '{name} aggiunta ✓',
  'settings.categories.moveUp': 'Sposta {name} più in alto',
  'settings.categories.moveDown': 'Sposta {name} più in basso',
  'settings.categories.iconLabel': 'Icona',
  'settings.categories.iconHint': 'Un’emoji, es. 🏠',
  'settings.categories.saved': 'Categoria salvata ✓',
  'settings.categories.savedUpdated': {
    one: 'Categoria salvata · {count} movimento aggiornato ✓',
    other: 'Categoria salvata · {count} movimenti aggiornati ✓',
  },
  'settings.categories.deleted': 'Categoria eliminata ✓',
  'settings.categories.delete': 'Elimina categoria',
  'settings.categories.inUse': {
    one: 'In uso in {count} movimento', other: 'In uso in {count} movimenti',
  },
  'settings.categories.inUseBlocked': {
    one: 'In uso in {count} movimento: per eliminarla, spostalo prima in un’altra categoria.',
    other: 'In uso in {count} movimenti: per eliminarla, spostali prima in un’altra categoria.',
  },

  'settings.subcategories.title': 'Sottocategorie',
  'settings.subcategories.aria': 'Sottocategoria {name}',
  'settings.subcategories.newPlaceholder': 'Nuova sottocategoria',
  'settings.subcategories.newAria': 'Nome della nuova sottocategoria',
  'settings.subcategories.duplicate': 'Sottocategoria già presente',
  'settings.subcategories.saved': 'Sottocategoria salvata ✓',
  'settings.subcategories.savedUpdated': {
    one: 'Sottocategoria salvata · {count} movimento aggiornato ✓',
    other: 'Sottocategoria salvata · {count} movimenti aggiornati ✓',
  },
  'settings.subcategories.deleted': 'Sottocategoria eliminata ✓',
  'settings.subcategories.added': '{name} aggiunta ✓',

  // --- impostazioni: ricorrenze ------------------------------------------
  'settings.recurrences.title': 'Ricorrenze',
  'settings.recurrences.empty': 'Nessuna ricorrenza attiva. Durante l’inserimento, imposta «Ripeti» per registrare automaticamente affitto, abbonamenti e altre spese fisse.',
  'settings.recurrences.paused': 'sospesa',
  'settings.recurrences.next': 'prossima: {date}',
  'settings.recurrences.ended': 'terminata',
  'settings.recurrences.expiring': 'In scadenza',

  // --- impostazioni: sincronizzazione e backup ---------------------------
  'settings.sync.title': 'Sincronizzazione',
  'settings.sync.info': 'Dispositivo: {device} · Ultima sequenza ricevuta: {seq}. I dati vengono sincronizzati automaticamente quando il server del bilancio è raggiungibile.',
  'settings.sync.now': 'Sincronizza ora',
  'settings.backup.title': 'Backup',
  'settings.backup.body': 'Scarica una copia del bilancio attivo in formato JSON. Il database vero è il file SQLite sulla macchina che ospita il bilancio: fanne una copia periodica.',
  'settings.backup.export': 'Esporta dati (JSON)',
  'settings.backup.filename': 'bilancio-backup',

  // --- guida -----------------------------------------------------------
  'settings.help.title': 'Guida',
  'settings.help.body': 'Come funziona ogni schermata, e come si fanno le cose che fai spesso.',
  'settings.help.open': 'Apri la guida',
  'help.title': 'Guida',
  'help.intro': 'Tutto quello che segue funziona anche offline: è memorizzato su questo dispositivo insieme all’app.',
  'help.unavailable': 'Non è stato possibile caricare la guida. Chiudi e riapri l’app: all’avvio ripara i propri file.',
  'help.back': 'Torna alle impostazioni',
};
