// Il manuale utente, in italiano. Caricato su richiesta da screens/Help.tsx.
// I blocchi sono dati, mai markup — vedi la nota in cima a quel file.

export default [
  {
    id: 'getting-started',
    title: 'Per cominciare',
    blocks: [
      { type: 'p', text: 'Il bilancio vive su un server gestito da qualcuno della famiglia — di solito il PC di casa. Questa app ne tiene una copia completa sul tuo dispositivo, quindi funziona con o senza rete e si sincronizza da sola quando il server è raggiungibile.' },
      { type: 'steps', items: [
        'Chiedi un codice di accesso a chi gestisce il server.',
        'Inserisci l’indirizzo del server (lo stesso con cui apri l’app in casa) e il codice.',
        'Da quel momento questo dispositivo ha la sua copia completa del bilancio.',
      ] },
      { type: 'p', text: 'Il codice si inserisce una volta sola, quando aggiungi il bilancio. Su quel dispositivo non serve più.' },
      { type: 'note', text: 'Installa l’app nella schermata home per l’esperienza migliore: si apre come qualsiasi altra app, a tutto schermo, e parte subito anche offline.' },
    ],
  },
  {
    id: 'around',
    title: 'Orientarsi nell’app',
    blocks: [
      { type: 'ul', items: [
        'Inserisci: per registrare qualcosa, e vedere cosa è stato registrato oggi.',
        'Movimenti: tutto quello che è stato registrato, da cercare, filtrare e correggere.',
        'Statistiche: a quanto ammonta.',
        'Investimenti: quello che la famiglia possiede oltre al conto corrente.',
        'Impostazioni: membri, categorie, ricorrenze, questo dispositivo, il bilancio e il suo server.',
      ] },
      { type: 'p', text: 'In alto a sinistra c’è il bilancio in cui ti trovi: tocca il nome per cambiarlo o aggiungerne un altro. In alto a destra c’è lo stato di questo dispositivo rispetto al server: toccalo per saperne di più.' },
      { type: 'p', text: 'Al computer, Alt con un numero da 1 a 5 apre le cinque schermate in quest’ordine.' },
    ],
  },
  {
    id: 'add-movement',
    title: 'Registrare un’entrata o un’uscita',
    blocks: [
      { type: 'p', text: 'Inserisci è la porta d’ingresso ed è fatta per essere veloce: prima l’importo, poi la categoria, chi riguarda e la data. Da chi hai comprato e cosa sono facoltativi.' },
      { type: 'steps', items: [
        'Apri Inserisci e scegli di che cosa si tratta: un’uscita, un’entrata, un rimborso, una fattura, un contratto o un investimento.',
        'Scrivi l’importo, con i tasti sullo schermo o dalla tastiera, e premi Avanti.',
        'Scegli categoria e sottocategoria. Se hai già registrato lo stesso soggetto con la stessa descrizione, trovi già scelta la categoria usata allora.',
        'Scegli chi riguarda. Con più persone l’importo viene diviso in parti uguali.',
        'Controlla la data: è oggi se non la cambi, e Ieri è a un tocco.',
        'Salva.',
      ] },
      { type: 'p', text: 'Puoi tornare a cambiare l’importo in qualsiasi momento: quello che hai compilato resta. Sotto, o di fianco su uno schermo largo, c’è quello che è stato registrato oggi, così vedi subito se qualcuno ha già inserito quello scontrino.' },
      { type: 'p', text: 'Il movimento è salvato subito sul tuo dispositivo, che il server sia raggiungibile o no. Arriva agli altri alla sincronizzazione successiva.' },
      { type: 'h3', text: 'Rimborsi' },
      { type: 'p', text: 'Quando ti tornano dei soldi per qualcosa che hai pagato, perché l’hai restituito o perché qualcuno ti ha dato la sua parte, scegli Rimborso e la categoria in cui avevi registrato la spesa. Viene tolto da quanto hai speso lì, il giorno in cui arriva, e non conta come entrata. La spesa resta com’è.' },
    ],
  },
  {
    id: 'amount-formulas',
    title: 'Importi: formule e divisione',
    blocks: [
      { type: 'h3', text: 'Formule' },
      { type: 'p', text: 'L’importo fa i conti, così puoi sommare uno scontrino senza uscire dall’app. Scrivi una somma con i tasti + − × ÷ e il risultato è la cifra grande in alto, mentre digiti.' },
      { type: 'ul', items: [
        'Somma, sottrazione, moltiplicazione e divisione: 12,50 + 3 + 7,20',
        'Moltiplicazione per articoli ripetuti: 4 * 2,50',
        'Parentesi quando servono, dalla tastiera: (30 + 12) / 2',
      ] },
      { type: 'h3', text: 'Dividere fra più persone' },
      { type: 'p', text: 'Seleziona più di una persona e l’importo viene diviso in parti uguali. I centesimi dispari vanno alle prime persone dell’elenco, così le parti sommano sempre esattamente al totale — mai un centesimo in più o in meno.' },
    ],
  },
  {
    id: 'edit-delete',
    title: 'Modificare o eliminare',
    blocks: [
      { type: 'steps', items: [
        'Apri Movimenti. Se l’hai registrata oggi, la trovi anche in Inserisci.',
        'Tocca la voce da modificare.',
        'Cambia i campi e salva, oppure eliminala.',
      ] },
      { type: 'p', text: 'Dopo l’eliminazione compare per qualche secondo un pulsante Annulla. Passato quello, la voce sparisce da tutti i dispositivi alla sincronizzazione successiva — ma niente viene mai cancellato del tutto dal file sul server, quindi un backup ce l’ha ancora.' },
    ],
  },
  {
    id: 'recurrences',
    title: 'Spese fisse che si ripetono',
    blocks: [
      { type: 'p', text: 'Affitto, abbonamenti, assicurazioni: registrali una volta e l’app li inserisce al posto tuo, ogni settimana, ogni mese o ogni anno.' },
      { type: 'steps', items: [
        'Compila la voce come al solito.',
        'In Ripeti, scegli ogni quanto: ogni settimana, ogni mese o ogni anno.',
        'Se ha una fine, imposta la data. Lasciala vuota per ripetere senza scadenza.',
        'Salva.',
      ] },
      { type: 'p', text: 'Le occorrenze vengono create quando scadono, comprese quelle scadute mentre l’app era chiusa. Compaiono come voci normali e si possono modificare o eliminare una per una senza toccare le altre.' },
      { type: 'h3', text: 'Prolungare, sospendere, terminare' },
      { type: 'p', text: 'Impostazioni, in Ricorrenze, le elenca tutte con la prossima occorrenza. Aprine una per cambiare l’importo, sospenderla, prolungarla o terminarla. Qualche settimana prima della data di fine lo trovi scritto in Inserisci, e la ricorrenza è segnalata nell’elenco, così un abbonamento non scade senza che te ne accorga.' },
    ],
  },
  {
    id: 'invoices-contracts',
    title: 'Fatture e contratti',
    blocks: [
      { type: 'p', text: 'Oltre alle entrate e uscite normali, l’app tiene traccia di due cose che richiedono più di un numero.' },
      { type: 'h3', text: 'Fatture' },
      { type: 'p', text: 'Una fattura ha anno e numero, e l’app propone il primo numero libero per persona e per anno. Resta segnata come non pagata finché non inserisci una data di pagamento, così quello che ti devono ancora è sempre visibile.' },
      { type: 'h3', text: 'Contratti' },
      { type: 'p', text: 'Un contratto registra un pagamento con il nome della controparte ed eventuali note, senza la numerazione che serve a una fattura.' },
      { type: 'note', text: 'Due persone non possono ritrovarsi con lo stesso numero di fattura: il server rifiuta il secondo e l’app te lo dice.' },
    ],
  },
  {
    id: 'search-filter',
    title: 'Trovare qualcosa',
    blocks: [
      { type: 'p', text: 'Movimenti mostra tutto, giorno per giorno e dal più recente, con il totale di quello che stai guardando. Entrate e uscite, fatture e contratti hanno ciascuno il proprio elenco.' },
      { type: 'ul', items: [
        'Cerca una parola, ovunque sia stata scritta: soggetto, descrizione, categoria.',
        'Filtra per periodo, categoria, persona, tipo o fascia di importo. I rimborsi sono elencati con le uscite, e si possono mostrare da soli.',
        'Ordina per data o per importo.',
        'I filtri attivi sono elencati sopra le voci, e si tolgono uno alla volta.',
      ] },
      { type: 'p', text: 'Il totale in alto riflette sempre i filtri attivi, quindi risponde direttamente a «quanto abbiamo speso per questa cosa».' },
    ],
  },
  {
    id: 'statistics',
    title: 'Leggere i numeri',
    blocks: [
      { type: 'p', text: 'Statistiche riassume un periodo che scegli tu: ultima settimana, ultimo mese, anno corrente, o due date qualsiasi.' },
      { type: 'ul', items: [
        'Entrate, uscite e saldo, ciascuno confrontato con il periodo precedente. Un anno solare è confrontato con gli stessi giorni dell’anno prima.',
        'Entrate contro uscite, mese per mese.',
        'La ripartizione per categoria, con il peso di ognuna e come si è mossa. Toccane una per vedere le sottocategorie.',
        'Le spese nel tempo, per mese, per quadrimestre o per anno: in totale, e per le categorie che scegli di seguire.',
        'Tutto questo per una sola persona, contando la sua parte di ciò che è stato diviso.',
      ] },
      { type: 'p', text: 'Ogni grafico si può leggere anche come tabella, con il pulsante accanto al titolo. Sul grafico, punta un mese o toccalo per leggerne le cifre.' },
      { type: 'p', text: 'Ogni numero viene dalle stesse voci che vedi in Movimenti. Niente è stimato o proiettato.' },
      { type: 'p', text: 'I totali e la ripartizione contano esattamente i giorni che hai scelto. I grafici mostrano sempre mesi interi, così si possono confrontare tra loro: un periodo che comincia il 30 novembre mostra tutto novembre, e lo dice sopra il grafico. Il mese in corso è disegnato più chiaro.' },
      { type: 'p', text: 'Anche una fattura pagata e un contratto sono entrate. Non hanno una categoria, quindi nella ripartizione delle entrate hanno una riga ciascuno, e la somma delle righe è sempre il totale.' },
      { type: 'p', text: 'Un rimborso è tolto dalle uscite della sua categoria, il giorno in cui è arrivato. Quando è tornato più di quanto si è speso, la categoria mostra un importo sotto zero e non ha un peso.' },
    ],
  },
  {
    id: 'investments',
    title: 'Investimenti e portafoglio',
    blocks: [
      { type: 'p', text: 'Investimenti tiene il conto di quello che la famiglia possiede oltre al denaro sul conto corrente: fondi, ETF, azioni, un conto deposito, un immobile. È un registro separato da entrate e uscite, e funziona allo stesso modo: inserito a mano, sul tuo dispositivo.' },
      { type: 'h3', text: 'Asset, operazioni, prezzi' },
      { type: 'p', text: 'Si registrano tre cose, e in questo ordine.' },
      { type: 'steps', items: [
        'L’asset: quello che possiedi. Un nome, il tipo, dove si trova, di chi è.',
        'Le operazioni su di esso: acquisto, vendita, dividendo, commissione.',
        'Il suo prezzo, di tanto in tanto, così l’app calcola quanto vale oggi la posizione.',
      ] },
      { type: 'p', text: 'Un asset si possiede in due forme, e la differenza conta. Un fondo o un’azione è un numero di quote comprate a un prezzo: registri la quantità, e il valore segue il prezzo per quota. Un conto deposito o un immobile è una cosa sola: non c’è quantità, e il suo prezzo è semplicemente quanto vale l’insieme. Quello che versi o prelevi dopo si somma, finché non inserisci un nuovo valore.' },
      { type: 'p', text: 'Puoi partire da qualcosa che avevi già: registra un conto o un immobile e inserisci soltanto il suo valore. Quel primo valore è il punto di partenza, e solo quello che succede dopo conta come guadagno o perdita.' },
      { type: 'h3', text: 'Importi e commissioni' },
      { type: 'p', text: 'L’importo di un’operazione è quello che è uscito o entrato davvero dal conto — la cifra dell’estratto, commissione compresa. Se conosci la commissione, mettila nel campo sotto: fa parte di quell’importo, non si aggiunge. Il prezzo per quota compare sotto mentre scrivi, così controlli i due numeri prima di salvare.' },
      { type: 'h3', text: 'I prezzi' },
      { type: 'p', text: 'I prezzi si inseriscono a mano, uno per asset per giorno. Un prezzo più vecchio di una settimana viene comunque usato, ed è segnalato come vecchio: un dato che nessuno ha aggiornato non si spaccia mai per di oggi. Una posizione che nessuno ha mai valutato è indicata al costo, e lo dichiara.' },
      { type: 'p', text: 'Se chi gestisce il server le ha attivate, per gli asset con un ticker compare un pulsante Scarica prezzi. È il server a interrogare il fornitore, non il tuo telefono, e vedi ogni prezzo con la sua valuta prima che venga salvato qualcosa. Un prezzo in una valuta diversa dalla tua non si può salvare: non viene convertito niente. È disattivato se nessuno l’ha attivato.' },
      { type: 'h3', text: 'Perché un investimento non è una spesa' },
      { type: 'p', text: 'Comprare un fondo non ti rende più povero: il denaro si è spostato da un posto dove lo tieni a un altro. Quindi le operazioni di investimento non compaiono tra entrate, uscite e saldo, e la schermata Statistiche non ne è toccata.' },
      { type: 'p', text: 'Il denaro però è uscito davvero dal conto corrente. Se vuoi registrare anche quello, spunta “Registra anche come movimento” quando salvi l’operazione e accanto viene scritto un movimento normale. Modificando l’operazione più tardi quel movimento resta com’è; eliminando l’operazione viene eliminato anche lui, e con annulla tornano entrambi.' },
      { type: 'h3', text: 'Cosa significano le cifre' },
      { type: 'ul', items: [
        'Valore oggi: quanto valgono le posizioni all’ultimo prezzo di ciascuna.',
        'Investito: quanto ti è costato quello che possiedi ancora, commissioni comprese.',
        'Guadagno/perdita: il risultato completo — la differenza tra valore e costo, più quello che hai realizzato su ciò che hai venduto, più dividendi, interessi e affitti, meno le spese. È la stessa cifra dappertutto, asset chiusi compresi.',
        'La percentuale sotto confronta quel risultato con il massimo che avevi versato in un solo momento. Vendere una parte di un fondo, o spostare il denaro in un altro, non cambia il termine di paragone.',
        'Il grafico mostra il valore contro il denaro versato. La distanza tra le due linee è il guadagno, tranne dividendi, affitti e spese, che non passano mai dal valore; la tabella li comprende.',
      ] },
      { type: 'note', text: 'Il costo di una posizione è la media di quello che hai pagato. Quando vendi una parte, il costo che esce è quella media, non il prezzo delle quote più vecchie. È la cifra onesta per tenere i conti in casa; una dichiarazione dei redditi potrebbe volere l’altra.' },
      { type: 'h3', text: 'Chiudere un asset' },
      { type: 'p', text: 'Quando non possiedi più qualcosa, chiudilo invece di eliminarlo: lo storico resta, e con esso i guadagni fatti finché ce l’avevi. Se contiene ancora qualcosa, ti viene chiesto quanto hai ricevuto: viene registrato come l’ultima vendita o l’ultimo prelievo, e nei totali non resta niente. L’eliminazione è possibile solo per un asset che non ha mai avuto operazioni.' },
    ],
  },
  {
    id: 'categories',
    title: 'Categorie',
    blocks: [
      { type: 'p', text: 'Il bilancio parte con un insieme di categorie e sottocategorie. Sono tue: rinominale, riordinale, aggiungile ed eliminale da Impostazioni.' },
      { type: 'note', text: 'Una categoria o una sottocategoria rinominata prende il nuovo nome su tutte le voci già registrate, e sulle eventuali ricorrenze. Quello che gli altri correggono nel frattempo resta. Una categoria ancora in uso non si può eliminare: prima sposta altrove quelle voci.' },
      { type: 'p', text: 'Le modifiche alle categorie valgono per tutta la famiglia, non solo per il tuo dispositivo.' },
    ],
  },
  {
    id: 'language-currency',
    title: 'Aspetto, lingua e valuta',
    blocks: [
      { type: 'p', text: 'Sono in Impostazioni, in Questo dispositivo, e valgono solo per questo dispositivo: cambiarle non tocca nulla per gli altri, e vale per tutti i bilanci che segui.' },
      { type: 'p', text: 'L’aspetto è chiaro o scuro. Se non lo tocchi, segue il dispositivo.' },
      { type: 'p', text: 'La lingua decide anche come vengono scritte date e numeri, e come il campo dell’importo interpreta quello che digiti.' },
      { type: 'note', text: 'Cambiare valuta cambia solo come vengono mostrati gli importi. Non viene convertito niente: i numeri già registrati restano identici.' },
      { type: 'p', text: 'I nomi delle categorie non vengono tradotti, perché sono dati e non etichette: li ha scritti qualcuno della famiglia. Se li preferisci in un’altra lingua, rinominali tu.' },
    ],
  },
  {
    id: 'offline-sync',
    title: 'Offline e sincronizzazione',
    blocks: [
      { type: 'p', text: 'Essere offline è uno stato normale, non un guasto. Tutto quello che fai viene salvato prima sul tuo dispositivo e inviato quando il server torna raggiungibile — puoi registrare un’intera spesa senza campo.' },
      { type: 'p', text: 'L’etichetta in alto a destra dice a che punto sono le cose: aggiornato, in corso, offline, server assente, e quante modifiche sono ancora in attesa. Toccala per vedere quali, quando questo dispositivo si è allineato l’ultima volta, e per sincronizzare subito.' },
      { type: 'p', text: 'Se la stessa voce viene modificata su due dispositivi nello stesso momento, vince la modifica più recente e alla fine tutti i dispositivi mostrano quella.' },
      { type: 'p', text: 'Se il server rifiuta una voce — per esempio un numero di fattura appena usato da qualcun altro — l’etichetta lo segnala finché non te ne occupi. Toccala per vedere quale voce e perché, poi correggila, inviala di nuovo o scartala.' },
    ],
  },
  {
    id: 'access',
    title: 'Accesso, sola lettura e revoca',
    blocks: [
      { type: 'p', text: 'I codici di accesso si creano e si revocano sulla macchina che ospita il bilancio, da riga di comando. L’app non ha alcun modo di dare accesso a qualcuno — ed è esattamente per questo che niente sul tuo telefono può regalare il bilancio a nessuno.' },
      { type: 'h3', text: 'Sola lettura' },
      { type: 'p', text: 'Un codice in sola lettura dà il quadro completo — ogni voce, ogni statistica — ma non permette di aggiungere né modificare. È un modo vero di usare il bilancio, non uno mutilato: utile a chi consulta un bilancio che non tiene lui.' },
      { type: 'h3', text: 'Quando un codice viene revocato' },
      { type: 'p', text: 'La revoca impedisce a quel dispositivo di leggere e scrivere da quel momento. I dati già scaricati restano lì: revocare non è una cancellazione a distanza, e nessuno deve aspettarsi che lo sia.' },
    ],
  },
  {
    id: 'backup',
    title: 'Mettere al sicuro i dati',
    blocks: [
      { type: 'p', text: 'Il backup che conta si fa sulla macchina che ospita il bilancio, e lo fa chi se ne occupa, con il comando python manage.py backup. Scrive un solo file, da tenere su un altro disco. La guida all’installazione spiega come farne uno ogni settimana in automatico.' },
      { type: 'p', text: 'Quando si ripristina un backup, apri l’app una volta su ogni dispositivo. Ognuno confronta quello che ha con quello che è tornato, e invia ciò che manca: i movimenti registrati dopo il backup si perdono solo se nessun dispositivo li ha.' },
      { type: 'p', text: 'Da Impostazioni, in Bilancio, puoi anche esportare il bilancio attivo in un file JSON, per usare i numeri altrove. DOMUS non può rileggere quel file.' },
      { type: 'note', text: 'Qui dentro non esce mai niente da casa tua. Non c’è cloud, non c’è account, non c’è nessun terzo: l’unica macchina che i tuoi dati raggiungono è quella su cui hai scelto di far girare il server.' },
    ],
  },
];
