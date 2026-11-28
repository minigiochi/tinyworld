# Storico utenti (accessi e presenze)

Il server registra: **accessi** (dopo il nickname), **partite** (apertura del gioco), **ingressi/uscite dal mondo condiviso** con durata, utenti per giorno e picco di giocatori online. Si conservano solo nickname, tipo di account (Google/ospite) e un **ID anonimo** (hash): niente e-mail.

I dati stanno in un file nel **tuo Google Drive** (`tinyworld-storico.json`), aggiornato dal server ogni minuto e allo spegnimento.

## Attivazione (una sola volta)
1. **Crea il file su Drive**: sul tuo Google Drive crea un file di testo vuoto chiamato `tinyworld-storico.json` (Nuovo → Carica file, oppure crea un documento di testo e scarica/ricarica come .json). Apri il file: l'ID è la parte lunga nel link (`drive.google.com/file/d/ID/view`).
2. **Service account**: console.cloud.google.com → stesso progetto del login → *API e servizi → Libreria* → abilita **Google Drive API** (se non lo è già). Poi *IAM e amministrazione → Account di servizio → Crea account di servizio* (nome `tinyworld-storico`, nessun ruolo). Aprilo → *Chiavi → Aggiungi chiave → Crea nuova chiave → JSON*: scarica il file.
3. **Condividi il file** con l'indirizzo e-mail del service account (finisce con `iam.gserviceaccount.com`), ruolo **Editor**.
4. **Render** → servizio tinyworld → *Environment*, aggiungi:
   - `GOOGLE_SA_JSON` = tutto il contenuto del file JSON scaricato
   - `HISTORY_FILE_ID` = l'ID del file Drive
   - `ADMIN_KEY` = una parola d'ordine lunga a tua scelta
   - (facoltativo) `HISTORY_SALT` = testo casuale per gli ID anonimi
5. Salva: Render riavvia. Apri `https://tinyworld-uyf6.onrender.com/storico?key=LA_TUA_CHIAVE` (anche `/storico.json` per i dati grezzi). Senza `ADMIN_KEY` la pagina non esiste.

Senza queste variabili il server salva su un file locale che **si azzera a ogni riavvio di Render gratuito** (va bene solo per prove). Se Drive dà errore, lo vedi in cima alla pagina `/storico`.

## Privacy
Avvisa gli utenti (es. nella schermata di accesso) che registri nickname e statistiche d'uso. Per cancellare i dati di un utente modifica il file JSON su Drive.

## Contatore pubblico su GitHub (facoltativo)
Per ogni **nuovo utente unico** il server aggiunge una riga `{ n, utente: "anonimo", orario }` e aumenta `totale` nel file `storico/accessi.json` del repository, sul ramo **`stats`** (non su `main`, così non fa ripartire Render né ripubblicare Pages). Il ramo viene creato da solo. Il file è pubblico se il repository è pubblico: contiene solo numero progressivo e orario (UTC).

Attivazione:
1. GitHub → Settings (del tuo profilo) → Developer settings → Personal access tokens → **Fine-grained tokens** → Generate new token: repository solo `tinyworld`, permesso **Contents: Read and write**, scadenza a scelta.
2. Render → Environment: `GITHUB_TOKEN` = il token. (Facoltativi: `GITHUB_REPO`, `GITHUB_BRANCH`, `GITHUB_PATH`.)
3. Il file si aggiorna al massimo ogni 2 minuti e allo spegnimento del server.

Nota: "unico" è deciso dal server con l'ID anonimo; per non ricontare tutti dopo ogni riavvio di Render serve anche il salvataggio su Google Drive qui sopra (il totale però riparte dal valore già scritto su GitHub).

## ID progressivo
Ogni utente unico (ospite o Google) riceve un **numero progressivo** (#1, #2, …) assegnato dal server alla prima volta che entra. Il numero è lo stesso del contatore su GitHub, compare nella pagina `/storico` (colonna ID) e nella schermata "Bentornato". Il client lo ricorda (`dba_pid`, sincronizzato col salvataggio Drive) e lo rimanda al server: dopo un riavvio di Render lo stesso utente mantiene il suo numero, e un numero già preso da un altro viene ignorato. Con lo stesso account Google su più dispositivi il numero è sempre lo stesso; un ospite su un altro browser ne riceve uno nuovo.

## Contatore su GitHub senza token (workflow `accessi.yml`)
Alternativa al token: un'azione GitHub ogni 10 minuti legge `/storico.json` dal server e aggiorna `storico/accessi.json` sul ramo `stats` (unendo con i numeri già scritti). Servono solo: variabile `ADMIN_KEY` su Render e **lo stesso valore** come secret `ADMIN_KEY` in GitHub (Settings → Secrets and variables → Actions → New repository secret). Per provarlo subito: Actions → Accessi → Run workflow.
