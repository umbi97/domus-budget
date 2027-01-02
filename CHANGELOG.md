# Changelog

What changes from one release to the next, for whoever runs a DOMUS server and
for the people using it. The version is in the app under *Settings → About*.

Numbers follow one rule: the last one moves for fixes, the middle one for
something new, and the first one when updating needs more than the three steps in
the [installation guide](docs/INSTALL.md#updating).

## 1.11.0 (2027-01-02)

A card payment made while the server is off can be added at once, from the iPhone.

### Updating to this version

- The three steps in the [installation guide](docs/INSTALL.md#updating) are
  enough. Budget files and the server's own files do not change, and going back to
  1.10.0 only takes putting the earlier files back.
- Whoever already has the shortcut for card payments adds two steps to it: 8 and
  12 in *Guide → Payments from the bank's notifications*. Without them it goes on
  working as before.

### Payments from the bank's notifications

- **With the server off or out of reach, *Entry* says so** and offers *Get it from
  the iPhone*. The shortcut now also writes what it could not send in a file on the
  phone: choose it, and the payment appears with the usual three answers. Until now
  nothing was said, and the payment only came with the next one.
- When the same payment reaches the server later, DOMUS recognises it and does not
  ask again, whatever was decided in the meantime.
- If the server is back and a payment is still missing, the same button is at the
  bottom of *Entry*.

### Fixed

- With very large letters on a narrow phone, the state of the connection at the top
  ran off the screen when the server was away.

## 1.10.0 (2027-01-01)

Card payments can come into DOMUS from the bank's own notifications, on an iPhone.
Each one waits for somebody to say whether to add it.

### Updating to this version

- The three steps in the [installation guide](docs/INSTALL.md#updating) are
  enough, and nobody has to enter a code again. **The server has to be started
  again**, as step 2 says: until then the new part cannot be turned on.
- Nobody has to use it. It is off until somebody turns it on, one phone at a time.
- Budget files do not change. `registry.db` gains a table, and a new file,
  `data/inbox.db`, appears once the first phone has turned this on. Going back to
  1.9.1 only takes putting the earlier files back: it ignores both.

### Payments from the bank's notifications

- **When you pay by card, the payment appears in *Entry***, with the amount, the
  shop, the card and the time. There are three answers: *Add now*, *Later* and
  *Don't add*. Nothing is recorded by itself.
- **Add now opens the entry already filled in**, with the name and the category you
  used the last time at that shop. What you are typing in the meantime is not
  touched.
- **Later** puts it with the waiting payments, in *Entry*, until you decide. It works
  offline too.
- A payment the bank announces twice is shown once, and a notification opened again
  days later does not bring back what you have already decided.
- If a payment looks like an entry you have, DOMUS says which one. A bank file
  imported later recognises the payments added this way.
- It needs an iPhone with iOS 27 or later and a shortcut, which takes about ten
  minutes to make. The steps are in *Guide → Payments from the bank's
  notifications*, and it is turned on in *Settings → This device*.
- It was tried with UniCredit's card payments. Nothing in it is made for one bank,
  but each has its own words: what DOMUS cannot read is left for you to fill in.

### Where the payments go

- **Only to your own server**, and no bank account is linked. They wait for the phone
  they came from: the other phones see a payment only once it is an entry.
- The text from the bank is erased from the server as soon as you decide.
- The key in the shortcut can hand payments in and nothing else. It stops working
  when you turn this off, and when the phone or its code is revoked.

### Also

- In *Settings → This device* the appearance no longer runs off the edge on the
  smallest screens with very large letters.

## 1.9.1 (2027-01-01)

Small repairs, most of them for whoever reads DOMUS with large letters. They were
found by the new checks on a simulated iPhone. With letters at normal size nothing
looks different.

### Updating to this version

- The three steps in the [installation guide](docs/INSTALL.md#updating) are
  enough, and nobody has to enter a code again.
- Neither the server nor the budget file changes, so going back to 1.9.0 only
  takes putting the earlier files back.
- A device on 1.9.0 waits with it until no window is open and nothing is being
  typed. One that is older loads it as soon as it arrives.

### With large letters

- **Two dates next to each other take a line each** when there is no room for both,
  in *Statistics* and in the filters of the ledger. On an iPhone the second one ran
  off the screen, and some of the periods above it with it.
- **Amounts are whole on the smallest screens.** In the ledger, in the targets and
  in the list of investments the icon goes above, and the amount has the whole
  width. The "€" of four-digit amounts used to be cut.
- On the same screens the order of the ledger, the *Refund* mark, *New operation*
  and the buttons of a window no longer run off the edge.
- In a chart the names under the axis have a line of their own. "0" used to touch
  the first date.

### On an iPhone

- **A touch no longer reaches what cannot be seen.** Swiping back twice with a
  window open, without touching anything in between, leaves the picture of another
  screen on the iPhone for about three seconds. Touches went to the window hidden
  under it. Now they do nothing until the window can be seen again. This needs iOS
  18 or later.
- With a keyboard attached, the link *Skip to the content* is no longer under the
  notch or the clock.

## 1.9.0 (2026-12-31)

What you are typing is no longer thrown away: not by an update, not by going back
and not by a look at another screen.

### Updating to this version

- The three steps in the [installation guide](docs/INSTALL.md#updating) are
  enough, and nobody has to enter a code again.
- Phones and computers can be updated one at a time: 1.0.0 to 1.8.1 sync with the
  same server as before.
- Neither the server nor the budget file changes, so going back to 1.8.1 only
  takes putting the earlier files back.
- This update still loads as soon as it arrives, because it is 1.8.1 that decides.
  Finish what you are typing before you put the new files in place. From the next
  one on, DOMUS waits.

### New entries

- **An entry you have begun is still there** after a look at another screen or at
  another kind of entry, after an update, and after closing DOMUS. A line above
  it then says when it was started, with *Start again* to clear it.
- It is kept on the device it is typed on and goes nowhere else. It is deleted
  when the entry is saved or discarded, and when the budget is removed from the
  device.

### Windows

- **Closing a window with something changed in it asks first**: *Keep writing* or
  *Discard*. It used to close at once, also when touched outside by mistake. A
  window you have only read still closes at once.
- **Going back closes the window**, with the button or with a swipe, and you stay
  on the page you were on. It used to leave the page.
- What is typed in a window is not kept if the phone closes DOMUS in the meantime:
  only a new entry is.

### Updates

- **A new version waits** until no window is open, nothing is being typed and the
  last message, with its *Undo*, has gone. Then it loads by itself, as before. So
  does a change to what the code of a device may do.
- On a computer, closing the browser tab with changes in a window, or with an
  import half done, brings up the question of the browser.

## 1.8.1 (2026-12-31)

DOMUS was tested on a real iPhone for the first time, in Safari and from the Home
Screen. This release fixes what that found.

### Updating to this version

- The three steps in the [installation guide](docs/INSTALL.md#updating) are
  enough, and nobody has to enter a code again.
- Phones and computers can be updated one at a time: 1.0.0 to 1.8.0 sync with the
  same server as before.
- Neither the server nor the budget file changes, so going back to 1.8.0 only
  takes putting the earlier files back.

### Fixed

- **Exporting from the Home Screen of an iPhone.** The Excel, CSV or JSON file
  opened in the place of DOMUS. Now the share window opens over it, with *Save to
  Files* among the choices.
- **An address without `https://`** was always answered with "No server
  reachable" when DOMUS itself was open over HTTPS, as it is with Tailscale. So
  was the address DOMUS fills in by itself where a new code has to be entered.
- **Opening DOMUS again** asks the server for news at once. It could take up to
  half a minute.
- **Pulling the page down in Safari** loaded it again, and an amount being typed
  was lost.
- **An amount touched right after a field of words**, from the Home Screen of an
  iPhone, could stay hidden behind the keyboard.
- A finger that rests on a key, a button or an entry presses it. It used to
  select a word instead, and on the bar at the bottom it opened a preview.
- After an export DOMUS says that the file is ready, not that it is saved: some
  browsers still ask whether to download it.
- The dates under a chart no longer run into each other on a phone.
- With large type, long names, amounts and choices go to a new line instead of
  being cut off.
- On an iPhone the date fields are as tall as the others, and easier to touch.
- With the phone on its side, the menu and the amounts keep clear of the notch.
- The totals above the ledger are no longer cut on a tablet, in a narrow window
  or on a phone on its side.

## 1.8.0 (2026-12-30)

Investments say how much they earn per year, not only how much in all.

### Updating to this version

- The three steps in the [installation guide](docs/INSTALL.md#updating) are
  enough, and nobody has to enter a code again.
- Phones and computers can be updated one at a time: 1.0.0 to 1.7.0 sync with the
  same server as before.
- Neither the server nor the budget file changes, so going back to 1.7.0 only
  takes putting the earlier files back.

### The yearly return

- **A percentage a year**, for each investment and for all of them together, in
  the list, in the summary and in the page of each one. 10% in one year and 10%
  in five no longer look the same.
- It is the interest rate of a savings account that, with the same money going in
  and out on the same days, would have ended at the same value: the figure Excel
  and other spreadsheets call XIRR. Dividends, interest, rent and fees are in it.
- It stops at the last price of each investment. A fund nobody has priced for a
  year is not shown earning half as much, and one never valued is left out.
- It appears once the money has been in for a year, and for half a year on
  average. Before that a few good weeks would turn into an enormous figure. The
  page of the investment says when there has been too little time, or when what
  is missing is a recent price.

### Fixed

- A percentage below zero has the same minus sign as an amount below zero.
- A change too small to be written, in the statistics, no longer reads as +0%.

## 1.7.0 (2026-12-30)

The ledger takes in the file your bank gives you, and goes out as an Excel or a
CSV file.

### Updating to this version

- The three steps in the [installation guide](docs/INSTALL.md#updating) are
  enough, and nobody has to enter a code again.
- Phones and computers can be updated one at a time: 1.0.0 to 1.6.0 sync with the
  same server as before, and get the imported entries like any others.
- The budget file does not change, so going back to 1.6.0 only takes putting the
  earlier files back.

### From the bank to the ledger

- **Import**, in the ledger, reads CSV and Excel files (.xlsx) from any bank or
  card. The first time you check which column is which, and the lines show at once
  how they read. The device remembers it for the next file made the same way.
  An older Excel file (.xls) has to be saved again as .xlsx or CSV.
- Transactions are gathered by name, and each name gets a category once. A name
  the ledger already knows comes with the category it had the last time. Those
  without a category are not imported.
- Nothing is saved before you press the button, and it can all be undone: at
  once, or later from the same place.
- What is there already is not added twice. The same file, or another that covers
  some of the same days, only brings what is new, whichever device it is chosen
  on. A transaction that looks like an entry somebody typed, for the same amount
  and within five days, is left out unless you tick it.
- Entries are divided equally between the people you choose for the file, and a
  name can be for somebody only. Money back can be filed as a refund.
- The file is read on your device and goes nowhere. Only the entries you import
  are sent, to your own server.

### From the ledger to a spreadsheet

- **Export**, in the ledger, saves the entries listed, with the filters in force,
  as an Excel or a CSV file. Money out is below zero, so the column adds up to the
  balance, and each person's part has a column. Invoices and contracts can be
  exported too, and so can everything from a device that can only look.

## 1.6.0 (2026-12-30)

You can say how much you mean to spend in a month, and see how much is left.

### Updating to this version

- The three steps in the [installation guide](docs/INSTALL.md#updating) are
  enough, and nobody has to enter a code again.
- Phones and computers can be updated one at a time: 1.0.0 to 1.5.0 sync with the
  same server as before. They do not show the targets, and get them all once they
  are updated.
- **Make the backup first**, as the guide says. The budget file gains a place for
  the targets, and 1.5.0 refuses a file that has it. To go back, put the earlier
  files back and restore that backup: what was recorded since then is lost.
- Going back also **leaves the app blank** on the devices that had this version,
  because it cannot open their copy of the budget. Clear the data of the site in
  the browser, or remove the app together with its data, and connect again.

### Monthly targets

- In **Statistics** you can set a target for everything spent in the month, for
  any category, or for both. Each shows what was spent and how much is left, or
  how far over it you are, and opens the entries behind it.
- The household has its targets and each person can have their own, which count
  only their share of each expense, however it was split.
- A target holds from the month it is set until you change it. The months before
  keep the one they had, and you can look back at them.
- While you set them, the form says what is usually spent in each category: the
  average of the last three months.
- Refunds give back room, as they lower what was spent. A device that can only
  look sees the targets and cannot change them.

## 1.5.0 (2026-12-30)

A shared expense no longer has to be divided equally.

### Updating to this version

- The three steps in the [installation guide](docs/INSTALL.md#updating) are
  enough, and nobody has to enter a code again.
- Phones and computers can be updated one at a time: 1.0.0 to 1.4.0 sync with the
  same server, and count everybody's part correctly. An expense that is corrected
  on one of them keeps its proportions, unless the people are changed there: then
  it is divided equally.
- A repetition in parts that are not equal is recorded only by devices with this
  version. The others receive what it records, as they do any entry.
- To go back to 1.4.0, put the earlier files back. Nothing in the budget changes
  form. Entries keep the parts they have until somebody edits them there, which
  divides them equally. Repetitions in parts that are not equal record nothing
  more until you update again: none of it is lost, and what was missed is recorded
  then.

### Parts that are not equal

- With two or more people chosen, an entry can be split in **equal parts**, by
  **amounts** or by **percentages**. Change only the parts you know: the others
  share what is left, so between two people one is enough.
- Parts that do not make the total are pointed out as you type, with how much is
  missing or too much, and are not saved.
- An entry that is opened again shows the parts it has. If you change its amount,
  they keep their proportions.
- It works for expenses, income and refunds, and for those that repeat. A
  repetition keeps the proportions, and so does a change of its amount. The page
  of the repetition says what each person pays.
- Nothing changes for entries in equal parts, which is what every new one starts
  as.

## 1.4.0 (2026-12-30)

A refund lowers what you spent, instead of counting as income.

### Updating to this version

- The three steps in the [installation guide](docs/INSTALL.md#updating) are
  enough, and nobody has to enter a code again.
- Phones and computers can be updated one at a time: 1.0.0 to 1.3.0 sync with the
  same server, and count refunds correctly. They have no name for them, though:
  they show a refund as an expense with a second minus sign, and cannot save a
  change to it.
- To go back to 1.3.0, put the earlier files back. Nothing in the budget changes
  form.

### Refunds

- **Refund** is a third choice next to Expense and Income, for money that comes
  back: something returned to a shop, or somebody paying their part. File it under
  the category of the expense. It is taken off what was spent there, on the day it
  arrives.
- In the ledger a refund has its own label and a plus sign. The filter for
  expenses includes refunds, as the totals do, and another shows only them.
- In the statistics by category, one with more refunded than spent stays in the
  list, with an amount below zero and no share. The shares of the others still
  make 100%.
- **Refunds already recorded as income stay as they are.** To correct one, open it
  in the ledger, choose Refund and then the category of the expense.
- The list of repetitions now says whether each one is an expense, an income or a
  refund.

## 1.3.0 (2026-12-30)

Syncing no longer slows down as the years add up.

### Updating to this version

- The three steps in the [installation guide](docs/INSTALL.md#updating) are
  enough, and nobody has to enter a code again.
- If DOMUS is open in two browser tabs, one of them may say that it is waiting for
  the other. Close or reload the other, and it goes on by itself.
- Phones and computers can be updated one at a time: 1.0.0, 1.1.0 and 1.2.0 sync
  with the same server.
- **Going back to an earlier version leaves the app blank** on the devices that
  had this one, because it cannot open their copy of the budget. On each of them,
  before going back, wait until it says *Up to date*. Afterwards clear the data of
  the site in the browser, or remove the app together with its data, and connect
  again with a code. Budget files on the server are the same as in 1.2.0.

### Faster

These were measured on a computer slowed down to be like a phone, with ten years
of entries, about 12,700.

- **The first download**, and any other of the whole budget, takes about 2.5
  seconds instead of 14 over a 10 Mbit/s connection. What travels is compressed,
  to about a seventh.
- **The regular look for news**, every half minute, no longer reads the whole
  budget on the device. It takes about two hundredths of a second, and took more
  than half a second.
- The app itself also arrives compressed, the first time and at each update.

### For whoever looks after the server

- Replies longer than 1,000 bytes are compressed for the browsers that accept it,
  which is all of them. If something in front of DOMUS does this already, nothing
  needs to change.

## 1.2.0 (2026-12-30)

A category can be renamed while others are at work, and nothing is lost.

### Updating to this version

- **Make a backup first**, with `python manage.py backup`. The files are brought
  to a new form the first time this version opens them, and from then on 1.1.0
  and earlier refuse them. To go back, put that backup back.
- The three steps in the [installation guide](docs/INSTALL.md#updating) are
  enough for the rest, and nobody has to enter a code again.
- Each device downloads the whole budget once more, by itself, the first time it
  meets the updated server. With many years of entries that takes a few seconds,
  and it can be used in the meantime.
- Phones and computers can be updated one at a time. 1.0.0 and 1.1.0 go on
  syncing with this version, and get the protection below when they are updated
  too.

### Fixed

- **Renaming a category or a subcategory could undo a correction.** The new name
  was written on every entry, so one that somebody had just corrected on another
  device went back to its old amount if the rename came later, and went back to
  the old name if it came earlier. Now an entry knows its category whatever it is
  called: only the category changes, and corrections made at the same time stay.
- A repetition paused or changed on one device while its category was renamed on
  another keeps both changes.
- Of two categories that ended up with the same name, the one with no entries can
  be deleted.

### For whoever looks after the server

- Entries and repetitions have `category_id` and `subcategory_id` beside the
  names, and subcategories have ids of their own. The rule that connects them is
  in `server/filing.py`.

## 1.1.0 (2026-12-29)

A new interface. What is recorded, how it syncs and what every figure means are
the same as in 1.0.0.

### Updating to this version

The three steps in the [installation guide](docs/INSTALL.md#updating) are
enough, and nobody has to enter a code again. Phones and computers can be updated
one at a time: 1.0.0 and 1.1.0 sync with the same server.

### New

- **Entry starts from the amount.** A keypad with + − × ÷ is on the screen, so a
  receipt can be added up with one thumb. What was recorded today is listed
  beside it, so two people do not enter the same receipt.
- **Light and dark.** It follows the device, or can be chosen in *Settings → This
  device*.
- **Room to work on a computer.** Wide screens show more at once, and Alt with a
  number from 1 to 5 opens each screen.
- **Where every change is.** The label at the top right opens a page that lists
  the entries still waiting to be sent, says when this device was last in step
  with the server, and shows the refused ones with what can be done about them.
- **The ledger goes by day**, with the balance of each. A search also finds
  categories, and invoices by their number.
- **Every chart is also a table**, and gives its figures at a touch, at the
  pointer or from the keyboard. Tapping a category shows its subcategories.
- **This year is compared with last year**, on the same days, and not with the
  months just before it.
- **It follows the settings of the device** for high contrast, larger text and
  less motion, and fits a small phone without scrolling to reach *Next*.
- **Several names corrected in one go.** A category and its subcategories are
  edited together and saved once.

### Fixed

- A sale of more units than were held was accepted if another sale of the same
  asset already had that problem.
- On a device with three budgets or more, removing one that was not open could
  open another the next time.
- Text that was too pale to read easily, on buttons and in the smaller notes.
- A price entered for a day that already has one says what it replaces.
- A phone just added to a budget says that it is fetching it, instead of asking
  for the members of the household.
- Amounts in Italian have the dot from a thousand up: 5.879,28 and not 5879,28.

### For whoever looks after the server

- The interface is now written in TypeScript in `app/` and built into `webapp/`.
  The result comes with the code, so a server still needs Python and nothing
  else. See [CONTRIBUTING.md](CONTRIBUTING.md) if you change it.

## 1.0.0 (2026-12-29)

The first numbered release. This is what changed since the code was published in
July 2026.

### Updating to this version

The three steps in the [installation guide](docs/INSTALL.md#updating) are
enough, and nobody has to enter a code again.

- Phones and computers can be updated one at a time. One that still runs the
  older app keeps syncing everything it knows about, and receives the rest once
  it is updated.
- If you had been copying the `data/` folder as your backup, replace that with
  the new command: a copy made that way while the server runs can be incomplete.

### New

- **Investments.** Funds, shares, savings accounts, property: what each one cost,
  what it is worth and what it has earned. Prices are typed in, or looked up by
  your own server if you
  [turn that on](docs/INSTALL.md#price-quotes-for-investments-optional-off).
- **Backups that can be put back.** `python manage.py backup` writes everything
  into one file and `restore` puts it back, both with the server running.
  Entries made after the backup return from the devices that have them. See
  [Backup](docs/INSTALL.md#backup).
- **A list of refused entries.** One the server cannot accept, such as an invoice
  number already taken, is listed with the reason until somebody corrects it,
  sends it again or discards it.
- **The version of the app** is shown in *Settings → About DOMUS*.

### Entries that were lost or overwritten

- An entry corrected while a sync was running went back to what it was before.
- Rent, subscriptions and the like, when a phone recorded them late, undid
  corrections, brought deleted entries back and marked paid invoices as unpaid.
- Two phones whose clocks disagreed could each keep a different version of the
  same entry, both saying they were in sync.
- One entry the server could not read stopped everything else on that device
  from being sent.
- After the server's data was replaced with an older copy, entries made since
  stayed on the phones, marked as sent, and never went back.
- Two people who swapped or reused an invoice number between two syncs could
  have both invoices refused.

### Figures that were wrong

- The balance line drew a month in deficit as zero.
- Charts by month set a few days beside whole months, and "last year" had
  thirteen of them.
- Income by category left out invoices and contracts, so it did not add up to
  the total above it.

### Smaller things

- Dates are written the way the browser's own region writes them. English was
  always shown with the month first, whatever the region.
- An entry whose category was renamed or deleted can be opened and corrected.
- A sync no longer clears what somebody is typing.
- A code for a different budget is recognised, and the app asks what to do with
  it instead of mixing the two.
- An update could install files the browser had kept from the version before.
  It now always downloads them.

### For whoever looks after the server

- Budget files carry a version number, and are brought up to date the first time
  a device syncs. A file written by a newer DOMUS is refused rather than
  damaged.
- `python manage.py create "Home" --empty` makes a budget without the starting
  categories, to be filled from a phone when the server is gone and there is no
  backup.
