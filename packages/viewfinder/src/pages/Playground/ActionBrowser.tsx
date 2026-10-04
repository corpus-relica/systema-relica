import React, { useState } from "react";
import {
  Box,
  Collapse,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  TextField,
  Typography,
} from "@mui/material";
import ExpandLess from "@mui/icons-material/ExpandLess";
import ExpandMore from "@mui/icons-material/ExpandMore";
import WarningAmberIcon from "@mui/icons-material/WarningAmber";
import { ACTION_GROUPS, type ActionDef } from "./actionCatalog";

interface Props {
  selectedAction: ActionDef | null;
  onSelectAction: (action: ActionDef) => void;
}

const ActionBrowser: React.FC<Props> = ({ selectedAction, onSelectAction }) => {
  const [filter, setFilter] = useState("");
  const [openGroups, setOpenGroups] = useState<Set<string>>(
    new Set(["Environment", "Query & Search"]),
  );

  const toggleGroup = (name: string) => {
    setOpenGroups((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  };

  const lowerFilter = filter.toLowerCase();

  return (
    <Box
      sx={{
        display: "flex",
        flexDirection: "column",
        height: "100%",
        overflow: "hidden",
      }}
    >
      <Box sx={{ p: 1 }}>
        <TextField
          size="small"
          fullWidth
          placeholder="Filter actions..."
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          sx={{ "& input": { fontSize: 13 } }}
        />
      </Box>

      <List
        dense
        disablePadding
        sx={{ flex: 1, overflowY: "auto", overflowX: "hidden" }}
      >
        {ACTION_GROUPS.map((group) => {
          const filtered = group.actions.filter(
            (a) =>
              !lowerFilter ||
              a.topic.toLowerCase().includes(lowerFilter) ||
              a.id.toLowerCase().includes(lowerFilter) ||
              a.description.toLowerCase().includes(lowerFilter),
          );
          if (filtered.length === 0) return null;

          const isOpen = openGroups.has(group.name) || lowerFilter.length > 0;

          return (
            <React.Fragment key={group.name}>
              <ListItemButton
                onClick={() => toggleGroup(group.name)}
                sx={{ py: 0.5 }}
              >
                <ListItemText
                  primary={
                    <Typography
                      variant="caption"
                      fontWeight={700}
                      textTransform="uppercase"
                      letterSpacing={0.5}
                    >
                      {group.name}
                    </Typography>
                  }
                  secondary={
                    <Typography
                      variant="caption"
                      color="text.disabled"
                      fontSize={10}
                    >
                      {group.service} ({filtered.length})
                    </Typography>
                  }
                />
                {isOpen ? (
                  <ExpandLess fontSize="small" />
                ) : (
                  <ExpandMore fontSize="small" />
                )}
              </ListItemButton>

              <Collapse in={isOpen} timeout="auto" unmountOnExit>
                <List dense disablePadding>
                  {filtered.map((action) => (
                    <ListItemButton
                      key={action.id}
                      selected={selectedAction?.id === action.id}
                      onClick={() => onSelectAction(action)}
                      sx={{ pl: 3, py: 0.25 }}
                    >
                      {action.dangerous && (
                        <ListItemIcon sx={{ minWidth: 24 }}>
                          <WarningAmberIcon
                            sx={{ fontSize: 14, color: "warning.main" }}
                          />
                        </ListItemIcon>
                      )}
                      <ListItemText
                        primary={
                          <Typography variant="body2" fontSize={12} noWrap>
                            {action.id}
                          </Typography>
                        }
                        secondary={
                          <Typography
                            variant="caption"
                            color="text.disabled"
                            fontSize={10}
                            noWrap
                            component="span"
                            display="block"
                          >
                            {action.topic}
                          </Typography>
                        }
                      />
                    </ListItemButton>
                  ))}
                </List>
              </Collapse>
            </React.Fragment>
          );
        })}
      </List>
    </Box>
  );
};

export default ActionBrowser;
