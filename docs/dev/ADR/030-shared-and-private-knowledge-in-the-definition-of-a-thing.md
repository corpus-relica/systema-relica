# ADR-030: Shared and Private Knowledge in the Definition of a Thing

**Date**: 2026-12-21
**Status**: Accepted
**Context**: Users write facts into private collections (ADR-016), and those facts may be about public things. Category, lineage, method dispatch (ADR-029), validation and search are all derived from facts. Which facts may decide what a shared thing is?
**Decision**: A thing has a home, given by the facts that define it. Only public and global facts decide what a public thing is. A user may extend the shared model with things of their own and record private observations about public things, but may not redefine a public thing, even for themselves. Dates and numbers are universal values: defined by rule, for everyone, and owned by no one.

## Context

In Relica a thing is known through its facts: its supertypes, the kinds it is classified as, the roles it may play. Much of the platform is derived from those facts. A kind's lineage decides its category and which methods apply to it. Role rules decide which facts are accepted. Names and definitions feed search.

Collections separate who can see a fact. They do not, by themselves, say which facts may shape a thing that several people share. Without a rule, one user's private fact about a public kind can change that kind's category, the methods offered on it and the facts accepted about it, for people who cannot see the fact and so cannot explain what happened.

Two things have to stay possible:

- **Extending the shared model.** A user, or an organisation building on a base model, defines kinds of their own under public kinds and individuals of their own, and everything the public model provides applies to them.
- **Knowing different things.** Two people share a public car and have each recorded, privately, where it is parked.

And one thing has to be impossible: changing what a shared thing is, out of sight of the people who share it.

## Decision

1. **Defining facts give a thing its home.** This is the rule for things someone created, whose UID was allocated. A supertype (1146), a classification (1225) or a qualification (1726) defines the thing on its left. If any of a thing's defining facts is in a public collection, or is global, the thing is public. Otherwise it is private, and its home is the collections of its owner that define it. Home is derived from the facts; there is no separate ownership record.

2. **Only public and global facts decide what a public thing is.** Its category, its lineage, the methods that apply to it, and the rules that public relations and roles declare are read from public and global facts alone. This holds for every caller, the author of a private fact included.

3. **A defining fact must pass three checks.**
   - **Authority.** The caller may change the thing being defined. A new thing always passes, and defining one needs no permission over its public parent. Adding a defining fact to an existing thing needs authority over that thing.
   - **Destination.** The fact fits the thing's home. Every defining fact about a public thing is itself public or global, whoever writes it; an admin cannot put one in a private collection either.
   - **Dependencies.** The public structure can be read entirely from public and global facts. A public kind cannot have a private parent, and a public individual cannot be classified by a private kind. The same holds along the whole lineage and for the roles a public relation requires.

4. **The checks hold for the graph that results from any change.** They apply when facts are created, edited, moved between collections, imported or removed, and when a collection becomes public, becomes private or is dropped. A change that would leave a public thing depending on private knowledge is refused, or carried out together with whatever keeps the public structure whole: publishing a private kind means publishing the private parents it needs, or changing its parentage, in the same operation.

5. **Private observations about public things are allowed.** A fact that does not define the thing on its left (a colour, a location, a part, a state) may be written privately about a public thing. Its author sees it, a method they run may read it, and it changes nothing about what the thing is.

6. **Other facts that shape behaviour follow the home of the thing they describe.** A role grant describes the role; a required role describes the relation. Which end that is follows from the fact's meaning, not from which side of the stored row it is on. A user may grant a public kind a role of their own, since that describes their role. A private fact cannot change a public role or a public relation, and wherever such rules are read, a public thing's rules come from public and global facts only, for the author of a private fact as for everyone else.

7. **Dates and numbers are universal values.** Every valid calendar date and every valid number has an identity and a canonical definition that follow from its UID. They exist independently of any collection and need no stored defining fact. Nobody creates, owns, publishes or deletes them, and the platform resolves their canonical definitions whether or not they have ever been used.

   Facts that refer to these values follow the ordinary collection rules, so knowing a value reveals nothing about whether anyone has used it. No stored fact changes a canonical definition. Other knowledge about a value that is already recorded, such as an imported classification or another name, stays as recorded, under those same rules.

## Consequences

### Positive

1. What a public thing is can always be explained from facts everyone can see, and what a date or a number is, from a rule everyone shares.
2. Two people can share a vocabulary and its rules while knowing different things about the world.
3. The shared model stays extensible. A user's own kinds may sit under any public kinds, with any number of supertypes. An install's admins extend the public model itself, in the open.
4. Refusing a redefinition at the write tells the user why at once. The graph never shows a definition that inheritance then ignores.
5. One rule serves every structure derived from facts: lineage, category, dispatch, validation and shared search.
6. A statement can use a date or a number without first establishing that it exists. "My car travelled 42 kilometres on 21 December 2026" needs no fact about 42 or about that day.

### Negative

1. A user cannot give a public kind another supertype, or say that a public individual is one of their own private kind. They define their own kind under the public one, or an admin makes the change for everyone.
2. A user cannot change how a public thing behaves even in their own view.
3. Publishing or moving a definition can require changing related definitions in the same operation.
4. Home is derived, so it can change when facts change. Every operation that can move a thing's home has to apply the checks.
5. Facts such as role grants cannot simply be refused at the write, so each structure that reads them has to select by home.
6. A universal value's definition is not a stored row. Everything that expects each thing to have a defining fact (the checks before a write, the rules that guard deletes, queries, the views that show a thing) has to ask the rule for these values.

## Technical Analysis

### What a user may write about a public thing

| Fact, written in a user's own collection | Outcome |
|------------------------------------------|---------|
| my hatchback > is a specialization of > car | Allowed: defines the user's kind |
| my vehicle > is classified as > car | Allowed: defines the user's individual |
| car > is a specialization of > my category | Refused: defines a public kind |
| public vehicle > is classified as > my kind | Refused: defines a public individual |
| public vehicle > has colour > red | Allowed: an observation |
| public vehicle > is located in > Oakland | Allowed: an observation |
| car > can play > my role | Allowed: describes the user's role |

An admin who wants every car to belong to a new category writes that in a public collection, with a public category. The same fact in the admin's private collection is refused (destination), and so is a public fact naming a private category (dependencies).

### Two ways the rule is kept

- **Defining facts are refused at the write.** The thing being defined is never in doubt, so the three checks can run before anything is stored. Lineage, category and dispatch are built from these facts, so they never meet a private definition of a public thing.
- **Other shaping facts are selected where they are read.** A user must be able to write a role grant that names a public kind, so the write is allowed and the reader takes, for a public role or relation, only public and global facts. Shared search embeddings follow the same rule, for the same reason: every user searches the same vectors, so a private name must not be in one.

### Home over a thing's life

Authority is judged against the thing's existing definitions and the proposed destination. Structure is judged on the graph as it would be after the change. The cases that need care are the ones that move a home without anyone writing a new defining fact:

- a collection is made public, or stops being public;
- a defining fact is moved to another collection;
- the last public defining fact of a thing is removed;
- a collection is dropped;
- a private kind is published while its parents are still private.

Collection drops already refuse to leave things undefined or cut off from "anything"; these checks sit beside those.

### Private, public and universal

| | Private thing | Public thing | Universal value |
|---|---|---|---|
| Example | My car | Physical object | 3.40, 21 December 2026 |
| Identity comes from | Allocation | Allocation | A rule |
| Needs a stored definition | Yes | Yes | No |
| Can change home | Yes, when published | Yes, subject to decision 4 | No |
| Can be deleted | Yes | Yes, subject to what depends on it | No |
| Can have private facts about it | Yes | Yes | Yes |

"Universal" is not "public". A public thing is defined by facts in a public collection, and its home can change. A universal value is in no collection at all.

A value is universal when its identity and its canonical definition follow completely and without ambiguity from how it is written. A number qualifies: its written form gives its UID, and its UID gives its kind and its name, keeping 3.4 and 3.40 apart (MDR-003). A valid calendar day qualifies: its UID is the day, and its canonical definition is a date. A telephone number or an employee number does not qualify as the identity of anything: what it means depends on who assigned it.

Points in time and periods have allocated UIDs. They are ordinary things, with homes.

### Existence and use

| Question | Answered by |
|----------|-------------|
| Does 3.40 exist? What is its UID? What kind of number is it? | The rule |
| Has anyone recorded a measurement of 3.40? Which measurements? Who recorded them? | The facts the caller can see |

The first row has one answer for everyone. The second is scoped like any other read. Because nothing is written when a value is first used, no caller can tell a value that someone has used from one that nobody has.

The statements that follow from the rule, such as "#340E-2 is a qualification of rational number with two decimals" or "20261221 is classified as a date", are facts like any others. They can be queried, shown and used in validation, and where they are shown they are marked as following from a rule. They are derived, as lineage and category are, not asserted.

Universal does not mean enumerable. Naming a value, by its text or its UID, always resolves it. Searching or listing returns only the values referred to by facts the caller can see.

Earlier knowledge about the same values is kept. The Gellish library classifies its own days as "day in time" and names some numbers another way ("1,000,000"), and it uses UIDs in the same range for months and years, which are not calendar days. Those are recorded facts with homes of their own, and they stand beside the canonical definitions.

## Alternatives Considered

### Option 1: Accept private defining facts on a public thing, and ignore them where behaviour is derived
- **Pros**: A user could note, for themselves, that a public kind belongs under a category of their own, or that a public individual is one of their private kind.
- **Cons**: The graph would show an ordinary supertype fact that inheritance and category detection ignore, so the user would have to learn the difference between a stated definition and an effective one. Every structure built from defining facts would have to filter them. A fact nobody else can see, admins included, would sit on a shared thing.
- **Why rejected**: The graph is meant to explain why the system understands a thing as it does. Refusing the write keeps that true.

### Option 2: Let a private definition change a public thing for its author only
- **Pros**: A real private overlay: the user's view of the shared model, extended upward as well as downward.
- **Cons**: Lineage, category, dispatch and validation would be computed per caller. Two people making the same call on the same thing would get different methods.
- **Why rejected**: The cost is large, and shared meaning for public things is what ADR-029 depends on. It can be revisited if a concrete need appears.

### Option 3: Refuse every private fact about a public thing
- **Pros**: The simplest rule to state and to check.
- **Cons**: It forbids private observations, which are the ordinary way people know different things about a shared world, and forbids granting a public kind a private role.
- **Why rejected**: It removes the second thing that has to stay possible.

### Option 4: Record each thing's owner explicitly
- **Pros**: Home would not move when facts move, and the authority check would be a lookup.
- **Cons**: A second source of truth beside the facts, to be kept in step with them, for something the facts already say.
- **Why rejected**: Derived home needs no new record. The price is decision 4.

### Option 5: Each user writes their own definition of a date or number
- **Pros**: Every thing has a stored defining fact, with no special case in the checks that expect one. No caller learns that another has used a value.
- **Cons**: The same definition is stored once per user. A value that is private for several users and then appears in public data would have private definitions of a public thing, against decision 3, so the rule needs an exception.
- **Why rejected**: The definitions add no knowledge: each restates what the UID already says.

### Option 6: Write one public definition when a date or number is first used
- **Pros**: One stored definition per value, and no exception to the home rule.
- **Cons**: Whether a value has a definition becomes something anyone can ask, so a caller can learn that someone, somewhere, has used a particular figure or day.
- **Why rejected**: It makes use observable and still says nothing the rule does not.

## Future Considerations

- **A public individual as one of a private kind.** Refused by decision 3. If it is wanted, it needs a way to say it that classifies nothing for anyone else.
- **Private overlays** (option 2), if someone needs a public thing to behave differently for them alone.
- **Sharing private collections between users** (ADR-017). Home has to be defined for a collection several users write to, along with who controls the structure of a thing defined there.
- **Exchange between installs.** A thing public in one install and imported into another needs a home there, and its dependencies have to arrive with it.
- **Other universal values.** Truth values, further calendar values (a month, a year) and exact points on the time axis could qualify by the same test: identity and canonical definition follow completely from how the value is written.
- **More relations that define.** The three defining relations are the ones lineage and classification are built from. A relation that comes to shape structure the same way joins either the write checks or decision 6, by whether the thing it describes is ever in doubt.

## References

- [ADR-016: Collection-based multi-tenancy](016-collection-based-multi-tenancy.md)
- [ADR-017: SpiceDB/ReBAC for collection sharing](017-spicedb-rebac-for-collection-sharing.md)
- [ADR-021: Type discrimination via specialization hierarchy](021-type-discrimination-specialization-hierarchy.md)
- [ADR-029: Methods run with the caller's authority, and only admins install them](029-method-installation-and-caller-authority.md)
- [Collections you own](../owned-collections.md)
- [Modelling expressions](../modelling-expressions.md): role grants and their readings
- [MDR-003: Gellish number UIDs](../MDR/MDR-003-gellish-number-uids.md)
