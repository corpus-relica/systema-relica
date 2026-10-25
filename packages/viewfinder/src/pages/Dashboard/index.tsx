import React, { useEffect, useState } from "react";
import { observer } from "mobx-react-lite";
import { Title } from "react-admin";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import Typography from "@mui/material/Typography";
import type { StatsSweepName } from "@relica/websocket-contracts";
import { useStores } from "../../context/RootStoreContext";
import StatusCard from "./StatusCard";
import SweepsPanel from "./SweepsPanel";
import CutOffPanel from "./CutOffPanel";
import WritesPanel from "./WritesPanel";
import { checkCards, cutOffSuspected, isRebuilding } from "./format";
import {
  useDashboardStats,
  useRebuildCache,
  useRunSweep,
} from "./useDashboardStats";

/** The clock the "N s ago" labels read; it asks the server nothing. */
function useNow(everyMs = 5000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), everyMs);
    return () => clearInterval(timer);
  }, [everyMs]);
  return now;
}

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/**
 * Viewfinder's landing page (#1043): the graph's health at a glance. Each
 * check is computed by Archivist only when asked and its last result is too
 * old; writes are counted as they commit. Nothing is asked once the page is
 * closed.
 */
const Dashboard: React.FC = () => {
  const { authStore } = useStores();
  const isAdmin = authStore.isAdmin;
  const now = useNow();
  const stats = useDashboardStats();
  const runSweep = useRunSweep();
  const rebuild = useRebuildCache();
  const [running, setRunning] = useState<StatsSweepName | null>(null);

  const onRun = (name: StatsSweepName) => {
    setRunning(name);
    runSweep.mutate(name, { onSettled: () => setRunning(null) });
  };

  const rebuilding = isRebuilding(stats.data?.rebuild);
  const cards = stats.data
    ? checkCards(stats.data.checks, now, stats.data.rebuild)
    : [];

  return (
    <Box
      sx={{
        p: { xs: 1.5, md: 3 },
        display: "flex",
        flexDirection: "column",
        gap: 2,
      }}
    >
      <Title title="Dashboard" />
      <Box sx={{ display: "flex", alignItems: "baseline", gap: 2 }}>
        <Typography variant="h6" sx={{ flex: 1 }}>
          Graph health
        </Typography>
        {stats.isFetching && <CircularProgress size={14} />}
      </Box>

      {stats.error && (
        <Alert severity="warning">
          {`Couldn't load the dashboard: ${errorText(stats.error)}`}
        </Alert>
      )}
      {runSweep.error && (
        <Alert severity="error">
          {`The sweep didn't run: ${errorText(runSweep.error)}`}
        </Alert>
      )}
      {rebuild.error && (
        <Alert severity="error">
          {`The rebuild didn't start: ${errorText(rebuild.error)}`}
        </Alert>
      )}

      {!stats.data && !stats.error && (
        <Box sx={{ display: "flex", justifyContent: "center", py: 6 }}>
          <CircularProgress size={24} />
        </Box>
      )}

      {stats.data && (
        <>
          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: {
                xs: "1fr",
                sm: "repeat(2, 1fr)",
                lg: "repeat(4, 1fr)",
              },
              gap: 1.5,
            }}
          >
            {cards.map((card) => (
              <StatusCard
                key={card.title}
                card={card}
                now={now}
                action={
                  isAdmin && card.title === "Last cache rebuild" ? (
                    <Button
                      size="small"
                      variant="outlined"
                      disabled={rebuild.isPending || rebuilding}
                      onClick={() => rebuild.mutate()}
                    >
                      {rebuild.isPending
                        ? "Starting…"
                        : rebuilding
                          ? "Running…"
                          : "Rebuild"}
                    </Button>
                  ) : undefined
                }
              />
            ))}
          </Box>
          <WritesPanel counters={stats.data.counters} now={now} />
          <SweepsPanel
            sweeps={stats.data.sweeps}
            now={now}
            isAdmin={isAdmin}
            running={running}
            onRun={onRun}
          />
          <CutOffPanel
            suspected={cutOffSuspected(stats.data.checks)}
            now={now}
          />
        </>
      )}
    </Box>
  );
};

export default observer(Dashboard);
