import React, { useState, useCallback, useRef, useEffect } from "react";
import {
  Dialog,
  DialogTitle,
  DialogContent,
  TextField,
  List,
  ListItemButton,
  ListItemText,
  Typography,
  CircularProgress,
  Box,
  InputAdornment,
} from "@mui/material";
import { Search as SearchIcon } from "@mui/icons-material";
import { portalSocket } from "../socket";
import { PortalUserActions } from "@relica/websocket-contracts";
import { useStores } from "../context/RootStoreContext";
import { isUid, type Uid } from "@relica/types";

export interface KindPickerDialogProps {
  open: boolean;
  onClose: () => void;
  onSelect: (uid: Uid, name: string) => void;
  title?: string;
}

export const KindPickerDialog: React.FC<KindPickerDialogProps> = ({
  open,
  onClose,
  onSelect,
  title = "Select Kind",
}) => {
  const rootStore = useStores();
  const [searchTerm, setSearchTerm] = useState("");
  const [results, setResults] = useState<Array<{ uid: Uid; name: string }>>([]);
  const [loading, setLoading] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => {
    if (!open) {
      setSearchTerm("");
      setResults([]);
    }
  }, [open]);

  const doSearch = useCallback(
    async (term: string) => {
      if (!term.trim() || term.trim().length < 2) {
        setResults([]);
        return;
      }
      setLoading(true);
      try {
        const response = await portalSocket.sendRequest(
          PortalUserActions.EXECUTE_SEARCH,
          {
            searchTerm: term.trim(),
            userId: rootStore.authStore.userId,
            environmentId: rootStore.environmentId,
          },
        );
        const items = Array.isArray(response)
          ? response
          : response?.data ?? response?.results ?? [];
        setResults(
          items
            .slice(0, 50)
            .map((r: any) => ({
              uid: r.uid ?? r.lh_object_uid ?? r.entity_uid,
              name: String(r.name ?? r.lh_object_name ?? r.entity_name ?? ""),
            }))
            .filter((r: { uid: unknown }): r is { uid: Uid; name: string } =>
              isUid(r.uid),
            ),
        );
      } catch {
        setResults([]);
      } finally {
        setLoading(false);
      }
    },
    [rootStore],
  );

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setSearchTerm(val);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => doSearch(val), 300);
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle sx={{ pb: 1 }}>{title}</DialogTitle>
      <DialogContent>
        <TextField
          autoFocus
          fullWidth
          size="small"
          placeholder="Search by name or UID..."
          value={searchTerm}
          onChange={handleChange}
          sx={{ mb: 1 }}
          InputProps={{
            startAdornment: (
              <InputAdornment position="start">
                <SearchIcon
                  sx={{ fontSize: "1.2rem", color: "rgba(255,255,255,0.4)" }}
                />
              </InputAdornment>
            ),
          }}
        />

        {loading && (
          <Box sx={{ display: "flex", justifyContent: "center", py: 2 }}>
            <CircularProgress size={24} />
          </Box>
        )}

        {!loading && results.length === 0 && searchTerm.length >= 2 && (
          <Typography
            sx={{
              py: 2,
              textAlign: "center",
              color: "rgba(255,255,255,0.4)",
              fontSize: "0.85rem",
            }}
          >
            No results
          </Typography>
        )}

        <List dense sx={{ maxHeight: 300, overflow: "auto" }}>
          {results.map((r) => (
            <ListItemButton
              key={r.uid}
              onClick={() => {
                onSelect(r.uid, r.name);
                onClose();
              }}
            >
              <ListItemText
                primary={r.name}
                secondary={`UID: ${r.uid}`}
                primaryTypographyProps={{ fontSize: "0.85rem" }}
                secondaryTypographyProps={{
                  fontSize: "0.7rem",
                  fontFamily: "monospace",
                }}
              />
            </ListItemButton>
          ))}
        </List>
      </DialogContent>
    </Dialog>
  );
};
