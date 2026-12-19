# Security

## Status

Relica is pre-release software and not for production use. Run it for
evaluation and development, on a machine or network you control, with data
you can afford to expose. It has known security weaknesses, listed below and
filed as public issues.

## Trust model

Portal is the only authentication boundary: the other services take no
credentials of their own and trust whatever reaches them. So only Portal,
through nginx, may be reachable from outside the machine; the appliance is
set up that way, publishing nginx alone on 127.0.0.1.

## Known weaknesses

Each line says what the weakness means for an install. The appliance is the
one described in [docs/self-hosting.md](docs/self-hosting.md); dev mode and
server installs are the other ways to run Relica.

- [#94](https://github.com/corpus-relica/systema-relica/issues/94): any process on the same host as Shutter can have it sign an admin token for any user. On the appliance that means a process inside its container; nothing outside reaches it.
- [#95](https://github.com/corpus-relica/systema-relica/issues/95): the internal services listen on every network interface. The appliance publishes only nginx; in dev mode and on a server, only your firewall keeps the internal ports closed.
- [#136](https://github.com/corpus-relica/systema-relica/issues/136): with `JWT_SECRET` unset, Shutter signs tokens with a development secret that is in this repository, so anyone who reaches Portal can sign an admin token. `appliance.sh init` writes a random one; set your own on any other install.
- [#137](https://github.com/corpus-relica/systema-relica/issues/137): an access token keeps working until it expires (15 minutes by default) after sign-out or after its account is deleted, and an open WebSocket session keeps working for as long as it stays connected.
- [#138](https://github.com/corpus-relica/systema-relica/issues/138): sign-in has no limit on password guessing, and the response time tells which usernames exist.
- [#130](https://github.com/corpus-relica/systema-relica/issues/130): NOUS prints each chatting user's access token to its output, which PM2 and Docker keep in their logs. Anyone who can read those logs can act as that user until the token expires.
- [#88](https://github.com/corpus-relica/systema-relica/issues/88): when a chat turn takes longer than 30 seconds, Portal can send NOUS's answer, with what it read from the asker's collections, to every connected user.
- [#125](https://github.com/corpus-relica/systema-relica/issues/125): Viewfinder's build writes the build machine's whole environment, and every `VITE_` setting, into the JavaScript it serves. The appliance builds in a clean container; a build from your own shell carries whatever that shell holds.
- [#133](https://github.com/corpus-relica/systema-relica/issues/133): Archivist's plain search reads every collection when it is sent no scope. Portal always sends one, so this matters only to a caller that reaches Archivist directly.
- [#134](https://github.com/corpus-relica/systema-relica/issues/134): the dashboard's sweeps can show a name or a relation phrase taken from another user's private facts.
- [#151](https://github.com/corpus-relica/systema-relica/issues/151): several dependencies are locked at versions with published security advisories, and no dependency alerts are turned on.
- [#96](https://github.com/corpus-relica/systema-relica/issues/96): an admin can drop or empty another user's default collection when that collection is public.
- [#104](https://github.com/corpus-relica/systema-relica/issues/104): Archivist's role checks read role rules from every collection, so a fact in one user's private collection changes what is accepted for everyone, and a refusal can name a role only that user can see.

## Reporting a weakness

Report a new weakness privately, through GitHub's private vulnerability
reporting, not a public issue: on the repository's Security tab, choose
**Report a vulnerability**
(https://github.com/corpus-relica/systema-relica/security/advisories/new).

Please include:

- the version or commit you run, and how you run it (the appliance, dev mode
  or your own deployment);
- the steps that show the weakness;
- its impact: what someone could read, change or take over;
- whether it is already public.

We acknowledge a report within 7 days. While Relica is pre-release there is
no fixed time for a fix; we tell you what we plan to do and when it lands.

## Supported versions

Only the latest release gets security fixes while Relica is pre-release.

## Keeping this list current

A security weakness filed as a public issue gets a line in the list above
and its issue number in `KNOWN_WEAKNESSES`, in
`packages_py/nous/tests/unit/test_security_policy.py`; that test fails when
the two disagree. The fix removes both in the same commit.
