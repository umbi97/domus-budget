<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/domus-logo-dark.png">
    <source media="(prefers-color-scheme: light)" srcset="docs/brand/domus-logo.png">
    <img src="docs/brand/domus-logo.png" width="340"
         alt="DOMUS — your home budget, under your roof.">
  </picture>
</p>

# DOMUS — bilancio familiare self-hosted, che funziona offline

*[Read in English](README.md)*

**Il bilancio familiare self-hosted che gira sul tuo computer.** Gestione delle
spese di casa senza account presso nessuno, senza abbonamento e senza dati su
server altrui. Si installa su ogni telefono come una normale app e funziona
anche senza rete: i dispositivi si allineano da soli quando tornano sul Wi‑Fi
di casa.

Movimenti (entrate e uscite), fatture e contratti, con statistiche — condivisi
in famiglia, con quote per persona.

Disponibile in inglese e in italiano, si cambia dalle Impostazioni.

<p align="center">
  <img src="docs/screenshots/add.png" alt="La schermata di inserimento — registrare una spesa anche offline" width="240">
  <img src="docs/screenshots/movements.png" alt="I movimenti — entrate e uscite, giorno per giorno, con i totali" width="240">
  <img src="docs/screenshots/stats.png" alt="Statistiche — obiettivi del mese, ed entrate e uscite di casa per mese" width="240">
</p>
<p align="center">
  <img src="docs/screenshots/settings.png" alt="Impostazioni — le categorie della famiglia, uguali su ogni dispositivo" width="240">
  <img src="docs/screenshots/help.png" alt="La guida integrata, il manuale utente, che funziona offline" width="240">
</p>

## Perché questo e non un'app qualsiasi

- **I tuoi soldi restano affari tuoi.** Un file SQLite su una macchina tua:
  nessuna registrazione presso un fornitore, nessuna telemetria, nessun conto
  bancario collegato. Per entrare serve un codice di accesso, ma è un codice che
  generi tu e che puoi revocare quando vuoi. E nessuna gamification: niente
  badge, niente serie di giorni consecutivi, niente notifiche che ti rincorrono.
- **Più bilanci, permessi distinti.** Un server può ospitare bilanci separati —
  quello di casa, quello dei genitori — ognuno con i suoi codici. Un codice dà
  il permesso di modificare o quello di sola consultazione; senza codice non si
  entra. Un telefono può essere collegato a più bilanci, anche su server
  diversi, e passa dall'uno all'altro dall'intestazione.
- **Offline è la normalità, non un guasto.** Ogni dispositivo tiene una copia
  completa dei dati: registri la spesa alla cassa anche senza campo, e la
  sincronizzazione avviene da sola al rientro a casa. Questo però richiede che
  l'app sia servita in **HTTPS**: i browser concedono l'uso offline solo a un
  indirizzo sicuro, e un semplice `http://192.168.…` non lo è.
  [Tailscale](docs/INSTALL.it.md#accesso-da-fuori-casa) ti dà un certificato
  vero in una decina di minuti; la guida all'installazione ti accompagna.
- **Fatto per una famiglia, non per una persona.** Una spesa può essere di più
  persone: l'importo si divide in parti uguali, per importi o in percentuale, e
  le statistiche per persona usano quelle parti. Le categorie sono condivise da
  tutti.
- **Obiettivi del mese.** Di' quanto spendere in un mese, in tutto o per
  categoria, e vedi quanto resta. La famiglia ha i suoi obiettivi, e ogni persona
  può avere i propri.
- **Il file della banca, invece di scrivere.** Scegli il file CSV o Excel di
  qualsiasi banca o carta, dai una categoria a ogni nome una volta sola, e guarda
  tutto prima di salvare. Quello che c'è già non viene aggiunto due volte. Il file
  viene letto sul tuo dispositivo: nessun conto bancario collegato.
- **I pagamenti con carta dalle notifiche della banca**, su iPhone. Un comando
  rapido li consegna al tuo server, e ognuno aspetta la tua risposta: inserirlo
  ora, più tardi o per niente. Il comando lo crei tu, in una decina di minuti.
- **Inserimento in pochi secondi.** L'importo accetta le formule (`12,5+3,2`),
  soggetto e descrizione si completano da soli sui movimenti passati, e
  categoria e sottocategoria vengono proposte in base all'ultima volta che hai
  usato la stessa combinazione.
- **Le spese fisse si registrano da sole.** Affitto, abbonamenti, assicurazioni:
  ripetizione settimanale, mensile o annuale, con recupero dei giorni in cui
  l'app è rimasta chiusa e un avviso quando la ripetizione sta per finire.
- **Non solo entrate e uscite.** Un rimborso si toglie da quanto hai speso,
  invece di passare per un'entrata. Le fatture hanno numerazione progressiva per
  persona e anno e stato di pagamento, e insieme ai contratti sono utili a chi ha
  compensi occasionali o partita IVA.
- **Quello che la famiglia possiede, non solo quello che spende.** Fondi, ETF,
  azioni, un conto deposito, un immobile: quantità, quanto sono costati, quanto
  valgono oggi, plus e minus realizzate e non, quanto rende ciascuno all'anno, e
  come è composto il tutto per tipo. Comprare un fondo non è trattato come una
  spesa — il denaro si è spostato da un posto dove lo tieni a un altro — così non
  falsa mai le cifre delle uscite, e un movimento viene registrato accanto solo
  se lo chiedi.
- **Niente da compilare, niente lock-in.** L'interfaccia arriva già pronta e non
  scarica nulla da nessun'altra parte, nemmeno i caratteri. Il server è Python
  con FastAPI e SQLite: due dipendenze in tutto. Il backup è un comando e un
  file, i movimenti si esportano in Excel o CSV con un clic e il database si apre
  con qualsiasi strumento SQLite.

## In confronto a un'app di budget in cloud

|  | DOMUS | Tipica app di budget in cloud |
|---|---|---|
| Dove stanno i dati | Su una macchina tua, un file SQLite per bilancio | Sui server del fornitore |
| Accesso | Un codice che generi tu, revocabile | Account obbligatorio presso il fornitore |
| Costo | Nessuno | Abbonamento o pubblicità |
| Uso offline | Completo, inserimento incluso (in HTTPS) | Assente o in sola lettura |
| Bilancio condiviso in famiglia | Incluso, con quote per persona | Spesso a pagamento |
| Più bilanci separati | Inclusi, con permessi per bilancio | Spesso a pagamento |
| Portare via i dati | File SQLite + esportazione Excel, CSV e JSON | Variabile |

Il confronto è volutamente generico: le app commerciali cambiano condizioni di
continuo, e un servizio citato oggi può chiudere domani.

## Cosa non fa

Meglio saperlo prima di scaricarlo:

- **Serve una macchina accesa** perché i dispositivi si sincronizzino fra loro.
  Se è spenta si continua a lavorare offline e tutto si allinea al suo ritorno.
- **Nessun collegamento automatico a banche o carte**: i movimenti si
  inseriscono a mano, o arrivano da un file che scarichi tu, o da una notifica che
  il tuo iPhone inoltra e che tu confermi. È anche il motivo per cui non c'è nulla
  da autorizzare a nessun servizio esterno.
- **Anche i prezzi degli investimenti si inseriscono a mano**, per default. C'è
  un'unica eccezione che puoi attivare: `python manage.py quotes --enable`
  permette al *tuo* server di cercare i prezzi degli asset a cui hai dato un
  ticker. Il telefono continua a parlare solo con il tuo server; il fornitore di
  quotazioni impara l'indirizzo di quel server e i simboli richiesti, e niente
  su quantità o importi. È disattivato finché qualcuno non lo attiva, e tutto
  funziona anche senza.
- **La sola lettura impedisce le modifiche, non nasconde i dati.** Un
  dispositivo collegato tiene una copia completa del bilancio: revocargli il
  codice gli toglie l'accesso da quel momento in poi, ma non cancella nulla a
  distanza. Va dato solo a chi può vedere quei numeri.
- **L'uso offline richiede HTTPS.** Su un indirizzo `http://192.168.…` l'app
  funziona benissimo finché il server è raggiungibile, ma il browser non le
  permette di installarsi per l'uso offline: fuori casa non si apre proprio.
  Configurare [Tailscale](docs/INSTALL.it.md#accesso-da-fuori-casa) risolve sia
  questo sia la sincronizzazione da fuori; è la configurazione consigliata, e
  la guida la spiega passo passo.
- **Si installa dal browser** come web app: non c'è nessuno store.
- **Provato su Windows**: le istruzioni per Linux e macOS ci sono, ma sono meno
  collaudate.

## Come iniziare

```
git clone <questo repository>
cd domus-budget
pip install -r server/requirements.txt

python server/seed_demo.py --seed-lang it   # un bilancio demo con dati finti
cd server && python -m uvicorn main:app --host 0.0.0.0 --port 8321
```

Apri `http://localhost:8321`, inserisci quell'indirizzo e il codice di accesso
stampato dallo script. Serve Python 3.11 o successivo.

Poi:

- **[docs/INSTALL.it.md](docs/INSTALL.it.md)** — installare il server sul serio
  e l'app sui telefoni, passo per passo.
- La **Guida** dentro l'app (Impostazioni → Guida) è il manuale utente: come
  registrare una spesa, dividerla, impostare le spese fisse, leggere le
  statistiche. Funziona offline, nella lingua che hai scelto.

## Com'è fatto

- **Server**: Python FastAPI + **un file SQLite per bilancio** in
  `data/budgets/`. È la copia autorevole dei dati. Un registro separato,
  `data/registry.db`, tiene i nomi dei bilanci, i codici di accesso (hashati) e
  i dispositivi collegati: i dati finanziari non ci passano mai.
- **Client**: web app (PWA) servita dal server, installabile sulla schermata
  home di telefoni e computer. Ogni dispositivo tiene una **replica completa**
  di ogni bilancio a cui è collegato e funziona anche senza rete; le modifiche
  in attesa vengono inviate al server appena raggiungibile (merge
  *last-write-wins*).
- **Accesso**: una richiesta non nomina mai un bilancio. Porta un token, e il
  token decide sia quale bilancio raggiunge sia se può scriverci. Il token si
  ottiene una sola volta scambiando un codice di accesso (`POST /api/pair`) e
  dura finché non viene revocato.
- **La lingua** è una preferenza del dispositivo, salvata in locale. Cambia
  l'interfaccia e il modo in cui vengono scritte date e numeri; la valuta è
  un'impostazione separata, e cambiarla non converte niente. I nomi delle
  categorie sono dati, non etichette — li scrive qualcuno della famiglia —
  quindi non vengono mai tradotti. I bilanci
  nuovi partono dalla lingua scelta al momento della creazione.

```
server/    FastAPI + SQLite (main.py, db.py, sync.py, filing.py, split.py,
           registry.py, backup.py, quotes.py, manage.py)
app/       l'app: TypeScript e React sopra un motore in JavaScript puro
webapp/    l'app come la distribuisce il server, costruita da app/
tools/     controlli di coerenza, si lanciano con node
data/      registry.db + budgets/<id>.db (creati da manage.py)
```

`webapp/` arriva insieme al codice, quindi per far girare DOMUS basta Python.
Node serve solo a chi modifica l'interfaccia.

Dentro `app/src/`:

- `core/` è il motore, senza niente di grafico: la replica sul dispositivo
  (`db.js`), la sincronizzazione (`sync.js`), le ricorrenze (`recurring.js`) e
  ogni cifra che l'app mostra (`formula.js`, `ledger.js`, `flows.js`,
  `portfolio.js` e simili). È l'aritmetica facile da sbagliare senza
  accorgersene, e tenerla separata è ciò che permette a `tests/js/` di metterla
  alla prova.
- `screens/`, `forms/` e `components/` sono ciò che si vede, e `state/` è ciò che
  li collega al motore.
- `i18n/` contiene i testi e `styles/` il design system: [DESIGN.md](DESIGN.md)
  spiega com'è fatto e perché, [PRODUCT.md](PRODUCT.md) per chi (in inglese).

L'amministrazione — creare bilanci, generare e revocare codici, fare i backup,
attivare la ricerca delle quotazioni — si fa solo dalla macchina che ospita il server, con
`python server/manage.py`. L'app non ha nessuna superficie privilegiata.

Aggiornare da una versione precedente non richiede nulla: un file di bilancio viene
aggiornato alla prima sincronizzazione. `python server/manage.py upgrade` fa la
stessa cosa sotto i tuoi occhi, se preferisci vederlo accadere. Che cosa porta ogni
versione è scritto nel [changelog](CHANGELOG.md), in inglese.

## Contribuire

Vedi [CONTRIBUTING.md](CONTRIBUTING.md). La regola che conta: `webapp/` si
costruisce da `app/`, quindi le modifiche si fanno lì, si compila e si salvano
insieme nello stesso commit.

## Sostenere il progetto

[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-ffdd00?style=flat&logo=buy-me-a-coffee&logoColor=black)](https://buymeacoffee.com/umbymoscaq)
[![GitHub Sponsors](https://img.shields.io/badge/GitHub%20Sponsors-ea4aaa?style=flat&logo=github-sponsors&logoColor=white)](https://github.com/sponsors/umbi97)

DOMUS è gratuito e resta così: nessuna versione a pagamento, nessuna funzione
bloccata, e dentro l'app non c'è niente che ti chieda soldi. Se si è guadagnato
un posto sul tuo telefono, puoi offrire un caffè — è un grazie, non un
abbonamento.

## Licenza

MIT — vedi [LICENSE](LICENSE).
