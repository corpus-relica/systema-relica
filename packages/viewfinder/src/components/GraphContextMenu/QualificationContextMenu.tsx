import React, { useCallback } from "react";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import Divider from "@mui/material/Divider";

import { portalSocket } from "../../socket";
import { PortalUserActions } from "@relica/websocket-contracts";
import { useStores } from "../../context/RootStoreContext";
import { useUnloadEntity } from "../../hooks/useUnloadEntity";
import type { Uid } from "@relica/types";

const LOAD_QUALIFIER = "load qualifier";
const LOAD_ALL_RELATED = "load all related";
const UNLOAD_THIS = "unload this";
const DELETE_THIS = "delete this!";

interface QualificationContextMenuProps {
  uid: Uid;
  open: boolean;
  handleClose: () => void;
  x: number;
  y: number;
  setUidToDelete: (uid: Uid) => void;
  setWarnIsOpen: (isOpen: boolean) => void;
}

const QualificationContextMenu: React.FC<QualificationContextMenuProps> = (
  props,
) => {
  const { uid, open, handleClose, x, y, setUidToDelete, setWarnIsOpen } = props;

  const rootStore = useStores();
  const { authStore } = rootStore;
  const { unloadEntity } = useUnloadEntity();

  const handleItemClick = useCallback(
    (e: React.MouseEvent<HTMLLIElement>) => {
      const value = e.currentTarget.getAttribute("value");
      const userId = authStore.userId;
      const environmentId = rootStore.environmentId;

      switch (value) {
        case LOAD_QUALIFIER:
          // Load all related facts — this pulls the 1726 fact which
          // connects this qualification to its parent conceptual aspect,
          // causing the aspect node to appear in the graph.
          portalSocket.send(PortalUserActions.LOAD_ALL_RELATED_FACTS, {
            userId,
            environmentId,
            uid,
          });
          handleClose();
          break;
        case LOAD_ALL_RELATED:
          portalSocket.send(PortalUserActions.LOAD_ALL_RELATED_FACTS, {
            userId,
            environmentId,
            uid,
          });
          handleClose();
          break;
        case UNLOAD_THIS:
          unloadEntity(uid);
          handleClose();
          break;
        case DELETE_THIS:
          setUidToDelete(uid);
          setWarnIsOpen(true);
          handleClose();
          break;
      }
    },
    [uid, handleClose, authStore.userId, rootStore.environmentId, unloadEntity],
  );

  return (
    <Menu
      open={open}
      onClose={handleClose}
      transitionDuration={0}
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
      <MenuItem disabled>
        <em>Qualification</em>
      </MenuItem>
      <Divider />
      <MenuItem value={LOAD_QUALIFIER} onClick={handleItemClick}>
        Load qualifier
      </MenuItem>
      <MenuItem value={LOAD_ALL_RELATED} onClick={handleItemClick}>
        Load all related
      </MenuItem>
      <Divider />
      <MenuItem value={UNLOAD_THIS} onClick={handleItemClick}>
        Unload this
      </MenuItem>
      <MenuItem value={DELETE_THIS} onClick={handleItemClick}>
        Delete this!
      </MenuItem>
    </Menu>
  );
};

export default QualificationContextMenu;
