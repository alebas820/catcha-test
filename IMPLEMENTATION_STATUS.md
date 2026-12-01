# Catcha 2.0 - implementation status

## Fase 1 - Fondamenta

- Repository analizzato.
- Storage JSON esistente inventariato e conservato come fallback di sviluppo.
- Driver PostgreSQL `pg` aggiunto.
- Schema iniziale e migrazioni versionate create in `db-store.js`.
- Backup JSON prima della migrazione predisposto.
- Script `npm run migrate` e `npm run backup` aggiunti.
- Sessioni persistenti PostgreSQL integrate in login/logout quando `DATABASE_URL` e configurato.
- `/healthz` include lo stato dello storage.
- Migrazione della lista dati personale prevista e supportata da `scripts/migrate.js`.

## Configurazione esterna necessaria

- Impostare `DATABASE_URL` su Supabase, Neon o PostgreSQL gestito.
- Impostare `CATCHA_SESSION_SECRET` a un valore casuale di almeno 32 caratteri in produzione.
- Impostare `NODE_ENV=production` per rendere obbligatorio PostgreSQL.
- Verificare `GEOAPIFY_API_KEY` e `GEMINI_API_KEY` separatamente.

## Test

- Node syntax check superato per `server.js`, `db-store.js`, `scripts/migrate.js` e `scripts/backup.js`.
- `/healthz` verificato: risponde `{"status":"ok","storage":"json"}` in sviluppo.
- `/login` verificato: restituisce HTTP 200 e l'interfaccia viene caricata.
- Test dedicati aggiunti in `test/phase1-store.test.js` per fallback JSON e requisito PostgreSQL in produzione.

## Fase 2 - Interfaccia

- Shell SaaS reale aggiunta all'app autenticata.
- Sidebar laterale con sezioni Workspace, Strumenti AI, Business e Account.
- Topbar con titolo pagina, ricerca globale, notifiche, azioni rapide e avatar utente.
- Sidebar comprimibile su desktop e menu mobile responsive.
- Dashboard personale aggiunta come pagina iniziale.
- KPI reali collegati alla lista CRM: attività salvate, da contattare, in trattativa e ricavi stimati.
- Funnel commerciale, attività recenti e azioni rapide aggiunti.
- Navigazione hash tra Dashboard, Esplora, Lista e Strumenti.
- `Ctrl+K` / `Cmd+K` apre la ricerca globale.

## Prossima fase

- Stabilizzare fondamenti e test, quindi procedere con il design system, sidebar e dashboard.
