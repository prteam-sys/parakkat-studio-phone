# Parakkat Studio phone page

The page a team member's phone opens to look at finished films, add notes (typed or spoken) and schedule tasks on **their own** Parakkat Studio PC.

It holds no key, no film and no address of any PC. The phone is paired with a link made by the Studio on the PC; the secret in that link stays after the `#`, so no server ever receives it.
Phone and PC talk through a free public relay (ntfy.sh): every message is sealed (AES-256-GCM) with keys only the phone and the PC can derive, so the relay sees only that messages exist, when, and how large.
The code is in `mailbox.js` (the crypto and the mailbox) and `app.js` (the screens).
