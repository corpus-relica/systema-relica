import React, { useState, useEffect, useCallback } from "react";
import { Title } from "react-admin";
import { Box, Typography, CircularProgress } from "@mui/material";
import { useSearchParams } from "react-router-dom";
import { observer } from "mobx-react-lite";
import type {
  MethodDefinitionRecord,
  ParamDef,
} from "@relica/websocket-contracts";
import { BORDER_SUBTLE, TEXT_PLACEHOLDER } from "../../tokens";
import { useAllMethods } from "./hooks";
import { MethodList } from "./MethodList";
import { MethodAuthorForm } from "./MethodAuthorForm";
import { DryRunPanel } from "./DryRunPanel";
import { DeleteMethodDialog } from "./DeleteMethodDialog";
import { useStores } from "../../context/RootStoreContext";

type Mode = "view" | "create" | "edit";

const MethodWorkspace: React.FC = observer(() => {
  const [searchParams, setSearchParams] = useSearchParams();
  // Only admins may define, update or remove methods (#1326); everyone may
  // Test and Commit (run) them. The server refuses the rest anyway.
  const { authStore } = useStores();
  const canAuthor = authStore.isAdmin;
  const { data: methods = [], isLoading, refetch } = useAllMethods();

  const [mode, setMode] = useState<Mode>("view");
  const [selected, setSelected] = useState<MethodDefinitionRecord | null>(null);
  const [deleteTarget, setDeleteTarget] =
    useState<MethodDefinitionRecord | null>(null);
  const [liveDsl, setLiveDsl] = useState("");
  const [liveParams, setLiveParams] = useState<ParamDef[]>([]);

  useEffect(() => {
    const entityUid = searchParams.get("entityUid");
    if (entityUid && methods.length > 0) {
      // searchParams decodes what FactPanel encoded (pathUid): the UID as text.
      const match = methods.find((m) => m.entityUid === entityUid);
      if (match) {
        setSelected(match);
        setMode("edit");
        setSearchParams({}, { replace: true });
      }
    }
  }, [methods, searchParams]);

  const handleSelect = useCallback((method: MethodDefinitionRecord) => {
    setSelected(method);
    setMode("edit");
  }, []);

  const handleCreate = useCallback(() => {
    setSelected(null);
    setMode("create");
  }, []);

  const handleSuccess = useCallback(() => {
    refetch();
    setMode("view");
    setSelected(null);
  }, [refetch]);

  const handleCancel = useCallback(() => {
    setMode("view");
  }, []);

  const handleFormChange = useCallback(
    (state: { dsl: string; params: ParamDef[] }) => {
      setLiveDsl(state.dsl);
      setLiveParams(state.params);
    },
    [],
  );

  const handleDeleted = useCallback(() => {
    setDeleteTarget(null);
    if (selected?.entityUid === deleteTarget?.entityUid) {
      setSelected(null);
      setMode("view");
    }
    refetch();
  }, [selected, deleteTarget, refetch]);

  if (isLoading) {
    return (
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          height: "calc(100vh - 44px)",
        }}
      >
        <Title title="Methods" />
        <CircularProgress />
      </Box>
    );
  }

  return (
    <Box
      sx={{
        display: "flex",
        flexDirection: "column",
        height: "calc(100vh - 44px)",
        overflow: "hidden",
      }}
    >
      <Title title="Methods" />

      <Box sx={{ display: "flex", flex: 1, overflow: "hidden" }}>
        {/* Left: Method List */}
        <Box
          sx={{
            width: 320,
            minWidth: 260,
            borderRight: `1px solid ${BORDER_SUBTLE}`,
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
          }}
        >
          <MethodList
            methods={methods}
            selectedUid={selected?.entityUid ?? null}
            onSelect={handleSelect}
            onCreate={handleCreate}
            onDelete={setDeleteTarget}
            canAuthor={canAuthor}
          />
        </Box>

        {/* Center: Form or empty state */}
        <Box
          sx={{
            flex: 1,
            overflow: "hidden",
            borderRight: `1px solid ${BORDER_SUBTLE}`,
          }}
        >
          {mode === "create" && canAuthor ? (
            <MethodAuthorForm
              onSuccess={handleSuccess}
              onCancel={handleCancel}
              onFormChange={handleFormChange}
            />
          ) : mode === "edit" && selected ? (
            <MethodAuthorForm
              key={selected.entityUid}
              initialValues={selected}
              onSuccess={handleSuccess}
              onCancel={handleCancel}
              onFormChange={handleFormChange}
              canAuthor={canAuthor}
            />
          ) : (
            <Box
              sx={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                height: "100%",
              }}
            >
              <Typography sx={{ color: TEXT_PLACEHOLDER, fontSize: "0.9rem" }}>
                {canAuthor
                  ? "Select a method to edit, or create a new one"
                  : "Select a method to view and test it"}
              </Typography>
            </Box>
          )}
        </Box>

        {/* Right: Dry Run Panel */}
        <Box
          sx={{
            width: 360,
            minWidth: 300,
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
          }}
        >
          <DryRunPanel
            method={selected}
            liveDsl={liveDsl}
            liveParams={liveParams}
          />
        </Box>
      </Box>

      <DeleteMethodDialog
        method={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onDeleted={handleDeleted}
      />
    </Box>
  );
});

export default MethodWorkspace;
