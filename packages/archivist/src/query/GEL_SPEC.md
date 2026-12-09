# Gellish Expression Language (GEL) Specification

## 1. Introduction

  The Gellish Expression Language (GEL) is a concise, human-readable notation for expressing facts, relationships, and queries in knowledge representation systems. It serves as an interface language between users, agents, and Gellish-based knowledge systems, providing a balance between readability and structured data representation.

## 2. Core Syntax

### 2.1 Basic Fact Structure

```
LH > REL > RH
```

Where:
- **LH** (Left-Hand): The subject entity
- **REL** (Relation): The relationship type
- **RH** (Right-Hand): The object entity

### 2.2 Entity Structure

Entities can be represented in the following formats:

```
UID.TERM       # Known entity with unique identifier and term
UID            # Known entity with only unique identifier
?              # Anonymous placeholder (wildcard, not cross-referenceable)
?N             # Numbered placeholder (cross-referenceable by N, where N is 1-99)
?N.LABEL       # Named placeholder (cross-referenceable, with semantic label)
```

Where:
- **UID**: The unique identifier of a known entity. A UID is text, in one of
  two forms (see 2.2a)
- **TERM**: A descriptive term for a known entity (optional)
- **?**: Signals a placeholder/variable position
- **N**: A placeholder number from 1-99 for cross-referencing across statements
- **LABEL**: A human-readable semantic label for the placeholder (optional)

The `?` prefix unambiguously signals a placeholder. There is no overlap with
known entity UIDs — `?` followed by digits is always a placeholder.

### 2.2a UIDs

A UID is read as text, exactly as written, and is never turned into a number:

```
730044           # Digits: no leading zero, at most 9007199254740991
#34E-1           # A number, identified by its value as written: 3.4
#340E-2          # 3.40: a different number from 3.4
#12000           # A whole number: no E part
#-5              # A negative number
#0               # Zero
```

The `#` form is how a number is identified (Gellish 2020): `#`, the digits as
written, and `E-` with the count of decimals when there are any. Only the
canonical form is a UID: `007`, `0`, `#007`, `#-0` and `#1E+6` are refused,
not tidied. A `#` UID works in every position a digit UID does (lh, rel, rh, a
role's UID), takes a name (`#34E-1.three point four`) and the exact-match
modifier (`=#34E-1`).

A placeholder's number (`?1`) is not a UID: it stays a plain number.

### 2.3 Roles (Optional)

Roles can be specified for entities using the colon syntax:

```
LH : ROLE1 > REL > RH : ROLE2
```

Where:
- **ROLE1**: The role of the left-hand entity
- **ROLE2**: The role of the right-hand entity

## 3. Metadata

Metadata can be applied to facts using the `@` prefix:

```
@KEY=VALUE
```

Where:
- **KEY**: The metadata property name
- **VALUE**: The metadata property value
Metadata applies to all subsequent facts until new metadata is defined or metadata is reset.

Common metadata keys include:
- **INTENTION**: Purpose of the expression (e.g., `statement`, `question`)
- **VALIDITY**: Context in which the fact is valid (e.g., `design_phase`, `operational`)
- **LANGUAGE**: Language code for the expression
- **AUTHOR**: Author of the expression
- **REFERENCE**: Reference source
- **COLLECTION**: Named collection the expression belongs to

## 4. Query Syntax

### 4.1 Anonymous Queries

The bare `?` represents an anonymous wildcard — an unknown entity that does not
need to be referenced elsewhere. Each `?` is independent; two `?` in the same
expression are separate unknowns.

```
LH > REL > ?        # Query what RH relates to LH through REL
? > REL > RH        # Query what LH relates to RH through REL
LH > ? > RH         # Query what REL relates LH to RH
```

Any expression containing a placeholder implicitly sets `@INTENTION=question`.

Anonymous placeholders are assigned internal IDs outside the user-facing range
(≥100) and cannot be referenced in other statements.

### 4.2 Numbered Placeholders

For queries where the same unknown must be referenced across multiple statements,
use numbered placeholders with the `?N` syntax:

```
LH > REL > ?1           # Numbered placeholder (variable 1)
?1 > REL > RH           # Same variable referenced in a second statement
LH > ?1 > RH            # Placeholder in relation position
```

N is a number from 1-99. The same number refers to the same unknown entity
across all statements in the query.

Examples:

```
101 > 1190 > ?1              # What is part of Pump 101? Call it variable 1
?1 > 1190 > ?2              # What is part of variable 1? Call it variable 2
?2 > 1146 > 101             # Is variable 2 a specialization of pump?
```

### 4.3 Named Placeholders

Named placeholders extend numbered placeholders with a human-readable semantic
label using the `?N.LABEL` syntax:

```
?1.Supertype Concept > 1146.is a specialization of > 730044.Physical Object
```

This is functionally equivalent to `?1` for query execution — the same variable
number cross-references across statements. The label provides:

1. **Semantic identity** — The placeholder carries meaning about its role
2. **Result mapping** — Query results return the label as the variable name
   (e.g., `{ name: "Supertype Concept", possibleValues: [730055] }`)
3. **Readability** — Multi-statement queries are self-documenting

The label appears after the dot and may contain spaces:

```
?1.Supertype Concept > 1146.is a specialization of > 730044.Physical Object
?2.New Concept > 1146.is a specialization of > ?1.Supertype Concept
```

When the same numbered placeholder appears multiple times, the label from any
occurrence can be used — they all refer to the same variable.

For labels containing special characters, use quotes:

```
?1."Pump (2023 model)" > 1190.has as part > ?2."High-efficiency Part"
```

## 5. Taxonomic Relationships

GEL provides special notation for representing the taxonomic structure of kinds (types) in the knowledge model.

### 5.1 Lineage Queries

To query the complete lineage of a kind (all supertypes up to the root concept), use the caret (`^`) notation:

```
^UID.NAME       # Query the complete lineage of the specified kind
^40043.pump     # Return all supertypes of pump up to the root 'anything'
```

This returns an ordered list of all supertypes, from the immediate parent up to the root concept.

For querying specific levels in the lineage:

```
^2.40043.pump   # Return the second-level supertype of pump
^?.40043.pump   # Return all levels with their distances
```

### 5.2 Subtype Cone Queries

To query the complete subtype cone of a kind (all direct and indirect subtypes), use the lowercase 'v' (which visually resembles a downward arrow):

```
vUID.NAME       # Query all subtypes of the specified kind
v40043.pump     # Return all direct and indirect subtypes of pump
```

For querying specific levels in the subtype hierarchy:

```
v1.40043.pump   # Return only direct subtypes (level 1)
v1-3.40043.pump # Return subtypes from levels 1-3
v?.40043.pump   # Return all levels with their distances
```

### 5.2b Exact-Match Modifier (`=`)

By default, every concrete UID in a query is expanded to its full subtype
cone — a query for relation `4800` also matches facts using its subtypes
(e.g. `4872`). To match a UID **exactly**, with no descendant expansion,
prefix it with `=`:

```
=UID             # Match this UID only — no subtype cone
101 > =4800 > ?  # Facts using relation 4800 itself, NOT its subtypes
=101 > 1225 > ?  # Exact lh entity (no cone on 101)
? > 5025 > =#34E-1  # Exact rh entity, a number's UID
```

The modifier is valid in any concrete position (lh, rel, rh) and composes
with names (`=4800.location in time`) and multi-statement queries.

**When to use it:** any query whose results feed a *destructive* step
(`deprecate:`, delete, rewrite). A reader over-match returns extra rows; a
writer over-match deletes facts the author never named (see #890/#891). The
working rule: descendant expansion and `deprecate:` never belong in the same
query without either an `=` on the relation or a classification constraint
on the object.

### 5.3 Combined Taxonomic Queries

Taxonomic notations can be combined with standard query syntax:

```
^40043.pump > 1726.rotation speed > ?              # What rotation speeds do pumps or their supertypes have?
v40043.pump > 1190.has as part > ?1.Part            # Find parts of any pump subtype, label as "Part"
```

They can also be used with placeholders:

```
^?1.Ancestor > 5935.is classified as > 40123.machine   # Is the supertype of variable 1 classified as a machine?
```

## 6. Nested Structures

Multiple related entities can be specified using parentheses and commas:

```
LH > REL > (RH1, RH2, RH3)
```

This is equivalent to:

```
LH > REL > RH1
LH > REL > RH2
LH > REL > RH3
```

### 6.1 Queries with Nested Structures

Query syntax can be combined with nested structures:

```
LH > REL > (RH1, ?)                  # Does LH relate to RH1 and something else?
LH > REL > (?1, ?2)                  # Find at least two distinct related entities
LH > REL > (RH1, ?1.Other Part)      # Find another entity besides RH1
```

Placeholders within nested structures maintain their identity across statements:

```
101 > 1190 > (201, ?1.Unknown Part)   # Find another part of Pump 101 besides 201
?1.Unknown Part > 5935 > 40043.bearing   # Check if that part is a bearing
```

### 6.2 Multiple Placeholder Shorthand

To create multiple placeholder queries in compact form:

```
LH > REL > ?(%1, %2, %3)        # Create multiple placeholders
```

This is equivalent to:

```
LH > REL > ?1
LH > REL > ?2
LH > REL > ?3
```

Example:

```
101 > 1190 > ?(%1, %2, %3)          # Find three parts of Pump 101
?1 > 5935 > 40043.bearing           # Is part 1 a bearing?
?2 > 5935 > 40043.bearing           # Is part 2 a bearing?
?3 > 5935 > 40043.bearing           # Is part 3 a bearing?
```

### 6.3 Boolean Operators

GEL supports boolean operators for combining queries and expressing alternative conditions.

#### 6.3.1 OR Operator (`|`)

The single pipe `|` creates OR conditions between individual statements:

```
# Inline OR

101.Pump A > ? > 201.Impeller | 201.Impeller > ? > 101.Pump A

# End-of-line OR (equivalent)

101.Pump A > ? > 201.Impeller |
201.Impeller > ? > 101.Pump A

# Multiple OR conditions

101.Pump A > 1731.color > "red" |
101.Pump A > 1731.color > "blue" |
101.Pump A > 1731.color > "green"
```

### 6.3.2 Block OR Operator (`||`)

The double pipe `||` separates blocks of statements, creating OR conditions between groups:

```
# Find pumps that either have bearings as parts OR use bearings

101.Pump A > 1190.has as part > ?1
?1 > 5935.is classified as > 40043.bearing
||
101.Pump A > 1191.uses > ?1
?1 > 5935.is classified as > 40043.bearing
```

### 6.3.3 Operator Precedence

Operators are evaluated in the following order (highest to lowest precedence):
1. Implicit AND between adjacent lines
2. `|` (OR between statements)
3. `||` (OR between blocks) Example combining operators:

```
101.Pump A > ? > 201.Impeller |
201.Impeller > ? > 101.Pump A
||
101.Pump A > 1191.uses > ?1
?1 > 5935.is classified as > 40043.bearing
```

This query finds either:
- Any relation between Pump A and Impeller (in either direction), OR
- Pump A uses something classified as a bearing

## 7. Data Types and Values

### 7.1 Basic Data Types

GEL supports the following data types for values:

```
101.Pump A > 1726.rotation speed > 4325.3000 rpm   # Numeric value with unit
101.Pump A > 1731.color > "RAL 5015"               # String value (quoted)
101.Pump A > 1752.installation date > 2023-04-15   # Date value
101.Pump A > 1801.operational status > true        # Boolean value
```

### 7.2 Units of Measure

Units of measure can be specified as part of values:

```
101.Pump A > 1726.rotation speed > 4325.3000 rpm   # Value with unit
101.Pump A > 1727.weight > 4326.150 kg             # Value with unit
```

The unit is considered part of the metadata.

## 8. Special Characters Handling

For names containing special characters, quotes can be used:

```
UID."Name with spaces, commas, etc."
```

## 9. Implicit Rules

- **Implicit Question Intention**: Any line containing a placeholder (`?`, `?N`,
  or `?N.LABEL`) implicitly sets the intention metadata to 'question' if not
  otherwise specified.

## 10. Examples

### 10.1 Basic Facts

```
# Simple entity-relation-entity structure
101.Pump A > 1190.has as part > 201.Impeller
101.Pump A > 1726.rotation speed > 4325.3000 rpm
101.Pump A > 1731.color > "RAL 5015"

# Multiple facts about the same entity
101.Pump A > 1190.has as part > 201.Impeller
101.Pump A > 1190.has as part > 202.Shaft
101.Pump A > 1190.has as part > 203.Casing
```

### 10.2 Facts with Roles

```
# Basic role specification
101.Pump A : 4732.whole > 1190.has as part > 201.Impeller : 4731.part

# Multiple facts with roles
101.Pump A : 4732.whole > 1190.has as part > 201.Impeller : 4731.part
202.Shaft : 4731.part > 1190.is part of > 101.Pump A : 4732.whole

# Roles with descriptive names
101."High Pressure Pump" : 4732."assembly whole" > 1190.has as part > 201.Impeller : 4731."component part"
```

### 10.3 Facts with Metadata

```
# Single metadata key-value
@INTENTION=statement
101.Pump A > 1726.rotation speed > 4325.3000 rpm

# Multiple metadata key-values
@INTENTION=statement
@VALIDITY=design_phase
@AUTHOR=John Smith
101.Pump A > 1726.rotation speed > 4325.3000 rpm

# Metadata affecting multiple statements
@INTENTION=statement
@VALIDITY=design_phase
101.Pump A > 1726.rotation speed > 4325.3000 rpm
101.Pump A > 1731.color > "RAL 5015"

# Changing metadata between statements
@INTENTION=statement
@VALIDITY=design_phase
101.Pump A > 1726.rotation speed > 4325.3000 rpm
@VALIDITY=operational
101.Pump A > 1726.rotation speed > 4326.2950 rpm
```

### 10.4 Simple Queries

```
# Query right-hand entity
101.Pump A > 1190.has as part > ?

# Query left-hand entity
? > 1190.has as part > 201.Impeller

# Query relation type
101.Pump A > ? > 201.Impeller
```

### 10.5 Complex Queries with Placeholders

```
# Basic numbered placeholder
101.Pump A > 1190.has as part > ?1

# Named placeholder
101.Pump A > 1190.has as part > ?1.Part

# Multiple statements with placeholder references
101.Pump A > 1190.has as part > ?1.Part
?1.Part > 5935.is classified as > 40043.bearing

# Chain of placeholder references
101.Pump A > 1190.has as part > ?1.Part
?1.Part > 1190.has as part > ?2.Sub Part
?2.Sub Part > 5935.is classified as > 40043.seal

# Placeholders with explicit question intention
@INTENTION=question
101.Pump A > 1190.has as part > ?1.Part
?1.Part > 5935.is classified as > ?2.Kind
?2.Kind > 1146.is a specialization of > 40043.pump

# Multiple placeholders in single statement
?1 > 1190.has as part > ?2

# Placeholder in relation position
101.Pump A > ?1.Relation > 201.Impeller

# High-numbered placeholders
101.Pump A > 1190.has as part > ?99
```

### 10.6 Multiple Placeholder Shorthand

```
# Basic multiple placeholder creation
101.Pump A > 1190.has as part > ?(%1, %2, %3)

# Using created placeholders
101.Pump A > 1190.has as part > ?(%1, %2, %3)
?1 > 5935.is classified as > 40043.bearing
?2 > 5935.is classified as > 40043.shaft
?3 > 5935.is classified as > 40043.impeller

# Mixed known entities and placeholders
101.Pump A > 1190.has as part > ?(%1, %2, 201.Impeller)
```

### 10.7 Nested Structures

```
# Basic nested structure
101.Pump A > 1190.has as part > (201.Impeller, 202.Shaft, 203.Casing)

# Nested structure with mixed notation
101.Pump A > 1190.has as part > (201, 202.Shaft, 203)

# Nested structure with queries
101.Pump A > 1190.has as part > (201.Impeller, ?)

# Nested structure with placeholders
101.Pump A > 1190.has as part > (201.Impeller, ?1, ?2)

# Query for all members of a set
101.Pump A > 1190.has as part > (?)
```

### 10.8 Sparse Notation (UID Only)

```
# Basic UID-only facts
101 > 1190 > 201
101 > 1726 > 4325

# UID-only with roles
101 : 4732 > 1190 > 201 : 4731

# UID-only with queries
101 > 1190 > ?

# UID-only with placeholders
101 > 1190 > ?1
?1 > 5935 > 40043
```

### 10.9 Mixed Notation

```
# Mix of UID-only and UID.NAME
101.Pump A > 1190 > 201
101 > 1190.has as part > 201.Impeller

# Mix with placeholders
101.Pump A > 1190 > ?1
?1 > 5935 > 40043.bearing

# Named placeholders with mixed notation
101.Pump A > 1190 > ?1.Part
?1.Part > 5935 > 40043.bearing

# Mix with roles
101.Pump A : 4732 > 1190.has as part > 201 : 4731.part
```

### 10.10 Taxonomic Queries

```
# Basic lineage query
^40043.pump

# Specific level lineage query
^2.40043.pump

# Lineage level distances query
^?.40043.pump

# Basic subtype cone query
v40043.pump

# Specific level subtype query
v1.40043.pump

# Range of levels subtype query
v1-3.40043.pump

# Subtype level distances query
v?.40043.pump

# Combined taxonomic and relation query
^40043.pump > 1726.rotation speed > ?

# Taxonomic query with placeholder
v40043.pump > 1190.has as part > ?1.Part

# Placeholder with taxonomic query
^?1.Ancestor > 5935.is classified as > 40123.machine
```

### 10.11 Complex Combined Examples

```
# Multiple metadata, roles, and nested structures
@INTENTION=statement
@VALIDITY=design_phase
@AUTHOR=John Smith
101.Pump A : 4732.whole > 1190.has as part > (201.Impeller, 202.Shaft, 203.Casing) : 4731.part

# Query with placeholders, taxonomy, and nested structures
@INTENTION=question
v40043.pump > 1190.has as part > ?(%1, %2)
?1 > 5935.is classified as > 40043.bearing
?2 > 1726.rotation speed > ?

# Multiple placeholders with taxonomic queries
101.Pump A > 1190.has as part > ?1.Part
^?1.Part > 1146.is a specialization of > ?2.Ancestor
v?2.Ancestor > 5019.typical weight > ?

# Complex query chain with mixed notation
@INTENTION=question
101 > 1190 > ?1
?1 > 1190 > ?2
?2 > 1146 > ?3
^?3 > 5935 > 40043.machine

# Data types with taxonomic queries and placeholders
v40043.pump > 1726.rotation speed > ?1.Speed
?1.Speed > 5024.equals > "3000 rpm"
```

### 10.12 Special Characters Handling

```
# Quoted strings for special characters
101."Pump (2023 model)" > 1190.has as part > 201."High-efficiency Impeller"

# Quotes for names containing delimiters
101."Pump > Version 2" > 1190."has, contains" > 201."Impeller: Type A"

# International characters
102."Bomba de água" > 1190.has as part > 202."Impulsor"
103."Водяной насос" > 1190.has as part > 203."Крыльчатка"

# Escaped quotes in names
101."12\" Industrial Pump" > 1190.has as part > 201."3\" Impeller"
```

### 10.13 Data Types Examples

```
# String values
101.Pump A > 1731.color > "RAL 5015"
101.Pump A > 1735.manufacturer > "ABC Pumps Inc."

# Numeric values with units
101.Pump A > 1726.rotation speed > 4325.3000 rpm
101.Pump A > 1727.weight > 4326.150 kg

# Date values
101.Pump A > 1752.installation date > 2023-04-15
101.Pump A > 1753.maintenance due > 2023-10-15

# Boolean values
101.Pump A > 1801.operational status > true
101.Pump A > 1802.maintenance needed > false
```

### 10.14 Error Cases (Parser Should Handle Gracefully)

```
# Missing relation
101.Pump A > > 201.Impeller

# Missing entity
> 1190.has as part > 201.Impeller

# Incomplete metadata
@INTENTION

# Malformed nested structure
101.Pump A > 1190.has as part > (201.Impeller, 202.Shaft,)

# Invalid characters in UIDs
10a.Pump A > 1190.has as part > 201.Impeller

# Missing close parenthesis
101.Pump A > 1190.has as part > (201.Impeller, 202.Shaft
```

### 10.15 Boolean Operators and Complex Queries

```
# Simple OR between facts
101.Pump A > 1731.color > "red" | 101.Pump A > 1731.color > "blue"

# OR with end-of-line style
101.Pump A > 1731.color > "red" |
101.Pump A > 1731.color > "blue" |
101.Pump A > 1731.color > "green"

# Bidirectional relationship query
101.Pump A > ? > 201.Impeller | 201.Impeller > ? > 101.Pump A

# OR between different relation types
101.Pump A > 1190.has as part > 201.Impeller |
101.Pump A > 1191.uses > 201.Impeller

# Block OR with ||
101.Pump A > 1190.has as part > ?1
?1 > 5935.is classified as > 40043.bearing
||
101.Pump A > 1191.uses > ?1
?1 > 5935.is classified as > 40043.bearing

# Complex query with mixed operators
101.Pump A > ? > 201.Impeller |
201.Impeller > ? > 101.Pump A
||
102.Pump B > ? > 201.Impeller |
201.Impeller > ? > 102.Pump B

# Multiple OR blocks
101.Pump A > 1190.has as part > ?1
?1 > 1726.rotation speed > ?2
?2 > 5025.greater than > "3000 rpm"
||
101.Pump A > 1190.has as part > ?1
?1 > 5935.is classified as > 40043.bearing
?1 > 1731.color > "red"
||
101.Pump A > 1191.uses > ?1
?1 > 1727.weight > ?2
?2 > 5025.greater than > "50 kg"

# Combining OR with taxonomic queries
v40043.pump > 1190.has as part > ?1 |
^40043.pump > 1190.has as part > ?1
?1 > 5935.is classified as > 40043.bearing

# OR with nested structures
101.Pump A > 1190.has as part > (201.Impeller, 202.Shaft) |
102.Pump B > 1190.has as part > (201.Impeller, 203.Housing)

# Complex placeholder references across OR blocks
101.Pump A > 1190.has as part > ?1
?1 > 1726.rotation speed > ?2
||
101.Pump A > 1191.uses > ?3
?3 > 1726.rotation speed > ?2

# Note: placeholder ?2 is shared across blocks

# OR with metadata changes
@VALIDITY=design_phase
101.Pump A > 1726.rotation speed > "3000 rpm" |
@VALIDITY=operational
101.Pump A > 1726.rotation speed > "2950 rpm"
```

## 11. Parsing Considerations

- **Order of Operations**:
	- Process metadata lines first
	- Apply metadata to subsequent facts
	- Parse entities and their relationships
	- Handle special cases (queries, placeholders)
- **Delimiters**:
	- `>` separates parts of the relationship
	- `.` separates UID from NAME
	- `:` introduces roles
	- `,` separates items in nested structures
	- `@` introduces metadata
	- `?` prefix signals a placeholder entity (`?`, `?N`, `?N.LABEL`)
	- `|` creates OR condition between statements
	- `||` creates OR condition between blocks of statements
	- `^` prefix for taxonomic lineage queries (supertypes)
	- `v` prefix for taxonomic subtype cone queries
	- `()` groups items in nested structures
	- `""` quotes names containing special characters
- **Whitespace**:
	- Whitespace around delimiters is generally ignored
	- Whitespace within quoted strings is preserved
- **Error Handling**:
	- Invalid syntax should result in clear error messages
	- Parser should be resilient to common mistakes

## 12. Compatibility

GEL is designed to be compatible with Gellish fact structures and can be mapped to other knowledge representation systems. The notation provides a simplified interface while attempting to maintain the semantic richness of the underlying model.

## 13. Error Handling and Validation

The GEL parser should implement the following error handling and validation rules:
- **Syntax Errors**: Report line number and position of syntax errors
- **Missing UIDs**: Flag entities without UIDs (unless they are query placeholders)
- **Invalid Placeholder References**: Detect placeholders used without being previously defined
- **Duplicate UIDs**: Flag duplicate entity UIDs in the same context
- **Invalid Metadata**: Report unknown or improperly formatted metadata

Example error messages:

```
Error at line 5: Invalid relation syntax
Error at line 7: Placeholder ?3 referenced without being previously defined
Warning at line 12: Duplicate UID 101 detected
```

## 14. Character Encoding and Internationalization

  GEL supports Unicode characters in entity names and values. All text should be encoded in UTF-8.

  Entity names can contain characters from any language, but should be quoted if they contain special characters:

```
101."Bomba de água" > 1190.has as part > 201."Impulsor"    # Portuguese
102."Водяной насос" > 1190.has as part > 202."Крыльчатка"  # Russian
```

## 15. Reserved Keywords and Characters

The following characters have special meaning in GEL and should be quoted if used in entity names:

```
> : . , ( ) ? @ = " * | ^ v
```

There are no reserved keywords, but entity names starting with numbers should be quoted to avoid confusion with UIDs.

### 14.1 Extension Mechanism

Custom extensions can be declared using the special metadata tag:

```
@EXTENSION=GEL-E-CustomName
```

This signals to parsers that additional syntax or semantics may be present in the document.

## 16. Version and Extensions

This document defines GEL version 1.0.

Extensions to the notation should be documented with the prefix "GEL-E" followed by a unique identifier.

## Appendix A: Formal Grammar

```
program           ::= block ['||' block]*
block             ::= statement_group ['|' statement_group]*
statement_group   ::= statement+
statement         ::= metadata | fact
metadata          ::= '@' KEY '=' VALUE
fact              ::= left relation right
left              ::= entity [role]
relation          ::= entity [role]
right             ::= entity [role] | nested_entities
entity            ::= placeholder | known_entity | taxonomic_query | string_value
known_entity      ::= ['='] uid ['.' name]
placeholder       ::= '?' [number ['.' name]]
taxonomic_query   ::= ('^' | 'v') [level] entity
level             ::= NUMBER | NUMBER '-' NUMBER | '?'
role              ::= ':' known_entity
nested_entities   ::= '(' entity (',' entity)* ')'
uid               ::= digit_uid | number_uid
digit_uid         ::= NONZERO_DIGIT DIGIT*                  (at most 9007199254740991)
number_uid        ::= '#' ('0' | ['-'] NONZERO_DIGIT DIGIT*) ['E-' NONZERO_DIGIT [DIGIT]]
name              ::= UNQUOTED_STRING | QUOTED_STRING
string_value      ::= QUOTED_STRING
KEY               ::= IDENTIFIER
VALUE             ::= STRING
```

Key change: `placeholder ::= '?' [number ['.' name]]` unifies all three forms:
- `?` — anonymous (number and name both absent)
- `?N` — numbered (name absent)
- `?N.Name` — named

### Syntax Summary Table

```
┌──────────────────────────────┬───────────────────────────────────────────────┐
│           Syntax             │                    Meaning                    │
├──────────────────────────────┼───────────────────────────────────────────────┤
│ 730044.Physical Object       │ Known entity (UID + name)                    │
│ 730044                       │ Known entity (UID only)                      │
│ #34E-1                       │ Known entity: a number, by its value (3.4)   │
│ ?                            │ Anonymous placeholder (wildcard)             │
│ ?1                           │ Numbered placeholder (variable 1, no label)  │
│ ?1.Supertype Concept         │ Named placeholder (variable 1 + label)       │
├──────────────────────────────┼───────────────────────────────────────────────┤
│ N.? (REMOVED)                │ No longer valid — use ?N instead             │
│ ?LH > REL > RH (REMOVED)    │ Existence queries dropped — use results      │
└──────────────────────────────┴───────────────────────────────────────────────┘
```

## Appendix B: TypeScript Interface

```
  export interface Fact {
    sequence?: number;
    language_uid?: number;
    language?: string;
    lh_context_uid?: number;
    lh_context_name?: string;
    lh_object_uid: number;
    lh_cardinalities?: string;
    lh_object_name?: string;
    lh_object_placeholder?: number;
    lh_role_uid: number;
    lh_role_name: string;
    fact_uid: number;
    rel_type_uid: number;
    rel_type_name?: string;
    rel_type_placeholder?: number;
    rh_object_uid: number;
    rh_cardinalities?: string;
    rh_object_name?: string;
    rh_object_placeholder?: number;
    rh_role_uid?:number;
    rh_role_name?:string;
    partial_definition?: string;
    full_definition?: string;
    uom_uid?: number;
    uom_name?: string;
    remarks?: string;
    approval_status?: string;
    successor_uid?: number;
    effective_from?: string | null;
    latest_update?: string | null;
    author?: string;
    reference?: string;
    collection_uid?: number;
    collection_name?: string;
    validity_context_uid?: number;
    validity_context_name?: string;
    intention?: string;
  }
```
