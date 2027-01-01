---
layout: page
title: "DOMUS — bilancio familiare self-hosted, che funziona offline"
description: "Il bilancio familiare che gira sul tuo computer. Gestione delle spese di casa offline, installabile su ogni telefono, un file SQLite per bilancio, quote per persona. Senza account, senza abbonamento, senza cloud."
permalink: /it/
lang: it
alt_lang: en
alt_url: /
---

**Il bilancio familiare che gira sul tuo computer e funziona anche senza rete.**
Nessun account presso nessuno, nessun abbonamento, nessun dato su server altrui.
Si installa su ogni telefono come una normale app; i dispositivi si allineano da
soli quando tornano sul Wi‑Fi di casa.

Movimenti (entrate e uscite), fatture e contratti, con statistiche — condivisi
in famiglia, con quote per persona. Disponibile in italiano e in inglese.

<p align="center">
  <img src="{{ '/screenshots/add.png' | relative_url }}" alt="Registrare una spesa di casa offline in DOMUS" width="230">
  <img src="{{ '/screenshots/movements.png' | relative_url }}" alt="I movimenti — entrate e uscite, giorno per giorno, con i totali" width="230">
  <img src="{{ '/screenshots/stats.png' | relative_url }}" alt="Obiettivi del mese, ed entrate e uscite della famiglia per mese" width="230">
</p>

[Installalo]({{ '/it/install/' | relative_url }}) ·
[Codice su GitHub](https://github.com/umbi97/domus-budget) ·
[In English]({{ '/' | relative_url }})

## Funziona davvero offline?

Sì, ed è la normalità, non un ripiego. Ogni dispositivo tiene una **copia
completa** di ogni bilancio a cui è collegato: registri la spesa alla cassa
anche senza campo, e la sincronizzazione avviene da sola al rientro a casa.

Un avvertimento da conoscere prima di partire: l'uso offline richiede che l'app
sia servita in **HTTPS**. I browser concedono l'installazione per l'uso offline
solo a un indirizzo sicuro, e un semplice `http://192.168.…` non lo è. Tailscale
ti dà un certificato vero in una decina di minuti, e la
[guida all'installazione]({{ '/it/install/' | relative_url }}) ti accompagna
passo per passo.

## Serve un account?

No. Non c'è nessun fornitore presso cui registrarsi, perché non c'è nessun
fornitore. Per entrare serve un codice di accesso, ma è un codice che generi tu
sulla tua macchina e che puoi revocare quando vuoi.

Niente telemetria, nessun conto bancario collegato e nessuna gamification:
niente badge, niente serie di giorni consecutivi, niente notifiche che ti
rincorrono.

## Dove stanno davvero i miei dati?

In un file SQLite per bilancio, su una macchina tua. Quel file è la copia
autorevole. Il backup è un comando e un file, i movimenti si esportano in Excel o
CSV con un clic e il database si apre con qualsiasi strumento SQLite: andarsene è
sempre possibile.

Un registro separato tiene i nomi dei bilanci, i codici di accesso (hashati) e i
dispositivi collegati. I dati finanziari non ci passano mai.

## Bisogna scrivere tutto a mano?

No. Scegli il file CSV o Excel che qualsiasi banca o carta fa scaricare, controlla
una volta che cosa c'è in ogni colonna, e dai una categoria a ogni nome. Vedi tutto
prima di salvare, e quello che c'è già non viene aggiunto due volte. Il file viene
letto sul tuo dispositivo e non va da nessuna parte.

Su un iPhone, i pagamenti con carta possono arrivare anche dalle notifiche della
banca. Un comando rapido che crei tu li consegna al tuo server, e ognuno aspetta la
tua risposta: inserirlo ora, più tardi o per niente.

## Si può condividere un bilancio in famiglia?

È il motivo per cui esiste. Una spesa può essere di più persone: l'importo si
divide in parti uguali, per importi o in percentuale, e le statistiche per
persona usano quelle parti. Le categorie sono condivise da tutti. Gli obiettivi di
spesa del mese possono essere della famiglia o di una persona.

Un server può anche ospitare bilanci **separati** — quello di casa, quello dei
genitori — ognuno con i suoi codici. Un codice dà il permesso di modificare
oppure quello di sola consultazione, e un solo telefono può seguire più bilanci,
anche su server diversi.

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

Meglio saperlo prima di installarlo:

- **Serve una macchina accesa** perché i dispositivi si sincronizzino fra loro.
  Se è spenta si continua a lavorare offline e tutto si allinea al suo ritorno.
- **Nessun collegamento automatico a banche o carte**: i movimenti si inseriscono
  a mano, o arrivano da un file che scarichi e controlli tu, o da una notifica che
  il tuo iPhone inoltra e che tu confermi. È anche il motivo per cui non c'è nulla
  da autorizzare a nessun servizio esterno.
- **La sola lettura impedisce le modifiche, non nasconde i dati.** Un
  dispositivo collegato tiene una copia completa del bilancio: revocargli il
  codice gli toglie l'accesso da quel momento in poi, ma non cancella nulla a
  distanza.
- **Si installa dal browser** come web app: non c'è nessuno store.
- **Provato su Windows**: le istruzioni per Linux e macOS ci sono, ma sono meno
  collaudate.

## Come iniziare

```
git clone https://github.com/umbi97/domus-budget.git
cd domus-budget
pip install -r server/requirements.txt

python server/seed_demo.py --seed-lang it   # un bilancio demo con dati finti
cd server && python -m uvicorn main:app --host 0.0.0.0 --port 8321
```

Apri `http://localhost:8321` e inserisci quell'indirizzo con il codice di
accesso stampato dallo script. Serve Python 3.11 o successivo.

Per un'installazione vera — il server su una macchina che resta accesa, l'app
sui telefoni e l'HTTPS perché l'offline funzioni — segui la
[guida all'installazione]({{ '/it/install/' | relative_url }}).

Software libero con licenza MIT. Python e FastAPI sul server, due dipendenze in
tutto, e un'interfaccia che arriva già pronta.
