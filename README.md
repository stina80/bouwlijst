# Bouwlijst

Klikbare takenlijst per figuur van een carnavalswagen. De tekening, figuren en taken staan in een
afgeschermde Supabase-database; deze code bevat geen wagen-specifieke inhoud.

- `index.html` · opmaak
- `app.js` · werking (inloggen met code, accorderen, foto's, ploeg, QR-kaartjes, prognose)
- `config.js` · koppeling met het Supabase-project (openbare URL + publishable key)

Rollen: eigenaar (alles), ploeg (melden als klaar voor accorderen + foto's), kijker (alleen lezen).
