import React, { useState } from "react";
import {
  Box,
  Container,
  Paper,
  TextField,
  Button,
  Typography,
  Alert,
  styled,
  CircularProgress,
  Checkbox,
  FormControlLabel,
} from "@mui/material";
import { useLogin, useNotify } from "react-admin";
import { Navigate } from "react-router-dom";
import { FONT_MONO, ENTITY_COLORS, DARK } from "../../tokens";

const LoginContainer = styled(Container)({
  minHeight: "100vh",
  display: "flex",
  flexDirection: "column",
  justifyContent: "center",
  padding: 24,
  backgroundColor: DARK.bg,
});

const LoginPaper = styled(Paper)(({ theme }) => ({
  padding: theme.spacing(4, 5),
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  backgroundColor: DARK.surface2,
  border: `1px solid ${DARK.border}`,
  borderRadius: 8,
  backgroundImage: "none",
  maxWidth: 400,
  margin: "0 auto",
  width: "100%",
}));

const LoginForm = styled("form")(({ theme }) => ({
  width: "100%",
  marginTop: theme.spacing(2),
}));

const Login: React.FC = () => {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");

  const login = useLogin();
  const notify = useNotify();

  const token = localStorage.getItem("access_token");
  if (token) {
    return <Navigate to="/" replace />;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setError("");

    try {
      await login({ username, password });
      notify("Welcome to Systema Relica!", { type: "success" });
    } catch (error: any) {
      console.error("Login failed:", error);
      setError(
        error?.message ||
          "Login failed. Please check your credentials and try again.",
      );
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <LoginContainer maxWidth="sm">
      <LoginPaper elevation={0}>
        {/* Brand mark */}
        <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, mb: 1 }}>
          <Box sx={{ display: "flex", gap: "3px" }}>
            {Object.values(ENTITY_COLORS)
              .slice(0, 5)
              .map((c, i) => (
                <Box
                  key={i}
                  sx={{
                    width: 4,
                    height: 20,
                    backgroundColor: c,
                    borderRadius: "2px",
                    opacity: 0.85,
                  }}
                />
              ))}
          </Box>
          <Typography
            sx={{
              fontFamily: FONT_MONO,
              fontSize: "0.85rem",
              fontWeight: 500,
              letterSpacing: "0.1em",
              color: DARK.text,
            }}
          >
            RELICA
          </Typography>
        </Box>

        <Typography variant="body2" sx={{ mb: 3, color: DARK.textMuted }}>
          Semantic Knowledge Platform
        </Typography>

        <LoginForm onSubmit={handleSubmit}>
          {error && (
            <Alert severity="error" sx={{ mb: 2 }}>
              {error}
            </Alert>
          )}

          <TextField
            margin="normal"
            required
            fullWidth
            id="username"
            label="Username"
            name="username"
            autoComplete="username"
            autoFocus
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            disabled={isLoading}
            sx={{
              "& .MuiOutlinedInput-root": {
                backgroundColor: DARK.surface1,
              },
            }}
          />

          <TextField
            margin="normal"
            required
            fullWidth
            name="password"
            label="Password"
            type="password"
            id="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={isLoading}
            sx={{
              "& .MuiOutlinedInput-root": {
                backgroundColor: DARK.surface1,
              },
            }}
          />

          <FormControlLabel
            control={
              <Checkbox
                value="remember"
                color="primary"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                disabled={isLoading}
              />
            }
            label={
              <Typography variant="body2" sx={{ color: DARK.textSec }}>
                Remember me
              </Typography>
            }
            sx={{ mt: 1 }}
          />

          <Button
            type="submit"
            fullWidth
            variant="contained"
            disabled={isLoading || !username || !password}
            sx={{
              mt: 3,
              mb: 2,
              py: 1.25,
              fontSize: "0.8rem",
              fontWeight: 600,
            }}
          >
            {isLoading ? (
              <CircularProgress size={20} color="inherit" />
            ) : (
              "Sign In"
            )}
          </Button>

          <Typography
            variant="caption"
            sx={{
              display: "block",
              textAlign: "center",
              color: DARK.textMuted,
            }}
          >
            Welcome back. Sign in to continue.
          </Typography>
        </LoginForm>
      </LoginPaper>
    </LoginContainer>
  );
};

export default Login;
