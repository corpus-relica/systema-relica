import React from "react";
import { EntityRefList, NamedRef } from "../shared/EntityRefList";
import {
  InformationStatus,
  InformationStatusSection,
  statusText,
} from "../shared/InformationStatus";
import type { Uid } from "@relica/types";

/** A version in a version tree: its status and what it is a next version of. */
interface VersionNode extends NamedRef {
  status: InformationStatus | null;
  next_of: NamedRef[];
}

interface ValueInformationProps {
  uid?: Uid;
  status?: InformationStatus | null;
  versions?: VersionNode[];
  current_versions?: NamedRef[];
  includes?: NamedRef[];
  included_in?: NamedRef[];
  about?: NamedRef[];
  carriers?: NamedRef[];
  output_of?: NamedRef[];
  input_to?: NamedRef[];
  possessed_by?: NamedRef[];
  [key: string]: unknown;
}

/**
 * What a value says as a piece of information (#1121, #1186), each section
 * only when it has something: its status; the version tree it belongs to,
 * oldest first, each version marked current when nothing is a next version
 * of it (a branch has several), with its status and what it is a next
 * version of; the pieces it includes and what includes it (5630); what it
 * is about and what carries it (#1233); what it is an output or input of,
 * and what it is an aspect of.
 */
const ValueInformation: React.FC<ValueInformationProps> = ({
  uid,
  status,
  versions,
  current_versions,
  includes,
  included_in,
  about,
  carriers,
  output_of,
  input_to,
  possessed_by,
}) => {
  const current = new Set((current_versions ?? []).map((v) => v.uid));
  return (
    <>
      <InformationStatusSection status={status} hideWhenNone />
      <EntityRefList
        title="Versions"
        refs={versions}
        hideWhenEmpty
        suffix={(ref) => {
          const version = ref as VersionNode;
          const parts = [
            version.uid === uid ? "this one" : null,
            current.has(version.uid) ? "current" : null,
            version.status ? statusText(version.status) : null,
            version.next_of?.length
              ? `after ${version.next_of.map((v) => v.name).join(", ")}`
              : null,
          ].filter(Boolean);
          return parts.length > 0 ? ` (${parts.join(", ")})` : null;
        }}
      />
      <EntityRefList title="Includes" refs={includes} hideWhenEmpty />
      <EntityRefList title="Included in" refs={included_in} hideWhenEmpty />
      <EntityRefList title="About" refs={about} hideWhenEmpty />
      <EntityRefList title="Carriers" refs={carriers} hideWhenEmpty />
      <EntityRefList title="Output of" refs={output_of} hideWhenEmpty />
      <EntityRefList title="Input to" refs={input_to} hideWhenEmpty />
      <EntityRefList title="Aspect of" refs={possessed_by} hideWhenEmpty />
    </>
  );
};

export default ValueInformation;
