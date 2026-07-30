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

  // --- repetitions: sheet and notice -------------------------------------
  'recurrence.invoiceTitled': 'Invoice — {subject}',
  'recurrence.invoiceOf': 'Invoice from {name}',
  'recurrence.sheetTitle': 'Repetition',
  'recurrence.expiringWithDate': 'Ending soon: the last occurrence is {date}. Extend the end date, or close the repetition.',
  'recurrence.expiringNoDate': 'This repetition will not record any further occurrences. Extend the end date, or close it.',
  'recurrence.summary': '{type} · {frequency} · since {date}. Changes apply to future occurrences only; those already recorded are untouched.',
  'recurrence.amountLabel': 'Amount',
  'recurrence.extendMonths': '+{count} months',
  'recurrence.extendYear': '+1 year',
  'recurrence.noEnd': 'No end date',
  'recurrence.endLabel': 'End of repetition (optional)',
  'recurrence.endHint': 'Leave empty to repeat indefinitely.',
  'recurrence.amountPositive': 'Enter an amount greater than zero.',
  'recurrence.endAfterStart': 'The end must come after the start date.',
  'recurrence.updated': 'Repetition updated ✓',
  'recurrence.close': 'Close repetition',
  'recurrence.suspend': 'Pause',
  'recurrence.resume': 'Resume',
  'recurrence.closed': 'Repetition closed ✓',
  'recurrence.suspended': 'Repetition paused ✓',
  'recurrence.resumed': 'Repetition resumed ✓',
  'recurrence.delete': 'Delete repetition',
  'recurrence.deleted': 'Repetition deleted ✓',
  'recurrence.deleteNote': 'Entries already recorded will not be deleted.',
  'recurrence.notice.title': {
    one: 'A repetition is about to end',
    other: '{count} repetitions are about to end',
  },
  'recurrence.notice.lastOn': 'last occurrence on {date}',
  'recurrence.notice.noneLeft': 'no occurrences left',
  'recurrence.notice.review': 'Review',
  'recurrence.notice.later': 'Later',
  'recurrence.notice.more': {
    one: '{count} more in Settings → Repetitions.',
    other: '{count} more in Settings → Repetitions.',
  },

  // --- settings: budget --------------------------------------------------
  'settings.budget.title': 'Budget',
  'settings.budget.editor': '{host} · you may edit.',
  'settings.budget.viewer': '{host} · read-only: you can see everything, but not record or change it. Access codes are issued on the machine that hosts the budget.',
  'settings.budget.revoked': 'This device’s access has been revoked: data is no longer being synced.',
  'settings.budget.noCode': 'This budget has no access code yet: the data stays on this device and is not synced.',
  'settings.budget.enterCode': 'Enter code',
  'settings.budget.switch': 'Switch budget',

  // --- settings: members -------------------------------------------------
  'settings.members.title': 'Household members',
  'settings.members.empty': 'Add the people this budget covers. At least one is needed before anything can be recorded.',
  'settings.members.none': 'No members in this budget.',
  'settings.members.nameAria': 'Name of member {name}',
  'settings.members.renameAria': 'Rename {name}',
  'settings.members.newPlaceholder': 'Name of the new member',
  'settings.members.added': '{name} added ✓',
  'settings.members.renamed': 'Name updated ✓',

  // --- settings: categories ----------------------------------------------
  'settings.categories.title': 'Categories',
  'settings.categories.count': {
    one: '{count} subcategory', other: '{count} subcategories',
  },
  'settings.categories.notSynced': 'Categories become editable after the first sync with the server.',
  'settings.categories.hint': 'Changes apply to the whole household. Renaming a category also updates the entries already recorded under it.',
  'settings.categories.newPlaceholder': 'New category',
  'settings.categories.newAria': 'Name of the new category',
  'settings.categories.duplicate': 'A category with this name already exists',
  'settings.categories.duplicateInline': 'A category with this name already exists.',
  'settings.categories.nameEmpty': 'The name cannot be empty.',
  'settings.categories.added': '{name} added ✓',
  'settings.categories.moveUp': 'Move {name} up',
  'settings.categories.moveDown': 'Move {name} down',
  'settings.categories.iconLabel': 'Icon',
  'settings.categories.iconHint': 'One emoji, e.g. 🏠',
  'settings.categories.saved': 'Category saved ✓',
  'settings.categories.savedUpdated': {
    one: 'Category saved · {count} entry updated ✓',
    other: 'Category saved · {count} entries updated ✓',
  },
  'settings.categories.deleted': 'Category deleted ✓',
  'settings.categories.delete': 'Delete category',
  'settings.categories.inUse': {
    one: 'Used by {count} entry', other: 'Used by {count} entries',
  },
  'settings.categories.inUseBlocked': {
    one: 'Used by {count} entry: move it to another category before deleting this one.',
    other: 'Used by {count} entries: move them to another category before deleting this one.',
  },

  'settings.subcategories.title': 'Subcategories',
  'settings.subcategories.aria': 'Subcategory {name}',
  'settings.subcategories.newPlaceholder': 'New subcategory',
  'settings.subcategories.newAria': 'Name of the new subcategory',
  'settings.subcategories.duplicate': 'That subcategory already exists',
  'settings.subcategories.saved': 'Subcategory saved ✓',
  'settings.subcategories.savedUpdated': {
    one: 'Subcategory saved · {count} entry updated ✓',
    other: 'Subcategory saved · {count} entries updated ✓',
  },
  'settings.subcategories.deleted': 'Subcategory deleted ✓',
  'settings.subcategories.added': '{name} added ✓',

  // --- settings: repetitions ---------------------------------------------
  'settings.recurrences.title': 'Repetitions',
  'settings.recurrences.empty': 'No active repetitions. While adding an entry, turn on “Repeat” to record rent, subscriptions and other fixed costs automatically.',
  'settings.recurrences.paused': 'paused',
  'settings.recurrences.next': 'next: {date}',
  'settings.recurrences.ended': 'ended',
  'settings.recurrences.expiring': 'Ending soon',

  // --- settings: sync and backup -----------------------------------------
  'settings.sync.title': 'Syncing',
  'settings.sync.info': 'Device: {device} · Last sequence received: {seq}. Data syncs automatically whenever the budget’s server is reachable.',
  'settings.sync.now': 'Sync now',
  'settings.backup.title': 'Backup',
  'settings.backup.body': 'Download a copy of the active budget as JSON. The real database is the SQLite file on the machine hosting the budget: copy that somewhere safe from time to time.',
  'settings.backup.export': 'Export data (JSON)',
  'settings.backup.filename': 'budget-backup',

  // --- help ------------------------------------------------------------
  'settings.help.title': 'Guide',
  'settings.help.body': 'How every screen works, and how to do the things you do often.',
  'settings.help.open': 'Open the guide',
  'help.title': 'Guide',
  'help.intro': 'Everything below works offline too — it is stored on this device along with the app.',
  'help.unavailable': 'The guide could not be loaded. Close and reopen the app: it repairs its own files when it starts.',
  'help.back': 'Back to settings',
};
