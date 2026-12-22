# ADR-029: Methods Run With the Caller's Authority, and Only Admins Install Them

**Date**: 2026-12-21
**Status**: Accepted
**Context**: Graph methods are facts in the graph (ADR-025), and users have private collections (ADR-016). Who may establish a method, whose authority it runs with, and how private knowledge may touch shared behaviour needed one answer.
**Decision**: One install is one domain of trust. Methods are global to it, run with the authority of whoever calls them, and dispatch only once an admin has installed them. A thing's behaviour comes from the facts that define it in its own home, so private knowledge extends the shared model without changing it.

## Context

A graph method is two facts (ADR-025): a definition, classified as "Relica method definition" with its body in `full_definition`, and a wiring fact that mounts it on a kind (2069 for the kind's individuals, 1727 for the kind itself). Because behaviour is stored as knowledge, every question about who may write knowledge is also a question about who may write behaviour.

Three things make this harder in Relica than in a relational database:

- **Meaning is relational.** A thing is understood through its facts: its supertypes, its roles, the relations it may take part in. Hiding some facts from a user changes what the rest mean to them, and a fact one user writes about a shared thing could change what that thing is for everyone.
- **Behaviour is found through the graph.** A method is offered on a thing because of the thing's kind, the kind's supertypes, and the wiring facts along that line. Whoever can write those facts can change what other people are offered.
- **A method acts for its caller.** A user who runs a method written by someone else is doing what that author wrote, with their own access.

PostgreSQL faces the same choice for functions and names it: a function runs either with the rights of the user calling it (`SECURITY INVOKER`, the default) or with the rights of the user who defined it (`SECURITY DEFINER`). The terms are used below.

## Decision

1. **One install is one domain of trust.** Collections keep users' knowledge apart inside an install: a user reads their own collections and the public ones, and writes only to collections they own. That is separation between people who share an install and its admins, not isolation between parties who do not trust each other. Two parties who need that run two installs.

2. **Methods are global.** An install has one set of methods. Method lookup does not depend on the caller's collections, so a method is the same for everyone or absent for everyone. There are no private methods and no private overrides of a public method.

3. **A method runs with its caller's authority, always.** Every fact a method creates, changes or deletes goes through the ordinary write rules with the caller's own description (what they see, where they may write, whether they are an admin), in nested calls too. A method can do nothing its caller could not do by hand, whoever wrote it. There is no way to define a method that runs with its author's rights. One rule is stricter inside a method than outside: the Gellish library is read-only there, for admins too, so a library change is never a side effect of an everyday method.

4. **A method writes all or nothing.** A call that is refused part-way, fails, or runs too long leaves no facts behind. So whether a user may run a method never has to be decided in advance: the call is attempted, and the first write the caller may not make undoes the rest. What a call would write also has to pass the same check as a form's Submit.

5. **Only an installed method dispatches, and only an admin installs.** Defining, changing and removing a method go through the authoring routes, which are for admins only and take a reviewed preview's key, so what is installed is what was reviewed. Writing a method's two facts by any other route does not install it. Running a method is open to every signed-in user, and so is dry-running unsaved DSL, which writes nothing.

6. **A thing's behaviour comes from the facts that define it in its own home.** A private thing's home is its owner's collection, so its owner controls it fully, including placing it under public kinds: a user's own kind of car, and their own individual of that kind, inherit every method mounted on car, and calling one changes things in the user's own collections. A public thing's home is public, so only public and global facts decide how it dispatches, what category it has and what it may be related to. A fact that defines a thing (a supertype, a qualification or a classification, with the thing on its left) may be written only by someone who may change that thing; a new thing and one's own things always pass. Any other private fact about a public thing is allowed, and its owner sees it, but it never changes how that thing behaves, for anyone, themselves included.

7. **Authoring a method and installing it are separate rights.** A user may keep a draft method in their own collection, dry-run it, and propose one version of it; an admin reviews and installs that version. A draft is an ordinary private fact and never dispatches. The model is a change that anyone may write and only a maintainer may merge.

## Consequences

### Positive

1. A method cannot raise anyone's access. Reviewing a method is reviewing what it does, not who may be trusted to call it.
2. Access is decided in one place: the rule at each write. The method runtime, scripts, forms and direct fact writes all reach it, so a method needs no permission model of its own.
3. Every user and every agent sees the same behaviour for a public kind. What a method does cannot depend on facts only one user can see.
4. Private knowledge still extends the shared model: a user may add their own kinds under public ones, with any number of supertypes, and their own individuals, and the public methods apply to them. An install's admins extend the shared model itself, in the open.
5. The hard problems (sharing between users, behaviour that differs per user, methods that act with more than their caller's rights) are named and left out, not half-solved.

### Negative

1. No operation can be offered to users that they could not do by hand. "Let any user add an entry to a shared public collection, but only through this vetted method" is not expressible. It needs definer's rights.
2. Users cannot change behaviour for themselves alone. A user who wants a method to act differently on their own kinds has to propose a new global method.
3. A user cannot change what a public thing is, even in their own view. They cannot give a public kind another supertype, or say that a public individual is one of their own private kind. They define their own kind under the public one instead, or an admin makes the change for everyone.
4. A method run on a public thing by someone who may not write to its collection puts what it adds in the caller's own collection, where only they see it. Two users can each record a different state for the same public individual. A method that has to replace or delete a public fact fails for such a caller, and writes nothing.
5. Whoever may install a method steers every caller's authority, admins' included. Admins are fully trusted with behaviour, and one admin's mistake reaches everyone.
6. Decisions 5 and 6 hold only if every structure that derives behaviour from facts keeps to them: method lookup, the lineage that dispatch and category detection read, and the role rules that validation reads. Each one that reads facts from every collection is a way for a private fact to change shared behaviour.

## Technical Analysis

### What a caller may do with methods

| Action | Any signed-in user | Admin |
|--------|--------------------|-------|
| Run a method, or commit a script of method calls | yes, with their own access | yes |
| Dry-run a method, a script, or unsaved DSL | yes, nothing is written | yes |
| Keep a draft method and propose it | yes | yes |
| Install, change or remove a method | no | yes, with a preview's key |
| Change the library from inside a method call | no | no (admins use the library edit actions) |

### Who decides

Portal describes the caller from the signed-in session, never from the request, and Archivist decides at each write (ADR-026 explains why Portal is the only place a caller is authenticated). The method runtime runs inside Archivist and writes through the same services as a direct fact write, passing the caller's description on. It has no privileged path to the database.

### Home facts

Decision 6 needs one rule for which facts shape a thing:

- a thing with a defining fact (a supertype, a classification or a qualification) in a public collection, or a global one, is shaped by public and global facts only;
- a thing with no such fact is shaped by the facts in the collections that define it.

A private kind under a public kind therefore gets its own private supertype fact, then the public kind's public lineage above it.

The rule is kept in two ways, by the kind of fact:

- **Defining facts are refused at the write.** A supertype, qualification or classification fact always defines the thing on its left, so the write rule can ask whether the caller may change that thing. Lineage, category and dispatch are built from these facts, so they never see a private fact about a public thing.
- **Other facts that shape behaviour are filtered where they are read.** A role grant is stored player first and defines the role on its right, and a user must be able to grant a public kind a role of their own. Such a fact is allowed, and the structure that reads it (the role rules validation uses) takes a public thing's public and global facts only. Embeddings follow the same rule, for the same reason: every user searches the same vectors, so a private name must not be in one.

A thing whose UID follows from what it is (a date, a number) is the same thing for everyone, and each user who sees no classification of it writes their own. The write rule therefore judges by the defining facts the caller can see.

### Worked example

Car is a public kind with the method `driveToDestination` mounted on its individuals.

- A user defines hatchback as a kind of car in their own collection, and classifies an individual as a hatchback. Calling `driveToDestination` on that individual dispatches through hatchback to car, runs with the user's access, and writes into the user's collection. Nobody else sees any of it.
- The same call on a public hatchback works for anyone who can see it. What the method adds goes where the caller may write: into the public collection for its owner or an admin, into the caller's own collection for anyone else.
- A user who tries to write "car is a kind of my category" in their own collection is refused. They write "my car is a kind of car" and "my car is a kind of my category" instead. If every car should belong to that category, an admin says so in a public collection, where everyone sees it.

## Alternatives Considered

### Option 1: Methods that run with their author's authority (definer's rights)
- **Pros**: A vetted method could let users do one specific thing they otherwise may not, the usual way to grant narrow write access.
- **Cons**: Every such method is a way to gain access and must be reviewed as one. Nested calls need a rule for whose rights apply. A mistake in one body gives every caller the author's reach.
- **Why rejected**: It turns every method into a permission question. If it is ever added, it should be an explicit, rare marking on a method, with caller's authority as the default.

### Option 2: Private methods and private overrides
- **Pros**: Users could shape behaviour for their own work without asking an admin. It fits the idea that private knowledge extends the public model.
- **Cons**: Lookup would differ per caller, so two users would get different behaviour for the same call on the same thing. A private override that writes into a public collection would carry private behaviour into shared data, so each call would need a read scope and a write scope decided separately. Lineage and method lookup would have to be computed per user.
- **Why rejected**: The cost is large, and drafts that can be tested and proposed (decision 7) give users most of the benefit without it.

### Option 3: Accept private defining facts on a public thing, and ignore them where behaviour is derived
- **Pros**: A user could note, for themselves, that a public kind belongs under a category of their own, or that a public individual is one of their private kind.
- **Cons**: The note would show in the owner's views and do nothing, which reads as a fault. Every structure built from defining facts would have to filter them, and be rebuilt when a collection becomes public or private. A fact nobody else can see, admins included, would sit on a shared thing.
- **Why rejected**: For defining facts the thing being defined is never in doubt, so refusing the write is simpler and leaves nothing hidden. Filtering at the read is kept for the facts where it is needed (see "Home facts").

### Option 4: Per-method permissions
- **Pros**: Familiar from other systems: a list of who may run what.
- **Cons**: A second permission model beside the collection rules, which would have to agree with them at every write anyway.
- **Why rejected**: With caller's authority and all-or-nothing writes, "may this user run this method" is already answered by "may this user make these writes".

### Option 5: Isolation between untrusting parties inside one install
- **Pros**: One install could serve unrelated organisations.
- **Cons**: Because meaning is relational, a real boundary has to account for everything a fact depends on and everything that can be inferred across the boundary, for every read. The services behind Portal also trust the caller description Portal sends, so the boundary would have to be rebuilt at every layer.
- **Why rejected**: Separate installs give that isolation at no design cost. Exchanging knowledge between installs is a different problem.

### Option 6: Let any user install methods
- **Pros**: The graph is fully self-describing and self-extending for everyone.
- **Cons**: With caller's authority, a method anyone can install on a shared kind is a way to act with other users' access the moment they run it.
- **Why rejected**: It defeats decision 3.

## Future Considerations

- **What marks a method as installed**: a status on its definition fact, the collection it lives in, or a relation to an approval. Whichever it is, method lookup is the one place that reads it.
- **Running one's own draft for real**, with its writes kept to the author's own collections, as a step between dry run and proposal.
- **The same split for vocabulary.** Kinds and relation kinds in public collections raise the same author-versus-installer question as methods, and may reuse the same proposal steps.
- **Behaviour that differs per user.** Letting a user's private facts change how a public thing behaves for that user alone is ruled out by decision 6. It needs lineage and dispatch computed per caller.
- **A public individual as one of a private kind.** Refused by decision 6. If it is wanted, it needs a way to say it that classifies nothing for anyone else.
- **Sharing private collections between users** (ADR-017). Decision 2 keeps it simple for methods: sharing changes what a caller sees and may write, not which methods exist. Decision 6 needs "home" defined for a shared collection.
- **Definer's rights.** Revisit only for a concrete operation users need and may not do by hand.

## References

- [ADR-016: Collection-based multi-tenancy](016-collection-based-multi-tenancy.md)
- [ADR-017: SpiceDB/ReBAC for collection sharing](017-spicedb-rebac-for-collection-sharing.md)
- [ADR-025: Method definition meta-ontology](025-method-definition-meta-ontology.md)
- [ADR-026: NOUS routes through Portal as an on-behalf-of client](026-nous-routes-through-portal-as-on-behalf-of-client.md)
- `packages/websocket-contracts/README.md`: "Method authoring", "Method scripts", "The library in method calls"
- `docs/dev/owned-collections.md`
- `SECURITY.md`: the trust boundary and the known weaknesses
- PostgreSQL documentation, `CREATE FUNCTION`: `SECURITY INVOKER` and `SECURITY DEFINER`
