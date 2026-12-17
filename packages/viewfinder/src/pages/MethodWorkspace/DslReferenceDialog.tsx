import React from "react";
import {
  Dialog,
  DialogTitle,
  DialogContent,
  IconButton,
  Typography,
  Box,
  Divider,
  Chip,
} from "@mui/material";
import { Close as CloseIcon } from "@mui/icons-material";
import {
  SURFACE_CODE_BLOCK,
  BORDER_SUBTLE,
  BORDER_DEFAULT,
  TEXT_SECONDARY,
  TEXT_BODY,
  STATUS_INFO,
  ACCENT_KEYWORD,
  ACCENT_KEYWORD_BG,
} from "../../tokens";

export interface DslReferenceDialogProps {
  open: boolean;
  onClose: () => void;
}

const Code: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <Box
    component="pre"
    sx={{
      m: 0,
      p: 1.5,
      backgroundColor: SURFACE_CODE_BLOCK,
      borderRadius: 1,
      border: `1px solid ${BORDER_SUBTLE}`,
      fontSize: "0.75rem",
      fontFamily: "monospace",
      lineHeight: 1.6,
      overflowX: "auto",
      color: TEXT_BODY,
      whiteSpace: "pre",
    }}
  >
    {children}
  </Box>
);

const Kw: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <Typography
    component="code"
    sx={{
      fontSize: "0.8rem",
      fontFamily: "monospace",
      fontWeight: 700,
      color: ACCENT_KEYWORD,
      backgroundColor: ACCENT_KEYWORD_BG,
      px: 0.5,
      borderRadius: 0.5,
    }}
  >
    {children}
  </Typography>
);

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({
  title,
  children,
}) => (
  <Box sx={{ mb: 3 }}>
    <Typography
      sx={{ fontSize: "1rem", fontWeight: 700, mb: 1, color: STATUS_INFO }}
    >
      {title}
    </Typography>
    {children}
  </Box>
);

const Sub: React.FC<{ title: string; children: React.ReactNode }> = ({
  title,
  children,
}) => (
  <Box sx={{ mb: 2 }}>
    <Typography sx={{ fontSize: "0.85rem", fontWeight: 600, mb: 0.5 }}>
      {title}
    </Typography>
    {children}
  </Box>
);

const P: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <Typography
    sx={{ fontSize: "0.8rem", mb: 1, lineHeight: 1.6, color: TEXT_SECONDARY }}
  >
    {children}
  </Typography>
);

export const DslReferenceDialog: React.FC<DslReferenceDialogProps> = ({
  open,
  onClose,
}) => {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth="md"
      fullWidth
      scroll="paper"
    >
      <DialogTitle
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
          <Typography sx={{ fontWeight: 700, fontSize: "1.1rem" }}>
            Relica Method DSL Reference
          </Typography>
          <Chip
            label="v2"
            size="small"
            sx={{ height: 20, fontSize: "0.65rem" }}
          />
        </Box>
        <IconButton onClick={onClose} size="small">
          <CloseIcon />
        </IconButton>
      </DialogTitle>

      <DialogContent dividers sx={{ px: 3 }}>
        {/* Overview */}
        <Section title="Overview">
          <P>
            The Relica Method DSL defines executable methods on knowledge graph
            entities. A method body consists of <strong>bindings</strong>{" "}
            (variable declarations via <Kw>let</Kw>) followed by{" "}
            <strong>steps</strong> (operations on the graph). All variables are
            prefixed with <Kw>$</Kw>. Lines starting with <Kw>#</Kw> are
            comments.
          </P>
          <P>
            Execution order: bindings resolve first (top to bottom), then steps
            execute sequentially. Methods receive parameters from the caller and
            can return values via <Kw>return</Kw>.
          </P>
        </Section>

        <Divider sx={{ mb: 3 }} />

        {/* Bindings */}
        <Section title="Bindings (let declarations)">
          <Sub title="Entity Reference">
            <P>Bind an existing entity from method parameters.</P>
            <Code>{`let $entityRef = $entityUid.$entityName
let $kindRef = $kindUid.$kindName
let $optRef = $optUid.$optName?        # optional — skips if param missing`}</Code>
          </Sub>

          <Sub title="New Entity: new()">
            <P>
              Allocate a temporary entity with a computed name. Persisted only
              when used in a fact step.
            </P>
            <Code>{`let $aspect = new($entityName-$kindName)
let $period = new(Period)
let $value = new($valueStr)`}</Code>
          </Sub>

          <Sub title="Find-or-Create: findOrNew()">
            <P>
              Reuse an existing entity by name+classification, or create one if
              not found. Prevents duplicates.
            </P>
            <Code>{`let $point = findOrNew($pointName, 1225, $pointKindRef)
let $value = findOrNew($valueStr, 1726, $scalarKindRef)`}</Code>
          </Sub>

          <Sub title="Computed String: str()">
            <P>Create a string value (uid=0 sentinel). Useful for naming.</P>
            <Code>{`let $partName = str($entityName - $partKindName)
let $label = str(fixed literal text)`}</Code>
          </Sub>

          <Sub title="Binding Functions">
            <P>
              A value the DSL can&apos;t compute. Arguments are <Kw>$refs</Kw>{" "}
              (a param&apos;s value), <Kw>$ref?</Kw> (nothing when the param is
              absent), numbers, or <Kw>&quot;text&quot;</Kw> written as in an{" "}
              <Kw>invoke:</Kw>.
            </P>
            <Code>{`let $date = dateOf($year, $month, $day)   # 19960219 "02/19/1996"
let $opening = firstWords($text, 6)
let $greeting = firstWords("Wake up, Neo. The Matrix has you", 3)
let $name = str($speakerName's line: $opening)
let $clause = definitionOr($definition?, $self, $from)
let $partial = carriedPartial($self, $from, $newKind)
let $full = carriedFull($self, $from, $newKind)`}</Code>
            <P>
              <Kw>dateOf</Kw> gives a date&apos;s UID (the date itself) and its
              MM/DD/YYYY name, and stops the method on a date that doesn&apos;t
              exist or a year outside 1500–2999. <Kw>firstWords</Kw> gives the
              first words of a text, with &quot;…&quot; when it left some out;
              like <Kw>str()</Kw>, it can be used in other names.{" "}
              <Kw>definitionOr</Kw> gives the given text, else the &quot;that
              …&quot; clause of the kind&apos;s old supertype fact (for{" "}
              <Kw>[definedAs=]</Kw>); <Kw>carriedPartial</Kw> and{" "}
              <Kw>carriedFull</Kw> give an individual&apos;s old classification
              text, with &quot;is a &lt;old kind&gt;&quot; made the new kind.
              These read the graph; none writes.
            </P>
          </Sub>

          <Sub title="First / Last Element">
            <P>Extract the first or last item from a query result array.</P>
            <Code>{`let $first = first($queryResults)
let $latest = last($queryResults)`}</Code>
          </Sub>

          <Sub title="Query (single-line)">
            <P>
              Pattern-match the graph. Use <Kw>*</Kw> as a wildcard on one side.
              Relation can be a numeric UID or <Kw>$paramName</Kw>.
            </P>
            <Code>{`let $parts = query: * > 1190 > $entityRef
let $kinds = query: * > 1225 > $kindRef
let [$factUids, $entities] = query: * > 1190 > $entityRef`}</Code>
            <P>
              Destructured form splits results into parallel arrays: fact UIDs
              and entity refs.
            </P>
          </Sub>

          <Sub title="Query (multi-line GEL block)">
            <P>
              Complex queries with multiple statements (conjunctive AND). Uses
              GEL placeholders (<Kw>?1</Kw>, <Kw>?2</Kw>) and supports negation
              (<Kw>!</Kw> prefix).
            </P>
            <Code>{`let $states = query:
  $entityRef > 5448 > ?1
  ?1 > 1225 > $stateKindRef
  !?1 > 1199 > ?2`}</Code>
            <P>
              Negated lines (<Kw>!</Kw>) filter out rows matching the pattern. A
              negated placeholder must first be defined in a positive line.
            </P>
          </Sub>

          <Sub title="Exact match: =">
            <P>
              A UID in a query also matches its subtypes: a relation matches its
              sub-relations, and a kind its subtypes. <Kw>=</Kw> matches that
              UID only. The single-line form takes it on the relation; the block
              form in any slot. Use it in every slot of a query whose results a{" "}
              <Kw>deprecate:</Kw> deletes, or it deletes facts of the subtypes
              too.
            </P>
            <Code>{`let $period = query: $entityRef > =4872 > *
let [$oldFacts, $oldKinds] = query:
  =$self > =1146 > =$from`}</Code>
          </Sub>
        </Section>

        <Divider sx={{ mb: 3 }} />

        {/* Steps */}
        <Section title="Steps (executable operations)">
          <Sub title="Fact Step">
            <P>Create a fact (subject-predicate-object triple) in the graph.</P>
            <Code>{`$aspect > 1225 > $kindRef
$entityRef > 1727 > $aspect
$aspect > 5025 > $value [uom=$uomRef]   # with bracket metadata
$newKind > 1146 > $superRef [definedAs=$clause]`}</Code>
            <P>
              Relation can be a numeric UID or <Kw>$paramName</Kw>. Bracket
              metadata stores key-value pairs on the fact: <Kw>uom</Kw>,{" "}
              <Kw>lhRole</Kw>, <Kw>rhRole</Kw>, <Kw>collection</Kw> and{" "}
              <Kw>language</Kw> take a ref (its UID and name);{" "}
              <Kw>definition</Kw> puts a text in both definition columns (an
              individual&apos;s description); <Kw>definedAs</Kw> writes a
              kind&apos;s or value&apos;s definition as the library does
              (partial = the text, full = &quot;is a(n) &lt;right-hand name&gt;
              &quot; + the text); <Kw>partialDefinition</Kw> and{" "}
              <Kw>fullDefinition</Kw> set one column each; <Kw>lhName</Kw>{" "}
              overrides the left-hand name. A text&apos;s <Kw>$x</Kw> is a
              param, else a binding&apos;s name (e.g. <Kw>str()</Kw>).
            </P>
          </Sub>

          <Sub title="Fact Capture">
            <P>Create a fact and capture its fact_uid into a variable.</P>
            <Code>{`let $f = $entityRef > 1487 > $targetRef
let $compFact = $part > 1190 > $whole`}</Code>
          </Sub>

          <Sub title="guard:">
            <P>
              Terminate the entire method if condition fails. Use for required
              preconditions.
            </P>
            <Code>{`guard: $existingState exists
guard: $endPoint not_exists`}</Code>
          </Sub>

          <Sub title="assert:">
            <P>
              Ask a named validator; if it says no, the whole method stops with
              its message and writes nothing after that point. Top level only.
              Arguments are refs to UIDs (a literal needs a let binding).
            </P>
            <Code>{`let $occurrenceRoot = 193671
assert: kindInCategoryOf($kindRef, $occurrenceRoot)
assert: kindMayBeInstantiated($kindRef)
assert: reclassificationValid($self, $newKind)
assert: factMayBeWritten($self, $relationUid, $target)
assert: nameMayBeGiven($self, $relationUid)
assert: supertypeChangeValid($self, $from, $to)
assert: classificationChangeValid($self, $from, $newKind)
assert: endsGrounded($self)`}</Code>
            <P>
              <Kw>kindMayBeInstantiated</Kw> refuses a role or relation kind;{" "}
              <Kw>kindInCategoryOf</Kw> asks that the kind be in exactly the
              root&apos;s category (an occurrence is not a state);{" "}
              <Kw>reclassificationValid</Kw> checks the individual&apos;s roles
              still fit the new kind; <Kw>factMayBeWritten</Kw> checks one fact
              as Submit does (and refuses the taxonomy and name relations, a
              duplicate, or an end you can&apos;t see); <Kw>nameMayBeGiven</Kw>{" "}
              allows the Add Name form&apos;s seven name relations, by its
              rules; <Kw>supertypeChangeValid</Kw> and{" "}
              <Kw>classificationChangeValid</Kw> check a move from one supertype
              or kind to another (a current one, to a kind reaching anything, no
              cycle, the same category); <Kw>endsGrounded</Kw>, after the
              deletes, refuses a thing left with no supertype or classification
              reaching anything.
            </P>
          </Sub>

          <Sub title="if: ... (block conditional)">
            <P>
              Skip the indented body if condition fails — execution continues
              after. Unlike <Kw>guard:</Kw>, only skips the block, not the whole
              method.
            </P>
            <Code>{`if: $atMs exists
  invoke: setOccurrenceBegin($entityRef, atMs=$atMs)
  invoke: setOccurrenceEnd($entityRef, atMs=$atMs)

if: $roleUid exists
  $entityRef > $roleUid > $targetRef`}</Code>
            <P>
              Body supports: fact steps, invoke, deprecate, delete, guard,
              return. Nested <Kw>if:</Kw> and <Kw>for_each</Kw> are not allowed
              inside if bodies.
            </P>
          </Sub>

          <Sub title="for_each ... in ...:">
            <P>
              Zip-iterate over one or more collections. Iterates to the shortest
              length.
            </P>
            <Code>{`for_each $f in $factUids:
  deprecate: $f

for_each $f, $e in $factUids, $entities:
  deprecate: $f
  $e > 1225 > $newKindRef`}</Code>
          </Sub>

          <Sub title="invoke:">
            <P>
              Call another method. First argument is the target entity;
              remaining are named params.
            </P>
            <Code>{`# Fire-and-forget
invoke: create($kindRef)
invoke: addAspect($entityRef, aspectKindUid=$akRef, name=$n)

# Capture first return value
let $newEntity = invoke: create($kindRef)

# Destructured capture — extract specific return keys
let { toState: $new, viaOccurrence: $occ } = invoke: transitionTo($t, toKind=$k)

# Optional argument — skipped if ref is missing
invoke: method($target, optionalParam=$ref?)

# Text — double-quoted, escaped as in JSON
invoke: create($kindRef, name="Trinity, \\"the one\\"")`}</Code>
            <P>
              A text argument is written in double quotes and read exactly as a
              JSON string: <Kw>\&quot;</Kw>, <Kw>\\</Kw>, <Kw>\n</Kw>,{" "}
              <Kw>\t</Kw> and <Kw>\uXXXX</Kw> are its escapes, and it may hold
              commas and parentheses. It reaches the method as written:{" "}
              <Kw>&quot;3.40&quot;</Kw> stays text and <Kw>&quot;&quot;</Kw> is
              passed on. It can&apos;t be optional.
            </P>
          </Sub>

          <Sub title="return">
            <P>Declare which variables to resolve and return to the caller.</P>
            <Code>{`# Sugar form — variable name becomes key (strips $)
return $entity
return $state, $period

# Block form — explicit key names
return:
  toState: $newState
  viaOccurrence: $occRef
  compositionFact: $compFact`}</Code>
          </Sub>

          <Sub title="deprecate: / delete:">
            <P>
              <Kw>deprecate:</Kw> removes a single fact by its UID.
              <Kw>delete:</Kw> removes an entity and all its facts.
            </P>
            <Code>{`deprecate: $factUid        # remove one fact
delete: $obsoleteEntity    # remove entity + all its facts`}</Code>
          </Sub>
        </Section>

        <Divider sx={{ mb: 3 }} />

        {/* Complete Examples */}
        <Section title="Complete Examples">
          <Sub title="Add Qualified Aspect">
            <Code>{`let $entityRef = $entityUid.$entityName
let $aspectKindRef = $aspectKindUid.$aspectKindName
let $qualificationRef = $qualificationUid.$qualificationName
let $aspect = new($entityName-$aspectKindName)
$aspect > 1225 > $aspectKindRef
$aspect > 5020 > $qualificationRef
$entityRef > 1727 > $aspect`}</Code>
          </Sub>

          <Sub title="Create Entity with Kind">
            <Code>{`let $kindRef = $kindUid.$kindName
let $entity = new($kindName)
$entity > 1225 > $kindRef
return $entity`}</Code>
          </Sub>

          <Sub title="Get Parts (read method)">
            <Code>{`let $entityRef = $entityUid.$entityName
let $parts = query: * > 1190 > $entityRef
return $parts`}</Code>
          </Sub>

          <Sub title="State Transition (compound method)">
            <Code>{`let $entityRef = $entityUid.$entityName
let $toKindRef = $toStateKindUid.$toStateKindName
let $toState = invoke: enterState($entityRef, stateKindUid=$toStateKindUid)
let $terminalStates = query:
  $entityRef > 5448 > ?1
  !?1 > 1199 > ?2
let $fromState = first($terminalStates)
if: $fromState exists
  invoke: exitState($entityRef)
return:
  toState: $toState`}</Code>
          </Sub>

          <Sub title="Bulk Remove with For-Each">
            <Code>{`let $entityRef = $entityUid.$entityName
let [$factUids, $entities] = query: * > =1190 > $entityRef
for_each $f in $factUids:
  deprecate: $f`}</Code>
          </Sub>
        </Section>

        <Divider sx={{ mb: 3 }} />

        {/* Common Relation UIDs */}
        <Section title="Common Relation UIDs">
          <Box
            component="table"
            sx={{
              width: "100%",
              borderCollapse: "collapse",
              fontSize: "0.75rem",
              "& th": {
                textAlign: "left",
                py: 0.75,
                px: 1,
                borderBottom: `1px solid ${BORDER_DEFAULT}`,
                color: TEXT_SECONDARY,
                fontWeight: 600,
              },
              "& td": {
                py: 0.5,
                px: 1,
                borderBottom: `1px solid ${BORDER_SUBTLE}`,
                fontFamily: "monospace",
              },
              "& td:first-of-type": { color: ACCENT_KEYWORD, fontWeight: 600 },
            }}
          >
            <thead>
              <tr>
                <th>UID</th>
                <th>Relation</th>
                <th>Usage</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>1146</td>
                <td>is a specialization of</td>
                <td>Kind → parent kind</td>
              </tr>
              <tr>
                <td>1225</td>
                <td>is classified as a</td>
                <td>Individual → kind</td>
              </tr>
              <tr>
                <td>1190</td>
                <td>is a part of</td>
                <td>Part → whole physical object</td>
              </tr>
              <tr>
                <td>4767</td>
                <td>is involving</td>
                <td>Occurrence → involved thing</td>
              </tr>
              <tr>
                <td>1726</td>
                <td>is a qualification of</td>
                <td>Value → aspect kind or scale</td>
              </tr>
              <tr>
                <td>1727</td>
                <td>has aspect</td>
                <td>Entity → aspect</td>
              </tr>
              <tr>
                <td>1199</td>
                <td>is changed into</td>
                <td>State transition</td>
              </tr>
              <tr>
                <td>5020</td>
                <td>is qualified as</td>
                <td>Aspect → qualitative value</td>
              </tr>
              <tr>
                <td>5025</td>
                <td>has on scale as value</td>
                <td>Aspect → value (with UOM)</td>
              </tr>
              <tr>
                <td>5448</td>
                <td>is in state</td>
                <td>Entity → adopted state</td>
              </tr>
              <tr>
                <td>4671</td>
                <td>is the cause of begin of</td>
                <td>Temporal causal begin</td>
              </tr>
              <tr>
                <td>4672</td>
                <td>is the cause of end of</td>
                <td>Temporal causal end</td>
              </tr>
              <tr>
                <td>4800</td>
                <td>location in time</td>
                <td>Point-in-time anchoring</td>
              </tr>
              <tr>
                <td>4872</td>
                <td>occurs during</td>
                <td>Occurrence → period</td>
              </tr>
            </tbody>
          </Box>
        </Section>

        <Divider sx={{ mb: 3 }} />

        {/* Parameters */}
        <Section title="Method Parameters">
          <P>
            Parameters are defined in the method signature and passed by the
            caller. Inside the DSL, reference them as <Kw>$paramName</Kw> in
            bindings.
          </P>
          <P>
            <strong>entityUid</strong> — always available as <Kw>$entityUid</Kw>{" "}
            (the target entity).
            <br />
            <strong>kindUid</strong> — resolved automatically from the entity's
            classification.
          </P>
          <P>
            Parameter types: <Kw>uid</Kw> (entity UID), <Kw>number</Kw>{" "}
            (numeric),
            <Kw>string</Kw> (text). Both <Kw>uid</Kw> and <Kw>number</Kw> are
            coerced to numbers; everything else is passed as-is.
          </P>
        </Section>

        <Divider sx={{ mb: 3 }} />

        {/* Wiring */}
        <Section title="Method Wiring">
          <P>Methods are wired to kinds via relation facts:</P>
          <P>
            <Kw>Instance (2069)</Kw> — "instances of this kind can have this
            method." Dispatched when invoking on an individual classified as the
            kind.
          </P>
          <P>
            <Kw>Static (1727)</Kw> — "the kind itself has this method."
            Dispatched when invoking on the kind entity directly.
          </P>
          <P>
            Methods are inherited: if no method is found on the entity's direct
            kind, the supertype chain is walked (most-specific first).
          </P>
        </Section>
      </DialogContent>
    </Dialog>
  );
};
