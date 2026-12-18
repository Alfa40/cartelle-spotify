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
- 18/12/2026: la cassa Realtek ignora Equalizer APO. Scelta del proprietario: cassa virtuale VB-Cable (gratis, offerta
  libera). Uscita predefinita di Windows = "CABLE Input" (lì lavora Equalizer APO), che con "Ascolta questo dispositivo"
  manda il suono agli Altoparlanti Realtek. Il file delle regole sta in C:\Program Files\EqualizerAPO\config\cartelle-spotify.txt
  (il servizio audio non legge la cartella utente). Strumenti in strumenti/audio. Per togliere tutto: disinstallare VB-Cable
  e rimettere "Altoparlanti" come uscita predefinita.
