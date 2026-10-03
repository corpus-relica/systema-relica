import React from "react";
import { observer } from "mobx-react-lite";
import { toJS } from "mobx";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Typography from "@mui/material/Typography";
import { useStores } from "./context/RootStoreContext";
import { RootStore } from "./stores/RootStore";
import {
  HYBRID_MAX_LIMIT,
  HybridHit,
  hitToResult,
  matchedVia,
  parentsLine,
  pillColors,
} from "./hybrid";

// search:hybrid's results, one row per thing, best first (#1209): enough to
// tell senses apart without opening anything (deposition, settlement, table).
const HitList = observer((props: { callback: (result: any) => void }) => {
  const { callback } = props;
  const rootStore: RootStore = useStores();
  const { hits, hybridLimit, hybridError } = rootStore;

  if (hybridError) {
    return (
      <Typography variant="body2" color="error" sx={{ p: 2 }}>
        Search failed: {hybridError}
      </Typography>
    );
  }

  const more = hits.length >= hybridLimit;

  return (
    <Box sx={{ color: "inherit" }}>
      {hits.length === 0 && (
        <Typography variant="body2" sx={{ p: 2, opacity: 0.7 }}>
          Nothing found.
        </Typography>
      )}
      {hits.map((hit: HybridHit) => {
        const via = matchedVia(hit);
        const under = parentsLine(hit);
        const colors = pillColors(hit);
        return (
          <Box
            key={hit.uid}
            sx={{
              display: "flex",
              alignItems: "flex-start",
              gap: 1,
              px: 2,
              py: 1,
              borderBottom: 1,
              borderColor: "divider",
            }}
          >
            <Box sx={{ flexGrow: 1, minWidth: 0 }}>
              <Box
                sx={{
                  display: "flex",
                  alignItems: "center",
                  gap: 1,
                  flexWrap: "wrap",
                }}
              >
                <Typography sx={{ fontWeight: 600 }}>{hit.name}</Typography>
                <Typography variant="caption" sx={{ opacity: 0.7 }}>
                  {hit.uid}
                </Typography>
                <Chip
                  size="small"
                  label={[hit.nature, hit.category].filter(Boolean).join(" · ")}
                  sx={{
                    bgcolor: colors.background,
                    color: colors.text,
                    border: 1,
                    borderColor: colors.border,
                  }}
                />
                {via && (
                  <Typography variant="caption" sx={{ fontStyle: "italic" }}>
                    {via}
                  </Typography>
                )}
              </Box>
              {under && (
                <Typography
                  variant="caption"
                  component="div"
                  sx={{ opacity: 0.8 }}
                >
                  {under}
                </Typography>
              )}
              {hit.definition && (
                <Typography variant="body2" sx={{ opacity: 0.9 }}>
                  {hit.definition}
                </Typography>
              )}
            </Box>
            <Button
              size="small"
              onClick={() => callback(hitToResult(toJS(hit)))}
            >
              Select
            </Button>
          </Box>
        );
      })}
      {more && hybridLimit < HYBRID_MAX_LIMIT && (
        <Box sx={{ p: 1, textAlign: "center" }}>
          <Button size="small" onClick={() => rootStore.showMoreHits()}>
            More
          </Button>
        </Box>
      )}
      {more && hybridLimit >= HYBRID_MAX_LIMIT && (
        <Typography
          variant="caption"
          component="div"
          sx={{ p: 1, textAlign: "center", opacity: 0.7 }}
        >
          Showing the best {HYBRID_MAX_LIMIT}: type more to narrow.
        </Typography>
      )}
    </Box>
  );
});

export default HitList;
