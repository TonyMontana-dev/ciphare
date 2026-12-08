# CIPHARE

CIPHARE is Andrea’s capstone project for private file sharing and public discussion. One Netlify site serves the browser app, runs the API, and stores expiring shares and posts in Netlify Blobs. No external database, API keys, analytics, cookies, or account registration are required.

## Run locally

Use Node.js 24 LTS (24.7 or later) and npm. From the repository root, run:

```sh
npm ci
npm test
npm run build
npm run dev
```

Open the loopback address printed by Vite. Local development uses the same function handlers with Netlify’s filesystem Blobs emulator. Local records live under the Git-ignored `.netlify/local-blobs`. Tests use a separate temporary store. The production frontend is written to `dist/`.

## Deploy on Netlify Free

1. Put these sources and the root lockfile in your Git repository. In a **Free** Netlify team, import that repository as a new project.
2. Use the repository root as the base directory. The checked-in `netlify.toml` sets Node 24, the build command `npm run build`, the publish directory `dist`, and the Functions directory `netlify/functions`. Leave environment variables empty. Use Git import for a full deployment that includes the functions.
3. Deploy to the included `netlify.app` address. In the deploy summary, check for `shares`, `board`, and the hourly `cleanup` function. Use two browser sessions to send a small one-download file. The recipient should recover the original bytes and a second retrieval should return “Share expired or unavailable.”

The credit-based Free plan has a hard monthly limit. Netlify can pause projects when the team exhausts its allowance, including through deployments or traffic. Continuous availability under arbitrary load is incompatible with a zero-cost guarantee. Keep production deploys restricted to trusted changes. Site-wide Blobs persist across deploys, so require review before building untrusted contributions against the production site. [Netlify Free plan](https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/credit-based-pricing-plans/) · [Netlify Blobs](https://docs.netlify.com/build/data-and-storage/netlify-blobs/)

## Share a file

1. The recipient opens **Keys**, creates a pair with a strong unique passphrase, and saves both files. They send the public `.cpublic` file to the sender and keep the encrypted `.cprivate` file and passphrase. CIPHARE has no recovery key.
2. The sender opens **Send**, selects the public key, and verifies its SHA-256 fingerprint with the recipient through an authenticated channel. They select a file up to 2 MiB, an expiry of 10 minutes to 7 days, and a download limit of 1–20 or 0 for unlimited.
3. The sender delivers the resulting link through an authenticated channel. The recipient opens it, selects their private key, enters their passphrase, and saves the decrypted file. The client checks the passphrase and key fingerprint before requesting the ciphertext. Opening the page alone does not consume a download.

The limit counts ciphertext releases. Anyone holding the full link can consume a release, and an interrupted transfer can consume one. A recipient can retain a downloaded copy. Expiry is enforced on access. An hourly job removes expired shares and prunes the board when Netlify runs the schedule. A successful final limited read atomically replaces the stored ciphertext with an empty record.

## Security model

- **File encryption.** Version 1 uses ML-KEM-1024 from the pinned `@noble/post-quantum` package to establish a fresh 32-byte shared secret per upload. The browser imports it into Web Crypto as a non-extractable AES-256-GCM key. A fresh 96-bit nonce and 128-bit tag protect the file bytes and UTF-8 filename. GCM authenticates the version and encapsulation header. The link includes a digest that identifies the exact encrypted envelope. NIST standardizes ML-KEM in FIPS 203. CIPHARE has no FIPS module validation or independent security audit. The upstream JavaScript library also describes the limits of its audit and timing guarantees. [NIST FIPS 203](https://csrc.nist.gov/pubs/fips/203/final) · [Implementation security notes](https://github.com/paulmillr/noble-post-quantum#security)
- **Private keys.** The private key file contains the 64-byte ML-KEM key-generation seed encrypted with AES-256-GCM. A local PBKDF2-HMAC-SHA-256 derivation uses 600,000 iterations, a fresh 128-bit salt, and a separate random nonce. A stolen key file permits offline passphrase guesses. Compromise of a recipient key permits decryption of previously captured shares for that key. Generate a fresh pair for unrelated exchanges when linkability matters.
- **Metadata and trust.** The server receives ciphertext, its length, the expiry and download count. The share identifier travels in a POST body during retrieval. The URL fragment carries the identifier, recipient fingerprint, and ciphertext digest and is removed from the address bar after opening. The application stores no IP addresses or private file keys. Netlify and network observers can see connection metadata, including IP addresses and timing. A compromised browser, extension, origin, or deployed JavaScript can access plaintext. An authenticated link and verified recipient key are necessary for identity assurance.
- **Public board.** Titles, aliases, posts, likes, and comments are public. Random deletion tokens are held in the author’s tab session and only their hashes are stored server-side. Closing the tab can lose deletion access. Posts expire after 1–90 days, and replies expire by the parent’s deadline. The board holds up to 40 active posts and 12 replies per post. Likes count actions. There is no identity-based voting system. The site operator can moderate stored content in the Blobs console.
- **Abuse and retention.** Request bodies, file sizes, field lengths, and the board size are bounded. Both public API routes have Netlify per-IP/domain rate limits. Strong reads and conditional writes enforce download budgets and protect concurrent edits. Cleanup timing depends on successful scheduled runs. Application deletion cannot erase copies in someone else’s possession or certify physical erasure from provider infrastructure.

## Changes from the capstone prototype

The former Next.js frontend sent passwords and plaintext files to Flask, logged upload payloads, and generated links on a hard-coded Vercel domain. Flask used Upstash, logged decryption metadata, and updated read counts separately from the decision to release a file. The board allowed deletion without proving ownership.

The root application replaces those paths with browser-side encryption, same-origin Netlify Functions and conditional storage updates. Original password-based Upstash links and posts belong to the previous deployment. This release does not read or migrate those records. Recover any files still needed with the original deployment before retiring it.

## License

CIPHARE is released under the [MIT License](LICENSE). Third-party libraries retain their own licenses.
