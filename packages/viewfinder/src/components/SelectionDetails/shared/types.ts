// Shared TypeScript interfaces for selection detail panels
// Based on clarity2 semantic model types

import { SemanticModel } from "@relica/clarity2/src/types/semantic-models";
import type { Uid } from "@relica/types";

export interface PanelChromeProps {
  title: string | React.ReactNode;
  subtitle?: string;
  breadcrumb?: React.ReactNode;
  onClose?: () => void;
  actions?: React.ReactNode[];
  noPadding?: boolean;
  children: React.ReactNode;
}

export interface EntityBadgeProps {
  entity: {
    uid: Uid;
    name: string;
    nature: "kind" | "individual" | "qualification";
    category: string;
  };
  size?: "small" | "medium" | "large";
  showIcon?: boolean;
}

export interface UIDChipProps {
  uid: Uid;
  label?: string;
  copyable?: boolean;
}

export interface FactTripleProps {
  leftEntity: { uid: Uid; name: string };
  relation: { uid: Uid; name: string };
  rightEntity: { uid: Uid; name: string };
  /**
   * Played roles (#949). Rendered beneath the corresponding entity badge when
   * a uid or name is present; facts without role slots render unchanged.
   */
  leftRole?: { uid?: Uid | null; name?: string | null } | null;
  rightRole?: { uid?: Uid | null; name?: string | null } | null;
  factUid?: Uid;
  onEntityClick?: (uid: Uid) => void;
}

export interface CollectionChipsProps {
  collections: Array<{ uid: Uid; name: string }>;
  editable?: boolean;
  onAdd?: (collectionUid: Uid) => void;
  onRemove?: (collectionUid: Uid) => void;
}

export interface DefinitionDisplayProps {
  definitions: Array<{
    /** Null for a definition read from the model's text, with no fact. */
    fact_uid: Uid | null;
    partial_definition: string;
    full_definition: string;
  }>;
  editable?: boolean;
  onUpdate?: (factUid: Uid, partial: string, full: string) => void;
}

export interface ValidationIndicatorProps {
  status: "loading" | "success" | "error" | "warning";
  message?: string;
  tooltip?: string;
}

export interface PropertyListProps {
  properties: Array<{
    key: string;
    value: string | number | React.ReactNode;
    editable?: boolean;
    type?: "text" | "number" | "uid" | "list";
  }>;
  onPropertyUpdate?: (key: string, value: any) => void;
}

export interface RelatedFactsTableProps {
  facts: Array<{
    fact_uid: Uid;
    lh_object_uid: Uid;
    lh_object_name: string;
    rel_type_uid: Uid;
    rel_type_name: string;
    rh_object_uid: Uid;
    rh_object_name: string;
    collection_uid?: Uid | null;
    collection_name?: string;
  }>;
  sortable?: boolean;
  filterable?: boolean;
  onFactClick?: (factUid: Uid) => void;
  pageSize?: number;
}

// Base panel state interface
export interface PanelState {
  isLoading: boolean;
  error?: string;
  data?: SemanticModel;
}
