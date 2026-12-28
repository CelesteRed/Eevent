<img src="assets/icon.svg" width="64" height="64" alt="">

# Eevent

Find a time everyone is free. An organizer offers some days and shares a link. Guests say when they're free in their own time zone, on the site or through a Discord bot, and the organizer sees which times work for the most people.

## Set it up

You need [Node](https://nodejs.org) 24 or newer, on Linux, macOS or WSL.

```sh
git clone https://github.com/CelesteRed/Eevent.git
cd Eevent
npm install
cp .env.example .env
npm run dev
```

Open http://localhost:5173. The site works right away. Discord login and the bot stay off until you add your own Discord app.

### Add Discord

Create an application in the [Discord Developer Portal](https://discord.com/developers/applications), then:

1. **OAuth2:** copy the client ID and client secret into `.env`. Under **Redirects**, add `http://localhost:5173/api/auth/callback`.
2. **Bot:** copy the token into `.env`. Leave all the privileged intents off.
3. Restart `npm run dev`, then open **Settings** on the site, log in, and choose **Add the bot to a server**.

The bot asks for View Channels, Send Messages and Send Messages in Threads. It doesn't need Administrator.

Keep `.env` private. It's git-ignored, so it won't be committed. If the secret or token ever gets out, reset it in the portal.

### Settings

These go in `.env`, or in the environment.

| Name | Default | What it is |
|---|---|---|
| `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` | empty | Turns on login with Discord |
| `DISCORD_BOT_TOKEN` | empty | Turns on the bot |
| `PUBLIC_URL` | `http://localhost:<PORT>` | The address people use to reach the site |
| `PORT` | `3000` | Port for `npm start` |
| `HOST` | all interfaces | Set to `127.0.0.1` behind a reverse proxy |
| `DATABASE_PATH` | `data/eevent.db` | Where events and replies are stored |

## Host it

Eevent is one Node process and one SQLite file, so a small server with a persistent disk is enough. This example uses `events.example.com`; swap in your own domain and point its DNS at your server.

1. Clone the project on the server and create `.env` as above, with these changes:

   ```sh
   PUBLIC_URL=https://events.example.com
   HOST=127.0.0.1
   ```

2. In the Discord portal, add `https://events.example.com/api/auth/callback` under **OAuth2 > Redirects**.

3. Build it, and check that it starts:

   ```sh
   npm ci
   npm run build
   npm start
   ```

4. Keep it running. With systemd, create `/etc/systemd/system/eevent.service`, using your own user and paths (`which node` shows where Node is):

   ```ini
   [Unit]
   Description=Eevent
   After=network-online.target
   Wants=network-online.target

   [Service]
   User=youruser
   WorkingDirectory=/home/youruser/Eevent
   ExecStart=/usr/bin/node server/index.ts
   Restart=always

   [Install]
   WantedBy=multi-user.target
   ```

   Then run `sudo systemctl enable --now eevent`.

5. Put a reverse proxy in front for HTTPS. With [Caddy](https://caddyserver.com), this is the whole Caddyfile, and it gets the certificate for you:

   ```
   events.example.com {
       reverse_proxy 127.0.0.1:3000
   }
   ```

To update, run `git pull && npm ci && npm run build`, then `sudo systemctl restart eevent`.

To back up, run `sqlite3 data/eevent.db ".backup eevent-backup.db"`. It's safe while the app is running.

Run one copy per bot token, or both will answer in Discord. For development alongside a live site, leave the token empty or use a second Discord app.

## Bot commands

| Command | Who | What it does |
|---|---|---|
| `/event list` | Everyone | Upcoming events in the server |
| `/event info` | Everyone | Details, status and a join button |
| `/event join` | Everyone | Choose weekdays and hours |
| `/event setup` | Everyone | Save a time zone, usual hours and Minecraft username |
| `/event create` | Administrator, Manage Server or Manage Events | Starts an event and gives a private link to finish it on the site |

## Who can do what

- **Guest link** (`/e/<id>`): anyone with it can reply, without an account. They can change their reply from the same browser, or from anywhere if they log in.
- **Organizer link** (`/e/<id>/organizer#<key>`): anyone with it can manage the event. It can't be recovered if lost, unless the event was made while logged in.
- Whoever created an event while logged in can manage it, and so can people who manage its Discord server. Server permissions are checked with Discord, and remembered for a minute.
- Minecraft usernames are only shown to organizers whose event asks for them. Names are checked against Mojang to catch typos, which doesn't prove who owns the account.

## Layout

- `shared/`: dates, time zones and scheduling, used by the site, server and bot. `schedule.ts` finds the best times.
- `server/`: API (Hono), Discord login, SQLite storage, and the bot in `bot*.ts`
- `src/`: React interface
- `test/`: run with `npm test`, and check types with `npm run typecheck`
