# Security

Segnalazioni di vulnerabilità: non pubblicare dati sensibili o credenziali nei ticket pubblici.

## Configurazioni obbligatorie

- `DATABASE_URL` in produzione.
- `CATCHA_SESSION_SECRET` casuale di almeno 32 caratteri in produzione.
- `NODE_ENV=production` su HTTPS.
- Chiavi API soltanto nelle variabili ambiente del server.

## Misure attive

- Hash scrypt compatibile per gli account gestiti.
- Cookie `HttpOnly`, `SameSite=Lax` e `Secure` in produzione.
- Controlli same-origin sugli endpoint mutativi.
- Security headers, CSP e protezione anti-frame.
- Limiti di dimensione dei body.
- Separazione dei dati personali per account.

Non usare valori o password del file `.env.example` in produzione.
