import React, { useState, useMemo, useEffect } from 'react';
import {
  Box,
  Typography,
  TextField,
  Button,
  Alert,
  CircularProgress,
  Chip,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
} from '@mui/material';
import { PlayArrow as PlayArrowIcon } from '@mui/icons-material';
import type { MethodDefinitionRecord, ParamDef } from '@relica/websocket-contracts';
import { useDryRunMethod } from './hooks';
import {
  BORDER_SUBTLE,
  SURFACE_TABLE_ROW,
  TEXT_PLACEHOLDER,
  TEXT_DISABLED,
  TEXT_MUTED,
  TEXT_SECONDARY,
  STATUS_SUCCESS,
  STATUS_SUCCESS_BG,
  STATUS_ERROR,
  STATUS_ERROR_BG,
  STATUS_INFO,
} from '../../tokens';

export interface DryRunPanelProps {
  method: MethodDefinitionRecord | null;
  liveDsl: string;
  liveParams: ParamDef[];
}

export const DryRunPanel: React.FC<DryRunPanelProps> = ({ method, liveDsl, liveParams }) => {
  const [formValues, setFormValues] = useState<Record<string, string>>({});
  const dryRun = useDryRunMethod();

  const params = useMemo(
    () => (liveParams.length > 0 ? liveParams : method?.params ?? []),
    [liveParams, method?.entityUid],
  );

  useEffect(() => {
    if (!method) return;
    const values: Record<string, string> = {};
    for (const p of method.params) {
      values[p.name] = '';
    }
    setFormValues(values);
    dryRun.reset();
  }, [method?.entityUid]);

  if (!method) {
    return (
      <Box sx={{ p: 2, display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%' }}>
        <Typography sx={{ color: TEXT_PLACEHOLDER, fontSize: '0.85rem' }}>
          Select a method to test
        </Typography>
      </Box>
    );
  }

  const handleRun = () => {
    const built: Record<string, unknown> = {};
    let entityUid: number | undefined;

    for (const p of params) {
      const raw = formValues[p.name]?.trim();
      if (!raw) {
        if (p.required) return;
        continue;
      }
      const coerced = (p.type === 'uid' || p.type === 'number') ? Number(raw) : raw;
      built[p.name] = coerced;

      if (p.name === 'entityUid') entityUid = Number(raw);
    }

    if (!entityUid) {
      entityUid = Number(formValues['entityUid']?.trim());
      if (!entityUid) return;
    }

    dryRun.mutate({
      entityUid,
      methodName: method.name,
      params: built,
      dsl: liveDsl || undefined,
    });
  };

  const hasRequiredEmpty = params.some(
    (p) => p.required && !formValues[p.name]?.trim(),
  );

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
      <Box sx={{ p: 1.5, borderBottom: `1px solid ${BORDER_SUBTLE}` }}>
        <Typography sx={{ fontSize: '0.85rem', fontWeight: 600, mb: 0.5 }}>
          Dry Run: {method.name}
        </Typography>
        <Typography sx={{ fontSize: '0.7rem', color: TEXT_DISABLED, mb: 1.5 }}>
          Execute without persisting — see what facts would be created.
        </Typography>

        {/* Dynamic param fields */}
        {params.map((p) => (
          <Box key={p.name} sx={{ mb: 1 }}>
            <TextField
              size="small"
              fullWidth
              label={
                <Box component="span" sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                  <span>{p.name}</span>
                  {!p.required && (
                    <Chip
                      label="optional"
                      size="small"
                      sx={{ height: 14, fontSize: '0.55rem', backgroundColor: BORDER_SUBTLE, color: TEXT_DISABLED }}
                    />
                  )}
                </Box>
              }
              value={formValues[p.name] || ''}
              onChange={(e) => setFormValues((prev) => ({ ...prev, [p.name]: e.target.value }))}
              placeholder={p.description || (p.type === 'uid' ? 'Entity UID' : p.type)}
              inputProps={
                (p.type === 'uid' || p.type === 'number')
                  ? { inputMode: 'numeric' as const, pattern: '[0-9]*' }
                  : undefined
              }
              sx={{
                '& .MuiInputBase-root': { fontSize: '0.8rem' },
                '& .MuiInputLabel-root': { fontSize: '0.75rem' },
              }}
            />
          </Box>
        ))}

        {/* entityUid field if not already a param */}
        {!params.some((p) => p.name === 'entityUid') && (
          <Box sx={{ mb: 1 }}>
            <TextField
              size="small"
              fullWidth
              label="entityUid (target)"
              value={formValues['entityUid'] || ''}
              onChange={(e) => setFormValues((prev) => ({ ...prev, entityUid: e.target.value }))}
              placeholder="Entity UID to invoke on"
              inputProps={{ inputMode: 'numeric' as const, pattern: '[0-9]*' }}
              sx={{
                '& .MuiInputBase-root': { fontSize: '0.8rem' },
                '& .MuiInputLabel-root': { fontSize: '0.75rem' },
              }}
            />
          </Box>
        )}

        <Button
          size="small"
          variant="contained"
          onClick={handleRun}
          disabled={hasRequiredEmpty || dryRun.isPending}
          startIcon={dryRun.isPending ? <CircularProgress size={14} /> : <PlayArrowIcon />}
          color="primary"
        >
          {dryRun.isPending ? 'Running...' : 'Test'}
        </Button>
      </Box>

      {/* Results */}
      <Box sx={{ flex: 1, overflow: 'auto', p: 1.5 }}>
        {dryRun.error && (
          <Alert severity="error" sx={{ mb: 1, fontSize: '0.75rem' }}>
            {dryRun.error.message}
          </Alert>
        )}

        {dryRun.data && (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
            {/* Would-create facts */}
            <Box>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.5 }}>
                <Typography sx={{ fontSize: '0.8rem', fontWeight: 600, color: STATUS_SUCCESS }}>
                  Would Create
                </Typography>
                <Chip
                  label={dryRun.data.wouldCreate.length}
                  size="small"
                  sx={{ height: 18, fontSize: '0.6rem', backgroundColor: STATUS_SUCCESS_BG, color: STATUS_SUCCESS }}
                />
              </Box>
              {dryRun.data.wouldCreate.length > 0 ? (
                <TableContainer sx={{ backgroundColor: SURFACE_TABLE_ROW, borderRadius: 1 }}>
                  <Table size="small">
                    <TableHead>
                      <TableRow>
                        <TableCell sx={{ fontSize: '0.65rem', fontWeight: 600, py: 0.5 }}>LH</TableCell>
                        <TableCell sx={{ fontSize: '0.65rem', fontWeight: 600, py: 0.5 }}>Rel</TableCell>
                        <TableCell sx={{ fontSize: '0.65rem', fontWeight: 600, py: 0.5 }}>RH</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {dryRun.data.wouldCreate.map((fact: any, i: number) => (
                        <TableRow key={i}>
                          <TableCell sx={{ fontSize: '0.65rem', py: 0.5 }}>
                            {fact.lh_object_name ?? fact.lh_object_uid}
                          </TableCell>
                          <TableCell sx={{ fontSize: '0.65rem', py: 0.5 }}>
                            {fact.rel_type_name ?? fact.rel_type_uid}
                          </TableCell>
                          <TableCell sx={{ fontSize: '0.65rem', py: 0.5 }}>
                            {fact.rh_object_name ?? fact.rh_object_uid}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              ) : (
                <Typography sx={{ fontSize: '0.7rem', color: TEXT_PLACEHOLDER, fontStyle: 'italic' }}>
                  No facts would be created
                </Typography>
              )}
            </Box>

            {/* Would-delete */}
            {dryRun.data.wouldDelete.length > 0 && (
              <Box>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.5 }}>
                  <Typography sx={{ fontSize: '0.8rem', fontWeight: 600, color: STATUS_ERROR }}>
                    Would Delete
                  </Typography>
                  <Chip
                    label={dryRun.data.wouldDelete.length}
                    size="small"
                    sx={{ height: 18, fontSize: '0.6rem', backgroundColor: STATUS_ERROR_BG, color: STATUS_ERROR }}
                  />
                </Box>
                <Typography sx={{ fontSize: '0.7rem', color: TEXT_MUTED, fontFamily: 'monospace' }}>
                  {dryRun.data.wouldDelete.map((f: any) => f.fact_uid).join(', ')}
                </Typography>
              </Box>
            )}

            {/* ReturnMap */}
            {dryRun.data.returnMap && Object.keys(dryRun.data.returnMap).length > 0 && (
              <Box>
                <Typography sx={{ fontSize: '0.8rem', fontWeight: 600, color: STATUS_INFO, mb: 0.5 }}>
                  Return Map
                </Typography>
                <Box sx={{ fontFamily: 'monospace', fontSize: '0.7rem', color: TEXT_SECONDARY }}>
                  <pre style={{ margin: 0, whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>
                    {JSON.stringify(dryRun.data.returnMap, null, 2)}
                  </pre>
                </Box>
              </Box>
            )}
          </Box>
        )}
      </Box>
    </Box>
  );
};
