import React from "react";
import { EntityRefList, NamedRef } from "../shared/EntityRefList";

interface KindValuesProps {
  nature?: string;
  values?: NamedRef[];
  values_total?: number;
  value_of?: NamedRef[];
  versions?: NamedRef[];
  version_of?: NamedRef[];
  valuesTitle: string;
}

/**
 * A kind's values (the first 25, then "and N more"), and, for a value, what
 * it is a value of (#1156). A value with no values of its own doesn't list
 * an empty "Values" section. A value's versions and what it is a version of
 * (1393), when it has any: the library's standards and their editions.
 */
const KindValues: React.FC<KindValuesProps> = ({
  nature,
  values,
  values_total,
  value_of,
  versions,
  version_of,
  valuesTitle,
}) => {
  const isValue = nature === "qualification";
  return (
    <>
      {value_of && value_of.length > 0 && (
        <EntityRefList title="Value of" refs={value_of} />
      )}
      {version_of && version_of.length > 0 && (
        <EntityRefList title="Version of" refs={version_of} />
      )}
      {versions && versions.length > 0 && (
        <EntityRefList title="Versions" refs={versions} />
      )}
      {(!isValue || (values_total ?? 0) > 0) && (
        <EntityRefList title={valuesTitle} refs={values} total={values_total} />
      )}
    </>
  );
};

export default KindValues;
