# Installation

*[Leggi in italiano](INSTALL.it.md)*

Step by step. You do not need to know how to program: you copy a couple of
commands and follow the instructions. If something does not add up, there is
[Troubleshooting](#troubleshooting) at the end.

- [What you need](#what-you-need)
- [1. Install the server](#1-install-the-server)
- [2. Start the server automatically](#2-start-the-server-automatically)
- [3. The firewall](#3-the-firewall)
- [4. Install the app on phones](#4-install-the-app-on-phones)
- [Access codes](#access-codes)
- [Several budgets on one server](#several-budgets-on-one-server)
- [Access from outside the house (optional)](#access-from-outside-the-house-optional)
- [Backup](#backup)
- [Updating](#updating)
- [Troubleshooting](#troubleshooting)

## What you need

- **A machine that stays at home** — a desktop, a laptop, a small always-on
  box. It holds the database and acts as the meeting point between phones: when
  two devices disagree, it is the one that settles it. It need not be on all
  the time — while it is off everyone carries on independently — but until it
  is back the devices do not line up with each other.
- **Python 3.11 or later**, from [python.org](https://www.python.org/downloads/)
  or your package manager. On Windows, tick **"Add Python to PATH"** during
  installation.
- **Your home Wi-Fi**, the same one the phones are on.

Tested on Windows. The Linux and macOS instructions below are provided and
should work, but have seen less use.

## 1. Install the server

Once only.

1. **Get the project** into a folder, for example `Documents/household-ledger`.

2. **Install what it needs.** Open a terminal in that folder and run:

   ```
   pip install -r server/requirements.txt
   ```

   *Expected:* some text scrolling by and, at the end, `Successfully installed
   ...`. If you get `pip is not recognized` on Windows, Python was installed
   without "Add Python to PATH": reinstall it with that ticked.

3. **Create the budget and the first access code:**

   ```
   cd server
   python manage.py create "Home"
   python manage.py add-code home --label "Alex" --role editor
   ```

   The second command prints a code like `ABCD-EFGH`. **Write it down:** it
   cannot be read back, and it is what you will use to connect the first
   device. Issue one code per person (see [Access codes](#access-codes)).

   Pass `--seed-lang it` to `create` to start with Italian categories instead
   of English ones. This only chooses the starting set; categories are ordinary
   data afterwards and can be renamed from the app.

   To try the app first, `python seed_demo.py` creates a budget full of
   invented data and prints a code for it.

4. **Start the server.**

   - **Windows:** double-click **`run_server.bat`**. A console window opens and
     stays open: that is the server running, leave it there (you can minimise
     it).
   - **Linux / macOS:** `./run_server.sh` from the project folder.

   *Expected:* among the lines, `Uvicorn running on http://0.0.0.0:8321`.

   Keep it to **one worker**. The brute-force counter that protects access
   codes is in-process, so a second worker would halve the effective limit.

5. **Open the app on that machine**: go to
   [http://localhost:8321](http://localhost:8321). On first open it asks for
   the server address (`localhost:8321`) and the code. After connecting you
   land on the *Add* screen.

6. **Add the household members**: *Settings → Household members*, type a name
   and press *Add*, one per person. Without at least one member nothing can be
   recorded.

7. **Pick your language and currency** if the defaults are not right:
   *Settings → Language & currency*. Both apply to that device only.

## 2. Start the server automatically

So you do not have to remember to launch it after every reboot.

**Windows** — open *Task Scheduler* → *Create Basic Task*:

- **Name**: `Household Ledger`.
- **Trigger**: *When I log on*.
- **Action**: *Start a program* → *Browse* → select `run_server.bat` in the
  project folder.
- "Run with highest privileges" is not needed; leave "Run only when user is
  logged on".

**Linux (systemd)** — create `~/.config/systemd/user/household-ledger.service`:

```ini
[Unit]
Description=Household Ledger
After=network.target

[Service]
WorkingDirectory=%h/household-ledger/server
ExecStart=/usr/bin/python3 -m uvicorn main:app --host 0.0.0.0 --port 8321
Restart=on-failure

[Install]
WantedBy=default.target
```

Then `systemctl --user enable --now household-ledger` and
`loginctl enable-linger $USER` so it survives logout.

**macOS (launchd)** — put a plist in `~/Library/LaunchAgents/` running
`run_server.sh` with `RunAtLoad` and `KeepAlive` set, then `launchctl load` it.

## 3. The firewall

**Windows** asks, on first run, whether to let Python communicate on the
network. **Tick "Private networks" and confirm.**

This is where people get stuck most often: if you deny it (or close the
dialog), the app works on that machine but **phones cannot reach the server**.
To fix it later: *Windows Settings → Network & Internet → Windows Defender
Firewall → Allow an app through firewall*, and tick *Python* in the *Private*
column.

**Linux** — if a firewall is active, allow the port on the local network only,
e.g. `sudo ufw allow from 192.168.0.0/16 to any port 8321`.

## 4. Install the app on phones

1. **Find the server's address.** Run `ipconfig` (Windows) or `ip addr` /
   `ifconfig` (Linux, macOS) and look for an address like `192.168.1.50`.

   *Tip:* give that machine a **fixed IP** from your router's configuration
   page, so the address does not change and you never redo this step.

2. **Open the address on the phone**, on the same Wi-Fi:
   `http://192.168.1.50:8321` (with your own address).

3. **Install the app:**
   - **Android / Chrome**: ⋮ menu → *Add to Home screen* (or *Install app*).
   - **iPhone / Safari**: *Share* button → *Add to Home Screen*.

4. **Connect the budget.** On first open the app asks two things: the server
   address (`192.168.1.50:8321`) and the **access code** from
   [step 1](#1-install-the-server). Entered once: from then on the app opens
   straight away.

From that point the app opens from its icon like any other and **works
offline**: entries made away from home stay on the phone (the header shows "N
pending") and go out by themselves as soon as you are back on the home Wi-Fi
with the server running.

## Access codes

A code connects a device to a budget, and decides what that device may do. They
are issued only on the machine hosting the server, from the `server` folder.

| Command | What it does |
|---|---|
| `python manage.py budgets` | List the budgets on this server |
| `python manage.py add-code home --label "Gran" --role viewer` | Issue a code |
| `python manage.py codes home` | List codes and their status |
| `python manage.py revoke-code 3` | Revoke a code and disconnect its devices |
| `python manage.py devices` | List connected devices |
| `python manage.py revoke-device a1b2c3d4` | Disconnect a single device |

**The two roles:**

- **`--role editor`** — can record, correct and delete. The role for whoever
  keeps the budget.
- **`--role viewer`** — sees everything (movements, invoices, contracts,
  statistics) but can change nothing: the *Add* screen says so explicitly and
  rows do not open for editing. The server refuses every write anyway, so the
  permission does not depend on the app behaving.

Anyone without a valid code does not get in at all.

**A code is shown once.** It cannot be recovered: if it is lost, issue another
and revoke the old one. Each person should have their own, so revoking one does
not disturb the others.

### What a revocation does and does not do

Revoking a code stops every device connected with it from reading and writing,
from that moment on. **It does not erase data already downloaded:** every
connected device holds a complete copy of the budget, and that copy stays where
it is. So a code should only go to someone who may see those numbers, now and
in future. On the device itself, *Settings → Budget → Switch budget → Remove*
deletes the local copy.

## Several budgets on one server

The same machine can host separate budgets — your own, your parents' — each
with its own file and its own codes. They do not talk to each other: an entry
belongs to one budget and that is that.

```
python manage.py create "Parents"
python manage.py add-code parents --label "Mum" --role editor
```

On a device already connected to one budget, others are added from the **budget
name in the header** → *Add budget*. That is also where you switch between
them. Budgets can live on **different servers**: just give the right address
along with the code.

## Access from outside the house (optional)

**Usually unnecessary.** Entries made away from home wait on the phone and sync
by themselves when you get back. You only need this if you want a device to
sync **from outside too**, or if someone never comes to the house.

The answer is **Tailscale**: a small encrypted private network connecting only
your own devices. The app is **never exposed to the internet**, no port is
opened on the router, and no data passes through outside services. The
Tailscale network acts as the "trusted network", exactly as the home Wi-Fi does
today.

### Setup (once, on the server machine)

1. Create an account at [tailscale.com](https://tailscale.com) (free plan),
   install Tailscale on the machine and log in. Set it to start automatically,
   alongside the server.
2. In the Tailscale admin console enable **MagicDNS** and **HTTPS
   certificates**.
3. Expose the app inside the private network over HTTPS:

   ```
   tailscale serve --bg http://127.0.0.1:8321
   ```

   Tailscale shows you the machine's address, something like
   `https://ledger-pc.your-tailnet.ts.net`: that becomes **the only address to
   use**.
   - Do **not** use `tailscale funnel`: that would make the app public on the
     internet, the opposite of the point.

### Adding a person

1. Invite them by email from the Tailscale console: they create a free account
   and join your network. (The free plan has a user limit — check it is enough
   for your household.)
2. On their phone install the **Tailscale** app, log in, and leave it on.
3. Open `https://ledger-pc.your-tailnet.ts.net` and install the web app (Add to
   Home Screen), just as for the phones at home.

### Install the app from one address only

**The app is installed from one address, but the budgets you connect to it can
live at different addresses.** These are two separate things, and confusing
them is the most common cause of "the app is empty, my budgets are gone".

**Always** use the same address to *open* the app — the Tailscale
`https://...ts.net` one, even when you are at home. The browser keeps the list
of connected budgets, their codes and the copy of the data **separately for
each address**: opening the same server from `http://192.168.1.50:8321` and
from `https://...ts.net` leaves you with two distinct installations, each to be
connected from scratch. No data is lost either way — the server remains the
authoritative copy — but the duplicates are pointless. Tailscale's HTTPS also
makes **offline behaviour better** than the plain `http://192.168...` address.

The flip side: the server you installed the app from is the one that serves it.
If it disappeared for good, the app would need reinstalling from another
address and the budgets reconnecting (the data stays on their respective
servers).

### Security on the home network

On the LAN, traffic is **unencrypted HTTP**: someone already on your Wi-Fi
could intercept an access code as it is typed. Codes protect against *people
who should not see the budget*, not against an attacker who already has your
network. If that concerns you, use the Tailscale HTTPS address described above
at home as well.

**Never open port 8321 on the router.** Access from outside is done only with
Tailscale.

### A note on laptops

Syncing only happens while the server machine is **on and online** — with
Tailscale, wherever it happens to be, not only at home. If it is off, the
others carry on offline and everything lines up as soon as it is available
again. Since the databases live only on that machine, keep the backups below
and, if you can, stop a laptop suspending while it is plugged in.

## Backup

Everything is in **one folder**: `data/`. Copy it periodically to an external
disk or another folder — it is fine to do so while the server is running,
nothing needs stopping. Inside:

- `budgets/home.db`, `budgets/parents.db`, … — one file per budget, the data;
- `registry.db` — budget names, access codes and connected devices. Without
  this file the data is still there, but the codes must be reissued.

This is the only copy of your data: the phones hold replicas, but that machine
is the authoritative one. A monthly copy to an external disk is a reasonable
compromise.

From *Settings → Backup* each device can also export the active budget to a
JSON file, useful for reading the numbers elsewhere.

## Updating

1. On the server machine, in the project folder: `git pull` (or download the
   files again).
2. Stop the server and start it again.
3. On phones and computers where the app is installed, **reload twice**: the
   first open downloads the new version, the second shows it. That is how
   installable apps normally work — if you still see the old version after an
   update, close and reopen the app.

If an update goes wrong and the app opens **empty** (only the header and the
bottom bar), there is nothing to do by hand: after a few seconds the app
notices, throws away the inconsistent version and reloads itself. **The data on
the device is never touched**, not even entries still waiting to sync.

## Troubleshooting

| Symptom | Most likely cause | Fix |
|---|---|---|
| The phone will not open the address | The server machine is off, or the firewall is blocking Python | Check the server is running; revisit [step 3](#3-the-firewall) |
| The header says **Server unreachable** | You are away from home, or the machine is off | Normal: keep entering, the data goes out when you return |
| "N pending" never goes down | The device is not reaching the server | Check you are on the home Wi-Fi and the machine is on; tap the badge to force a sync |
| The app shows an old version after an update | The new version was downloaded but not yet activated | Close and reopen the app (see [Updating](#updating)) |
| After an update only the header and bar show, the content is empty | An interrupted update left an inconsistent version on the device | Wait ten seconds or so: the app repairs itself and reloads, without losing data. If it persists, on a computer: F12 → *Application* → *Service Workers* → *Unregister* → reload with Ctrl+Shift+R |
| An invoice is labelled **⚠ Number already used** | Two offline devices used the same number | Open it from the *Movements* list and change the number |
| `pip is not recognized` | Python installed without "Add Python to PATH" | Reinstall Python with that option ticked |
| Amounts look wrong by a factor of 100 | The app's language does not match how you type numbers | *Settings → Language & currency*. The amount field reads `1,234.56` and `1.234,56` in either language, but a lone separator follows the language you have chosen |

---

All set? The user manual is **inside the app**, under *Settings → Guide*.
Back to the overview: **[README.md](../README.md)**.
