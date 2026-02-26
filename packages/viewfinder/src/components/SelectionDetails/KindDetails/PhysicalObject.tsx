import React, { useState, useEffect } from "react";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import Stack from "@mui/material/Stack";
import Divider from "@mui/material/Divider";
import Chip from "@mui/material/Chip";
import List from "@mui/material/List";
import ListItem from "@mui/material/ListItem";
import Paper from "@mui/material/Paper";
import CircularProgress from "@mui/material/CircularProgress";
import { portalWs } from "../../../socket";
import { ClarityActions } from "@relica/websocket-contracts";

// Interface for role names from WebSocket
interface RoleName {
  uid: number;
  name: string;
}

// New type for the quadruple format [role_uid, role_name, kind_uid, kind_name]
type RoleQuadruple = [number, string, number, string];

interface PhysicalObjectKindDetailsProps {
  name?: string;
  uid?: string;
  possible_kinds_of_roles?: [Number];
  category?: string;
  definitions?: string[];
  [key: string]: any; // For other properties
}

// Helper to convert a role quadruple to a more readable structure
interface RoleInfo {
  roleUid: number;
  roleName: string;
  kindUid: number;
  kindName: string;
}

const PhysicalObjectKindDetails: React.FC<PhysicalObjectKindDetailsProps> = (
  props
) => {
  const {
    name,
    uid,
    category,
    definitions,
    possible_kinds_of_roles: possibleRoles = [],
  } = props;

  // State for role names
  const [roleNames, setRoleNames] = useState<RoleName[]>([]);
  const [loadingRoleNames, setLoadingRoleNames] = useState(false);
  const [roleNamesError, setRoleNamesError] = useState<string | null>(null);

  // Convert role names to RoleInfo format for display
  const allRoles: RoleInfo[] = React.useMemo(() => {
    return roleNames.map(
      (roleName): RoleInfo => ({
        roleUid: roleName.uid,
        roleName: roleName.name,
        kindUid: roleName.uid, // Use same UID for kind for now
        kindName: roleName.name, // Use role name as kind name for now
      })
    );
  }, [roleNames]);

  // Group roles by kind_uid for zebra striping
  const rolesByKind = React.useMemo(() => {
    const result: Record<number, boolean> = {};
    let currentKind: number | null = null;
    let isEven = false;

    allRoles.forEach((role) => {
      if (currentKind !== role.kindUid) {
        currentKind = role.kindUid;
        isEven = !isEven;
      }
      result[role.roleUid] = isEven;
    });

    return result;
  }, [allRoles]);

  // Fetch role names when possible_kinds_of_roles changes
  useEffect(() => {
    if (!possibleRoles?.length) {
      setRoleNames([]);
      return;
    }

    const fetchRoleNames = async () => {
      setLoadingRoleNames(true);
      setRoleNamesError(null);

      try {
        const roleUIDs = possibleRoles as number[];

        // Use batch endpoint for multiple roles
        if (roleUIDs.length > 1) {
          const response = await portalWs.sendRequest(
            ClarityActions.NAME_GET_BATCH,
            {
              uids: roleUIDs,
            }
          );

          console.log(
            "############################## Batch role names response:",
            response
          );
          if (response?.names) {
            setRoleNames(response.names);
          } else {
            throw new Error("Failed to fetch role names");
          }
        } else {
          // Use single endpoint for one role
          const response = await portalWs.sendRequest(ClarityActions.NAME_GET, {
            uid: roleUIDs[0],
          });

          if (response?.uid && response?.name) {
            setRoleNames([
              {
                uid: response.uid,
                name: response.name,
              },
            ]);
          } else {
            throw new Error("Failed to fetch role name");
          }
        }
      } catch (error) {
        console.error("Error fetching role names:", error);
        setRoleNamesError(
          error instanceof Error ? error.message : "Unknown error"
        );

        // Fallback to showing UIDs
        setRoleNames(
          possibleRoles.map((uid) => ({
            uid: uid as number,
            name: `Entity ${uid}`,
          }))
        );
      } finally {
        setLoadingRoleNames(false);
      }
    };

    fetchRoleNames();
  }, [possibleRoles]);

  return (
    <Stack spacing={1} sx={{ p: 1 }}>
      <Box>
        <Typography variant="h6" component="h2">
          {name || "Physical Object"}
        </Typography>
        <Typography variant="body2" color="text.secondary">
          {category || "physical object"}
        </Typography>
      </Box>

      {definitions && definitions.length > 0 && (
        <Box>
          <Typography variant="subtitle2" fontWeight="bold">
            Definitions:
          </Typography>
          {definitions.map((def, index) => (
            <Typography key={index} variant="body2" fontSize="0.75rem">
              {def}
            </Typography>
          ))}
        </Box>
      )}

      <Divider />

      <Box>
        <Typography variant="subtitle2" fontWeight="bold">
          Possible Kinds of Roles ({possibleRoles.length})
        </Typography>

        <Paper
          variant="outlined"
          sx={{
            mt: 0.5,
            maxHeight: 200,
            overflow: "auto",
            position: "relative",
          }}
        >
          {loadingRoleNames ? (
            <Box
              sx={{
                p: 2,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <CircularProgress size={16} sx={{ mr: 1 }} />
              <Typography color="text.secondary" fontSize="0.75rem">
                Loading role names...
              </Typography>
            </Box>
          ) : roleNamesError ? (
            <Box sx={{ p: 1 }}>
              <Typography color="error" fontSize="0.75rem" sx={{ mb: 0.5 }}>
                Error loading role names: {roleNamesError}
              </Typography>
              <Typography color="text.secondary" fontSize="0.7rem">
                Showing UIDs as fallback
              </Typography>
            </Box>
          ) : allRoles.length === 0 ? (
            <Typography color="text.secondary" sx={{ p: 1 }} fontSize="0.75rem">
              No role information available
            </Typography>
          ) : (
            <List dense disablePadding sx={{ p: 0 }}>
              <ListItem
                sx={{
                  py: 0.25,
                  px: 1,
                  bgcolor: "background.paper",
                  borderBottom: "1px solid",
                  borderColor: "divider",
                  position: "sticky",
                  top: 0,
                  zIndex: 1,
                  boxShadow: "0 1px 2px rgba(0,0,0,0.1)",
                }}
              >
                <Box
                  sx={{
                    display: "grid",
                    width: "100%",
                    gridTemplateColumns: "45px 1fr 20px 45px 1fr",
                    alignItems: "center",
                    gap: 0.5,
                    fontSize: "0.7rem",
                    fontWeight: "bold",
                    color: "text.secondary",
                  }}
                >
                  <Box>UID</Box>
                  <Box>Role</Box>
                  <Box></Box>
                  <Box>UID</Box>
                  <Box>Kind</Box>
                </Box>
              </ListItem>

              {allRoles.map((role, index) => {
                const isEvenGroup = rolesByKind[role.roleUid];

                // console.log("ROLE:", role, "isEvenGroup:", isEvenGroup);

                return (
                  <ListItem
                    key={index}
                    disablePadding
                    sx={{
                      py: 0.25,
                      px: 1,
                      bgcolor: isEvenGroup
                        ? "action.hover"
                        : "background.paper",
                      borderBottom:
                        index < allRoles.length - 1 ? "1px solid" : "none",
                      borderColor: "divider",
                      "&:hover": { bgcolor: "action.selected" },
                    }}
                  >
                    <Box
                      sx={{
                        display: "grid",
                        width: "100%",
                        gridTemplateColumns: "45px 1fr 20px 45px 1fr",
                        alignItems: "center",
                        gap: 0.5,
                      }}
                    >
                      <Chip
                        size="small"
                        label={role.roleUid}
                        color="primary"
                        variant="outlined"
                        sx={{
                          height: "18px",
                          "& .MuiChip-label": {
                            px: 0.5,
                            fontSize: "0.65rem",
                          },
                        }}
                      />
                      <Typography
                        variant="body2"
                        component="span"
                        fontWeight="medium"
                        noWrap
                        title={role.roleName}
                        sx={{ fontSize: "0.75rem" }}
                      >
                        {role.roleName}
                      </Typography>
                      <Typography
                        variant="body2"
                        component="span"
                        color="text.secondary"
                        align="center"
                        sx={{ fontSize: "0.7rem" }}
                      >
                        as
                      </Typography>
                      <Chip
                        size="small"
                        label={role.kindUid}
                        color="secondary"
                        variant="outlined"
                        sx={{
                          height: "18px",
                          "& .MuiChip-label": {
                            px: 0.5,
                            fontSize: "0.65rem",
                          },
                        }}
                      />
                      <Typography
                        variant="body2"
                        component="span"
                        noWrap
                        title={role.kindName}
                        sx={{ fontSize: "0.75rem" }}
                      >
                        {role.kindName}
                      </Typography>
                    </Box>
                  </ListItem>
                );
              })}
            </List>
          )}
        </Paper>
      </Box>
    </Stack>
  );
};

export default PhysicalObjectKindDetails;
