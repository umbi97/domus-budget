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

  // --- guida -----------------------------------------------------------
  'settings.help.title': 'Guida',
  'settings.help.body': 'Come funziona ogni schermata, e come si fanno le cose che fai spesso.',
  'settings.help.open': 'Apri la guida',
  'help.title': 'Guida',
  'help.intro': 'Tutto quello che segue funziona anche offline: è memorizzato su questo dispositivo insieme all’app.',
  'help.unavailable': 'Non è stato possibile caricare la guida. Chiudi e riapri l’app: all’avvio ripara i propri file.',
  'help.back': 'Torna alle impostazioni',
};
