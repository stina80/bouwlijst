# Bouwlijst

Klikbare takenlijst per figuur van een carnavalswagen. De tekening, figuren en taken staan in een
afgeschermde Supabase-database; deze code bevat geen wagen-specifieke inhoud.

- `index.html` · opmaak
- `app.js` · werking (inloggen met code, accorderen, foto's, ploeg, QR-kaartjes, prognose)
- `config.js` · koppeling met het Supabase-project (openbare URL + publishable key)

Rollen: eigenaar (alles), ploeg (melden als klaar voor accorderen + foto's), kijker (alleen lezen).

## Optochten: deelname en herinneringen

De bestaande gebruikerslijst is leidend, ongeacht de rol. Iedereen kiest persoonlijk Ja of Nee voor ’t Ven, Velden, Blerick, Venlo en Someren. Een ontbrekend antwoord telt als open; een expliciet Nee telt als ingevuld. Nieuwe gebruikers komen onmiddellijk in het overzicht, ook zonder eerste login. Verwijderde gebruikers vallen uit het overzicht en hun antwoorden worden via de foreign key verwijderd. De zes bestaande organisatietaken blijven gewone taken.

- `parades.js`, `parades.css`: persoonlijke opgave, open teller, beheerdersoverzicht met aantallen en ontvangerinstelling. Gebruikers zonder admin-recht kunnen alleen eigen aanwezigheid aanpassen en zien geen beheerdersoverzicht; bestaande taakrechten blijven gelijk. De beheerdersrechten volgen de bestaande `isOwner()`-controle in de applicatie en de overeenkomstige databasefunctie `is_owner()`.
- De kopknop **Admin** opent een aparte sectie (deelnemersmatrix, mailinstellingen en WhatsApp-herinneringen). Persoonlijke opgave en organisatietaken blijven op de gewone optochtpagina. Alleen beheerders zien de Admin-knop. WhatsApp-links zetten per onvolledige gebruiker een bericht klaar met uitsluitend de nog open optochten en de algemene invullink. Selecteer zelf het juiste contact en verzend in WhatsApp; geen telefoonnummeropslag, toegangscode, commerciële API, automatische verzending of extra kosten.
- `database/optochten.sql`: voorgestelde SQL voor aanmaak van tabellen, constraints, RLS en rechten. Pas toe vóór de frontend wordt gepubliceerd, na goedkeuring. De bestaande tabelstructuur en gegevens blijven ongewijzigd; de serverrol krijgt alleen aanvullend leesrecht op `members.id` en `members.name` voor het mailrapport (niet op persoonlijke toegangscodes).
- `supabase/functions/parade-reminder/index.ts`: beveiligde reminderworker met 72-uursvenster, atomair lease-mechanisme en een idempotency-key voor de mailprovider.
- `database/schedule-optocht-mails.sql`: optionele Cron-configuratie. Activeer pas wanneer de maildienst én ontvanger zijn getest.

### Mailverzending activeren (niet automatisch bij deze branch)

1. Configureer een maildienst. De worker gebruikt Resend als voorstel; een geverifieerd afzenderadres is nodig. Kies anders een andere provider en pas de worker aan. Maak geen account/abonnement aan zonder akkoord.
2. Stel via de Supabase Edge Function Secrets de `RESEND_API_KEY`, `PARADE_MAIL_FROM` en een willekeurige `PARADE_CRON_SECRET` van minimaal 32 tekens in. Gebruik geen sleutels in de frontend, GitHub of gedeelde chats. Supabase injecteert `SUPABASE_URL` en `SUPABASE_SERVICE_ROLE_KEY` op de server.
3. Deploy de Edge Function `parade-reminder` met JWT-verificatie uit; de functie moet en zal iedere POST zelf authenticeren via de geheime `x-cron-secret` header. Maak in Vault `parade_cron_secret` (dezelfde geheime waarde) en `parade_project_url` (de project-URL) aan. Schakel `pg_cron` en `pg_net` in.
4. Test met een overeengekomen testontvanger, verifieer het overzicht en de verzendstatus. Activeer daarna pas `database/schedule-optocht-mails.sql`. De eigenaar stelt het definitieve adres in de module in; leeg betekent geen verzending. Na iedere geslaagde controle volgt de volgende controle na minimaal 72 uur (maximaal één uur extra door de uurplanning). Bij volledige opgave wordt geen mail verstuurd.
5. Controleer na publicatie met owner, crew en viewer, met een nieuwe gebruiker zonder antwoorden, met expliciete Nee-antwoorden, met een ongeldige sessie, en met een mailtest. Controleer ook de Supabase security advisors. Zie [Supabase scheduling](https://supabase.com/docs/guides/functions/schedule-functions) voor de scheduler.

### Lokale tests

`node tests/parades-state.cjs` controleert de frontendstatus met een gesimuleerde database; `node tests/parade-reminder.cjs` test de worker zonder echte e-mail of database (Node 24+). `node tests/parades-ui.cjs` is de aanvullende browsertest (Playwright en een geïnstalleerde Chromium nodig, optioneel `CHROMIUM_PATH`). Voer voor ingebruikname ook de browser- en database-integratietests uit.
