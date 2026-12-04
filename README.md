# Gestionale NCC · Studio GDS

Web app multi-tenant per i circa 200 clienti NCC/taxi dello studio: corse, emissione automatica di
**fattura elettronica (SdI)** o **scontrino** alla chiusura della corsa, fatture passive e spese,
export verso **DATEV Koinos** e console dello studio. Le integrazioni fiscali passano da **Openapi** (scelto per costo)
oppure da **A-Cube**: il fornitore si sceglie per cliente (`Tenant.fornitore`).

Stack: Node 20+ / Express / MongoDB (Mongoose) · React 19 / Vite / Tailwind 4. È lo stesso stack di
`app-taxi` e `app-gestionale`, quindi lo stesso hosting (Render + MongoDB Atlas).

```
server/src
  acube/        client A-Cube: login, HTTP con log invii, API generale, MF1 (mTLS), MF2
  openapi/      client Openapi Invoice (/IT-*): configurazione, store, cassieri, E-Receipts, fatture XML
  fiscal/       motore fiscale puro: regole IVA, righe, fattura, scontrino, stati, errori
  providers/    ReceiptProvider + WebAdeProvider (A-Cube A) + Art24Provider (A-Cube B) + OpenapiEReceiptProvider
  services/     emissione, coda errori, incaricato, onboarding, webhook, export, riconciliazione
  routes/       /api/auth, /api/studio (console), /api/t (cliente), /api/webhooks
  models/       Tenant, User, Vehicle, Customer, Ride, FiscalDocument, PassiveInvoice, Expense,
                TaxRule, Setting, Appointee, CashRegister, RetryJob, FiscalLog, AuditLog, ...
  jobs/         re-invii (5'), scadenzario incaricato (08:00), export (02:30), riconciliazione (04:00), PEM (30'),
                Openapi: chiusura giornaliera store (23:50), controllo store/rinnovo/wallet (ogni ora)
client/src/pages
  studio/       clienti con semaforo, dettaglio e onboarding, incaricato, coda errori, regole IVA
  tenant/       riepilogo, corse, documenti, committenti, veicoli, autisti, spese, export
  autista/      app mobile (PWA) per registrare e chiudere le corse
docs/openapi    le tre OpenAPI A-Cube (i tre gov-it-api*.json caricati erano identici) e l'estratto /IT-* di
                Openapi Invoice 1.9.1 (openapi-invoice-it.json, generato dalla specifica completa)
```

## Avvio in locale

Serve un MongoDB (locale o Atlas).

```bash
npm install
cp server/.env.example server/.env   # compilare MONGO_URI, ENCRYPTION_KEY, token Openapi e/o credenziali A-Cube sandbox
SEED_DEMO=true STUDIO_EMAIL=giorgio@example.it STUDIO_PASSWORD='...' npm run seed
npm run dev                          # API su :4000, client su :5173
npm test                             # test automatici del server
```

Il seed carica le regole IVA di default (da validare), l'utente studio e, con `SEED_DEMO=true`, un cliente demo
con titolare (`titolare@example.it` / `Titolare-2026!`) e autista (`autista@example.it` / `Autista-2026!`).

## Come funziona

**Chiusura corsa → documento.** `services/emission.js` sceglie il documento (richiesta sulla corsa >
preferenza del committente > B2B = fattura > default del cliente per i privati), calcola le righe con la
tabella `TaxRule` e invia. Se l'invio fallisce la corsa resta chiusa e il documento va nella coda errori.

**Regole fiscali non cablate.** Aliquote e nature stanno nella tabella `TaxRule` modificabile dalla console
(vince la regola più specifica; quella del singolo cliente prevale). Default caricati dal seed:

| Regime | Attività | Servizio | Aliquota / natura | Riferimento | Stato |
|---|---|---|---|---|---|
| semplificato | NCC | urbano ed extraurbano | 10% | Tab. A parte III n. 127-novies | **validata dallo studio** |
| forfettario | tutte | tutti | 0, N2.2 | art. 1 c. 54-89 L. 190/2014 | da validare |
| semplificato | taxi | urbano | 0, N4 (esente) | art. 10 c. 1 n. 14 DPR 633/72 | da validare |
| semplificato | taxi | extraurbano | 10% | Tab. A parte III n. 127-novies | da validare |
| tutti | tutte | riga rivalsa bollo | 0, N1 | art. 15 DPR 633/72 | da validare |

Extra e pedaggi seguono il servizio principale, salvo regole specifiche per la voce `extra` o `pedaggio`
(ad esempio N1 se i pedaggi sono anticipazioni in nome e per conto del cliente). Bollo virtuale da 2 € sulle
fatture con importi senza IVA oltre 77,47 €; addebito al cliente configurabile. Soglie e testi stanno in `Setting`.

**Corrispettivi su due binari** dietro `ReceiptProvider`, scelto da `tenant.corrispettiviMode`:
- `web` → `WebAdeProvider`: `POST /receipts`, asincrono (`new` → `ready`/`failed`, webhook `receipt`);
- `art24` → `Art24Provider`: MF1 `POST /v1/mf1/receipts` in mTLS con il certificato della cassa dell'autista,
  sincrono. Il passaggio a `art24` è bloccato finché merchant, ATECO e PEM non sono pronti e non c'è almeno una cassa.
  In produzione è bloccato anche finché non si imposta `ART24_PRODUCTION_ENABLED=true`.
Annulli e resi vanno sempre sul canale con cui lo scontrino è stato emesso.

**Incaricato unico (binario A).** Password e PIN passano dalla console ad A-Cube e non vengono mai salvati né
loggati (le chiamate hanno `logBody: false`, ed esiste un test). Nel DB restano solo le date: scadenza a 90 giorni,
avvisi a T-15, T-7, T-1 e alla scadenza (notifica in console + email). Un errore di autenticazione AdE, rilevato dal
testo dell'errore o dal webhook `receipt-credentials`, blocca la coda e manda un alert immediato. L'aggiornamento delle
credenziali sblocca e re-invia subito tutti gli scontrini fermi.

**Coda errori.** Le cause sono classificate in `ade_auth`, `validazione`, `rete`, `servizio_ade`, `sdi_scarto` e
`sconosciuto`. Rete e servizio AdE si ritentano con backoff (1' → 12 h, 8 tentativi). Le altre si bloccano e restano
in console per il re-invio manuale. Prima di ri-emettere uno scontrino dopo un errore di rete si cerca su A-Cube uno
scontrino "orfano" con lo stesso importo, per non emetterlo due volte.

**Sicurezza.** Chiavi private mTLS, PKCS#12 e password del merchant e dei cassieri MF1 sono cifrate con AES-256-GCM
(`config/crypto.js`, formato versionato per passare poi a un KMS o vault). I log invii (`FiscalLog`) e l'audit
(`AuditLog`) sono ripuliti dai segreti. L'isolamento tra tenant è garantito dal middleware `tenantScope`: titolari e
autisti vedono solo il proprio cliente, lo studio sceglie il cliente con `X-Tenant-Id`. I webhook richiedono
`Authorization: Bearer <ACUBE_WEBHOOK_TOKEN>`.

## Cosa ho trovato nelle OpenAPI (rispetto al brief)

1. **Manca un passo nel flusso art. 24**: dopo la creazione del PEM serve
   `POST /v1/mf1/pems/{serial}/activation` con la `registration_key`, che richiede il certificato all'AdE.
   È previsto nell'onboarding (step `pemAttivato`).
2. **MF1 richiede un login da merchant o cassiere**, non il token dello studio. Il merchant MF2 viene quindi creato con
   una password generata, conservata cifrata. Per ogni autista si crea un cassiere e una cassa.
3. **MF2 `fiscal_code` accetta solo cifre (max 11)**: il codice fiscale alfanumerico di una ditta individuale
   non passa. Per ora lo omettiamo. Da chiedere ad A-Cube (vedi sotto).
4. **ATECO**: confermato `minItems: 2`, `maxItems: 5`. L'onboarding si ferma con un messaggio chiaro se ce n'è uno solo.
5. **Webhook utili alla domanda 2**: tra gli eventi configurabili ci sono `receipt-credentials`, `receipt-error`,
   `receipt-retry` e `appointee`, e la BRC ha `receipt-settings.receipts_alert_recipients` (email di A-Cube per i
   problemi tecnici AdE). Sono tutti attivati in onboarding.
6. **Domanda 1 (Entratel)**: i due endpoint delle credenziali sono descritti come "FiscOnline / Entratel". È un buon
   indizio, ma va confermato.
7. **`/daily-receipt-reports` contiene solo file**, senza totali: la riconciliazione del binario A usa `GET /receipts`.
8. **`/expenses` nelle API è `/sistema-ts/expenses`**, cioè Sistema Tessera Sanitaria per le spese mediche, e non serve
   agli NCC. I costi arrivano dalle fatture passive (webhook `supplier-invoice`) e dalle spese registrate a mano.
9. **Numerazione**: lo schema di `/numbering-sequences` non dice come una fattura si colleghi a una sequenza. Il numero
   lo assegna il gestionale con un contatore atomico per cliente, serie e anno (formato `15/FE`).
10. **Fatture**: `POST /invoices` crea e invia subito (risposta 202). Il flusso bozza (`/invoices/draft` + `send`) è nel
    client ma non viene usato. `validate` serve per il test di onboarding.
11. **Difetti dello schema A-Cube**: alcuni campi (`numero`, `numero_linea`, `imponibile_importo`) sono dichiarati
    `allOf: [string, integer]`, cosa che nessun valore può soddisfare. Il validatore dei test lo interpreta come "stringa o intero".
12. I payload dei **webhook non sono descritti** nelle OpenAPI: il parsing è tollerante e il payload grezzo finisce nel
    log invii. Va verificato in sandbox.

## Openapi (fornitore alternativo ad A-Cube)

Un solo account Openapi dello studio (`OPENAPI_TOKEN`, ambiente con `OPENAPI_ENV=sandbox|production`); ogni cliente è una
**configurazione IT** identificata dalla partita IVA. Fatture e scontrini del cliente vanno tutti allo stesso fornitore;
annulli, resi, PDF e re-invii seguono sempre il canale con cui il documento è stato emesso, anche se il cliente cambia fornitore.

**Onboarding** (console → cliente): anagrafica → `openapiConfig` (configurazione con `customer_invoice`, `supplier_invoice`,
`e_receipts`, sede, uno store con «Cassa 1», callback `customer-invoice` e `supplier-invoice` su `/api/webhooks/openapi/:event`
con `Authorization: Bearer <OPENAPI_WEBHOOK_TOKEN>`) → numerazione → `codiceDestinatario` (manuale: il cliente registra
**PIC7CPS** sul portale Fatture e Corrispettivi per ricevere le passive) → `storeOnline` (il PEM arriva in 60-120 secondi:
se non è pronto lo step chiede di riprovare) → `testInvio` (validazione XML su `/IT-invoices_validate`). Poi «Crea cassa»
per ogni autista: registratore di cassa nello store (PATCH) e cassiere (`POST /IT-cashiers`). Nessuna password da custodire.

**Scontrini** (`POST /IT-e-receipts`): sincroni, importi lordi, righe con `id` 1..n (servono per i resi), aliquota `10.00`
o natura `N2`/`N4`; contanti arrotondati ai 5 centesimi con `rounding_up`/`rounding_down`; i pagamenti quadrano sempre
con il totale. Annullo = `DELETE`, reso = `PATCH` con le righe. Dopo un errore di rete, prima di ri-emettere si cerca
uno scontrino «orfano» con lo stesso importo (Openapi non ha chiavi di idempotenza).

**Chiusura giornaliera**: obbligatoria almeno ogni 24 ore mentre lo store è ONLINE, altrimenti i nuovi scontrini vengono
rifiutati. Il job la esegue alle 23:50 per ogni store ONLINE; se fallisce arriva un avviso critico. Se un'emissione
viene rifiutata per sessione aperta da oltre 24 ore, il provider chiude e ritenta una volta. Dalla console: «Chiusura
giornaliera», «Comunica inattività» (festività); l'API copre anche fuori servizio ed emergency report.

**Fatture**: il JSON FatturaPA del motore fiscale viene convertito in XML FPR12 (`fiscal/fatturaXml.js`, con l'ordine
degli elementi dell'XSD) e inviato a `POST /IT-invoices`. Stati da `details.sdi_status` (BOOKED, SENT, DELIVERED,
NOT_DELIVERED, ERROR = scarto…). Una fattura scartata si re-invia con lo stesso numero (nuovo invio dell'XML). Le passive
arrivano dal callback `supplier-invoice` e finiscono tra le fatture passive del cliente.

**Rinnovo e wallet**: ogni store costa 9 €/anno, scalati dal wallet. La specifica **non ha un endpoint di saldo**, quindi
il job orario legge la configurazione e avvisa lo studio su: `paid_until` entro 45 giorni (critico entro 7), store
disattivato per mancato pagamento, store OFFLINE/ERROR, cassa in errore, `supplier_invoice` tornato a `false` (Openapi lo
spegne quando il credito finisce), chiusura mancata da oltre 26 ore. Dalla console: «Rinnova / riattiva store» (1-10 anni)
e, dopo la ricarica, «Riattiva» la ricezione delle passive. La ricarica del wallet si fa dalla console Openapi.

**Limiti noti**
- E-Receipts è, secondo la specifica, **abilitabile solo nell'ambiente di test** per ora: in produzione si attende il
  rilascio di Openapi (le API AdE per i corrispettivi). Le fatture SdI sono già disponibili in produzione.
- Conservazione sostitutiva (`legal_storage`) non ancora disponibile su Openapi: va fatta con un servizio separato.
- Nel `oneOf` del corpo di `POST /IT-e-receipts` gli schemi `POSTEReceipt` e `POSTEReceiptProof` si sovrappongono:
  i test validano contro `POSTEReceipt` e verificano che il corpo non contenga `proof`.
- I payload dei callback sono descritti solo come `{ data: InvoiceResponse }`: parsing tollerante e payload nel log invii.
- L'XML FatturaPA è verificato nei test per ordine degli elementi e buona forma, non contro l'XSD ufficiale (non
  scaricabile da questo ambiente): la verifica completa è lo step `testInvio` in sandbox.

## Operatività (planning, scadenzario, preventivi, subappalto, prenotazioni online)

Aggiunte per coprire le funzioni dei gestionali NCC di mercato. Menu del cliente: Planning, Preventivi e tariffe,
Scadenzario, Fornitori, Statistiche; nell'app autista la scheda «Servizi».

| Funzione | Come funziona |
|---|---|
| Prenotazioni e assegnazione | Corsa `prenotata` → `assegnata` (autista e mezzo) → `aperta` → `chiusa`. Il planning avvisa (e chiede conferma) se l'autista o il mezzo sono già impegnati, se il servizio è fuori turno o se i passeggeri superano i posti. Con i **turni** il mezzo si propone da solo. L'autista vede i servizi nell'app, dà «Ricevuto» e «Inizia», poi chiude ed emette come prima. |
| Invio del servizio | Link `/s/<token>` via WhatsApp, Telegram (si apre l'app col testo pronto: niente API a pagamento), email o copia. Si vede quando è aperto e se è confermato o rifiutato. La pagina è anche il **foglio di servizio** stampabile (vettore, servizio, mezzo e licenza). Il token si salva solo come hash e scade 48 ore dopo il servizio. |
| Scadenzario | Mezzi (revisione, RCA, bollo, tagliando, ZTL, licenza), autisti (patente, CQC, KB, visita medica) e azienda. Avvisi a 30/15/7/1/0 giorni e ogni settimana dopo la scadenza (notifica + email al cliente, job alle 7:30). «Fatto» crea la scadenza successiva se ricorrente. |
| Tariffe e preventivi | Tratte a prezzo fisso (riconosciute anche con nomi parziali, es. «Malpensa T1» ↔ «Aeroporto Malpensa») oppure quota fissa + €/km con minimo, maggiorazione notturna (22-6) o festiva (domeniche, festivi nazionali, Pasquetta), supplemento passeggeri e arrotondamento. Il preventivo si invia con link `/q/<token>`: se il cliente accetta diventa una corsa prenotata. |
| Fornitori e subappalto | «Affida a fornitore» con compenso. Se il fornitore è un altro cliente dello studio (stessa P.IVA) che ha attivato «Accetta servizi dalla rete», il servizio gli compare nel planning come prenotazione con committente = chi affida e prezzo = compenso (gli si fattura); accettazione, chiusura o rifiuto tornano indietro in automatico. Altrimenti il fornitore riceve il link. Le statistiche mostrano il margine del subappalto. |
| Prenotazioni online | Pagina `/prenota/<slug>` attivabile dal cliente, anche in iframe sul suo sito, con le tratte del tariffario. Le richieste arrivano come preventivi «richiesta» (notifica + email). Anti-spam: campo trappola e limite di frequenza. GDPR: consenso esplicito, solo nome e recapiti, cancellati dopo 90 giorni se la richiesta non è confermata. |
| Voli e treni | Numero di volo/treno sulla corsa; ogni 10 minuti si aggiornano i servizi tra 3 ore fa e le prossime 12 (AviationStack per i voli con `FLIGHT_API_KEY`, ViaggiaTreno per i treni). Ritardi di almeno 15 minuti o cancellazioni generano un avviso. Navi: solo a mano. |
| Statistiche | Corse chiuse e incassi per mese, autista, mezzo, committente e provenienza (manuale, preventivo, online, rete). |

**Non verificato qui**: le chiamate reali ad AviationStack e ViaggiaTreno (rete bloccata nell'ambiente di sviluppo: i
parser sono testati su risposte di esempio; ViaggiaTreno è un servizio pubblico non documentato e può cambiare) e i
flussi che scrivono sul DB (manca MongoDB). Le pagine sono state provate nel browser con dati simulati.

## Domande aperte per A-Cube (aggiornate)

1. Entratel dello studio come incaricato: lo fa pensare la descrizione dell'endpoint. Confermare.
2. Notifiche credenziali: esistono (`receipt-credentials` e altri, punto 5). Chiedere il formato dei payload e quando scatta.
3. White label di front-end e PDF dello scontrino (MF2 accetta un logo PNG per PEM).
4. ATECO: come gestire i clienti con un solo codice, visto il vincolo minItems 2.
5. **Nuova**: `fiscal_code` del merchant MF2 per le ditte individuali (pattern solo numerico).
6. **Nuova**: come una fattura usa una `numbering-sequence`.
7. **Nuova**: formato dei payload dei webhook (fatture, notifiche SdI, scontrini, appointee).
8. Erogatore art. 24 (studio o A-Cube), tempi e listino.

## Stato rispetto all'ordine di sviluppo

| Fase | Stato |
|---|---|
| 1 Setup, auth, multi-tenant, client A-Cube | ✅ client scritto a mano sulle OpenAPI, con payload validati dagli schemi nei test |
| 2 Anagrafiche e corse, web + mobile | ✅ |
| 3 Fatture SdI con webhook | ✅ codice; ⏳ prova end-to-end in sandbox |
| 4 Scontrini binario A, incaricato, scadenzario | ✅ codice; ⏳ prova in sandbox |
| 5 Export DATEV | 🟡 CSV provvisorio: serve il tracciato «GDS DATEV Import» (exporter in `services/exporters/`) |
| 6 Console studio | ✅ |
| 7 Binario B in sandbox | ✅ codice dietro flag; ⏳ prova in sandbox |
| 8 Go-live | — |
| Openapi (fatture, E-Receipts, store, wallet) | ✅ codice e test sulla specifica 1.9.1; ⏳ prova in sandbox Openapi |

**Cosa NON è ancora verificato**
- Nessuna chiamata reale alle sandbox A-Cube e Openapi: l'ambiente in cui è stato scritto il codice non raggiungeva
  quegli host e non c'erano credenziali. I test usano server finti e la validazione dei payload contro le OpenAPI.
- Nessun test di integrazione con MongoDB (non disponibile in quell'ambiente). I servizi che scrivono sul DB vanno
  provati con il primo avvio e la sandbox.
- Mancano: nota di credito (TD04) per stornare una fattura, upload degli emergency report MF2 dalla UI (l'API client
  c'è), job di retention GDPR (oggi del passeggero si salva solo un riferimento facoltativo di 60 caratteri), bollo
  sugli scontrini esenti.
- Corse NCC al 10% confermate dallo studio; le altre regole IVA di default (forfettario, taxi, bollo) vanno ancora validate prima del go-live.
