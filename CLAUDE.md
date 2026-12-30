# Progetto.spotify

App nato da Officina Idee.

Le idee, i disegni e gli schemi del progetto sono in Officina Idee: chiedi all'utente o leggi la lavagna collegata.

<!-- REGOLE GENERALI (gestite dal pannello SANDY: modificale da lì) -->
## Regole generali del proprietario

Valgono in ogni progetto e si aggiungono alle regole di questo file; se sono in conflitto, vincono quelle di questo progetto.

- Sul PC del proprietario le hai già: Claude Code le carica da solo (cominciano con «Regole per tutte le sessioni»). Non rileggerle.
- Se in questa chat NON le hai già (chat in cloud, GitHub, un altro computer): prima di fare qualsiasi cosa leggi `regole-generali/nucleo.md` in questo progetto. Lì è scritto anche quando leggere gli altri file della cartella `regole-generali/`. Se la cartella non c'è, dillo al proprietario.
- Questa nota e quella cartella le scrive il pannello SANDY: non modificarle qui.
<!-- FINE REGOLE GENERALI -->

## Strumenti del progetto

L’elenco degli strumenti usati da questo progetto (AI locali, programmi, librerie e repository, server e servizi) è in `STRUMENTI.md`. Lo tiene aggiornato il pannello SANDY ogni notte. Leggilo prima di aggiungere uno strumento nuovo.

## Decisioni

- 18/12/2026: niente equalizzatore sulle canzoni di Spotify/Deezer (escono protette, la web app non può toccarle).
  Al suo posto "Suono del PC" (DJ AI → Altro): equalizzatore della cassa del PC, comandato dal telefono.
  Motore: Equalizer APO installato sul PC; la web app scrive solo `dati/equalizzatore_apo.txt` (collegato con
  una riga `Include:` in config.txt). Non registra e non salva suoni; al riavvio del PC riparte com'era.
  Regolazioni pronte: Bassi al massimo, Voci meno acute, Voci più chiare, Notte, più 10 bande sotto "Avanzate".
- 18/12/2026: "Suono del PC" più semplice. "Avanzate" diventa solo 3 cursori (Bassi, Voci, Acuti): i 10 cursori
  si tolgono. In più una barra dove si scrive a parole l'effetto voluto: la capisce Claude sul PC (come il DJ AI),
  il suono cambia subito, con "Annulla" e "Salva" (nome scelto dal proprietario, va tra le regolazioni pronte).
  Effetti possibili: tono, volume e stereo (largo, stretto, mono, scambio destra/sinistra). Niente eco o riverbero.
  Prima un esempio con dati finti da approvare (artifact "Suono del PC – esempio"), poi la versione vera.
  Esempio approvato il 18/12/2026. Volume, stereo e "Ritocco fine" (correzioni strette che mette solo Claude)
  si vedono come etichette sotto i cursori, con "Togli"; non hanno comandi a mano. Codice: dj/motore/equalizzatore.py
  (regole in testa al file), schermata showEq in js/app.js, richiesta a Claude su /api/eq/chiedi.
- 18/12/2026: spotipy 2.26.0 installata in dj/.venv (dal pannello SANDY). Serve a far lavorare il PC da solo con Spotify,
  con la stessa app Spotify della web app (accesso PKCE, senza segreto; indirizzo di ritorno http://127.0.0.1:8000/callback).
  Il file `.cache` con il token non va in git né in cartelle mostrate dal server. Scelte del proprietario per «Dal PC»:
  1. Il PC fa tre cose: ordina i brani nuovi, rifà i «Mix del giorno», segna lo storico degli ascolti ogni ora.
  2. Parte da solo alle 5 di mattina e con il tasto «Fai adesso» nella web app.
  3. Brani nuovi: guarda i brani con il cuore e le playlist fatte a mano dal proprietario. Il PC propone soltanto:
     su Spotify cambia qualcosa solo dopo «Applica». Le playlist fatte a mano non le modifica mai.
  4. Mix del giorno: solo i mix con l'interruttore «Ogni giorno» acceso; quelle playlist le crea e le rifà il PC da solo.
  5. Una pagina «Dal PC» nella web app mostra proposte, mix e registro, con «Annulla» sull'ultima modifica.
  Regole di Spotify da rispettare: niente mix, analisi o copie dell'audio di Spotify; niente uso commerciale.
  Stato: esempio con dati finti (artifact «Dal PC – esempio») in attesa di approvazione; versione vera non ancora costruita.
  Risposte del 18/12/2026: la pagina si apre da un riquadro «Dal PC» nella schermata principale e lì stanno anche
  gli interruttori «Ogni giorno»; il telefono manda al PC mix, correzioni di Ordina e cartelle, solo via Tailscale;
  un brano scartato con la X non si propone più per quella playlist (genere o mix), per le altre sì.
  Esempio approvato con un'aggiunta: un tasto «Chiedi» per scrivere a parole un mix nuovo o una ricerca di brani nuovi.
  Tasto «Chiedi» approvato il 18/12/2026: la frase la capisce Claude sul PC e riceve solo la frase, mai brani o dati
  di Spotify (Termini Spotify IV.4.1); i brani li sceglie il PC con un programma normale. Mix nuovo → scheda Mix con
  «Ogni giorno» spento; ricerca → brani in Proposte.
  Termini Spotify letti il 18/12/2026 (vietano: dati Spotify dentro un'AI, archivi permanenti, dal 7/1/2027 assistenti AI).
  Scelte del proprietario, sapendo il rischio: 1) ascolti: il PC tiene solo l'ultima data di ascolto di ogni brano
  (niente storico completo; si cancella per i brani non più nelle playlist); 2) il «Controllo Claude» di Ordina resta
  com'è; 3) «Chiedi» lo capisce Claude, che riceve solo la frase; 4) il PC tiene una copia della libreria Spotify che
  si aggiorna (non la rilegge e cancella ogni volta). Non riproporre queste domande senza un motivo nuovo.
  Costruito il 18/12/2026. Come è fatto: dj/dalpc/dalpc.mjs (Node) fa il lavoro con Spotify riusando i file js/
  del telefono (memoria finta in dj/dalpc/memoria.mjs); dj/motore/dalpc.py tiene la fila dei lavori (uno alla volta),
  l'orologio (giro alle 5, ascolti ogni ora), le scelte veloci e «Chiedi»; pagina showDalPC in js/app.js (#/dalpc).
  Dati in dati/dalpc. Indirizzo di ritorno del PC: http://127.0.0.1:8791/callback (non 8000: è già usata da un altro
  programma). Le proposte vanno solo nelle playlist di «Ordina» già create; i brani di una ricerca vanno nel Cuore.
- 18/12/2026: «DJ del suono» (richiesta del proprietario). Il PC cambia l'equalizzatore di «Suono del PC» per ogni
  canzone, e prepara in anticipo la canzone dopo in coda (la mette appena cambia brano). Scelte del proprietario:
  1) la musica suona sulla cassa del PC (solo lì funziona); 2) la regolazione di ogni brano la sceglie Claude, che riceve
  titolo e artista: scelto sapendo che va contro i Termini Spotify (dati Spotify dentro un'AI) e che consuma l'abbonamento;
  3) se il proprietario muove i cursori o sceglie una regolazione pronta, vince lui fino al brano dopo, poi il DJ riprende;
  4) l'interruttore sta in «Dal PC», e tutto «Suono del PC» si sposta in «Dal PC» (scheda «Suono»).
  Supposizione prudente: un brano già sentito riusa la regolazione salvata, senza richiamare Claude.
  Esempio con dati finti nell'artifact «Dal PC – esempio» (scheda Suono), approvato il 18/12/2026.
  Costruito il 18/12/2026: dj/motore/dj_suono.py (guarda Spotify ogni 3 s, ogni 0,5 s vicino alla fine; mette il suono
  della canzone dopo 0,15 s prima del cambio; Claude «haiku» per 3 brani alla volta; regolazioni in
  dati/dalpc/suono_brani.json, interruttore in dati/dalpc/suono.json, parte spento). Indirizzi /api/dalpc/suono;
  /api/eq e /api/eq/chiedi segnano la scelta a mano. Pagina: scheda «Suono» in showDalPC (js/app.js), pannello
  eqPannello; il vecchio indirizzo #/eq porta lì. Il token del PC lo rinnova anche il DJ, ma mai mentre lavora Node.
  Indicazioni al DJ (risposte del 18/12/2026): regole fisse scritte a parole dal proprietario, che Claude legge ogni
  volta che sceglie il suono; si aggiungono e si tolgono da un tasto «Indicazioni» nella scheda del DJ. Quando cambiano,
  le regolazioni già salvate si cancellano e si rifanno con le regole nuove. Esempio approvato e costruito il 18/12/2026
  (dati/dalpc/suono_regole.json, al massimo 20 da 150 lettere).
- 18/12/2026: «Festa» e dissolvenza nel DJ del suono (risposte del proprietario). Tasto «Festa» nella scheda del DJ:
  si scrive lo stile (es. «festa disco») e si sceglie la durata (1-4 ore); Claude sceglie i brani da tutto Spotify e
  l'ordine (scelto sapendo che va contro i Termini); il PC cerca ogni brano su Spotify, crea la playlist «Festa · …» e la
  fa partire sul PC. Le feste restano nella scheda Mix con «Rifai» e «Cancella» (con conferma).
  Tagli: mentre fa la festa Claude segna per ogni brano se tagliarlo 0, 30 o 60 s prima della fine; si vedono
  nell'elenco e si possono togliere. Dissolvenza: sovrapposizione vera solo con l'app Spotify del PC (il lettore in Chrome
  non ce l'ha) e solo a fine brano naturale: scelta «app + salto alla fine» = quando taglia, il DJ salta agli ultimi
  secondi così Spotify sovrappone lo stesso. Da provare prima e riferire come suona. Serve installare l'app Spotify (chiedere).
  Correzione del proprietario: il taglio può stare in qualsiasi punto (non solo 30 o 60 s), purché il passaggio sia
  sempre fluido e naturale, mai un taglio netto. Claude sceglie per ogni brano il punto e la durata della sfumatura
  (3-10 s). Il PC ascolta il ritmo per tagliare a fine battuta: il proprietario CAMBIA la regola «niente analisi
  dell'audio di Spotify» per questo solo scopo, sapendo che va contro i Termini. Si ascolta il suono che esce
  (ffmpeg da «CABLE Output», battute con librosa, già sul PC), senza registrarlo né salvarlo.
  App Spotify del PC (Microsoft Store) già installata, dissolvenza già accesa a 8 s dal proprietario (si imposta solo
  a mano: le versioni nuove non la tengono più nel file prefs).
  Esempio approvato e costruito il 18/12/2026: dj/motore/festa.py (Claude sceglie, il PC cerca su Spotify tra 5 risultati,
  crea la playlist, la fa partire sull'app Spotify del PC; dati/dalpc/festa_bozza.json e feste.json), taglio in
  dj/motore/dj_suono.py (_taglia: ascolto 6 s con ffmpeg+librosa, punto a inizio battuta, volume giù fino a −30 dB con
  equalizzatore.attenua, salto agli ultimi 8,5 s, volume su). I tagli funzionano solo con il DJ acceso. Indirizzo /api/dalpc/festa.
- 19/12/2026: equalizzatore avanzato per il «DJ del suono» (risposte del proprietario). Il DJ usa: 10 zone precise
  (GraphicEQ 32 Hz-16 kHz), volume uguale tra canzoni, stereo (normale/largo/stretto) e compressore (no/leggero/medio/forte).
  Decide così: Claude sceglie da titolo e artista, poi il PC ascolta ~8 s del suono che esce (dopo 20 s di canzone) e
  ritocca: pareggia il volume e corregge le zone molto fuori posto («orecchio»). Il proprietario ALLARGA a questo scopo
  l'eccezione all'ascolto dell'audio di Spotify, sapendo che va contro i Termini (niente si registra né si salva).
  Telefono: i 3 cursori restano; sopra, nella scheda del DJ, una curva delle 10 zone con volume, stereo e compressore;
  se il proprietario tocca, vince lui fino al brano dopo. Le regolazioni salvate a 3 cursori si rifanno col DJ nuovo.
  Compressore: Pressure5 di Airwindows (gratis, MIT), scaricato col sì del proprietario, in config/vst di Equalizer APO;
  accetta le impostazioni solo con ChunkData (i nomi dei parametri vengono ignorati: provato col Benchmark di APO).
  Esempio approvato e costruito il 19/12/2026. Numeri da regolare in testa a dj/motore/dj_suono.py (ORECCHIO_*, VOLUME_GIUSTO,
  RIFERIMENTO, TOLLERANZA) e dj/motore/equalizzatore.py (BANDE, PRESSIONE).
- 30/12/2026: «Recupero del volume» (scelta del proprietario). Problema: alzando i bassi la musica si abbassava, perché il
  programma abbassa tutto della spinta più alta per non far gracchiare. Ora il PC alza della stessa quantità la cassa vera
  (Altoparlanti Realtek, che sta dopo l'equalizzatore, quindi niente distorsione), partendo da CASSA_BASE = −6 dB (era al 67%)
  fino a 0 dB: recupera al massimo 6 dB. La cassa Realtek va a scatti di 2 dB (si arrotonda sempre in giù, mai più forte).
  Programmino strumenti/audio/cassa-volume.ps1 (resta acceso, comandato da equalizzatore.py); l'«orecchio» del DJ tiene conto
  del recupero. Il volume della cassa vera ora lo comanda il programma: chi lo cambia a mano in Windows viene sovrascritto
  (per cambiare la base si cambia CASSA_BASE in dj/motore/equalizzatore.py).
- 18/12/2026: la cassa Realtek ignora Equalizer APO. Scelta del proprietario: cassa virtuale VB-Cable (gratis, offerta
  libera). Uscita predefinita di Windows = "CABLE Input" (lì lavora Equalizer APO), che con "Ascolta questo dispositivo"
  manda il suono agli Altoparlanti Realtek. Il file delle regole sta in C:\Program Files\EqualizerAPO\config\cartelle-spotify.txt
  (il servizio audio non legge la cartella utente). Strumenti in strumenti/audio. Per togliere tutto: disinstallare VB-Cable
  e rimettere "Altoparlanti" come uscita predefinita.
