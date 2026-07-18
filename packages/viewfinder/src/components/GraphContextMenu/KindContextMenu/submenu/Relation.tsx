import React from "react";
import MenuItem from "@mui/material/MenuItem";

interface KindContextRelationSubmenuProps {
  onShowUsages?: () => void;
}

const KindContextRelationSubmenu: React.FC<KindContextRelationSubmenuProps> = ({
  onShowUsages,
}) => {
  return (
    <>
      <MenuItem disabled>:: Relation ::</MenuItem>
      <MenuItem disabled>show required roles</MenuItem>
      <MenuItem onClick={onShowUsages}>show usages</MenuItem>
    </>
  );
};

export default KindContextRelationSubmenu;
