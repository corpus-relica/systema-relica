# Getting started

This page takes you from nothing to your own Relica with an admin account and
an API token, then points you at the two ways to use it from outside its web
UI: from Claude, with relica-mcp, and from your own code, with the SDK.

You need Docker 24 or newer with Compose v2, git and openssl. Linux is tested;
on macOS and Windows (through WSL2) see the hosts list in
[Running your own Relica](self-hosting.md#requirements), which also says how
much memory the build needs.

## 1. Start the appliance

The appliance is one Docker image holding every Relica service, with its own
Postgres and Redis. Clone this repository and run:

```bash
git clone https://github.com/corpus-relica/systema-relica.git
cd systema-relica

docker/appliance/appliance.sh init     # settings with fresh secrets, in ~/.config/relica-appliance/
docker/appliance/appliance.sh build    # builds the checked-out commit: on a fresh clone, the latest release
docker/appliance/appliance.sh up
```

`init` writes `~/.config/relica-appliance/appliance.env`. Every AI key in it
is optional: Relica runs without any of them. If you have an OpenAI key, put
it in as `OPENAI_API_KEY` before `up`, so search can match things by meaning
as well as by name; [AI keys](self-hosting.md#ai-keys) says what each key
adds.

The build takes several minutes. When `up` returns, Relica answers at
http://localhost:8204, on your own machine only.

## 2. Run the setup wizard

Open http://localhost:8204. The setup wizard runs once, on an empty Relica:

1. **Begin Setup.** The welcome screen gives the time it takes.
2. **Create Admin User.** Choose a username (at least 4 characters), an
   email address and a password (at least 8 characters). Relica sends no
   email: the address is only recorded on the account.
3. **Wait.** The wizard shows each step as it runs: it seeds the knowledge
   graph with the Gellish dictionary in `seed_xls/`, builds the taxonomy
   caches, embeds every concept (only with `OPENAI_API_KEY`) and makes your
   admin account last. The first seed takes 15–20 minutes with
   `OPENAI_API_KEY` set, and 10–15 minutes without it. Leave the page open;
   if it closes, opening http://localhost:8204 again shows where setup is.
4. **Launch Application**, then sign in with the username and password you
   chose.

Until the admin account exists, anyone who can reach the port could finish
setup, which is why the appliance answers on 127.0.0.1 only.

## 3. Make an API token

Programs, Claude included, sign in to Relica with an API token instead of
your password:

1. Signed in, open **Settings** (the gear in the top bar).
2. Under **API Access Tokens**, choose **Create Token** and give it a name.
3. Copy the token. It starts with `srt_` and is shown only once; you can
   revoke it on the same page.

Check it works:

```bash
curl -H "Authorization: Bearer srt_…" http://localhost:8204/method/all
```

A token acts as you, with your collections, but never as an admin, even
yours: defining methods, library edits and user management need a sign-in
with your username and password. The README's
[API tokens](../README.md#api-tokens) section has the rest.

## 4. Use Relica from Claude: relica-mcp

[relica-mcp](https://github.com/corpus-relica/relica-mcp) is Relica's MCP
server: it lets Claude Code, Claude Desktop or any other MCP client search,
read and write your graph through the same checks the web UI uses. Its
[quick start](https://github.com/corpus-relica/relica-mcp#quick-start) adds
it to Claude Code and to Claude Desktop. Give it two values:

- Relica's address: `http://localhost:8204`;
- your API token, the `srt_…` value from step 3.

Then ask Claude a first question, such as "What kinds of pump are there in
Relica?".

## 5. Use Relica from code: the SDK

[The SDK](https://github.com/corpus-relica/systema-relica-sdk) is a
TypeScript client for Relica, for Node programs and for browser apps that
have a backend. Its
[hello-world](https://github.com/corpus-relica/systema-relica-sdk/tree/main/examples/hello-world)
is a short Node script that searches your Relica and reads the first hit's
model. It takes the same two values: the address `http://localhost:8204` and
your `srt_…` token.

## Where next

- [Running your own Relica](self-hosting.md): backups, upgrades and day-to-day
  commands for the appliance.
- [`CONTEXT.md`](../CONTEXT.md): the project's vocabulary.
- [The README](../README.md): what Relica is, its architecture, and how to
  work on Relica's own code.
