import React, { useState, useMemo } from 'react';
import {
  Box,
  TextField,
  Typography,
  List,
  ListItemButton,
  ListItemText,
  Chip,
  IconButton,
  InputAdornment,
  ToggleButtonGroup,
  ToggleButton,
} from '@mui/material';
import {
  Search as SearchIcon,
  Delete as DeleteIcon,
  Add as AddIcon,
} from '@mui/icons-material';
import type { MethodDefinitionRecord } from '@relica/websocket-contracts';

export interface MethodListProps {
  methods: MethodDefinitionRecord[];
  selectedUid: number | null;
  onSelect: (method: MethodDefinitionRecord) => void;
  onCreate: () => void;
  onDelete: (method: MethodDefinitionRecord) => void;
}

export const MethodList: React.FC<MethodListProps> = ({
  methods,
  selectedUid,
  onSelect,
  onCreate,
  onDelete,
}) => {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'domain' | 'system'>('all');

  const filtered = useMemo(() => {
    let list = methods;
    if (filter === 'domain') list = list.filter((m) => !m.isSystem);
    if (filter === 'system') list = list.filter((m) => m.isSystem);
    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter(
        (m) =>
          m.name.toLowerCase().includes(q) ||
          m.kindName.toLowerCase().includes(q),
      );
    }
    return list;
  }, [methods, filter, search]);

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
      {/* Header */}
      <Box sx={{ p: 1.5, borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1 }}>
          <Typography sx={{ fontSize: '0.85rem', fontWeight: 600 }}>Methods</Typography>
          <IconButton size="small" onClick={onCreate} title="New method">
            <AddIcon sx={{ fontSize: '1rem' }} />
          </IconButton>
        </Box>

        <TextField
          size="small"
          fullWidth
          placeholder="Search..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          sx={{ mb: 1 }}
          InputProps={{
            startAdornment: (
              <InputAdornment position="start">
                <SearchIcon sx={{ fontSize: '0.9rem', color: 'rgba(255,255,255,0.3)' }} />
              </InputAdornment>
            ),
            sx: { fontSize: '0.8rem' },
          }}
        />

        <ToggleButtonGroup
          size="small"
          exclusive
          value={filter}
          onChange={(_, v) => v && setFilter(v)}
          sx={{ '& .MuiToggleButton-root': { fontSize: '0.65rem', py: 0.25, textTransform: 'none' } }}
        >
          <ToggleButton value="all">All</ToggleButton>
          <ToggleButton value="domain">Domain</ToggleButton>
          <ToggleButton value="system">System</ToggleButton>
        </ToggleButtonGroup>
      </Box>

      {/* List */}
      <List dense sx={{ flex: 1, overflow: 'auto', py: 0 }}>
        {filtered.map((m) => (
          <ListItemButton
            key={m.entityUid}
            selected={m.entityUid === selectedUid}
            onClick={() => onSelect(m)}
            sx={{ py: 0.75, px: 1.5 }}
          >
            <ListItemText
              primary={
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                  <Typography sx={{ fontSize: '0.8rem', fontFamily: 'monospace', fontWeight: 600 }}>
                    {m.name}
                  </Typography>
                </Box>
              }
              secondary={
                <Box sx={{ display: 'flex', gap: 0.5, mt: 0.25, flexWrap: 'wrap' }}>
                  <Chip
                    label={m.kindName}
                    size="small"
                    sx={{ height: 16, fontSize: '0.55rem', backgroundColor: 'rgba(144,202,249,0.12)', color: '#90CAF9' }}
                  />
                  <Chip
                    label={m.wiringType}
                    size="small"
                    sx={{ height: 16, fontSize: '0.55rem', backgroundColor: 'rgba(255,255,255,0.06)', color: 'rgba(255,255,255,0.5)' }}
                  />
                  {m.isSystem && (
                    <Chip
                      label="system"
                      size="small"
                      sx={{ height: 16, fontSize: '0.55rem', backgroundColor: 'rgba(255,167,38,0.15)', color: '#FFA726' }}
                    />
                  )}
                </Box>
              }
            />
            {!m.isSystem && (
              <IconButton
                size="small"
                onClick={(e) => {
                  e.stopPropagation();
                  onDelete(m);
                }}
                sx={{ ml: 0.5 }}
              >
                <DeleteIcon sx={{ fontSize: '0.8rem', color: 'rgba(255,255,255,0.3)' }} />
              </IconButton>
            )}
          </ListItemButton>
        ))}
        {filtered.length === 0 && (
          <Typography sx={{ p: 2, textAlign: 'center', color: 'rgba(255,255,255,0.3)', fontSize: '0.8rem' }}>
            No methods found
          </Typography>
        )}
      </List>

      {/* Count */}
      <Box sx={{ p: 1, borderTop: '1px solid rgba(255,255,255,0.08)' }}>
        <Typography sx={{ fontSize: '0.65rem', color: 'rgba(255,255,255,0.3)' }}>
          {filtered.length} of {methods.length} methods
        </Typography>
      </Box>
    </Box>
  );
};
