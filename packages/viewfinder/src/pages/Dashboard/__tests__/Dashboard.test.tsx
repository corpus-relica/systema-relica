import "@testing-library/jest-dom";
import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StatsActions } from "@relica/websocket-contracts";

jest.mock("react-admin", () => ({ Title: () => null }));
jest.mock("../../../socket", () => ({
  portalWs: {
    whenAuthenticated: jest.fn(async () => undefined),
    sendRequest: jest.fn(),
  },
}));

import { portalWs } from "../../../socket";
import RootStoreContext from "../../../context/RootStoreContext";
import Dashboard from "../index";

const at = new Date().toISOString();
const zero = { created: 0, updated: 0, deleted: 0 };
const snapshot = {
  counters: {
    hours: Array.from({ length: 24 }, (_, i) => ({
      hour: at,
      total: i === 23 ? { created: 4, updated: 0, deleted: 1 } : zero,
      collections:
        i === 23
          ? [
              {
                uid: 11,
                name: "benson's Facts",
                created: 4,
                updated: 0,
                deleted: 1,
              },
            ]
          : [],
      other: zero,
      renamed: 0,
      resynced: 0,
    })),
    lastWrite: {
      at,
      author: "benson",
      collection: { uid: 11, name: "benson's Facts" },
    },
  },
  checks: {
    "taxonomy-coverage": {
      status: "fail",
      value: {
        taxonomyEntities: 100,
        lineageKeys: 1,
        supertypes: 10,
        subtypesKeys: 10,
        rebuilding: false,
      },
      computedAt: at,
      ms: 5,
    },
    "rootless-kinds": {
      status: "ok",
      value: {
        supertypesWithNoSupertype: 0,
        chainsMissingAnything: 0,
        classifiedUnderButNeverDefined: 0,
      },
      computedAt: at,
      ms: 200,
    },
  },
  sweeps: {
    "name-drift": {
      name: "name-drift",
      status: "warn",
      ranAt: at,
      ms: 40,
      total: 3,
      items: [{ uid: 1146, name: "specialization", detail: "a / b" }],
      hidden: 2,
    },
  },
  rebuild: {
    status: "idle",
    processed: 0,
    total: 0,
    progress: 0,
    c3Errors: [],
    c3Fallbacks: [],
  },
};

const send = portalWs.sendRequest as jest.Mock;

const renderAs = (isAdmin: boolean) =>
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <RootStoreContext.Provider value={{ authStore: { isAdmin } } as any}>
        <Dashboard />
      </RootStoreContext.Provider>
    </QueryClientProvider>,
  );

describe("the dashboard (#1043)", () => {
  beforeEach(() => {
    send.mockReset();
    send.mockImplementation(async (action: string) =>
      action === StatsActions.GET ? snapshot : { name: "name-drift" },
    );
  });

  it("shows each check's colour and number, and the day's writes", async () => {
    renderAs(false);
    expect(await screen.findByText("1%")).toBeInTheDocument();
    expect(screen.getByTestId("check-Taxonomy cache")).toHaveAttribute(
      "data-status",
      "fail",
    );
    expect(
      screen.getByTestId("check-Kinds reaching “anything”"),
    ).toHaveAttribute("data-status", "ok");
    // A check Archivist didn't answer shows as unknown.
    expect(screen.getByTestId("check-Graph size")).toHaveAttribute(
      "data-status",
      "unavailable",
    );
    expect(screen.getByText(/by benson in benson's Facts/)).toBeInTheDocument();
    expect(screen.getByText("Collections you can't see")).toBeInTheDocument();
    expect(send).toHaveBeenCalledWith(
      StatsActions.GET,
      expect.objectContaining({ checks: expect.any(Array) }),
    );
  });

  it("lists a sweep's visible items and counts the hidden ones", async () => {
    renderAs(false);
    fireEvent.click(await screen.findByRole("button", { name: "Show" }));
    expect(await screen.findByText(/specialization/)).toBeInTheDocument();
    expect(
      screen.getByText(/2 in collections you can't see/),
    ).toBeInTheDocument();
  });

  it("offers Run and Rebuild to admins only", async () => {
    const { unmount } = renderAs(false);
    await screen.findByText("1%");
    expect(screen.queryByRole("button", { name: "Run" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Rebuild" })).toBeNull();
    unmount();

    renderAs(true);
    await screen.findByText("1%");
    fireEvent.click(screen.getAllByRole("button", { name: "Run" })[0]);
    await act(async () => undefined);
    expect(send).toHaveBeenCalledWith(StatsActions.RUN_SWEEP, {
      name: "rootless-kinds",
    });
    expect(screen.getByRole("button", { name: "Rebuild" })).toBeInTheDocument();
  });

  it("follows a running rebuild: progress, a disabled button, faster polling", async () => {
    send.mockImplementation(async (action: string) =>
      action === StatsActions.GET
        ? {
            ...snapshot,
            rebuild: {
              status: "running",
              phase: "writing",
              processed: 33000,
              total: 33243,
              progress: 70,
              c3Errors: [],
              c3Fallbacks: [],
              startedAt: new Date().toISOString(),
            },
          }
        : {},
    );
    jest.useFakeTimers();
    try {
      renderAs(true);
      await act(async () => {
        await jest.advanceTimersByTimeAsync(100);
      });
      expect(screen.getByText("Rebuilding")).toBeInTheDocument();
      expect(screen.getByText(/Writing the caches · 70%/)).toBeInTheDocument();
      expect(screen.getByRole("progressbar")).toHaveAttribute(
        "aria-valuenow",
        "70",
      );
      expect(screen.getByRole("button", { name: "Running…" })).toBeDisabled();
      expect(screen.getByTestId("check-Taxonomy cache")).toHaveAttribute(
        "data-status",
        "warn",
      );
      const asked = () =>
        send.mock.calls.filter(([action]) => action === StatsActions.GET)
          .length;
      const before = asked();
      await act(async () => {
        await jest.advanceTimersByTimeAsync(4_100);
      });
      expect(asked() - before).toBe(2);
    } finally {
      jest.useRealTimers();
    }
  });

  it("polls while open and asks nothing once closed", async () => {
    jest.useFakeTimers();
    try {
      const { unmount } = renderAs(false);
      await act(async () => {
        await jest.advanceTimersByTimeAsync(100);
      });
      const asked = () =>
        send.mock.calls.filter(([action]) => action === StatsActions.GET)
          .length;
      expect(asked()).toBe(1);
      await act(async () => {
        await jest.advanceTimersByTimeAsync(15_000);
      });
      expect(asked()).toBe(2);
      unmount();
      await act(async () => {
        await jest.advanceTimersByTimeAsync(5 * 60_000);
      });
      expect(asked()).toBe(2);
    } finally {
      jest.useRealTimers();
    }
  });
});
