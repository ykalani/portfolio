# Vault setup

The Vault uses the production Vercel serverless function at `/api/vault`; `/vault` rewrites to that function. It has no static HTML page or browser-side passphrase.

In the Vercel project settings, add these environment variables for the Production environment:

- `VAULT_PASSPHRASE`: generate a long random shared passphrase (at least 32 random bytes, encoded as a convenient string). Store it in a password manager and share it only with the intended readers. Do not put the real value in source control, browser code, chat, or this documentation.
- `VAULT_ENTRIES_JSON` (optional): a JSON array of strings or objects shaped like `{"title":"Optional title","text":"Private entry text"}`. This value is read only by the server function. It is shared with any holder of the passphrase. When adding personal writing, keep the readership and consent of people mentioned in mind. Changing the passphrase and redeploying invalidates all sessions. Leave it unset for the empty Vault. Keep the setting within Vercel's environment-variable size limits.

Redeploy after changing either setting. If `VAULT_PASSPHRASE` is absent or the entry JSON is malformed, the function fails closed and serves a neutral setup or unavailable page. Send readers only https://yash.kalani.name/vault. It is not linked from public pages or navigation. The internal API route rejects direct access. The session expires after eight hours and can be ended with “Lock the Vault.”
