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
        'A trend over time, by month, by four months or by year.',
        'A per-person view, so you can see each person\'s share.',
      ] },
      { type: 'p', text: 'Every figure comes from the same entries you see in Movements. Nothing is estimated or projected.' },
      { type: 'p', text: 'The totals and the breakdown count exactly the days you chose. The charts always show whole months, so that one can be compared with another: a period that starts on 30 November shows all of November, and says so above the chart. The month in progress is drawn paler.' },
      { type: 'p', text: 'A paid invoice and a contract are income too. They have no category, so the breakdown of income gives each of them a row of its own, and the rows always add up to the total.' },
    ],
  },
  {
    id: 'investments',
    title: 'Investments and the portfolio',
    blocks: [
      { type: 'p', text: 'Investments keeps track of what the household owns besides the money in the current account: funds, ETFs, shares, a savings account, a property. It is a separate ledger from income and expenses, and it works the same way — typed in by hand, on your own device.' },
      { type: 'h3', text: 'Assets, operations, prices' },
      { type: 'p', text: 'Three things are recorded, and in this order.' },
      { type: 'steps', items: [
        'The asset: what you own. A name, its type, where it is held, and whose it is.',
        'The operations on it: buying, selling, a dividend, a fee.',
        'Its price, now and then, so the app can work out what the position is worth today.',
      ] },
      { type: 'p', text: 'An asset is held in one of two shapes, and it matters. A fund or a share is a number of units bought at a price: you record the quantity, and the value follows the price per unit. A savings account or a property is one single thing: there is no quantity, and its price is simply what the whole thing is worth. What you pay in or take out after that adds to it, until you enter a new value.' },
      { type: 'p', text: 'You can start from something you already had: record an account or a property and just enter its value. That first value is where it starts from, and only what happens afterwards counts as a gain or a loss.' },
      { type: 'h3', text: 'Amounts and commissions' },
      { type: 'p', text: 'The amount of an operation is what actually left or entered the account — the figure on the statement, commission included. If you know the commission, put it in the field below: it is part of that amount, not on top of it. The price per unit appears underneath as you type, so you can check the two numbers before saving.' },
      { type: 'h3', text: 'Prices' },
      { type: 'p', text: 'Prices are entered by hand, one per asset per day. A price older than a week is still used, and labelled as old, so a figure nobody has refreshed never presents itself as today\'s. A position nobody has ever valued is shown at what it cost, and says so.' },
      { type: 'p', text: 'If whoever runs the server has turned it on, a Fetch prices button appears for assets that carry a ticker. The server asks the price provider, not your phone, and you see every price with its currency before anything is saved. A price in a currency other than yours cannot be saved: nothing is converted. It is off unless somebody enabled it.' },
      { type: 'h3', text: 'Why an investment is not an expense' },
      { type: 'p', text: 'Buying a fund does not make you poorer: the money moved from one place you keep it to another. So investment operations do not appear in income, expenses or the balance, and the Statistics screen is unaffected by them.' },
      { type: 'p', text: 'The cash really did leave the current account, though. If you want that recorded too, tick "Record this as a movement too" when saving the operation and an ordinary movement is written alongside it. Editing the operation later leaves that movement alone; deleting the operation deletes it as well, and both come back if you undo.' },
      { type: 'h3', text: 'What the figures mean' },
      { type: 'ul', items: [
        'Value now: what the positions are worth at the latest price for each.',
        'Invested: what the holdings you still have cost you, commissions included.',
        'Gain/loss: the whole result — the difference between value and cost, plus what you made on what you sold, plus dividends, interest and rent, less fees. It is the same figure everywhere, closed assets included.',
        'The percentage under it compares that result with the most you had paid in at any one time. Selling part of a fund, or moving the money to another one, does not change what it is measured against.',
        'The chart shows value against the money paid in. The gap between the two lines is the gain, apart from dividends, rent and fees, which never pass through the value; the table below includes them.',
      ] },
      { type: 'note', text: 'The cost of a holding is the average of what you paid for it. When you sell part of a position, the cost that leaves is that average — not the price of the oldest units. It is the honest figure for keeping track at home; a tax return may want the other one.' },
      { type: 'h3', text: 'Closing an asset' },
      { type: 'p', text: 'When you no longer hold something, close it rather than deleting it: the history stays, and with it the gains it made while you had it. If there is still something in it, you are asked what you received: that is recorded as the last sale or withdrawal, and nothing is left behind in the totals. Deleting is only offered for an asset that never had an operation.' },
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
      { type: 'p', text: 'The backup that matters is made on the machine hosting the budget, by whoever looks after it, with the command python manage.py backup. It writes one file, to be kept on another disk. The installation guide explains how to make one every week by itself.' },
      { type: 'p', text: 'When a backup is put back, open the app once on every device. Each one compares what it has with what came back, and sends what is missing: entries made after the backup are lost only if no device has them.' },
      { type: 'p', text: 'From Settings you can also export the active budget as a JSON file, to use the numbers in something else. DOMUS cannot read that file back in.' },
      { type: 'note', text: 'Nothing here ever leaves your household. There is no cloud, no account and no third party: the only machine your data reaches is the one you chose to run the server on.' },
    ],
  },
];
