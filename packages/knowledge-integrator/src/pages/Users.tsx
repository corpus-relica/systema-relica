import { useState, useEffect } from "react";
import Box from "@mui/material/Box";
import TextField from "@mui/material/TextField";
import {
  Card,
  CardContent,
  Typography,
  Alert,
  Snackbar,
  CircularProgress,
  Chip,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Paper,
  Checkbox,
  FormControlLabel,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogContentText,
  DialogActions,
  IconButton,
} from "@mui/material";
import { Title } from "react-admin";
import Button from "@mui/material/Button";
import AddIcon from "@mui/icons-material/Add";
import RefreshIcon from "@mui/icons-material/Refresh";
import DeleteIcon from "@mui/icons-material/Delete";

import { observer } from "mobx-react-lite";
import { useStores } from "../context/RootStoreContext";

interface UserRecord {
  id: number;
  username: string;
  email: string;
  first_name: string;
  last_name: string;
  is_admin: boolean;
  is_active: boolean;
  created_at: string;
}

const PORTAL_URL =
  import.meta.env.VITE_PORTAL_API_URL || "http://localhost:2204";

const Users = observer(() => {
  const { authStore } = useStores();

  // User list state
  const [users, setUsers] = useState<UserRecord[]>([]);
  const [isLoadingUsers, setIsLoadingUsers] = useState(false);

  // Create user form state
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [isAdmin, setIsAdmin] = useState(false);
  const [isCreating, setIsCreating] = useState(false);

  // Delete confirmation state
  const [deleteTarget, setDeleteTarget] = useState<UserRecord | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Snackbar state
  const [snackbarOpen, setSnackbarOpen] = useState(false);
  const [snackbarMessage, setSnackbarMessage] = useState("");
  const [snackbarSeverity, setSnackbarSeverity] = useState<"success" | "error">(
    "success"
  );

  const showSnackbar = (message: string, severity: "success" | "error") => {
    setSnackbarMessage(message);
    setSnackbarSeverity(severity);
    setSnackbarOpen(true);
  };

  const loadUsers = async () => {
    if (!authStore.token) return;

    setIsLoadingUsers(true);
    try {
      const response = await fetch(`${PORTAL_URL}/admin/users`, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${authStore.token}`,
          "Content-Type": "application/json",
        },
      });

      if (response.ok) {
        const data = await response.json();
        setUsers(data);
      } else if (response.status === 403) {
        showSnackbar("Administrator access required", "error");
      } else {
        showSnackbar("Failed to load users", "error");
      }
    } catch (error) {
      showSnackbar("Error loading users", "error");
    } finally {
      setIsLoadingUsers(false);
    }
  };

  useEffect(() => {
    if (authStore.isAdmin) {
      loadUsers();
    }
  }, []);

  const handleCreateUser = async () => {
    if (!authStore.token) {
      showSnackbar("Authentication required. Please log in again.", "error");
      return;
    }

    if (!username.trim() || !email.trim() || !password.trim()) {
      showSnackbar("Username, email, and password are required", "error");
      return;
    }

    setIsCreating(true);
    try {
      const response = await fetch(`${PORTAL_URL}/admin/users`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${authStore.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          username: username.trim(),
          email: email.trim(),
          password: password.trim(),
          first_name: firstName.trim(),
          last_name: lastName.trim(),
          is_admin: isAdmin,
        }),
      });

      if (response.ok) {
        showSnackbar("User created successfully", "success");
        // Clear form
        setUsername("");
        setEmail("");
        setPassword("");
        setFirstName("");
        setLastName("");
        setIsAdmin(false);
        // Refresh user list
        await loadUsers();
      } else if (response.status === 403) {
        showSnackbar("Administrator access required", "error");
      } else {
        const errorData = await response.json().catch(() => null);
        const errorMsg =
          errorData?.message || `Failed to create user (${response.status})`;
        showSnackbar(errorMsg, "error");
      }
    } catch (error) {
      showSnackbar(
        `Error creating user: ${error instanceof Error ? error.message : "Unknown error"}`,
        "error"
      );
    } finally {
      setIsCreating(false);
    }
  };

  const handleDeleteUser = async () => {
    if (!authStore.token || !deleteTarget) return;

    setIsDeleting(true);
    try {
      const response = await fetch(
        `${PORTAL_URL}/admin/users/${deleteTarget.id}`,
        {
          method: "DELETE",
          headers: {
            Authorization: `Bearer ${authStore.token}`,
            "Content-Type": "application/json",
          },
        }
      );

      if (response.ok) {
        showSnackbar(`User "${deleteTarget.username}" deleted`, "success");
        await loadUsers();
      } else if (response.status === 403) {
        showSnackbar("Administrator access required", "error");
      } else {
        const errorData = await response.json().catch(() => null);
        showSnackbar(
          errorData?.message || `Failed to delete user (${response.status})`,
          "error"
        );
      }
    } catch (error) {
      showSnackbar("Error deleting user", "error");
    } finally {
      setIsDeleting(false);
      setDeleteTarget(null);
    }
  };

  if (!authStore.isAdmin) {
    return (
      <Box>
        <Title title="Users" />
        <Alert severity="warning" sx={{ mt: 2 }}>
          Administrator access required to manage users.
        </Alert>
      </Box>
    );
  }

  return (
    <Box>
      <Title title="Users" />

      {/* User List */}
      <Card sx={{ mb: 3 }}>
        <CardContent>
          <Box
            display="flex"
            justifyContent="space-between"
            alignItems="center"
            mb={2}
          >
            <Typography variant="h6">User List</Typography>
            <Button
              variant="outlined"
              startIcon={<RefreshIcon />}
              onClick={loadUsers}
              disabled={isLoadingUsers}
              size="small"
            >
              Refresh
            </Button>
          </Box>

          {isLoadingUsers ? (
            <Box display="flex" justifyContent="center" p={2}>
              <CircularProgress />
            </Box>
          ) : users.length === 0 ? (
            <Alert severity="info">No users found.</Alert>
          ) : (
            <TableContainer component={Paper} variant="outlined">
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Username</TableCell>
                    <TableCell>Email</TableCell>
                    <TableCell>Name</TableCell>
                    <TableCell>Admin</TableCell>
                    <TableCell>Created</TableCell>
                    <TableCell>Actions</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {users.map((user) => (
                    <TableRow key={user.id}>
                      <TableCell>{user.username}</TableCell>
                      <TableCell>{user.email}</TableCell>
                      <TableCell>
                        {[user.first_name, user.last_name]
                          .filter(Boolean)
                          .join(" ") || "—"}
                      </TableCell>
                      <TableCell>
                        {user.is_admin ? (
                          <Chip label="Admin" color="primary" size="small" />
                        ) : (
                          <Chip label="User" variant="outlined" size="small" />
                        )}
                      </TableCell>
                      <TableCell>
                        {user.created_at
                          ? new Date(user.created_at).toLocaleDateString()
                          : "—"}
                      </TableCell>
                      <TableCell>
                        <IconButton
                          size="small"
                          color="error"
                          onClick={() => setDeleteTarget(user)}
                          disabled={String(user.id) === String(authStore.user?.id)}
                          title={
                            String(user.id) === String(authStore.user?.id)
                              ? "Cannot delete your own account"
                              : "Delete user"
                          }
                        >
                          <DeleteIcon fontSize="small" />
                        </IconButton>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </CardContent>
      </Card>

      {/* Create User Form */}
      <Card sx={{ mb: 3 }}>
        <CardContent>
          <Typography variant="h6" gutterBottom>
            Create User
          </Typography>
          <Box display="flex" flexDirection="column" width="50%" gap={1}>
            <TextField
              label="Username"
              variant="outlined"
              size="small"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
            <TextField
              label="Email"
              variant="outlined"
              size="small"
              required
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <TextField
              label="Password"
              variant="outlined"
              size="small"
              required
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <TextField
              label="First Name"
              variant="outlined"
              size="small"
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
            />
            <TextField
              label="Last Name"
              variant="outlined"
              size="small"
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
            />
            <FormControlLabel
              control={
                <Checkbox
                  checked={isAdmin}
                  onChange={(e) => setIsAdmin(e.target.checked)}
                />
              }
              label="Administrator"
            />
            <Button
              variant="contained"
              color="primary"
              startIcon={
                isCreating ? <CircularProgress size={20} /> : <AddIcon />
              }
              onClick={handleCreateUser}
              disabled={
                isCreating || !username.trim() || !email.trim() || !password.trim()
              }
              sx={{ mt: 1, alignSelf: "flex-start" }}
            >
              {isCreating ? "Creating..." : "Create User"}
            </Button>
          </Box>
        </CardContent>
      </Card>

      {/* Delete Confirmation Dialog */}
      <Dialog open={!!deleteTarget} onClose={() => setDeleteTarget(null)}>
        <DialogTitle>Delete User</DialogTitle>
        <DialogContent>
          <DialogContentText>
            Are you sure you want to delete user "{deleteTarget?.username}"? This
            action cannot be undone.
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDeleteTarget(null)} disabled={isDeleting}>
            Cancel
          </Button>
          <Button
            onClick={handleDeleteUser}
            color="error"
            variant="contained"
            disabled={isDeleting}
          >
            {isDeleting ? "Deleting..." : "Delete"}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Snackbar */}
      <Snackbar
        open={snackbarOpen}
        autoHideDuration={6000}
        onClose={() => setSnackbarOpen(false)}
      >
        <Alert
          onClose={() => setSnackbarOpen(false)}
          severity={snackbarSeverity}
        >
          {snackbarMessage}
        </Alert>
      </Snackbar>
    </Box>
  );
});

export default Users;
