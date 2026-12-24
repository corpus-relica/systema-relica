# Collections you own (#1288)

A user can create collections, write into them and drop them, so an
experiment or an import can be thrown away when it's done.

## What a user can do

|                                                | Their default | A collection they own | Someone else's collection       |
| ---------------------------------------------- | ------------- | --------------------- | ------------------------------- |
| See it                                         | yes           | yes                   | only if public                  |
| Write facts into it (forms, methods, dry runs) | yes           | yes                   | no                              |
| Change or move the facts in it (#1051)         | yes           | yes                   | no (admins: if they can see it) |
| Rename it                                      | yes           | yes                   | no (admins: if they can see it) |
| Make it their default                          | it is         | yes                   | no                              |
| Empty it (delete its facts, keep it)           | no            | yes, unless public    | no (admins: if they can see it) |
| Drop it (delete it and every fact in it)       | no            | yes, unless public    | no (admins: if they can see it) |

A fact moved to another collection needs that collection writable too, and
only admins change global facts (no collection) or make a fact global
(#1051).

Methods (invokes, dry runs, script commits) never change the library, admins
included (#1340): the collections setup loads from Gellish (UIDs below
1,000,000,000) and global facts. Admins change it on purpose with the library
edits (`library:preview-edit` / `library:commit-edit`, the library button on
a library thing's details panel). Every collection you create is above that
range, so this never affects your own collections.

Nobody, admins included, sees a private collection they don't own. An owner
keeps ownership of a public collection but can't drop or empty it while it's
public, since others may rely on it.

A collection is public when a global fact says it is an element of (1227)
"public fact collections". The same fact stored in a collection publishes
nothing. Only Prism setup and admins may write that fact, and an admin only
for a collection they can see; anyone else is refused on every create and
update (#182). There is no action yet for an owner to publish a collection
(#184). `docs/dev/public-memberships.check.sql` lists membership facts that
publish nothing.

A fact may name only things its writer can see, in their own collections,
in a public one or global, on every create and update. So nobody can write
about something that exists only in your private collection, or use a fact of
theirs to keep you from deleting it. They are told only that the UID "is
unavailable", the same as for one that doesn't exist, and never its name.
Making a thing public is what lets others write about it.

A public entity is defined only by public facts (#178). Its supertypes, its
classifications and the kinds it is a value of decide its category and its
methods for everyone, so a fact that says one of those is refused in a private
collection, an admin's too. In a public collection it needs someone who may
change every public definition the entity already has, and what it rests on must
be public as well. You can define your own entities under public kinds as you
like, and write any other fact about a public entity in your own collection.
"Anything" has no definition, and a date or a number has one that anyone may
write. An admin is told which rule refused a fact; anyone else only that it was
denied. An entity with several private definitions can't be made public one fact
at a time: delete all but one, move that one to the public collection, and add
the others there (#184 is about publishing a whole collection).
`docs/dev/defining-facts.check.sql` lists private definitions of public entities.

## How to use one

- List them: WS `entity:collections-get` (or `user:getCollections`), or
  REST `GET /retrieveEntity/collections`. Each collection is marked
  `isOwned` and `isDefault` (from your session), `isPublic` (from Archivist,
  for everyone), and, on `entity:collections-get` and REST, `writable` (you
  may create facts there). A method's `collectionUid` must be your default
  or one you own; `writable` alone isn't enough, since an admin may write
  facts to collections they don't own. A non-admin may drop or empty only
  what is `isOwned && !isPublic && !isDefault` (#1312).
- Create: WS `entity:collection-create` `{name, description?}`, or REST
  `POST /api/collections`. The answer has its `uid`.
- Write into it: pass `collectionUid` to `method:invoke`,
  `POST /method/dry-run`, `method:dry-run-script` / `POST /method/dry-run-script`,
  or set `collection_uid` on a fact. The importer takes it as `--collection`
  (its dry run writes there, and it reuses things only from there).
- See what would block a drop: `entity:collection-references` /
  `GET /api/collections/:uid/references` counts the facts in other
  collections (that you can see) that use things defined only in this one,
  and answers `refusal` when a drop would be refused (below).
- Drop it: `entity:collection-delete` `{uid}` /
  `DELETE /api/collections/:uid`. Refused, with nothing to confirm (#1073):
  - while facts elsewhere still point into the collection (REST 409): they
    would point at things that no longer exist;
  - when it would cut any thing off from 730000 "anything" (REST 422): e.g.
    the collection holds "collected is a specialization of root" and a kind
    elsewhere is a specialization of "collected". A thing you can't see gets
    the opaque denial instead.

  Remove or move those facts first. Before #1073 a confirmation
  (`confirmReferences`) let the facts stay, pointing at nothing (#1288 D3).
- Empty it: `entity:collection-empty` `{uid}` /
  `POST /api/collections/:uid/empty`. It deletes the same facts a drop
  would, so it has the same checks (#1314, #1073).
- Deleting a user (Shutter `DELETE /users/:id`) drops every collection they
  own, so it is refused the same way: 409, and the user stays.

## Add vs modify

Dropping a collection undoes an experiment only if the experiment ADDED
facts. A rename, a reclassification, a method's `deprecate:` (a hard delete
today, #147) or a direction swap changes facts outside the collection, and
dropping it doesn't bring them back: only a snapshot restore (#91) does.
Keep experiments to additions, or snapshot first.

## Where things live

- Ownership: Shutter, `user_settings.owned_collection_ids` (every account
  owns its default). Only Portal changes it, through Shutter's loopback-only
  `api/internal/collection-owners`; the user-settings PUT never takes it, and
  refuses a default the user doesn't own.
- Scope: Portal reads the owned collections with the default
  (`CollectionScopeService.resolveForJwt`); they join the visible list, and
  the caller description makes them writable and names the default
  (`defaultCollectionId`). Open sockets are updated when a collection is
  created or dropped.
- Rules: Archivist, at the data (`EntityRetrievalService`: `deleteCollection`,
  `emptyCollection`, `getCollectionReferences`; `callerScopeOf` for methods).
- A new collection is a "personal collection of facts" whose classification
  lives in the collection itself, like every default.

This is a prototype-stage answer: how collections and tenants should work for
real users is still open.
