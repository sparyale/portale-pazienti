# Portale pazienti

App web per smartphone in cui ogni paziente, con la sua email e una password personale, consulta la dieta e la scheda di allenamento (con le figure animate) che pubblichi dal gestionale.

- Nel portale va **solo ciò che pubblichi**: visite, misure e tutto il resto restano sul tuo computer.
- Ogni paziente legge **solo il proprio** documento: lo garantiscono le regole di sicurezza di Firebase, non la pagina.
- Gli account li crei tu dal gestionale; il paziente riceve un'email per scegliere la password.

## 1. Firebase (una volta sola, circa 10 minuti)

1. Vai su <https://console.firebase.google.com>, **Aggiungi progetto** (es. `studio-portale`). Google Analytics non serve.
2. **Build › Authentication › Inizia › Sign-in method › Email/Password › Attiva** (solo la prima opzione) › Salva.
3. **Authentication › Users › Add user**: crea il **tuo** account amministratore (una tua email e una password robusta, diversa da quelle che usi altrove).
4. **Authentication › Templates**: in basso imposta la **lingua dei modelli: italiano**. Nel modello "Reimpostazione password" puoi personalizzare il nome visualizzato del mittente. Sicurezza delle password: in **Authentication › Impostazioni › Policy relative alle password** è attiva "Richiedi applicazione" con almeno 8 caratteri, una maiuscola, un numero e un simbolo (senza "Forza l'upgrade all'accesso", così gli account già esistenti continuano ad accedere). Il portale ha anche una sua pagina per scegliere la password (scritta due volte, con l'elenco dei requisiti): la usa solo se in **Templates › Reimpostazione password › Personalizza l'URL di azione** si inserisce l'indirizzo del portale, cosa che Firebase consente solo sui progetti con piano Blaze.
5. **Build › Firestore Database › Crea database** › modalità di produzione › località in Europa (es. `eur3` o `europe-west8`, Milano). La località non si può cambiare dopo.
6. **⚙ Impostazioni progetto › Generali › Le tue app › icona `</>` (Web)**: registra l'app (es. "portale"), senza Hosting. Copia `apiKey` e `projectId`.
7. Nel gestionale: **Impostazioni › Portale pazienti**: incolla `apiKey` e `projectId`, poi accedi con l'account amministratore del punto 3.
8. Sempre lì copia il testo delle **regole di sicurezza** (contiene già il tuo codice amministratore) e incollalo in **Firestore Database › Regole** › **Pubblica**.
9. Copia anche il contenuto di `config.js` mostrato nel gestionale in `portale/config.js`.

Consigliato: attiva la verifica in due passaggi sull'account Google che possiede il progetto Firebase.

## 2. Pubblicare il portale (GitHub Pages, come l'app del collezionismo)

1. Su <https://github.com> crea un repository, per esempio `portale`.
2. Carica il contenuto della cartella `portale` (questa), poi **Settings › Pages › Deploy from a branch**, ramo `main`, cartella `/ (root)`.
3. Dopo 1-2 minuti il portale è su `https://<tuo-utente>.github.io/portale/`: è l'indirizzo da dare ai pazienti.
4. In Firebase, **Authentication › Settings › Authorized domains**, aggiungi `<tuo-utente>.github.io`.

Il repository contiene solo il codice del portale, nessun dato dei pazienti.

## 3. Uso quotidiano

- **Creare un accesso**: scheda del paziente › **Portale** › email del paziente › **Crea accesso**. Il paziente riceve l'email per scegliere la password.
- **Consenso digitale**: al primo accesso il paziente legge l'informativa (testo in Impostazioni › Portale pazienti › 5), scrive nome e cognome e accetta; finché non accetta non vede nulla. Nella scheda del paziente **Verifica** mostra lo stato, **Stampa registro** produce il registro con data e ora del server e il testo accettato. Il paziente può revocare dal menu ⋯ › Privacy e consenso.
- **Pubblicare**: dalla dieta o dalla scheda di allenamento, **Pubblica sul portale** (poi **↻ Aggiorna sul portale** dopo le modifiche). Il paziente vede le modifiche solo quando ripubblichi.
- **Revocare**: scheda del paziente › Portale › **Revoca accesso** (cancella i contenuti pubblicati). Per cancellare anche l'account: Firebase › Authentication › Users.
- Il paziente può installare il portale sulla schermata Home (Safari: Condividi › Aggiungi a Home; Chrome: menu › Installa app).

## 4. Dopo aver modificato esercizi o figure nel gestionale

```
powershell -ExecutionPolicy Bypass -File tools\aggiorna-portale.ps1
```

poi ripubblica la cartella `portale` su GitHub.

## Privacy

Diete e schede sono dati relativi alla salute (art. 9 GDPR): il consenso viene raccolto in forma digitale al primo accesso (fai verificare il testo dell'informativa da chi ti segue per la privacy), usa la località europea del database e accetta i termini per il trattamento dei dati di Firebase (Impostazioni progetto › Privacy). Il piano gratuito Spark basta per un uso di prova con pochi pazienti.
