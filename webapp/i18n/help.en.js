// The user manual, in English. Loaded on demand by js/views/help.js.
// Blocks are data, never markup — see the note at the top of that file.

export default [
  {
    id: 'getting-started',
    title: 'Getting started',
    blocks: [
      { type: 'p', text: 'The budget lives on a server someone in your household runs — usually a PC at home. This app keeps a complete copy of it on your device, so it works with or without a network and syncs by itself when the server is reachable.' },
      { type: 'steps', items: [
        'Ask whoever runs the server for an access code.',
        'Enter the server address (the same one you use to open the app at home) and the code.',
        'From that moment this device holds its own full copy of the budget.',
      ] },
      { type: 'p', text: 'A code is entered once, when you add the budget. You never need it again on that device.' },
      { type: 'note', text: 'Install the app to your home screen for the best experience: it then opens like any other app, full screen, and starts instantly even offline.' },
    ],
  },
  {
    id: 'add-movement',
    title: 'Recording an income or expense',
    blocks: [
      { type: 'p', text: 'The Add screen is the front door and is built to be quick: amount, date, category, who it was for. Everything else is optional.' },
      { type: 'steps', items: [
        'Open Add.',
        'Type the amount and choose whether it is money in or money out.',
        'Pick the date — Today and Yesterday are one tap away.',
        'Choose a category and subcategory. A suggestion appears based on what you usually pick for a similar entry.',
        'Choose who it concerns. With more than one person selected the amount is split into equal parts.',
        'Save.',
      ] },
      { type: 'p', text: 'The entry is saved on your device immediately, whether or not the server is reachable. It reaches everyone else at the next sync.' },
    ],
  },
  {
    id: 'amount-formulas',
    title: 'Amounts: formulas and splitting',
    blocks: [
      { type: 'h3', text: 'Formulas' },
      { type: 'p', text: 'The amount field does arithmetic, so you can add up a receipt without leaving the app. Type an expression and the result appears underneath as you go.' },
      { type: 'ul', items: [
        'Add, subtract, multiply and divide: 12.50 + 3 + 7.20',
        'Multiplication for repeated items: 4 * 2.50',
        'Parentheses when you need them: (30 + 12) / 2',
      ] },
      { type: 'h3', text: 'Splitting between people' },
      { type: 'p', text: 'Select more than one person and the amount is divided into equal parts. Odd cents go to the first people in the list, so the parts always add up to exactly the total — never a cent more or less.' },
    ],
  },
  {
    id: 'edit-delete',
    title: 'Changing or deleting something',
    blocks: [
      { type: 'steps', items: [
        'Open Movements.',
        'Tap the entry you want to change.',
        'Edit any field and save, or delete it.',
      ] },
      { type: 'p', text: 'Deleting shows an Undo button for a few seconds. After that the entry is gone from every device at the next sync — though nothing is ever erased from the server\'s file outright, so a backup still has it.' },
    ],
  },
  {
    id: 'recurrences',
    title: 'Fixed expenses that repeat',
    blocks: [
      { type: 'p', text: 'Rent, subscriptions, insurance: record them once and the app enters them for you, weekly, monthly or yearly.' },
      { type: 'steps', items: [
        'Fill in the entry as usual on the Add screen.',
        'Turn on Repeat and choose how often.',
        'Optionally set an end date. Leave it empty to repeat indefinitely.',
        'Save.',
      ] },
      { type: 'p', text: 'Occurrences are created when they come due, including any that fell due while the app was closed. They appear as ordinary entries and can be edited or deleted one by one without affecting the rest.' },
      { type: 'h3', text: 'Extending, pausing, ending' },
      { type: 'p', text: 'Settings lists every repetition with its next occurrence. Open one to change the amount, pause it, extend it or end it. A repetition approaching its end date is flagged in amber a few weeks ahead, on the Add screen and in Settings, so a subscription never lapses unnoticed.' },
    ],
  },
  {
    id: 'invoices-contracts',
    title: 'Invoices and contracts',
    blocks: [
      { type: 'p', text: 'Besides ordinary income and expenses, the app tracks two things that need a paper trail rather than just a number.' },
      { type: 'h3', text: 'Invoices' },
      { type: 'p', text: 'An invoice carries a year and a number, and the app proposes the next free number per person per year. It stays marked as unpaid until you set a payment date, so what is still owed to you is always visible.' },
      { type: 'h3', text: 'Contracts' },
      { type: 'p', text: 'A contract records a payment with the other party\'s name and any notes, without the numbering an invoice needs.' },
      { type: 'note', text: 'Two people cannot end up with the same invoice number: the server refuses the second one and the app tells you.' },
    ],
  },
  {
    id: 'search-filter',
    title: 'Finding something',
    blocks: [
      { type: 'p', text: 'Movements shows everything, most recent first, with a running total for whatever you are currently looking at.' },
      { type: 'ul', items: [
        'Search by text across the subject and the description.',
        'Filter by period, category, person, direction or amount range.',
        'Sort by date or by amount.',
        'Active filters are listed as chips you can remove one at a time.',
      ] },
      { type: 'p', text: 'The total at the top always reflects the filters in force, so it answers "how much did we spend on this" directly.' },
    ],
  },
  {
    id: 'statistics',
    title: 'Understanding the numbers',
    blocks: [
      { type: 'p', text: 'Statistics summarises a period you choose: last week, last month, this year, or dates you set yourself.' },
      { type: 'ul', items: [
        'Income against expenses, and the balance.',
        'A breakdown by category, with each category\'s share and how it moved against the previous period.',
        'A trend over time, by month or quarter.',
        'A per-person view, so you can see each person\'s share.',
      ] },
      { type: 'p', text: 'Every figure comes from the same entries you see in Movements. Nothing is estimated or projected.' },
    ],
  },
  {
    id: 'categories',
    title: 'Categories',
    blocks: [
      { type: 'p', text: 'Your budget starts with a set of categories and subcategories. They are yours to change: rename, reorder, add and remove them in Settings.' },
      { type: 'note', text: 'Renaming a category also rewrites the entries already recorded under it, and the templates of any repetitions, so your history stays consistent. A category still in use cannot be deleted — move those entries elsewhere first.' },
      { type: 'p', text: 'Category changes apply to the whole household, not just your device.' },
    ],
  },
  {
    id: 'language-currency',
    title: 'Language and currency',
    blocks: [
      { type: 'p', text: 'Settings has a language and currency card. Both apply to this device only: changing them affects nothing for anyone else, and applies to every budget you follow.' },
      { type: 'p', text: 'The language also decides how dates and numbers are written, and how the amount field reads what you type.' },
      { type: 'note', text: 'Changing the currency changes only how amounts are displayed. Nothing is converted — the numbers already recorded stay exactly as they are.' },
      { type: 'p', text: 'Category names are not translated, because they are data rather than labels: they were typed by someone in your household and are stored inside every entry. Rename them yourself if you would rather have them in another language.' },
    ],
  },
  {
    id: 'offline-sync',
    title: 'Offline and syncing',
    blocks: [
      { type: 'p', text: 'Being offline is an ordinary state, not a failure. Everything you do is saved on your device first and sent on when the server is reachable again — you can record a whole shopping trip with no signal at all.' },
      { type: 'p', text: 'The badge at the top says where things stand: synced, syncing, offline, or how many changes are still waiting to go out. Tap it to sync immediately.' },
      { type: 'p', text: 'When the same entry is changed on two devices at once, the most recent change wins and every device ends up showing it.' },
      { type: 'p', text: 'If the server refuses an entry — an invoice number somebody else has just used, for instance — the badge says so until you deal with it. Tap it to see which entry and why, then correct it, send it again or discard it.' },
    ],
  },
  {
    id: 'access',
    title: 'Access, read-only and revoking',
    blocks: [
      { type: 'p', text: 'Access codes are created and revoked on the machine that hosts the budget, from the command line. The app has no way to grant access to anybody — which is exactly why nothing on your phone can give the budget away.' },
      { type: 'h3', text: 'Read-only' },
      { type: 'p', text: 'A read-only code gives the whole picture — every entry, every statistic — but nothing can be added or changed. It is a real way to use the budget, not a broken one: useful for someone who consults a budget they do not keep.' },
      { type: 'h3', text: 'When a code is revoked' },
      { type: 'p', text: 'Revoking stops that device reading and writing from that moment. Data already downloaded stays on it: revoking is not remote erasure, and no one should expect it to be.' },
    ],
  },
  {
    id: 'backup',
    title: 'Keeping your data safe',
    blocks: [
      { type: 'p', text: 'The real database is the file on the machine hosting the budget. Copy it somewhere else from time to time — that is the backup that matters.' },
      { type: 'p', text: 'From Settings you can also export the active budget as a JSON file, as a portable second copy or to feed the numbers into something else.' },
      { type: 'note', text: 'Nothing here ever leaves your household. There is no cloud, no account and no third party: the only machine your data reaches is the one you chose to run the server on.' },
    ],
  },
];
