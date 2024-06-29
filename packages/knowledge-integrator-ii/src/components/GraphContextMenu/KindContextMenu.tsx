import React, {
  useRef,
  useEffect,
  useContext,
  useState,
  useCallback,
} from "react";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import Divider from "@mui/material/Divider";

import { sockSendCC } from "../../socket";

const SH = "SH";
const SHOW_CLASSIFIED = "show classified";
const SHOW_ALL = "show 'all'";
const SHOW_SUBTYPES = "show subtypes";
const SHOW_SUBTYPES_CONE = "show subtypes cone";
const REM_THIS = "rem this";
const REM_SUBTYPES_R = "rem subtypes(r)";
const DELETE_THIS = "delete this!";

interface KindContextMenuProps {
  uid: number;
  open: boolean;
  handleClose: () => void;
  x: number;
  y: number;
  // uid: number;
  // type: string;
}

// const handleItemClick = (e) => {
// };

const KindContextMenu: React.FC<KindContextMenuProps> = (props) => {
  const { uid, open, handleClose, x, y } = props;

  const handleItemClick = useCallback(
    (e) => {
      const value = e.currentTarget.getAttribute("value");
      console.log(`Clicked item with value: ${value}`);
      switch (value) {
        case SH:
          sockSendCC("user", "getSpecializationHierarchy", { uid });
          handleClose();
          break;
        case SHOW_CLASSIFIED:
          // queryClassified();
          break;
        case SHOW_ALL:
          sockSendCC("user", "getAllRelatedFacts", { uid });
          handleClose();
          // queryOmni();
          break;
        case SHOW_SUBTYPES:
          // querySubtypes();
          break;
        case SHOW_SUBTYPES_CONE:
          // querySubtypesCone();
          break;
        case REM_THIS:
          // removeEntity();
          break;
        case REM_SUBTYPES_R:
          // removeEntitySubtypesRecursive();
          break;
        case DELETE_THIS:
          // setUidToDelete(uid);
          // setWarnIsOpen(true);
          break;

        default:
          console.log("DEFAULT");
          break;
      }
    },
    [uid]
  );

  const menuItemClassName = ({ hover }) =>
    hover ? "my-menuitem-hover" : "my-menuitem";

  console.log("KIND CONTEXT MENU ?????", open);
  return (
    <Menu
      open={open}
      onClose={handleClose}
      anchorReference="anchorPosition"
      anchorPosition={{ top: y, left: x }}
      MenuListProps={{
        "aria-labelledby": "basic-button",
        style: { pointerEvents: "auto" },
      }}
      PaperProps={{
        style: { pointerEvents: "auto" },
      }}
      BackdropProps={{
        style: { pointerEvents: "none" },
      }}
      style={{ pointerEvents: "none" }}
    >
      <MenuItem value="SH" onClick={handleItemClick}>
        SH
      </MenuItem>
      <MenuItem value={SHOW_CLASSIFIED} disabled>
        show classified
      </MenuItem>
      <MenuItem value={SHOW_ALL} onClick={handleItemClick}>
        show 'all'
      </MenuItem>
      <MenuItem value={SHOW_SUBTYPES}>show subtypes</MenuItem>
      <MenuItem value={SHOW_SUBTYPES_CONE}>show subtypes cone</MenuItem>
      <Divider />
      <MenuItem value={REM_THIS}>rem this</MenuItem>
      <MenuItem value={REM_SUBTYPES_R}>rem subtypes(r)</MenuItem>
      <Divider />
      <MenuItem value={DELETE_THIS} className={menuItemClassName}>
        delete this!
      </MenuItem>
    </Menu>
  );
};

export default KindContextMenu;
