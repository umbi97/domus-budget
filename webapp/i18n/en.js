// English catalogue — the reference. Every key here must exist in it.js too;
// tools/check-i18n.mjs enforces that.
//
// Keys are flat and dotted, grouped by the screen that uses them. Plural
// entries are objects keyed by Intl.PluralRules categories and are selected
// with a `count` parameter.

export default {
  // --- app shell -------------------------------------------------------
  'app.tagline': 'Private household budget: transactions, invoices, contracts and statistics.',
  'app.defaultBudgetName': 'Budget',

  'nav.add': 'Add',
  'nav.movements': 'Movements',
  'nav.stats': 'Statistics',
  'nav.settings': 'Settings',

  'role.editor': 'Editor',
  'role.viewer': 'Read-only',

  // --- sync pill -------------------------------------------------------
  'sync.syncing': 'Syncing…',
  'sync.synced': 'Synced',
  'sync.readOnly': 'Read-only',
  'sync.conflict': 'Conflicts to resolve',
  'sync.codeRequired': 'Code required',
  'sync.revoked': 'Access revoked',
  'sync.offline': 'Offline',
  'sync.unreachable': 'Server unreachable',
  'sync.idle': '…',
  'sync.pending': { one: '{count} pending', other: '{count} pending' },

  // --- record types and recurrence frequencies -------------------------
  'recordType.transaction': 'Income/Expense',
  'recordType.invoice': 'Invoice',
  'recordType.contract': 'Contract',

  'frequency.weekly': 'Every week',
  'frequency.monthly': 'Every month',
  'frequency.annual': 'Every year',

  // --- errors raised by the data layer ---------------------------------
  'error.noActiveBudget': 'no active budget',
  'error.readOnlyBudget': 'read-only budget',

  // --- pairing ---------------------------------------------------------
  'pairing.invalidAddress': 'Not a valid address.',
  'pairing.unreachable': 'No server reachable at this address.',
  'pairing.notThisApp': 'Something else answers at this address, not {app}.',
  'pairing.invalidCode': 'Invalid code.',
  'pairing.tooManyAttempts': {
    one: 'Too many attempts. Try again in {count} minute.',
    other: 'Too many attempts. Try again in {count} minutes.',
  },
  'pairing.failed': 'Could not connect. Try again.',

  // --- shared UI vocabulary --------------------------------------------
  'common.close': 'Close',
  'common.save': 'Save',
  'common.cancel': 'Cancel',
  'common.delete': 'Delete',
  'common.add': 'Add',
  'common.rename': 'Rename',
  'common.undo': 'Undo',
  'common.today': 'Today',
  'common.yesterday': 'Yesterday',
  'common.name': 'Name',
  'common.notes': 'Notes',
  'common.emptyValue': '—',
  'common.amountPlaceholder': '0{sep}00  (formulas too: 12{sep}5+3)',
  'common.invalidFormula': 'Invalid formula',

  // --- settings: language and currency ---------------------------------
  'settings.appearance.title': 'Language & currency',
  'settings.appearance.hint': 'A setting for this device only: it changes nothing for the rest of the household, and it applies to every budget you follow.',
  'settings.language.label': 'Language',
  'settings.currency.label': 'Currency',
  'settings.currency.hint': 'Only how amounts are displayed. Nothing is converted — the numbers already recorded stay exactly as they are.',

  // --- help ------------------------------------------------------------
  'settings.help.title': 'Guide',
  'settings.help.body': 'How every screen works, and how to do the things you do often.',
  'settings.help.open': 'Open the guide',
  'help.title': 'Guide',
  'help.intro': 'Everything below works offline too — it is stored on this device along with the app.',
  'help.unavailable': 'The guide could not be loaded. Close and reopen the app: it repairs its own files when it starts.',
  'help.back': 'Back to settings',
};
