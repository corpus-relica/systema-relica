import "@fontsource/roboto/300.css";
import "@fontsource/roboto/400.css";
import "@fontsource/roboto/500.css";
import "@fontsource/roboto/700.css";

import React, { useEffect, useState, useContext } from "react";
import {
  Admin,
  Resource,
  ListGuesser,
  EditGuesser,
  ShowGuesser,
  CustomRoutes,
  combineDataProviders,
  defaultDataProvider,
  localStorageStore,
  useStore,
  useStoreContext,
} from "react-admin";

import { Route } from "react-router-dom";

import { authProvider } from "./authProvider";
import { getSetupStatus, loadUserEnvironment } from "./PortalClient";
import { SetupStatus } from "@relica/websocket-contracts";
import { SETUP_STATES } from "@relica/constants";
import { SetupWizard } from "./pages/Setup";
import Login from "./pages/Login";
import { portalSocket } from "./socket";
import DebugPanel from "./components/DebugPanel";

import CCDataProvider from "./data/CCDataProvider";
import ArchivistDataProvider from "./data/ArchivistDataProvider";

import { useStores } from "./context/RootStoreContext";

import { resolveUIDs } from "./RLCBaseClient";
import { retrieveEnvironment } from "./CCClient";

import { MyLayout } from "./MyLayout";
import Graph from "./pages/Graph";
import Settings from "./pages/Settings";
import Users from "./pages/Users";
import Modelling from "./pages/Modelling/";
import Collections from "./pages/Collections";
import { ModellingSessionPage } from "./pages/Modelling/session";
import Dashboard from "./Dashboard";
import KindsListPage from "./components/KindsListPage";
import Playground from "./pages/Playground";
import MethodWorkspace from "./pages/MethodWorkspace";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const queryClient = new QueryClient();

const dataProvider = new Proxy(defaultDataProvider, {
  get: (target, name) => {
    return (resource: any, params: any) => {
      console.log("GETTING", resource, name);
      // TODO: why the would name === "then"?
      if (typeof name === "symbol" || name === "then") {
        return;
      }
      if (resource.startsWith("db/")) {
        return (ArchivistDataProvider as any)[name](
          resource.substring(3),
          params
        );
      }
      if (resource.startsWith("env/")) {
        if (name === "getList") {
          return CCDataProvider.getList(resource.substring(4), params);
        } else if (name === "getOne") {
          return CCDataProvider.getOne(resource.substring(4), params);
        }
      }
    };
  },
});

const memStore = localStorageStore();

console.log("vvvv - MEMSTORE vvvv:");
console.log(memStore);

export const App = () => {
  const rootStore: any = useStores();
  const { factDataStore } = rootStore;
  const { setCategories } = factDataStore;

  // State for setup status
  const [setupStatus, setSetupStatus] = useState<SetupStatus | null>(null);

  const [isCheckingSetup, setIsCheckingSetup] = useState(true);
  const [setupError, setSetupError] = useState<string>("");

  // Check setup status on app startup
  useEffect(() => {
    const checkSetup = async () => {
      try {
        console.log("🔧 Checking setup status...");
        const result = await getSetupStatus();
        console.log("🔧 Setup status result:", result);
        const status = result.status as SetupStatus;
        console.log("!!!!! 🔧 Setup status checked:", status);
        setSetupStatus(status);
        setIsCheckingSetup(false);

        if (status.status === SETUP_STATES.SETUP_COMPLETE) {
          // If setup is complete, initialize the app
          // await initializeApp();
        }
      } catch (error) {
        console.error("Failed to check setup status:", error);
        setSetupError(
          `Setup check failed: ${
            error instanceof Error ? error.message : String(error)
          }`
        );

        // If we can't check setup status, assume setup is required
        // This handles cases where the API is down or auth is needed
        console.log("🔧 Assuming setup is required due to API error");
        setSetupStatus({
          status: SETUP_STATES.IDLE,
          stage: null,
          message: "Setup required - unable to verify system status",
          progress: 0,
          timestamp: new Date().toISOString(),
        });
        setIsCheckingSetup(false);
      }
    };

    checkSetup();
  }, []);

  // const initializeApp = async () => {
  //   try {
  //     console.log("🚀 Initializing application...");

  //     // Load user environment from Portal
  //     const userEnv = await loadUserEnvironment();
  //     console.log("📦 User environment loaded:", userEnv);

  //     // Add facts to store
  //     if (userEnv.facts) {
  //       factDataStore.addFacts(userEnv.facts);
  //     }

  //     // Establish categories
  //     await establishCats();

  //     console.log("✅ Application ready!");

  //   } catch (error) {
  //     console.error("❌ Failed to initialize application:", error);
  //     //throw error;
  //   }
  // };

  // Show loading screen while checking setup
  if (isCheckingSetup) {
    return (
      <div
        style={{
          display: "flex",
          justifyContent: "center",
          alignItems: "center",
          height: "100vh",
          fontSize: "1.2rem",
        }}
      >
        🔄 Initializing Systema Relica...
      </div>
    );
  }

  // Show error if we can't determine setup status
  if (setupError && !setupStatus) {
    console.log("❌ Setup status check failed:", setupError);
    return (
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          alignItems: "center",
          height: "100vh",
          fontSize: "1.2rem",
          padding: "2rem",
        }}
      >
        <div style={{ marginBottom: "1rem" }}>❌ Setup Status Check Failed</div>
        <div style={{ fontSize: "1rem", color: "#666", textAlign: "center" }}>
          {setupError}
        </div>
        <button
          onClick={() => window.location.reload()}
          style={{ marginTop: "1rem", padding: "0.5rem 1rem" }}
        >
          🔄 Retry
        </button>
      </div>
    );
  }

  console.log("🔧 Setup status:", setupStatus);

  // Show setup wizard if setup is not complete
  if (!setupStatus || setupStatus.status !== SETUP_STATES.SETUP_COMPLETE) {
    return (
      <SetupWizard
        onSetupComplete={async () => {
          // Clear guest token and re-check setup status
          localStorage.removeItem("access_token");

          try {
            const result = await getSetupStatus();
            const status = result.status as SetupStatus;
            setSetupStatus(status);

            console.log(
              "🔧 Setup status re-checked:",
              status,
              SETUP_STATES.SETUP_COMPLETE
            );

            if (status.status === SETUP_STATES.SETUP_COMPLETE) {
              // Initialize the app if setup is complete
              console.log("🎉 Setup complete! Redirecting to login...");
              window.location.href = "/#/login";
            }
          } catch (error) {
            console.error(
              "Failed to re-check setup status after completion:",
              error
            );
            // Fallback to page reload if something goes wrong
            window.location.reload();
          }
        }}
      />
    );
  }

  // Show main application
  return (
    <QueryClientProvider client={queryClient}>
      <Admin
        layout={MyLayout}
        dashboard={Dashboard}
        dataProvider={dataProvider}
        authProvider={authProvider}
        store={memStore}
        loginPage={Login}
      >
        <Resource name="db/kinds" list={KindsListPage} />
        <CustomRoutes>
          <Route path="env/graph" element={<Graph />} />
          <Route path="/modelling" element={<Modelling />} />
          <Route path="/collections" element={<Collections />} />
          <Route path="/modelling-session" element={<ModellingSessionPage />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/users" element={<Users />} />
          <Route path="/playground" element={<Playground />} />
          <Route path="/methods" element={<MethodWorkspace />} />
        </CustomRoutes>
      </Admin>

      {/* Debug panel - only show in development */}
      {/*import.meta.env.DEV && <DebugPanel />*/}
    </QueryClientProvider>
  );
};
