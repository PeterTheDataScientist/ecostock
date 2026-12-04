# Voice samples for the live CAIMEx check

Put short `.m4a` or `.wav` voice notes here and run `npx tsx scripts/caimex_live_check.ts --only=voice`.

Beside each file you can add a `.txt` file with the same name holding exactly what was said, for example `sale-1.m4a` and `sale-1.txt`. The check then scores how many of the spoken words were heard. Without a `.txt` it prints the transcript for you to compare by ear.

Audio and `.txt` files in this folder are git-ignored, because voice recordings are personal data. Only this README is committed.
