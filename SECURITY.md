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
set up that way, publishing nginx alone on 127.0.0.1. Every service, Portal
included, listens on 127.0.0.1 unless `BIND_HOST` or `<SERVICE>_BIND_HOST`
names another address, so a server's internal ports stay closed even without
a firewall; `scripts/verify-droplet.sh` checks a server for it.

## Known weaknesses

Each line says what the weakness means for an install. The appliance is the
one described in [docs/self-hosting.md](docs/self-hosting.md); dev mode and
server installs are the other ways to run Relica.

- [#94](https://github.com/corpus-relica/systema-relica/issues/94): any process on the same host as Shutter can have it sign an admin token for any user. On the appliance that means a process inside its container; nothing outside reaches it.
- [#137](https://github.com/corpus-relica/systema-relica/issues/137): an access token keeps working until it expires (15 minutes by default) after sign-out or after its account is deleted, and an open WebSocket session keeps working for as long as it stays connected.
- [#133](https://github.com/corpus-relica/systema-relica/issues/133): Archivist's plain search reads every collection when it is sent no scope. Portal always sends one, so this matters only to a caller that reaches Archivist directly.
- [#134](https://github.com/corpus-relica/systema-relica/issues/134): the dashboard's sweeps can show a name or a relation phrase taken from another user's private facts.
- [#151](https://github.com/corpus-relica/systema-relica/issues/151): several dependencies are locked at versions with published security advisories, and no dependency alerts are turned on.
- [#96](https://github.com/corpus-relica/systema-relica/issues/96): an admin can drop or empty another user's default collection when that collection is public.
- [#104](https://github.com/corpus-relica/systema-relica/issues/104): Archivist's role checks read role rules from every collection, so a fact in one user's private collection changes what is accepted for everyone, and a refusal can name a role only that user can see.
- [#174](https://github.com/corpus-relica/systema-relica/issues/174): a signed-in user who is not an admin can probably install a graph method by writing its facts directly, since only the method-authoring routes check for an admin. An installed method is offered to every user and runs with the authority of whoever calls it. Found by reading the code, not yet reproduced.
- [#178](https://github.com/corpus-relica/systema-relica/issues/178): a signed-in user can write, in their own collection, a fact that gives a public kind another supertype. It changes that kind's category and the methods offered on its things for every user, and nobody else can see the fact, admins included.
- [#183](https://github.com/corpus-relica/systema-relica/issues/183): a signed-in user who sends a fact with a guessed UID and a wrong name is answered with the thing's real names, even when it exists only in another user's private collection. Only names are shown this way, not the facts.
- [#190](https://github.com/corpus-relica/systema-relica/issues/190): a signed-in user who guesses a UID can write, in their own collection, a fact about a thing that exists only in another user's private collection. The thing's owner can then no longer delete it, and isn't told why. Found by reading the code, not yet reproduced.
- [#193](https://github.com/corpus-relica/systema-relica/issues/193): `POST /model/scaffold` looks stored facts and names up in every collection, so a caller who puts a guessed fact UID in the payload is answered with that fact, even when it is in another user's private collection.
- [#194](https://github.com/corpus-relica/systema-relica/issues/194): a GEL query can answer facts that define a thing from another user's private collection, and a query with several statements, or a model pull, can be steered by facts the caller can't see, which tells that they exist. Found by reading the code, not yet reproduced.
- [#195](https://github.com/corpus-relica/systema-relica/issues/195): asking about a guessed UID can answer the names and kind of a thing the caller can't see, and some refusals tell that a hidden fact exists. Found by reading the code, not yet reproduced.
- [#196](https://github.com/corpus-relica/systema-relica/issues/196): when a write leaves out the name of a thing, Archivist can fill it in from another user's private fact, and store it where others read it. Found by reading the code, not yet reproduced.
- [#197](https://github.com/corpus-relica/systema-relica/issues/197): guest tokens, meant only for creating the first admin, are still given out and accepted after setup is done, so someone without an account can use routes meant for signed-in users, such as running a query.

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
