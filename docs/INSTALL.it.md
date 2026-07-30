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
- [Accesso da fuori casa (facoltativo)](#accesso-da-fuori-casa-facoltativo)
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

## 1. Installare il server

Da fare una volta sola.

1. **Scarica il progetto** in una cartella, per esempio
   `Documenti/household-ledger`.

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
     icona).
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

6. **Aggiungi i membri della famiglia**: *Impostazioni → Membri della famiglia*,
   scrivi un nome e premi *Aggiungi*, uno per persona. Senza almeno un membro
   non si possono registrare movimenti.

7. **Scegli lingua e valuta** se i valori predefiniti non vanno bene:
   *Impostazioni → Lingua e valuta*. Valgono solo per quel dispositivo.

## 2. Far partire il server da solo

Così non devi ricordarti di avviarlo a ogni riavvio.

**Windows** — apri **Utilità di pianificazione** → *Crea attività di base*:

- **Nome**: `Household Ledger`.
- **Attivazione**: *All'accesso*.
- **Azione**: *Avvia programma* → *Sfoglia* → seleziona `run_server.bat` nella
  cartella del progetto.
- Non serve «Esegui con i privilegi più elevati»; lascia «Esegui solo quando
  l'utente è connesso».

**Linux (systemd)** — crea `~/.config/systemd/user/household-ledger.service`:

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

Poi `systemctl --user enable --now household-ledger` e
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
   - **iPhone / Safari**: pulsante *Condividi* → *Aggiungi a Home*.

4. **Collega il bilancio.** Alla prima apertura l'app chiede due cose:
   l'indirizzo del server (`192.168.1.50:8321`) e il **codice di accesso**
   generato al [passo 1](#1-installare-il-server). Si inserisce una volta sola:
   da lì in poi l'app si apre subito.

Da quel momento l'app si apre dall'icona come una normale applicazione e
**funziona anche offline**: i movimenti inseriti fuori casa restano sul telefono
(l'intestazione mostra «N in attesa») e partono da soli appena torni sul Wi-Fi
di casa con il server acceso.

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

## Accesso da fuori casa (facoltativo)

**Di norma non serve.** I movimenti inseriti fuori casa restano in attesa sul
telefono e si sincronizzano da soli al rientro. Serve solo se vuoi che un
dispositivo si sincronizzi **anche da fuori**, o se una persona non passa mai da
casa.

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
   `https://ledger-pc.tua-tailnet.ts.net`: sarà **l'unico indirizzo da usare**.
   - **Non** usare `tailscale funnel`: renderebbe l'app pubblica su Internet,
     l'opposto di ciò che vogliamo.

### Aggiungere una persona

1. Dalla console Tailscale invitala via email: creerà un account gratuito e si
   unirà alla vostra rete. (Il piano gratuito ha un limite di utenti, verifica
   sia sufficiente per la famiglia.)
2. Sul suo telefono installa l'app **Tailscale**, fai il login e lasciala
   attiva.
3. Apri `https://ledger-pc.tua-tailnet.ts.net` e installa la web app (Aggiungi a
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

Tutto sta in **una sola cartella**: `data/`. Copiala periodicamente su un disco
esterno o in un'altra cartella — va bene anche mentre il server è acceso, non
serve chiudere nulla. Dentro ci sono:

- `budgets/casa.db`, `budgets/genitori.db`, … — un file per bilancio, i dati;
- `registry.db` — nomi dei bilanci, codici di accesso e dispositivi collegati.
  Senza questo file i dati ci sono ancora, ma i codici vanno rigenerati.

È l'unica copia dei vostri dati: i telefoni ne hanno una replica, ma è quella
macchina la copia autorevole. Una copia al mese su un disco esterno è un buon
compromesso.

In *Impostazioni → Backup* ogni dispositivo può inoltre esportare i dati del
bilancio attivo in un file JSON, utile per consultarli altrove.

## Aggiornare l'app

1. Sulla macchina server, dalla cartella del progetto: `git pull` (oppure
   scarica di nuovo i file).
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

## Se qualcosa non funziona

| Sintomo | Causa più probabile | Rimedio |
|---|---|---|
| Il telefono non apre l'indirizzo | La macchina server è spenta, oppure il firewall blocca Python | Controlla che il server sia in esecuzione; rivedi il [passo 3](#3-il-firewall) |
| L'intestazione dice **Server non raggiungibile** | Sei fuori casa, o la macchina è spenta | Normale: continua a inserire, i dati partono da soli al rientro |
| «N in attesa» non scende mai | Il dispositivo non sta raggiungendo il server | Verifica di essere sul Wi-Fi di casa e che la macchina sia accesa; tocca la pastiglia per forzare la sincronizzazione |
| L'app mostra una versione vecchia dopo un aggiornamento | La versione nuova è stata scaricata ma non ancora attivata | Chiudi e riapri l'app (vedi [Aggiornare l'app](#aggiornare-lapp)) |
| Dopo un aggiornamento si vedono solo intestazione e barra, il contenuto è vuoto | Un aggiornamento interrotto ha lasciato una versione incoerente sul dispositivo | Aspetta una decina di secondi: l'app si ripara e si ricarica da sola, senza perdere dati. Se insiste, su un computer: F12 → *Application* → *Service Workers* → *Unregister* → ricarica con Ctrl+Shift+R |
| Una fattura ha l'etichetta **⚠ Numero già usato** | Due dispositivi offline hanno usato lo stesso numero | Aprila dalla lista *Movimenti* e cambia il numero |
| `pip non è riconosciuto` | Python installato senza «Add Python to PATH» | Reinstalla Python spuntando quell'opzione |
| Gli importi risultano sbagliati di cento volte | La lingua dell'app non corrisponde a come scrivi i numeri | *Impostazioni → Lingua e valuta*. Il campo importo legge sia `1.234,56` sia `1,234.56` in entrambe le lingue, ma un separatore da solo segue la lingua che hai scelto |

---

Installato tutto? Il manuale d'uso è **dentro l'app**, in *Impostazioni →
Guida*. Torna alla presentazione: **[README.it.md](../README.it.md)**.
