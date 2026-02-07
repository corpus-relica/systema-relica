import React, { useState } from 'react';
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
} from '@mui/material';
import { useLogin, useNotify } from 'react-admin';
import { Navigate } from 'react-router-dom';

const LoginContainer = styled(Container)(({ theme }) => ({
  minHeight: '100vh',
  display: 'flex',
  flexDirection: 'column',
  justifyContent: 'center',
  padding: theme.spacing(3),
  background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
}));

const LoginPaper = styled(Paper)(({ theme }) => ({
  padding: theme.spacing(4),
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  background: 'rgba(255, 255, 255, 0.95)',
  backdropFilter: 'blur(10px)',
  borderRadius: theme.spacing(2),
  boxShadow: '0 8px 32px rgba(0, 0, 0, 0.1)',
}));

const LoginForm = styled('form')(({ theme }) => ({
  width: '100%',
  marginTop: theme.spacing(1),
}));

const SubmitButton = styled(Button)(({ theme }) => ({
  margin: theme.spacing(3, 0, 2),
  padding: theme.spacing(1.5),
  fontSize: '1.1rem',
  background: 'linear-gradient(45deg, #2196F3 30%, #21CBF3 90%)',
  color: '#fff',
  fontWeight: 'bold',
  '&:hover': {
    background: 'linear-gradient(45deg, #1976D2 30%, #0097A7 90%)',
  },
  '&:disabled': {
    background: theme.palette.grey[400],
    color: theme.palette.grey[100],
  },
}));

const Login: React.FC = () => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  
  const login = useLogin();
  const notify = useNotify();

  // Check if user is already authenticated
  const token = localStorage.getItem('access_token');
  if (token) {
    return <Navigate to="/" replace />;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setError('');

    try {
      await login({ username, password });
      notify('Welcome to Systema Relica!', { type: 'success' });
    } catch (error: any) {
      console.error('Login failed:', error);
      setError(error?.message || 'Login failed. Please check your credentials and try again.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <LoginContainer maxWidth="sm">
      <LoginPaper elevation={10}>
        <Typography
          component="h1"
          variant="h3"
          sx={{
            mb: 1,
            fontWeight: 'bold',
            color: '#1a1a1a',
          }}
        >
          🌟 Systema Relica
        </Typography>
        
        <Typography variant="h6" sx={{ mb: 3, color: '#666' }}>
          Knowledge Management Platform
        </Typography>

        <LoginForm onSubmit={handleSubmit}>
          {error && (
            <Alert severity="error" sx={{ mb: 2 }}>
              {error}
            </Alert>
          )}

          <TextField
            variant="outlined"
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
              '& .MuiInputLabel-root': {
                color: '#666',
                '&.Mui-focused': {
                  color: '#764ba2',
                },
              },
              '& .MuiOutlinedInput-root': {
                '& input': {
                  color: '#1a1a1a',
                },
                '&:hover fieldset': {
                  borderColor: '#667eea',
                },
                '&.Mui-focused fieldset': {
                  borderColor: '#764ba2',
                },
              },
            }}
          />
          
          <TextField
            variant="outlined"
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
              '& .MuiInputLabel-root': {
                color: '#666',
                '&.Mui-focused': {
                  color: '#764ba2',
                },
              },
              '& .MuiOutlinedInput-root': {
                '& input': {
                  color: '#1a1a1a',
                },
                '&:hover fieldset': {
                  borderColor: '#667eea',
                },
                '&.Mui-focused fieldset': {
                  borderColor: '#764ba2',
                },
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
                sx={{
                  color: '#666',
                  '&.Mui-checked': {
                    color: '#764ba2',
                  },
                }}
              />
            }
            label="Remember me"
            sx={{ 
              mt: 1,
              '& .MuiFormControlLabel-label': {
                color: '#666',
              },
            }}
          />
          
          <SubmitButton
            type="submit"
            fullWidth
            variant="contained"
            disabled={isLoading || !username || !password}
          >
            {isLoading ? (
              <CircularProgress size={24} color="inherit" />
            ) : (
              '🚀 Sign In'
            )}
          </SubmitButton>

          <Box sx={{ mt: 2, textAlign: 'center' }}>
            <Typography variant="body2" sx={{ color: '#666' }}>
              Welcome back! Please sign in to continue.
            </Typography>
          </Box>
        </LoginForm>
      </LoginPaper>
    </LoginContainer>
  );
};

export default Login;