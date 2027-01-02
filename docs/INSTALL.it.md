---
layout: page
title: "Installare DOMUS — il bilancio familiare self-hosted sulla tua macchina"
description: "Guida passo per passo: il server su una macchina che resta accesa, l'app sui telefoni e l'HTTPS con Tailscale, perché l'uso offline e la sincronizzazione da fuori casa funzionino."
permalink: /it/install/
lang: it
alt_lang: en
alt_url: /install/
---

# Installazione

*[Read in English](INSTALL.md)*

Guida passo per passo. Non serve saper programmare: si copiano due comandi e si
seguono le istruzioni. Se qualcosa non torna, in fondo c'è
[Se qualcosa non funziona](#se-qualcosa-non-funziona).

- [Che cosa serve](#che-cosa-serve)
- [1. Installare il server](#1-installare-il-server)
- [2. Far partire il server da solo](#2-far-partire-il-server-da-solo)
- [3. Il firewall](#3-il-firewall)
- [4. Installare l'app sui telefoni](#4-installare-lapp-sui-telefoni)
- [Codici di accesso](#codici-di-accesso)
- [Più bilanci sullo stesso server](#più-bilanci-sullo-stesso-server)
- [Accesso da fuori casa](#accesso-da-fuori-casa)
- [Backup](#backup)
- [Aggiornare l'app](#aggiornare-lapp)
- [Se qualcosa non funziona](#se-qualcosa-non-funziona)

## Che cosa serve

- **Una macchina che resta in casa** — un fisso, un portatile, un piccolo
  computer sempre acceso. Tiene il database e fa da punto d'incontro fra i
  telefoni: quando due dispositivi hanno dati diversi, è lei a metterli
  d'accordo. Non serve che sia accesa sempre — mentre è spenta ognuno continua a
  lavorare per conto suo — ma finché è spenta i dispositivi non si allineano fra
  loro.
- **Python 3.11 o successivo**, da
  [python.org](https://www.python.org/downloads/) o dal gestore di pacchetti. Su
  Windows, durante l'installazione spunta **«Add Python to PATH»**.
- **La rete Wi-Fi di casa**, la stessa a cui sono collegati i telefoni.

Provato su Windows. Le istruzioni per Linux e macOS qui sotto dovrebbero
funzionare, ma sono meno collaudate.

> **Se vuoi che l'app funzioni offline, metti in conto anche
> [Accesso da fuori casa](#accesso-da-fuori-casa).** I browser concedono l'uso
> offline solo in **HTTPS**, e un indirizzo come `http://192.168.1.50:8321` non
> lo è: su quell'indirizzo l'app funziona finché il server è raggiungibile e
> smette quando non lo è. Tailscale dà un indirizzo HTTPS vero in una decina di
> minuti e per una famiglia non costa nulla. Puoi partire dall'indirizzo
> semplice e aggiungerlo dopo: non si perde niente a procedere in
> quest'ordine.

## 1. Installare il server

Da fare una volta sola.

1. **Scarica il progetto** in una cartella, per esempio
   `Documenti/domus`.

2. **Installa i componenti necessari.** Apri un terminale in quella cartella
   (su Windows: clic nella barra dell'indirizzo, scrivi `cmd`, Invio) ed esegui:

   ```
   pip install -r server/requirements.txt
   ```

   *Risultato atteso:* qualche riga di testo che scorre e, alla fine,
   `Successfully installed ...`. Se su Windows compare `pip non è riconosciuto`,
   Python è stato installato senza «Add Python to PATH»: reinstallalo
   spuntandola.

3. **Crea il bilancio e il primo codice di accesso:**

   ```
   cd server
   python manage.py create "Casa" --seed-lang it
   python manage.py add-code casa --label "Alex" --role editor
   ```

   Il secondo comando stampa un codice del tipo `ABCD-EFGH`. **Annotalo:** non
   sarà più possibile rileggerlo, ed è quello che userai per collegare il primo
   dispositivo. Genera un codice per ogni persona (vedi
   [Codici di accesso](#codici-di-accesso)).

   `--seed-lang it` fa partire il bilancio con le categorie italiane invece di
   quelle inglesi. Sceglie solo l'insieme di partenza: da lì in poi le categorie
   sono dati normali e si rinominano dall'app.

   Per provare l'app prima di fare sul serio, `python seed_demo.py --seed-lang it`
   crea un bilancio pieno di dati inventati e stampa un codice per aprirlo.

4. **Avvia il server.**

   - **Windows:** doppio clic su **`run_server.bat`**. Si apre una finestra nera
     che resta aperta: è il server in funzione, va lasciata lì (si può ridurre a
     icona). Se l'antivirus mette il file in quarantena, vedi
     [Se qualcosa non funziona](#se-qualcosa-non-funziona).
   - **Linux / macOS:** `./run_server.sh` dalla cartella del progetto.

   *Risultato atteso:* fra le righe compare
   `Uvicorn running on http://0.0.0.0:8321`.

   Lascialo a **un solo worker**. Il contatore che protegge i codici di accesso
   dai tentativi a raffica vive nel processo, quindi un secondo worker
   dimezzerebbe il limite effettivo.

5. **Apri l'app su quella macchina**: nel browser vai su
   [http://localhost:8321](http://localhost:8321). Alla prima apertura chiede
   l'indirizzo del server (`localhost:8321`) e il codice. Dopo il collegamento
   vedrai la schermata *Inserisci*.

6. **Aggiungi i membri della famiglia**: *Impostazioni → Membri → Aggiungi un
   membro*, uno per persona. Senza almeno un membro non si possono registrare
   movimenti.

7. **Scegli lingua e valuta** se i valori predefiniti non vanno bene:
   *Impostazioni → Questo dispositivo*. Valgono solo per quel dispositivo.

## 2. Far partire il server da solo

Così non devi ricordarti di avviarlo a ogni riavvio.

**Windows** — apri **Utilità di pianificazione** → *Crea attività di base*:

- **Nome**: `DOMUS`.
- **Attivazione**: *All'accesso*.
- **Azione**: *Avvia programma* → *Sfoglia* → seleziona `run_server.bat` nella
  cartella del progetto.
- Non serve «Esegui con i privilegi più elevati»; lascia «Esegui solo quando
  l'utente è connesso».

**Linux (systemd)** — crea `~/.config/systemd/user/domus.service`:

```ini
[Unit]
Description=DOMUS
After=network.target

[Service]
WorkingDirectory=%h/domus/server
ExecStart=/usr/bin/python3 -m uvicorn main:app --host 0.0.0.0 --port 8321
Restart=on-failure

[Install]
WantedBy=default.target
```

Poi `systemctl --user enable --now domus` e
`loginctl enable-linger $USER` perché sopravviva al logout.

**macOS (launchd)** — metti un plist in `~/Library/LaunchAgents/` che lancia
`run_server.sh` con `RunAtLoad` e `KeepAlive`, poi caricalo con `launchctl load`.

## 3. Il firewall

**Windows** alla prima esecuzione chiede se consentire a Python di comunicare in
rete. **Spunta «Reti private» e conferma.**

È il punto in cui ci si blocca più spesso: se neghi il permesso (o chiudi la
finestra), sulla macchina l'app funziona ma **i telefoni non riescono a
raggiungere il server**. Per rimediare più tardi: *Impostazioni di Windows →
Rete e Internet → Windows Defender Firewall → Consenti app tramite firewall* e
spunta *Python* nella colonna *Privata*.

**Linux** — se hai un firewall attivo, apri la porta solo verso la rete locale,
per esempio `sudo ufw allow from 192.168.0.0/16 to any port 8321`.

## 4. Installare l'app sui telefoni

1. **Trova l'indirizzo del server.** Esegui `ipconfig` (Windows) oppure
   `ip addr` / `ifconfig` (Linux, macOS) e cerca un indirizzo del tipo
   `192.168.1.50`.

   *Consiglio:* dalla pagina di configurazione del router assegna a quella
   macchina un **IP fisso**, così l'indirizzo non cambia e non dovrai rifare
   questo passaggio.

2. **Apri l'indirizzo sul telefono**, collegato alla stessa rete Wi-Fi:
   `http://192.168.1.50:8321` (con il tuo indirizzo).

3. **Installa l'app:**
   - **Android / Chrome**: menu ⋮ → *Aggiungi a schermata Home* (o *Installa
     app*).
   - **iPhone / Safari**: pulsante *Condividi* → *Aggiungi alla schermata Home*.
     Se il pulsante *Condividi* non si vede, è nel menu all'estremità sinistra
     della barra dell'indirizzo.

4. **Collega il bilancio.** Alla prima apertura l'app chiede due cose:
   l'indirizzo del server (`192.168.1.50:8321`) e il **codice di accesso**
   generato al [passo 1](#1-installare-il-server). Si inserisce una volta sola:
   da lì in poi l'app si apre subito.

Da quel momento l'app si apre dall'icona come una normale applicazione. I
movimenti inseriti mentre il server non è raggiungibile restano sul telefono
(l'intestazione mostra «N in attesa») e partono da soli appena torna
disponibile.

### Sull'uso offline

**Su un indirizzo `http://192.168.…` l'app non funziona offline**: si apre solo
finché riesce a raggiungere il server. È una regola dei browser, non una scelta
di quest'app: l'installazione per l'uso offline è concessa solo ai siti serviti
in **HTTPS**, oltre a `localhost`. Su un indirizzo semplice il browser non
mette proprio a disposizione il meccanismo, quindi non c'è nulla da attivare.

In pratica, sull'indirizzo semplice:

| | `http://192.168.…` | HTTPS (Tailscale) |
|---|---|---|
| Funziona in casa, server acceso | sì | sì |
| Si apre col server spento, o fuori casa | **no** | sì |
| I movimenti restano in coda e sincronizzano dopo | sì, finché è aperta | sì |
| Vera «Installa app» su Android | no, solo una scorciatoia | sì |

Per avere il comportamento offline, configura
[Accesso da fuori casa](#accesso-da-fuori-casa) e installa l'app dall'indirizzo
`https://`. È la stessa app: cambia solo l'indirizzo.

## Codici di accesso

Un codice serve a collegare un dispositivo a un bilancio, e stabilisce che cosa
quel dispositivo può fare. Si generano solo dalla macchina che ospita il server,
dalla cartella `server`.

| Comando | Che cosa fa |
|---|---|
| `python manage.py budgets` | Elenca i bilanci del server |
| `python manage.py add-code casa --label "Nonna" --role viewer` | Genera un codice |
| `python manage.py codes casa` | Elenca i codici e il loro stato |
| `python manage.py revoke-code 3` | Revoca un codice e scollega i suoi dispositivi |
| `python manage.py devices` | Elenca i dispositivi collegati |
| `python manage.py revoke-device a1b2c3d4` | Scollega un singolo dispositivo |

**I due ruoli:**

- **`--role editor`** — può registrare, correggere ed eliminare. È il ruolo di
  chi tiene il bilancio.
- **`--role viewer`** — vede tutto (movimenti, fatture, contratti, statistiche)
  ma non può cambiare nulla: la schermata *Inserisci* lo dice esplicitamente e
  le righe non si aprono in modifica. Il server rifiuta comunque ogni scrittura,
  quindi il permesso non dipende dal comportamento dell'app.

Chi non ha un codice valido non entra affatto.

**Il codice si vede una volta sola.** Non è recuperabile: se si perde, se ne
genera un altro e si revoca il vecchio. Ogni persona dovrebbe avere il proprio
codice, così revocarne uno non disturba gli altri.

### Che cosa fa e che cosa non fa una revoca

Revocare un codice impedisce da quel momento in poi di leggere e di scrivere a
tutti i dispositivi collegati con quel codice. **Non cancella i dati già
scaricati:** ogni dispositivo collegato tiene una copia completa del bilancio, e
quella copia resta dov'è. Un codice va quindi dato solo a chi può vedere quei
numeri, anche in futuro. Sul dispositivo, *Impostazioni → Bilancio → Cambia
bilancio → Rimuovi* cancella la copia locale.

## Più bilanci sullo stesso server

La stessa macchina può ospitare bilanci separati — quello di casa, quello dei
genitori — ognuno con il proprio file e i propri codici. Non comunicano fra
loro: un movimento appartiene a un bilancio e basta.

```
python manage.py create "Genitori" --seed-lang it
python manage.py add-code genitori --label "Mamma" --role editor
```

Su un dispositivo già collegato a un bilancio, gli altri si aggiungono dal
**nome del bilancio nell'intestazione** → *Aggiungi bilancio*. Da lì si passa
anche dall'uno all'altro. I bilanci possono stare su **server diversi**: basta
indicare l'indirizzo giusto insieme al codice.

## Accesso da fuori casa

**Consigliato, e vale i dieci minuti che costa.** Da questo passaggio si
ottengono due cose, e la seconda coglie di sorpresa:

1. I dispositivi si sincronizzano **anche da fuori casa**, invece di aspettare
   il rientro sul Wi-Fi di casa.
2. L'app ottiene un indirizzo **HTTPS**, che è ciò che le permette di
   [funzionare offline](#sulluso-offline) e di installarsi come una vera app.
   Su un indirizzo `http://192.168.…` non può, qualunque altra cosa si faccia.

Se usi l'app solo in casa *e* non ti dà fastidio che per aprirsi debba trovare
il server acceso, puoi saltare questa parte. Tutto il resto funziona lo stesso.

La soluzione è **Tailscale**: una piccola rete privata cifrata che collega solo
i vostri dispositivi. L'app **non viene mai esposta a Internet**, non si apre
nessuna porta sul router e i dati non passano da servizi esterni. La rete
Tailscale fa da «rete fidata», proprio come oggi lo è il Wi-Fi di casa.

### Preparazione (una volta, sulla macchina server)

1. Crea un account su [tailscale.com](https://tailscale.com) (piano gratuito),
   installa Tailscale sulla macchina e fai il login. Impostalo perché parta da
   solo, accanto al server.
2. Nella console di amministrazione Tailscale abilita **MagicDNS** e i
   **certificati HTTPS**.
3. Esponi l'app dentro la rete privata con HTTPS:

   ```
   tailscale serve --bg http://127.0.0.1:8321
   ```

   Tailscale ti mostrerà l'indirizzo della macchina, del tipo
   `https://domus-pc.tua-tailnet.ts.net`: sarà **l'unico indirizzo da usare**.
   - **Non** usare `tailscale funnel`: renderebbe l'app pubblica su Internet,
     l'opposto di ciò che vogliamo.

### Aggiungere una persona

1. Dalla console Tailscale invitala via email: creerà un account gratuito e si
   unirà alla vostra rete. (Il piano gratuito ha un limite di utenti, verifica
   sia sufficiente per la famiglia.)
2. Sul suo telefono installa l'app **Tailscale**, fai il login e lasciala
   attiva.
3. Apri `https://domus-pc.tua-tailnet.ts.net` e installa la web app (Aggiungi a
   schermata Home), come per i telefoni di casa.

### Installa l'app da un indirizzo solo

**L'app si installa da un indirizzo, ma i bilanci che le colleghi possono stare
su indirizzi diversi.** Sono due cose distinte, e confonderle è la causa più
comune di «l'app è vuota, mancano i miei bilanci».

Usa **sempre** lo stesso indirizzo per *aprire* l'app — l'indirizzo Tailscale
`https://...ts.net`, anche quando sei a casa. Il browser tiene l'elenco dei
bilanci collegati, i loro codici e la copia dei dati **separatamente per ogni
indirizzo**: aprire lo stesso server da `http://192.168.1.50:8321` e da
`https://...ts.net` significa ritrovarsi due installazioni distinte, ognuna da
collegare da capo. I dati non si perdono comunque — il server resta la copia
autorevole — ma sono doppioni inutili. In più l'HTTPS di Tailscale fa funzionare
**meglio l'app offline** rispetto all'indirizzo `http://192.168...` locale.

Il rovescio della medaglia: il server da cui hai installato l'app è quello che
te la serve. Se sparisse per sempre, l'app andrebbe reinstallata da un altro
indirizzo e i bilanci ricollegati (i dati restano sui rispettivi server).

### Sicurezza sulla rete di casa

In LAN il traffico viaggia in **HTTP non cifrato**: chi è già sul vostro Wi-Fi
potrebbe intercettare un codice di accesso mentre lo si inserisce. I codici
proteggono da *chi non deve vedere il bilancio*, non da un attaccante che ha già
la vostra rete. Se la cosa vi riguarda, usate l'indirizzo HTTPS di Tailscale
descritto sopra anche in casa.

**Non aprire mai la porta 8321 sul router.** L'accesso da fuori si fa solo con
Tailscale.

### Nota sul portatile

La sincronizzazione avviene solo quando la macchina server è **accesa e
online** — con Tailscale ovunque essa sia, non solo a casa. Se è spenta, gli
altri continuano a lavorare offline e tutto si allinea appena torna
disponibile. Poiché i database vivono solo su quella macchina, mantieni i backup
(vedi sotto) e, se puoi, evita che un portatile vada in sospensione quando è
alimentato.

## Backup

Tutto sta in **una sola cartella**, `data/`:

- `budgets/casa.db`, `budgets/genitori.db`, … — un file per bilancio, i dati;
- `registry.db` — nomi dei bilanci, codici di accesso e dispositivi collegati;
- `inbox.db` — i pagamenti dalle notifiche della banca su cui qualcuno deve ancora
  decidere, se un telefono li usa. I backup non lo comprendono: una volta inserito,
  un pagamento sta nel bilancio come ogni altra voce.

**Non fare il backup copiando la cartella mentre il server è acceso.** I movimenti
più recenti stanno in un secondo file accanto a ogni bilancio, e una copia che
prende l'uno senza l'altro può esserne priva o non aprirsi affatto. Usa invece il
comando qui sotto: la copia è completa qualunque cosa stia succedendo, e il server
può restare acceso.

### Farne uno

Dalla cartella `server`, con un altro disco collegato:

```
python manage.py backup E:\domus                 # Windows
python3 manage.py backup /media/usb/domus        # Linux, macOS
```

Scrive un solo file, per esempio `domus-backup-2026-12-29-193000.zip`, con tutti i
bilanci, i codici e i dispositivi collegati, e controlla che si possa rileggere
prima di dargli quel nome. Se non indichi una cartella scrive in `data/backups`:
meglio di niente, ma è sullo stesso disco dei dati.

Quel file è tutto il bilancio, leggibile da chiunque lo abbia. Trattalo come la
cartella `data/`.

### Farne uno ogni settimana

`--keep 12` cancella tutti i backup in quella cartella tranne i dodici più recenti,
e non tocca nient'altro. Così lo stesso comando può andare avanti da solo per anni.

**Windows** — apri **Utilità di pianificazione** → *Crea attività di base*:

- **Nome**: `DOMUS backup`.
- **Attivazione**: *Ogni settimana*, in un giorno e a un'ora in cui il computer di
  solito è acceso.
- **Azione**: *Avvia programma*, con
  - *Programma o script*: `python`
  - *Aggiungi argomenti*: `manage.py backup E:\domus --keep 12`
  - *Inizio*: la cartella `server` del progetto, per esempio
    `C:\Users\Alex\Documents\domus\server`

Poi apri le proprietà dell'attività e, nella scheda *Impostazioni*, spunta la voce
che la esegue appena possibile se un avvio pianificato è stato perso.

**Linux, macOS** — `crontab -e`, e una riga (la domenica alle otto di sera):

```
0 20 * * 0  cd $HOME/domus/server && python3 manage.py backup /media/usb/domus --keep 12
```

**Provalo una volta:** clic destro sull'attività e *Esegui*, oppure lancia la riga a
mano. Nella cartella deve comparire un file nuovo. Se Windows non trova `python`,
metti il percorso completo, che è quello stampato da `where python`. Ogni tanto
ricontrolla la cartella: un disco che non è più collegato ferma i backup, e
nell'app niente può avvisarti.

### Ripristinarne uno

```
python manage.py restore E:\domus\domus-backup-2026-12-29-193000.zip
```

Dice che cosa sta per fare e aspetta uno `yes`. Quello che c'era viene prima salvato
in `data/backups`, e il server può restare acceso.

**Poi apri l'app una volta su ogni dispositivo.** Ognuno confronta quello che ha con
quello che è tornato e invia ciò che manca. Un movimento registrato dopo il backup si
perde solo se nessun dispositivo lo ha.

Vuol dire anche che **ripristinare non è annullare**: una correzione o una
cancellazione fatta dopo il backup sta anche sui dispositivi, e torna con il resto.
Per vedere com'erano le cose un certo giorno, leggi
[più sotto](#guardare-un-vecchio-backup).

- **Un solo bilancio**: aggiungi il suo id, `restore FILE casa`. Gli altri restano
  come sono.
- **Codici e dispositivi** restano quelli di adesso, quindi un codice revocato dopo
  il backup resta revocato. Vengono presi dal backup solo per un bilancio che questo
  server non ha.
- **Una copia della cartella `data`**, o di un singolo file di bilancio, fatta prima
  che questo comando esistesse si può indicare al posto dello zip. Un file di
  bilancio da solo non contiene codici: creane di nuovi con `add-code`.

### Passare a un'altra macchina

È anche quello che si fa quando la vecchia si rompe.

1. [Installa il server](#1-installare-il-server) sulla macchina nuova, saltando il
   passo che crea il bilancio.
2. `python manage.py restore FILE`, con il backup più recente.
3. Avvia il server e apri l'app una volta su ogni dispositivo.

Nessuno deve reinserire un codice, purché la macchina nuova abbia **lo stesso
indirizzo** della vecchia: lo stesso IP fisso sul router, o lo stesso nome in
Tailscale. Se l'indirizzo deve cambiare, installa l'app da quello nuovo e collegala
con un codice nuovo. Prima di cancellare la vecchia app da un dispositivo, controlla
che non ci sia niente *in attesa*.

### Se non c'è nessun backup

Ogni telefono collegato ha ancora una copia completa del bilancio, e uno di loro può
riempirne uno nuovo.

1. **Non rimuovere il bilancio né l'app da nessun telefono.**
2. Installa di nuovo il server allo stesso indirizzo, poi crea un bilancio vuoto e un
   codice:

   ```
   python manage.py create "Casa" --empty
   python manage.py add-code casa --label "Alex" --role editor
   ```

3. Su ogni telefono, in *Impostazioni → Bilancio* c'è scritto che l'accesso è stato
   revocato. Premi *Inserisci codice*, scrivi quello nuovo e scegli **Copiaci dentro
   i dati di questo dispositivo**.

Comincia dal telefono più usato. Gli altri aggiungono solo quello che manca.

### Guardare un vecchio backup

Ripristinalo in una cartella a parte e avvia un secondo server su quella. Quello vero
non viene toccato:

```
# Windows
set BUDGET_DATA_DIR=C:\domus-vecchio
# Linux, macOS
export BUDGET_DATA_DIR="$HOME/domus-vecchio"

python manage.py restore FILE
python manage.py add-code casa --label "Vecchio" --role viewer
python -m uvicorn main:app --port 8322
```

Poi apri `http://localhost:8322` su quella macchina e inserisci il codice. Quando hai
finito chiudi il terminale: l'impostazione sparisce con lui.

### Un file esportato non è un backup

Da *Impostazioni → Bilancio* ogni dispositivo può esportare il bilancio attivo in un
file JSON. Serve a leggere i numeri altrove: DOMUS non può ricaricarlo. I file Excel
e CSV esportati da Movimenti contengono le voci e nient'altro: né investimenti, né
obiettivi, né ripetizioni. In tutti i tuoi numeri sono in chiaro, quindi non
lasciarne copie dentro la cartella del progetto.

### Tenere i dati da un'altra parte

Di default `data/` sta dentro la cartella del progetto, così un `git pull`
durante un [aggiornamento](#aggiornare-lapp) le convive accanto. Se preferisci
tenerla su un altro disco, imposta **`BUDGET_DATA_DIR`** su quel percorso: bilanci e
registro vengono creati e letti lì.

```
# Windows: una volta sola. Vale per tutte le finestre aperte da lì in poi.
setx BUDGET_DATA_DIR D:\domus-data

# Linux, macOS: in ~/.profile, e in Environment= se usi l'unità systemd
export BUDGET_DATA_DIR="$HOME/domus-data"
```

**Serve a `manage.py` quanto al server**, altrimenti guarda nella cartella
predefinita e non ci trova nessun bilancio. In una riga di `crontab` scrivila prima
del comando: `BUDGET_DATA_DIR=$HOME/domus-data python3 manage.py …`.

Impostala *prima del primo avvio*, oppure ferma il server e sposta a mano la cartella
`data/` esistente nella nuova posizione: non migra nulla da solo. È l'unica variabile
d'ambiente che il progetto legge.

**Non una cartella di rete.** I database devono stare su un disco della macchina su
cui gira il server: su una condivisione di rete, come un NAS, SQLite può
danneggiarli. Un NAS va benissimo per i backup.

## Aggiornare l'app

1. Sulla macchina server, dalla cartella del progetto: `git pull` (oppure
   scarica di nuovo i file), poi fai un [backup](#backup).
2. Ferma il server e riavvialo.
3. Sui telefoni e sui computer dove l'app è installata, **ricarica due volte**:
   alla prima apertura il dispositivo scarica la versione nuova, alla seconda la
   mostra. È il funzionamento normale delle app installabili — se dopo un
   aggiornamento vedi ancora la versione vecchia, chiudi e riapri l'app.

Se un aggiornamento va storto e l'app si apre **vuota** (si vedono solo
l'intestazione e la barra in basso), non c'è nulla da fare a mano: dopo qualche
secondo l'app se ne accorge, butta via la versione incoerente e si ricarica da
sola. **I dati sul dispositivo non vengono toccati**, nemmeno i movimenti ancora
in attesa di sincronizzazione.

### Quando un aggiornamento aggiunge qualcosa al database

Niente da fare. Un file di bilancio creato da una versione precedente viene
aggiornato alla prima sincronizzazione di un dispositivo, e i movimenti già
registrati non vengono toccati.

Se preferisci vederlo accadere invece di fidarti:

```
python server/manage.py upgrade
```

Stampa una riga per bilancio: la versione che aveva e quella che ha adesso, o che
non c'era niente da fare. Si può lanciare in qualsiasi momento, quante volte si
vuole.

Si va solo avanti. Dalla versione 1.0.0 in poi, DOMUS rifiuta un bilancio già aperto
da una versione più nuova, invece di rischiare di danneggiarlo. Se i dispositivi
smettono di sincronizzarsi dopo che sei tornato a file più vecchi, aggiorna di nuovo.

Che cosa porta ogni versione è scritto nel
[changelog](https://github.com/umbi97/domus-budget/blob/main/CHANGELOG.md) (in
inglese), e la versione in uso su un dispositivo si legge nell'app, in *Impostazioni
→ Informazioni*.

## Quotazioni per gli investimenti (facoltativo, disattivato)

La schermata Investimenti si aspetta che i prezzi si inseriscano a mano, e
funziona così per sempre. Se preferisci che sia il tuo server a cercarli, si
attiva qui:

```
python server/manage.py quotes                               # mostra lo stato
python server/manage.py quotes --enable --provider yahoo     # azioni, ETF, fondi
python server/manage.py quotes --enable --provider coingecko # cripto
python server/manage.py quotes --disable
```

Poi dai un ticker a un asset (nell'app: Investimenti → l'asset → Modifica asset
→ Ticker) e comparirà un pulsante **Scarica prezzi**. Mostra quello che ha
trovato, ogni prezzo con la sua valuta, e salva quelli che accetti.

Da sapere prima di attivarlo:

- **È questa macchina a chiedere, non i telefoni.** Il fornitore vede
  l'indirizzo di questo server, i simboli richiesti e, per CoinGecko, la valuta
  in cui quotarli. Non vede quantità, importi, né altro del bilancio.
- **Quello che riporta è un prezzo normale**, salvato con la data di oggi, che
  puoi modificare o cancellare come un prezzo scritto a mano. Niente dipende dal
  fatto che il fornitore resti raggiungibile, o esista.
- **I simboli si scrivono come li scrive il fornitore.** Yahoo vuole la borsa
  dopo il ticker: `VWCE.DE` per Xetra, `VWCE.MI` per Milano, `VOD.L` per Londra,
  e il solo `AAPL` per New York. CoinGecko vuole id come `bitcoin`, non i ticker.
  Un simbolo che non conosce torna semplicemente senza prezzo.
- **Non viene convertito niente.** Yahoo quota ogni titolo nella valuta della sua
  borsa, e DOMUS non salva un prezzo in una valuta diversa dalla tua. Se il
  bilancio è in euro, usa il ticker di una borsa che quota in euro. CoinGecko
  quota nella valuta impostata nell'app.
- **Yahoo non lo offre come servizio.** È l'indirizzo da cui leggono le sue
  pagine, non un'API pubblica: può cambiare o smettere di rispondere senza
  preavviso, e le condizioni d'uso sono quelle di Yahoo: leggile prima di farci
  affidamento.
- Nessuno dei due fornitori richiede un account o una chiave API, e nessuna
  chiave viene memorizzata da nessuna parte.
- **Usavi Stooq?** Non risponde più ai programmi, quindi è stato tolto. Se
  l'avevi attivato, i prezzi non vengono scaricati finché non scegli un altro
  fornitore con il comando qui sopra. Quasi tutti i suoi simboli europei
  funzionano senza modifiche (`vwce.de`); quelli americani perdono la
  desinenza (`aapl.us` diventa `AAPL`).

## Se qualcosa non funziona

| Sintomo | Causa più probabile | Rimedio |
|---|---|---|
| Il telefono non apre l'indirizzo | La macchina server è spenta, oppure il firewall blocca Python | Controlla che il server sia in esecuzione; rivedi il [passo 3](#3-il-firewall) |
| L'intestazione dice **Server assente** | Sei fuori casa, o la macchina è spenta | Normale: continua a inserire, i dati partono da soli al rientro |
| «N in attesa» non scende mai | Il dispositivo non sta raggiungendo il server | Verifica di essere sul Wi-Fi di casa e che la macchina sia accesa; tocca l'etichetta in alto a destra, poi *Sincronizza ora* |
| L'app mostra una versione vecchia dopo un aggiornamento | La versione nuova è stata scaricata ma non ancora attivata | Chiudi e riapri l'app (vedi [Aggiornare l'app](#aggiornare-lapp)) |
| Dopo un aggiornamento si vedono solo intestazione e barra, il contenuto è vuoto | Un aggiornamento interrotto ha lasciato una versione incoerente sul dispositivo | Aspetta una decina di secondi: l'app si ripara e si ricarica da sola, senza perdere dati. Se insiste, su un computer: F12 → *Application* → *Service Workers* → *Unregister* → ricarica con Ctrl+Shift+R |
| L'intestazione dice **1 rifiutata** | Il server non ha accettato una voce, che quindi esiste solo su questo dispositivo | Toccala: mostra quale voce e perché, e permette di correggerla, inviarla di nuovo o scartarla |
| Una fattura ha il timbro **Numero già usato** | Due dispositivi offline hanno usato lo stesso numero | Aprila da *Movimenti*, in *Fatture*, e cambia il numero |
| `manage.py` dice che non ci sono bilanci, ma l'app funziona | I dati sono in una cartella che `manage.py` non conosce | Vedi [Tenere i dati da un'altra parte](#tenere-i-dati-da-unaltra-parte) |
| `manage.py` dice che un file non si legge, o l'app non si sincronizza più dopo che è mancata la corrente | Un database è danneggiato | [Ripristina l'ultimo backup](#ripristinarne-uno): il file danneggiato viene conservato in `data/backups` |
| Un pagamento con carta non compare in *Inserisci* | L'iPhone non ha raggiunto il server, o la banca lo scrive in modo diverso dal filtro del comando rapido | *Impostazioni → Questo dispositivo* dice quando il comando è arrivato l'ultima volta. Se non ha raggiunto il server, il pagamento è rimasto sull'iPhone: *Prendilo dall'iPhone*, in *Inserisci*, lo porta dentro subito, anche a server spento |
| `pip non è riconosciuto` | Python installato senza «Add Python to PATH» | Reinstalla Python spuntando quell'opzione |
| L'antivirus mette in quarantena `run_server.bat` (Avast e AVG lo chiamano **IDP.generic**) | Un falso positivo di un'euristica di comportamento: il file avvia Python in ascolto sulla rete, ed è proprio lo schema che l'antivirus tiene d'occhio | Prima leggi il file: sono undici righe, tutte in chiaro. Poi ripristinalo dalla quarantena e aggiungi la cartella del progetto fra le eccezioni dell'antivirus |
| Gli importi risultano sbagliati di cento volte | La lingua dell'app non corrisponde a come scrivi i numeri | *Impostazioni → Questo dispositivo*. Il campo importo legge sia `1.234,56` sia `1,234.56` in entrambe le lingue, ma un separatore da solo segue la lingua che hai scelto |

---

Installato tutto? Il manuale d'uso è **dentro l'app**, in *Guida*: sul
telefono, *Impostazioni → Apri la guida*. Torna alla presentazione: **[README.it.md](https://github.com/umbi97/domus-budget/blob/main/README.it.md)**.
