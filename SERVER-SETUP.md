# Put Quire on MediaHubb

Paste this into the Claude session on the server:

> Set up Quire from GitHub. First check that port 8112 is free (`ss -ltn | grep 8112`); if it's taken, tell me
> before going on. Clone branch `claude/project-thread-630woj` of `git@github-quire:ehubb77/quire.git` into
> `/opt/docker/stacks/quire` (make a read-only deploy key `~/.ssh/quire_deploy` and a `github-quire` host alias in
> `~/.ssh/config`, the same way Parse is set up, and show me the public key so I can add it on GitHub under
> quire → Settings → Deploy keys). Check the Ollama container is called `ollama` and is on the `mediahubb`
> Docker network; if not, set `OLLAMA_URL` in compose.yaml to an address Quire can reach (like
> `http://192.168.1.110:11434`), and check `qwen2.5:7b` is pulled (`docker exec ollama ollama list`).
> Then run `./update.sh`. It should log "Quire 0.1.1 on :8112".

Then:

1. **At home**, open **http://192.168.1.110:8112** and make your account (only possible from your own Wi‑Fi).
   Your name becomes the author on exports.
2. Make the public address (the Android app uses it, and voice notes need https):
   DNS CNAME `quire` → `ehubb.ddns.net`, then in Nginx Proxy Manager a proxy host `quire.mediahubb.me` →
   `quire` port `8112`, Let's Encrypt, Force SSL.
3. Phone: open **https://quire.mediahubb.me/quire.apk**, install it (allow "install unknown apps" for Chrome
   if asked), open **Quire** and sign in. It opens on Notes. You can also share text from any app into Quire
   and it becomes a quick note. Exports save to Downloads; PDF opens Android's print screen (Save as PDF).

Back up `/opt/docker/stacks/quire/data`: that's every book, note, picture and voice note.
Later updates: tell the server session "run /opt/docker/stacks/quire/update.sh".
Forgot the password: `docker exec quire node lib/reset-password.js 'new password'` then `docker restart quire`.
