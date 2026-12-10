import React, { useEffect, useState } from "react";
import KindContextMenu from "./KindContextMenu";
import IndividualContextMenu from "./IndividualContextMenu";
import QualificationContextMenu from "./QualificationContextMenu";
import StageContextMenu from "./StageContextMenu";
import FactContextMenu from "./FactContextMenu";
import ClassifiedDialogue from "./ClassifiedDialogue";
import SubtypesDialogue from "./SubtypesDialogue";
import DeleteEntityDialogue from "./DeleteEntityDialogue";
import DeleteFactDialogue from "./DeleteFactDialogue";
import { PortalUserActions } from "@relica/websocket-contracts";
import { portalSocket } from "../../socket";
import { getEntityType, getEntityCategory } from "../../RLCBaseClient";
import { useStores } from "../../context/RootStoreContext";

interface GraphContextMenuProps {
  open: boolean;
  handleClose: () => void;
  x: number;
  y: number;
  uid: Uid | null;
  type: string;
  relType?: Uid | null;
  setSearchUIOpen: (isOpen: boolean) => void;
}

import { useStore, useDataProvider } from "react-admin";
import type { Uid } from "@relica/types";

const GraphContextMenu: React.FC<GraphContextMenuProps> = (props) => {
  const dataProvider = useDataProvider();
  const rootStore = useStores();
  const { authStore } = rootStore;
  const { open, handleClose, x, y, uid, type, relType, setSearchUIOpen } =
    props;
  const [menu, setMenu] = useState<JSX.Element | null>(null);

  const [subtypesDialogueIsOpen, setSubtypesDialogueIsOpen] = useState(false);
  const [possibleSubtypes, setPossibleSubtypes] = useState([]);
  const [existingSubtypes, setExistingSubtypes] = useState([]);

  const [classifiedDialogueIsOpen, setClassifiedDialogueIsOpen] =
    useState(false);
  const [possibleClassified, setPossibleClassified] = useState([]);
  const [existingClassified, setExistingClassified] = useState([]);

  const [warnIsOpen, setWarnIsOpen] = useState(false);
  const [uidToDelete, setUidToDelete] = useState<Uid | null>(null);

  const [factWarnIsOpen, setFactWarnIsOpen] = useState(false);
  const [factUidToDelete, setFactUidToDelete] = useState<Uid | null>(null);

  useEffect(() => {
    const foo = async () => {
      if (uid) {
        if (type === "entity") {
          const kind = await getEntityType(uid);
          const category = await getEntityCategory(uid);

          // this isn't even a bad idea...
          // the model will have been computed and loaded by clarity
          // before here...re-implment when clarity is ready.
          // const result = await dataProvider.getOne("env/", {
          //   uid: uid,
          // });
          // const model = result.data;
          if (kind === "kind") {
            // console.log("KIND CONTEXT MENU", model);
            setMenu(
              <KindContextMenu
                uid={uid}
                category={category}
                open={open}
                handleClose={handleClose}
                x={x}
                y={y}
                setSubtypesDialogueIsOpen={setSubtypesDialogueIsOpen}
                setPossibleSubtypes={setPossibleSubtypes}
                setExistingSubtypes={setExistingSubtypes}
                setClassifiedDialogueIsOpen={setClassifiedDialogueIsOpen}
                setPossibleClassified={setPossibleClassified}
                setExistingClassified={setExistingClassified}
                setUidToDelete={setUidToDelete}
                setWarnIsOpen={setWarnIsOpen}
              />,
            );
          } else if (kind === "individual") {
            console.log("KIND INDIVIDUAL MENU"); //, model);
            setMenu(
              <IndividualContextMenu
                uid={uid}
                category={category}
                open={open}
                handleClose={handleClose}
                x={x}
                y={y}
                setUidToDelete={setUidToDelete}
                setWarnIsOpen={setWarnIsOpen}
              />,
            );
          } else if (kind === "qualification") {
            setMenu(
              <QualificationContextMenu
                uid={uid}
                open={open}
                handleClose={handleClose}
                x={x}
                y={y}
                setUidToDelete={setUidToDelete}
                setWarnIsOpen={setWarnIsOpen}
              />,
            );
          } else {
            console.log("unknown model type: ", kind);
          }
        } else if (type === "fact") {
          setMenu(
            <FactContextMenu
              uid={uid}
              open={open}
              handleClose={handleClose}
              x={x}
              y={y}
              setUidToDelete={setFactUidToDelete}
              setWarnIsOpen={setFactWarnIsOpen}
              relType={relType ?? null}
            />,
          );
        }
      } else if (x !== null && y !== null) {
        setMenu(
          <StageContextMenu
            x={x}
            y={y}
            open={open}
            handleClose={handleClose}
            setSearchUIOpen={setSearchUIOpen}
          />,
        );
      }
    };

    foo();
  }, [uid, open]);

  return (
    <>
      {menu}

      {warnIsOpen && uidToDelete !== null && (
        <DeleteEntityDialogue
          uid={uidToDelete}
          handleClose={() => {
            setWarnIsOpen(false);
          }}
          handleOk={() => {
            setWarnIsOpen(false);
            const userId = authStore.userId;
            const environmentId = rootStore.environmentId;
            portalSocket.send(PortalUserActions.DELETE_ENTITY, {
              userId,
              environmentId,
              uid: uidToDelete,
            });
          }}
        />
      )}

      {factWarnIsOpen && factUidToDelete !== null && (
        <DeleteFactDialogue
          uid={factUidToDelete}
          handleClose={() => {
            setFactWarnIsOpen(false);
          }}
          handleOk={() => {
            setFactWarnIsOpen(false);
            const userId = authStore.userId;
            const environmentId = rootStore.environmentId;
            portalSocket.send(PortalUserActions.DELETE_FACT, {
              userId,
              environmentId,
              uid: factUidToDelete,
            });
          }}
        />
      )}

      {subtypesDialogueIsOpen && (
        <SubtypesDialogue
          uid={uid}
          subtypes={possibleSubtypes}
          existingSubtypes={existingSubtypes}
          handleClose={() => {
            setSubtypesDialogueIsOpen(false);
          }}
          handleOk={(selected: Uid[], notSelected: Uid[]) => {
            setSubtypesDialogueIsOpen(false);
            const userId = authStore.userId;
            const environmentId = rootStore.environmentId;
            if (selected.length > 0) {
              portalSocket.send(PortalUserActions.LOAD_ENTITIES, {
                userId,
                environmentId,
                uids: selected,
              });
            }
            if (notSelected.length > 0) {
              portalSocket.send(PortalUserActions.UNLOAD_ENTITIES, {
                userId,
                environmentId,
                uids: notSelected,
              });
            }
          }}
        />
      )}

      {classifiedDialogueIsOpen && (
        <ClassifiedDialogue
          uid={uid}
          classified={possibleClassified}
          existingSubtypes={existingClassified}
          handleClose={() => {
            setClassifiedDialogueIsOpen(false);
          }}
          handleOk={(selected: Uid[], notSelected: Uid[]) => {
            setClassifiedDialogueIsOpen(false);
            const userId = authStore.userId;
            const environmentId = rootStore.environmentId;
            if (selected.length > 0) {
              portalSocket.send(PortalUserActions.LOAD_ENTITIES, {
                userId,
                environmentId,
                uids: selected,
              });
            }
            if (notSelected.length > 0) {
              portalSocket.send(PortalUserActions.UNLOAD_ENTITIES, {
                userId,
                environmentId,
                uids: notSelected,
              });
            }
          }}
        />
      )}
    </>
  );
};

export default GraphContextMenu;
