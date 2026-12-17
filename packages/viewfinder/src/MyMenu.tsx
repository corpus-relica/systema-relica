import { Menu } from "react-admin";
import { Typography } from "@mui/material";
import {
  BlurCircular as GraphIcon,
  Plumbing as ModellingIcon,
  Folder as CollectionsIcon,
  AccountTree as SessionsIcon,
  Code as MethodsIcon,
  Terminal as PlaygroundIcon,
  People as UsersIcon,
  Dashboard as DashboardIcon,
} from "@mui/icons-material";
import { observer } from "mobx-react-lite";
import { useStores } from "./context/RootStoreContext";
import { FONT_MONO } from "./tokens";

const SectionLabel = ({ children }: { children: string }) => (
  <Typography
    sx={{
      fontSize: "0.55rem",
      fontWeight: 600,
      letterSpacing: "0.1em",
      textTransform: "uppercase",
      color: "text.disabled",
      px: 2.2,
      pt: 2,
      pb: 0.5,
      fontFamily: FONT_MONO,
    }}
  >
    {children}
  </Typography>
);

export const MyMenu = observer(() => {
  const { authStore } = useStores();

  return (
    <Menu
      sx={{
        mt: 0.5,
        "& .RaMenuItemLink-icon": {
          minWidth: 30,
        },
      }}
    >
      <SectionLabel>Explore</SectionLabel>
      <Menu.DashboardItem
        primaryText="Overview"
        leftIcon={<DashboardIcon sx={{ fontSize: "1.1rem" }} />}
      />
      <Menu.Item
        to="env/graph"
        primaryText="Graph"
        leftIcon={<GraphIcon sx={{ fontSize: "1.1rem" }} />}
      />
      <Menu.ResourceItem name="db/kinds" />

      <SectionLabel>Author</SectionLabel>
      <Menu.Item
        to="/modelling"
        primaryText="Modelling"
        leftIcon={<ModellingIcon sx={{ fontSize: "1.1rem" }} />}
      />
      <Menu.Item
        to="/modelling-session"
        primaryText="Sessions"
        leftIcon={<SessionsIcon sx={{ fontSize: "1.1rem" }} />}
      />
      <Menu.Item
        to="/methods"
        primaryText="Methods"
        leftIcon={<MethodsIcon sx={{ fontSize: "1.1rem" }} />}
      />
      <Menu.Item
        to="/collections"
        primaryText="Collections"
        leftIcon={<CollectionsIcon sx={{ fontSize: "1.1rem" }} />}
      />

      <SectionLabel>System</SectionLabel>
      <Menu.Item
        to="/playground"
        primaryText="Playground"
        leftIcon={<PlaygroundIcon sx={{ fontSize: "1.1rem" }} />}
      />
      {authStore.isAdmin && (
        <Menu.Item
          to="/users"
          primaryText="Users"
          leftIcon={<UsersIcon sx={{ fontSize: "1.1rem" }} />}
        />
      )}
    </Menu>
  );
});
