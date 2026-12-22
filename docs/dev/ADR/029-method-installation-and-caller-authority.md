# ADR-029: Methods Run With the Caller's Authority, and Only Admins Install Them

**Date**: 2026-12-21
**Status**: Accepted
**Context**: Graph methods are facts (ADR-025), and users have private collections (ADR-016). Who can establish a method, whose authority does it use, and whose knowledge does it read?
**Decision**: Only an admin can install a method version and approve where it applies. For the same call on a public thing, everyone resolves the same method. The method reads the caller's view of the graph and writes with the caller's authority, so its results and effects can differ.

## Context

A graph method has a definition and one or more mounts (ADR-025). A classification fact identifies a "Relica method definition" and carries its body in `full_definition`. Each wiring fact mounts it on a kind, using 2069 for the kind's individuals or 1727 for the kind itself.

Three questions arise when behaviour is stored as knowledge.

- **Who chooses the implementation?** Changing a mount or a kind's supertypes can change which method runs just as surely as editing its body. Whoever can write those facts can change what other people are offered.
- **Whose knowledge does it use?** Two people can agree on what a car is and have different information about where a particular car is parked.
- **Whose authority does it use?** A method written by one person may be called by another with much wider access. PostgreSQL calls the two choices `SECURITY INVOKER` (the caller's rights, the default) and `SECURITY DEFINER` (the function owner's rights).

A graph can also describe a method without that method being something the system should run: a proposal, a draft, an old version, a method read from a document. Knowing about a computation and being told to perform it are different states, and this record keeps them apart.

Which facts decide what a thing is, and so which methods apply to it, is a question about the graph and not only about methods. ADR-030 answers it. This record relies on its result: for a public thing, lineage and category come from public and global facts only.

## Decision

1. **One install is one domain of shared governance.** Users trust the install's operators and admins to govern the shared model and its executable behaviour. They do not have to trust every other user: the rules here and in ADR-030 exist to limit what an ordinary user can change for others. ADR-016's collection rules still keep users' knowledge apart. A user sees their own collections, the public ones and global facts; an admin has wider write access and still cannot see another user's private collection. Parties that need independent administration, or isolation from each other's operators, run separate installs.

2. **Installed methods are global.** An install has one registry. For a given public thing, method name and side, every caller resolves the same installed version or finds no method. Private facts cannot override that choice. A private kind inherits installed methods through its public supertypes.

3. **A method runs with its caller's authority, always.** Its queries see what the caller can see. Every create, change and deletion follows the caller's ordinary write rules. Nested calls keep the same caller. A method can do nothing its caller could not do by hand, whoever wrote it, and there is no way to define one that runs with its author's rights. Ordinary invocations, scripts and dry runs also treat the Gellish library as read-only, even for admins; only a dedicated admin library edit runs the underlying method with library writes enabled, for that one operation.

4. **A method writes all or nothing.** The outer call or script owns one transaction, nested calls included. A denied write, a failure, a timeout or a failed Submit check rolls back the whole transaction. Dry runs always roll back. So whether a caller may run a method never has to be decided in advance: the call is attempted, and the first write the caller may not make undoes the rest. A commit whose confirmation never reaches the caller is uncertain, not refused: the caller checks the graph before trying again.

5. **Only an installed method dispatches, and only an admin installs.** Installation approves an exact definition version together with its mounts. An admin previews the change and commits it with the preview's key, so what is installed is what was reviewed. Writing definition or wiring facts through ordinary fact routes approves nothing, even when the writer is an admin. Every signed-in user may invoke installed methods and dry-run unsaved DSL.

6. **Authoring and installation are separate rights.** A user may keep a private draft, dry-run it and propose a specific version for review; an admin reviews and installs that version. Editing the draft later leaves the proposal unchanged. A draft is never offered or selected by dispatch. The model is a change that anyone may write and only a maintainer may merge.

## Consequences

### Positive

1. Users and agents can explain why a thing offers a method by following shared facts, and can explain different results by looking at what each caller knew.
2. The same write rules apply to forms, scripts, methods and direct fact writes. A method author cannot confer their own access on a caller, so reviewing a method is reviewing what it does, not who may be trusted to call it.
3. People share a vocabulary and its executable meaning while knowing different things about the world.
4. Users can define their own kinds under public ones, classify their own individuals, and use the inherited methods, without changing the public model.
5. People can describe, test and review proposed behaviour without making it executable for anyone.
6. The harder problems (sharing between users, private overrides of which method resolves, methods that act with more than their caller's rights) are named and left out, not half-solved.

### Negative

1. A vetted method cannot let a caller do something they may not do by hand, such as adding an entry to a shared collection they cannot write to. That needs definer's rights.
2. Users cannot privately override an installed method, and cannot keep a method of their own that only they run.
3. Two callers can record different states for the same public individual. A method that must replace a public fact fails for a caller who cannot change it, even though that caller could add a private observation.
4. An installed method can use the caller's full authority, an admin's included. Passing the permission checks says nothing about whether the caller intended every effect. Admins are fully trusted with behaviour, and one admin's mistake reaches everyone.
5. The guarantee is only as good as the rule for what counts as installed. Listing, resolution and invocation must all apply it, or a fact that merely describes a method becomes one that runs.

## Technical Analysis

### Who may do what

| Action | Any signed-in user | Admin |
|--------|--------------------|-------|
| Invoke a method or commit a script | With their own access | With their own access |
| Dry-run a method, a script or unsaved DSL | Yes, rolled back | Yes, rolled back |
| Keep a private draft and propose a version | Yes | Yes |
| Install, change or withdraw a method | No | With a reviewed preview's key |
| Change the library through an ordinary method call | No | No |
| Commit a dedicated library edit | No | With a reviewed preview's key |

### What is the same for every caller, and what is not

| Concern | Decided by |
|---------|-----------|
| What a public thing is: its category and lineage | Public and global defining facts (ADR-030) |
| Which methods are offered, and which one runs | Installed versions, their approved mounts, and that lineage |
| What the method reads | The caller's visible collections |
| What the method may write | The caller's permissions |
| Where new facts go | The collection named in the call, else the caller's default |
| Whether anything is kept | One transaction, and Submit's check before it commits |

### Installation and dispatch

An installation records which version was approved, by whom, and the approved set of mounts. Each mount names a kind and a side (the kind itself, or its individuals). A definition shared across kinds has several mounts, and approving one mount gives no authority to add another.

The authoring preview identifies the proposed change and the definition and mounts it would replace. Commit repeats the checks and refuses a stale key. Changing the body, changing the mounts or withdrawing the installation each needs a new admin decision. Superseded and withdrawn versions do not dispatch.

Listing, resolution and invocation use the same eligibility rule, in nested calls too. Approval covers the reviewed definition and its mounts; a nested call still resolves against the methods installed and the lineage in effect when it runs. Reviewing a method does not freeze what it calls.

### Caller, destination and intent

Portal derives the caller from the signed-in session, never from the request (ADR-026). Archivist enforces access at each mutation. The method runtime writes through the same services as a direct fact write and passes the caller's description on; it has no privileged path to the database.

New facts go to the collection named in the call or, when none is named, the caller's default. Being able to write to the target's collection never selects it. Changing or deleting an existing fact needs permission where that fact lives, so naming a collection for additions does not confine a call's other effects to it.

Three questions are answered by three mechanisms:

| Question | Mechanism |
|----------|-----------|
| Is this method trusted to be offered? | Installation, by an admin |
| May the caller make these changes? | The write rules, at each write |
| Are these the changes the caller meant? | A reviewed dry run and its key |

A script's dry run shows its effects, and the commit runs the script again and refuses if the effects differ from what was reviewed, allowing for newly allocated UIDs. Modelling sessions use the same review step (ADR-028).

### Worked example

The public kind car has `driveToDestination` mounted on its individuals.

- Alice defines a private kind hatchback under car and classifies her own vehicle as one. It inherits the method through car. Calling it changes things in Alice's collections, and nobody else sees any of it.
- Alice and Bob both know the same public car. Alice has privately recorded it in Oakland, Bob in Berkeley. Both resolve the same `driveToDestination`. If it reads the last known location, it plans a different journey for each.
- With no collection named, each records the journey in their own default collection, and so does an admin. If the method must also delete a public location fact the caller cannot change, the whole call rolls back, the new journey included.

## Alternatives Considered

### Option 1: Methods that run with their author's authority (definer's rights)
- **Pros**: A vetted method could let users do one specific thing they otherwise may not, the usual way to grant narrow write access.
- **Cons**: Every such method is a way to gain access and must be reviewed as one. Nested calls need rules for switching authority. With inheritance, nested calls and agents choosing what to run, elevated execution is hard to reason about.
- **Why rejected**: It turns every method into a permission question. If it is ever added, it should be an explicit, rare marking on a method, with caller's authority as the default.

### Option 2: Private overrides of installed methods
- **Pros**: Users could shape behaviour for their own work without asking an admin.
- **Cons**: Two callers would silently run different implementations for the same call on the same public thing. Behaviour becomes hard to explain, reproduce and test, most of all for an agent planning a sequence of calls.
- **Why rejected**: Shared meaning is the point of a public kind. A personal computation that is invoked by name and never takes part in shared dispatch is a different thing, and is deferred, not rejected.

### Option 3: Per-method permissions
- **Pros**: Familiar from other systems: a list of who may run what.
- **Cons**: A second permission model beside the collection rules, which every read and write would still have to pass.
- **Why rejected**: With caller's authority and all-or-nothing writes, "may this user run this method" is already answered by "may this user make these writes".

### Option 4: Isolation between untrusting parties inside one install
- **Pros**: One install could serve unrelated organisations.
- **Cons**: Meaning is relational, so a real boundary has to cover everything a fact depends on and everything that can be inferred across it, for every read. The services behind Portal also trust the caller description Portal sends.
- **Why rejected**: Separate installs give those parties independent control over their admins and services at no design cost. Exchanging knowledge between installs is a different problem.

### Option 5: Let any user install methods
- **Pros**: The graph is fully self-extending for everyone.
- **Cons**: With caller's authority, a method anyone can install on a shared kind steers another user's access the moment they run it.
- **Why rejected**: Caller's authority limits what a method can do; admin installation governs who chooses the code. Each needs the other.

### Option 6: Treat every method fact in the graph as installed
- **Pros**: No separate notion of installation; the graph is the registry.
- **Cons**: A draft, a proposal, an old version or a method described in a document would all run. Writing knowledge about behaviour would be the same act as deploying it.
- **Why rejected**: It removes the distinction decisions 5 and 6 rest on.

## Future Considerations

- **How installation is stored.** Approval, version and mounts have to be represented together, and the registry must tell an active installation from an ordinary statement about a method.
- **Narrower scope for one call.** A caller might confine a call, or an agent's whole task, to one collection, updates and deletions included, however much more they may write. This needs neither definer's rights nor per-method permissions.
- **Personal methods.** A user's own named computation on their own kinds, or a draft run for real with its writes kept to the author's collections, without entering shared dispatch.
- **The same split for vocabulary.** Kinds and relation kinds in public collections raise the same author-versus-installer question, and may reuse the same proposal and review steps.
- **Sharing private collections between users** (ADR-017). Sharing changes what a caller sees and may write, not which methods exist.
- **Definer's rights.** Revisit only for a concrete operation users need and may not do by hand.

## References

- [ADR-016: Collection-based multi-tenancy](016-collection-based-multi-tenancy.md)
- [ADR-017: SpiceDB/ReBAC for collection sharing](017-spicedb-rebac-for-collection-sharing.md)
- [ADR-025: Method definition meta-ontology](025-method-definition-meta-ontology.md)
- [ADR-026: NOUS routes through Portal as an on-behalf-of client](026-nous-routes-through-portal-as-on-behalf-of-client.md)
- [ADR-028: Modelling sessions](028-modelling-sessions.md)
- [ADR-030: Shared and private knowledge in the definition of a thing](030-shared-and-private-knowledge-in-the-definition-of-a-thing.md)
- [WebSocket contracts](../../../packages/websocket-contracts/README.md): method authoring, scripts and library edits
- [Collections you own](../owned-collections.md)
- [SECURITY.md](../../../SECURITY.md): the trust boundary and the known weaknesses
- [PostgreSQL CREATE FUNCTION](https://www.postgresql.org/docs/current/sql-createfunction.html): `SECURITY INVOKER` and `SECURITY DEFINER`
