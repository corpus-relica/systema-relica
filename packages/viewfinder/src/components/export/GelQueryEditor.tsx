import React, { useState, useEffect, useCallback } from "react";
import {
  TextField,
  Box,
  Typography,
  Accordion,
  AccordionSummary,
  AccordionDetails,
  List,
  ListItem,
  ListItemText,
  Chip,
  Alert,
  Button,
  IconButton,
  Tooltip,
  CircularProgress,
  Divider,
} from "@mui/material";
import {
  ExpandMore as ExpandMoreIcon,
  Help as HelpIcon,
  History as HistoryIcon,
  CheckCircle as ValidIcon,
  Error as ErrorIcon,
  Warning as WarningIcon,
} from "@mui/icons-material";

interface GelQueryValidation {
  isValid: boolean;
  errors?: string[];
  warnings?: string[];
  estimatedResultCount?: number;
  estimatedExecutionTime?: string;
}

interface GelQueryEditorProps {
  query: string;
  onQueryChange: (query: string) => void;
  onValidate?: (query: string) => void;
  validation?: GelQueryValidation;
  isValidating?: boolean;
}

interface QueryTemplate {
  name: string;
  description: string;
  query: string;
  category: string;
}

const QUERY_TEMPLATES: QueryTemplate[] = [
  {
    name: "Facts by Entity Type",
    description: "Find all facts involving entities of a specific type",
    category: "Basic Queries",
    query: `101.Pump A > 1190.has as part > ?1
?1 > 5935.is classified as > 40043.bearing`,
  },
  {
    name: "Recent Facts",
    description: "Facts created in the last 30 days (conceptual)",
    category: "Temporal Queries",
    query: `@VALIDITY=recent
101.Pump A > 1190.has as part > ?
101.Pump A > 1726.rotation speed > ?`,
  },
  {
    name: "Classification Hierarchy",
    description: "All classification relationships",
    category: "Taxonomic Queries",
    query: `?1 > 5935.is classified as > ?2
?2 > 1146.is a specialization of > 40043.machine`,
  },
  {
    name: "Property Queries",
    description: "Entities with specific property values",
    category: "Property Queries",
    query: `?1 > 1726.rotation speed > ?2
?2 > 5024.equals > "3000 rpm"`,
  },
  {
    name: "Complex Relationships",
    description: "Multi-step relationship patterns",
    category: "Advanced Queries",
    query: `101.Pump A > 1190.has as part > ?1
?1 > 1190.has as part > ?2
?2 > 5935.is classified as > 40043.seal`,
  },
  {
    name: "Subtype Exploration",
    description: "Find all subtypes of a given entity type",
    category: "Taxonomic Queries",
    query: `v40043.pump > 1190.has as part > ?1
?1 > 5935.is classified as > 40043.bearing`,
  },
];

const STORAGE_KEY = "gelQueryHistory";

export const GelQueryEditor: React.FC<GelQueryEditorProps> = ({
  query,
  onQueryChange,
  onValidate,
  validation,
  isValidating = false,
}) => {
  const [queryHistory, setQueryHistory] = useState<string[]>([]);
  const [expandedSections, setExpandedSections] = useState<{
    templates: boolean;
    history: boolean;
    documentation: boolean;
  }>({
    templates: false,
    history: false,
    documentation: false,
  });

  // Load query history from localStorage
  useEffect(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) {
        const history = JSON.parse(stored);
        setQueryHistory(Array.isArray(history) ? history.slice(0, 10) : []);
      }
    } catch (error) {
      console.warn("Failed to load query history:", error);
    }
  }, []);

  // Save query to history when validated successfully
  const saveToHistory = useCallback(
    (queryText: string) => {
      if (!queryText.trim()) return;

      try {
        const newHistory = [
          queryText,
          ...queryHistory.filter((q) => q !== queryText),
        ].slice(0, 10);
        setQueryHistory(newHistory);
        localStorage.setItem(STORAGE_KEY, JSON.stringify(newHistory));
      } catch (error) {
        console.warn("Failed to save query history:", error);
      }
    },
    [queryHistory],
  );

  const handleValidate = useCallback(() => {
    if (onValidate && query.trim()) {
      onValidate(query);
    }
  }, [onValidate, query]);

  // Save to history when validation succeeds
  useEffect(() => {
    if (validation?.isValid && query.trim()) {
      saveToHistory(query);
    }
  }, [validation?.isValid, query, saveToHistory]);

  const handleTemplateSelect = useCallback(
    (template: QueryTemplate) => {
      onQueryChange(template.query);
      setExpandedSections((prev) => ({ ...prev, templates: false }));
    },
    [onQueryChange],
  );

  const handleHistorySelect = useCallback(
    (historyQuery: string) => {
      onQueryChange(historyQuery);
      setExpandedSections((prev) => ({ ...prev, history: false }));
    },
    [onQueryChange],
  );

  const groupedTemplates = QUERY_TEMPLATES.reduce(
    (acc, template) => {
      if (!acc[template.category]) {
        acc[template.category] = [];
      }
      acc[template.category].push(template);
      return acc;
    },
    {} as Record<string, QueryTemplate[]>,
  );

  const getValidationIcon = () => {
    if (isValidating) return <CircularProgress size={20} />;
    if (!validation) return null;
    if (validation.isValid) return <ValidIcon color="success" />;
    return <ErrorIcon color="error" />;
  };

  return (
    <Box>
      <Typography
        variant="h6"
        gutterBottom
        sx={{ display: "flex", alignItems: "center", gap: 1 }}
      >
        Custom GEL Query
        <Tooltip title="Gellish Expression Language for advanced fact filtering">
          <IconButton size="small">
            <HelpIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      </Typography>

      {/* Query Input */}
      <TextField
        fullWidth
        multiline
        rows={6}
        value={query}
        onChange={(e) => onQueryChange(e.target.value)}
        placeholder="Write your GEL query here...&#10;&#10;Example:&#10;101.Pump A > 1190.has as part > ?1&#10;?1 > 5935.is classified as > 40043.bearing"
        variant="outlined"
        sx={{
          mb: 2,
          "& .MuiInputBase-input": {
            fontFamily: 'Monaco, Consolas, "Courier New", monospace',
            fontSize: "14px",
            lineHeight: 1.4,
          },
        }}
        helperText="Use GEL syntax to filter facts with complex logic"
      />

      {/* Validation Feedback */}
      {(validation || isValidating) && (
        <Box sx={{ mb: 2 }}>
          {isValidating ? (
            <Alert severity="info" icon={<CircularProgress size={20} />}>
              Validating query...
            </Alert>
          ) : validation?.isValid ? (
            <Alert severity="success" icon={<ValidIcon />}>
              <Box>
                <Typography variant="body2">Query is valid</Typography>
                {validation.estimatedResultCount !== undefined && (
                  <Typography
                    variant="caption"
                    display="block"
                    sx={{ mt: 0.5 }}
                  >
                    Estimated results: {validation.estimatedResultCount} facts
                  </Typography>
                )}
                {validation.estimatedExecutionTime && (
                  <Typography variant="caption" display="block">
                    Estimated execution time:{" "}
                    {validation.estimatedExecutionTime}
                  </Typography>
                )}
                {validation.warnings && validation.warnings.length > 0 && (
                  <Box sx={{ mt: 1 }}>
                    {validation.warnings.map((warning, index) => (
                      <Typography
                        key={index}
                        variant="caption"
                        display="block"
                        sx={{ color: "warning.main" }}
                      >
                        ⚠️ {warning}
                      </Typography>
                    ))}
                  </Box>
                )}
              </Box>
            </Alert>
          ) : (
            <Alert severity="error" icon={<ErrorIcon />}>
              <Typography variant="body2" component="div">
                Query validation errors:
                <Box
                  component="ul"
                  sx={{
                    margin: "8px 0",
                    paddingLeft: "20px",
                    fontSize: "0.875rem",
                  }}
                >
                  {validation?.errors?.map((error, index) => (
                    <li key={index}>{error}</li>
                  ))}
                </Box>
              </Typography>
            </Alert>
          )}
        </Box>
      )}

      {/* Action Buttons */}
      <Box sx={{ mb: 2, display: "flex", gap: 1, alignItems: "center" }}>
        <Button
          variant="outlined"
          onClick={handleValidate}
          disabled={!query.trim() || isValidating}
          startIcon={getValidationIcon()}
        >
          Validate Query
        </Button>

        <Tooltip title="Query Templates">
          <IconButton
            onClick={() =>
              setExpandedSections((prev) => ({
                ...prev,
                templates: !prev.templates,
              }))
            }
            color={expandedSections.templates ? "primary" : "default"}
          >
            <HelpIcon />
          </IconButton>
        </Tooltip>

        <Tooltip title="Query History">
          <IconButton
            onClick={() =>
              setExpandedSections((prev) => ({
                ...prev,
                history: !prev.history,
              }))
            }
            color={expandedSections.history ? "primary" : "default"}
            disabled={queryHistory.length === 0}
          >
            <HistoryIcon />
          </IconButton>
        </Tooltip>
      </Box>

      {/* Query Templates */}
      <Accordion
        expanded={expandedSections.templates}
        onChange={(_, expanded) =>
          setExpandedSections((prev) => ({ ...prev, templates: expanded }))
        }
      >
        <AccordionSummary expandIcon={<ExpandMoreIcon />}>
          <Typography>Query Templates & Examples</Typography>
        </AccordionSummary>
        <AccordionDetails>
          {Object.entries(groupedTemplates).map(([category, templates]) => (
            <Box key={category} sx={{ mb: 2 }}>
              <Typography variant="subtitle2" color="primary" sx={{ mb: 1 }}>
                {category}
              </Typography>
              <List dense>
                {templates.map((template, index) => (
                  <ListItem
                    key={index}
                    button
                    onClick={(e) => {
                      e.stopPropagation(); // Prevent accordion collapse
                      handleTemplateSelect(template);
                    }}
                    sx={{
                      border: 1,
                      borderColor: "divider",
                      borderRadius: 1,
                      mb: 1,
                      "&:hover": {
                        borderColor: "primary.main",
                        backgroundColor: "action.hover",
                      },
                    }}
                  >
                    <ListItemText
                      primary={template.name}
                      secondary={
                        <Box>
                          <Typography variant="body2" color="textSecondary">
                            {template.description}
                          </Typography>
                          <Typography
                            variant="caption"
                            sx={{
                              fontFamily:
                                'Monaco, Consolas, "Courier New", monospace',
                              display: "block",
                              mt: 0.5,
                              p: 1,
                              backgroundColor: "rgba(0, 0, 0, 0.1)",
                              color: "text.primary",
                              borderRadius: 0.5,
                              whiteSpace: "pre-line",
                            }}
                          >
                            {template.query}
                          </Typography>
                        </Box>
                      }
                    />
                  </ListItem>
                ))}
              </List>
              {Object.keys(groupedTemplates).indexOf(category) <
                Object.keys(groupedTemplates).length - 1 && (
                <Divider sx={{ my: 2 }} />
              )}
            </Box>
          ))}
        </AccordionDetails>
      </Accordion>

      {/* Query History */}
      {queryHistory.length > 0 && (
        <Accordion
          expanded={expandedSections.history}
          onChange={(_, expanded) =>
            setExpandedSections((prev) => ({ ...prev, history: expanded }))
          }
        >
          <AccordionSummary expandIcon={<ExpandMoreIcon />}>
            <Typography>Query History ({queryHistory.length})</Typography>
          </AccordionSummary>
          <AccordionDetails>
            <List dense>
              {queryHistory.map((historyQuery, index) => (
                <ListItem
                  key={index}
                  button
                  onClick={(e) => {
                    e.stopPropagation(); // Prevent accordion collapse
                    handleHistorySelect(historyQuery);
                  }}
                  sx={{
                    border: 1,
                    borderColor: "divider",
                    borderRadius: 1,
                    mb: 1,
                    "&:hover": {
                      borderColor: "primary.main",
                      backgroundColor: "action.hover",
                    },
                  }}
                >
                  <ListItemText
                    primary={
                      <Typography
                        variant="body2"
                        sx={{
                          fontFamily:
                            'Monaco, Consolas, "Courier New", monospace',
                          whiteSpace: "pre-line",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          display: "-webkit-box",
                          WebkitLineClamp: 3,
                          WebkitBoxOrient: "vertical",
                        }}
                      >
                        {historyQuery}
                      </Typography>
                    }
                  />
                </ListItem>
              ))}
            </List>
          </AccordionDetails>
        </Accordion>
      )}

      {/* Basic Documentation */}
      <Accordion
        expanded={expandedSections.documentation}
        onChange={(_, expanded) =>
          setExpandedSections((prev) => ({ ...prev, documentation: expanded }))
        }
      >
        <AccordionSummary expandIcon={<ExpandMoreIcon />}>
          <Typography>GEL Syntax Quick Reference</Typography>
        </AccordionSummary>
        <AccordionDetails>
          <Box sx={{ "& > *": { mb: 2 } }}>
            <Box>
              <Typography variant="subtitle2" color="primary">
                Basic Fact Structure
              </Typography>
              <Typography
                variant="body2"
                sx={{
                  fontFamily: "monospace",
                  backgroundColor: "grey.100",
                  p: 1,
                  borderRadius: 0.5,
                }}
              >
                LH &gt; REL &gt; RH
              </Typography>
              <Typography variant="caption">
                Left-Hand entity &gt; Relationship &gt; Right-Hand entity
              </Typography>
            </Box>

            <Box>
              <Typography variant="subtitle2" color="primary">
                Entity Format
              </Typography>
              <Typography
                variant="body2"
                sx={{
                  fontFamily: "monospace",
                  backgroundColor: "grey.100",
                  p: 1,
                  borderRadius: 0.5,
                }}
              >
                101.Pump A &gt; 1190.has as part &gt; 201.Impeller
              </Typography>
              <Typography variant="caption">
                UID.Name format (names are optional)
              </Typography>
            </Box>

            <Box>
              <Typography variant="subtitle2" color="primary">
                Query Placeholders
              </Typography>
              <Typography
                variant="body2"
                sx={{
                  fontFamily: "monospace",
                  backgroundColor: "grey.100",
                  p: 1,
                  borderRadius: 0.5,
                  whiteSpace: "pre-line",
                }}
              >
                {`101.Pump A > 1190.has as part > ?1
?1 > 5935.is classified as > 40043.bearing`}
              </Typography>
              <Typography variant="caption">
                Use numbered placeholders (?1, ?2, etc.) to reference unknown
                entities across statements
              </Typography>
            </Box>

            <Box>
              <Typography variant="subtitle2" color="primary">
                Taxonomic Queries
              </Typography>
              <Typography
                variant="body2"
                sx={{
                  fontFamily: "monospace",
                  backgroundColor: "grey.100",
                  p: 1,
                  borderRadius: 0.5,
                  whiteSpace: "pre-line",
                }}
              >
                {`^40043.pump    # All supertypes of pump
v40043.pump    # All subtypes of pump`}
              </Typography>
              <Typography variant="caption">
                Use ^ for supertypes (lineage) and v for subtypes (cone)
              </Typography>
            </Box>

            <Box>
              <Typography variant="subtitle2" color="primary">
                Metadata
              </Typography>
              <Typography
                variant="body2"
                sx={{
                  fontFamily: "monospace",
                  backgroundColor: "grey.100",
                  p: 1,
                  borderRadius: 0.5,
                  whiteSpace: "pre-line",
                }}
              >
                {`@INTENTION=question
101.Pump A > 1190.has as part > ?`}
              </Typography>
              <Typography variant="caption">
                Add metadata with @KEY=VALUE format
              </Typography>
            </Box>
          </Box>
        </AccordionDetails>
      </Accordion>
    </Box>
  );
};
