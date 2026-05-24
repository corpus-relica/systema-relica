import { Menu } from "react-admin";
import {
  BlurCircular as BlurCircularIcon,
  Plumbing as PlumbingIcon,
  Folder as FolderIcon,
  Foundation as FoundationIcon,
  People as PeopleIcon,
  AccountTree as AccountTreeIcon,
  Terminal as TerminalIcon,
  Code as CodeIcon,
} from "@mui/icons-material";
import { observer } from "mobx-react-lite";
import { useStores } from "./context/RootStoreContext";

export const MyMenu = observer(() => {
  const { authStore } = useStores();

  return (
    <Menu>
      <Menu.DashboardItem />
      <Menu.ResourceItem name="db/kinds" />
      <Menu.Item
        to="env/graph"
        primaryText="Graph"
        leftIcon={<BlurCircularIcon />}
      />
      <Menu.Item
        to="/modelling"
        primaryText="Modelling"
        leftIcon={<PlumbingIcon />}
      />
      <Menu.Item
        to="/collections"
        primaryText="Collections"
        leftIcon={<FolderIcon />}
      />
      <Menu.Item
        to="/modelling-session"
        primaryText="Sessions"
        leftIcon={<AccountTreeIcon />}
      />
      <Menu.Item
        to="/methods"
        primaryText="Methods"
        leftIcon={<CodeIcon />}
      />
      <Menu.Item
        to="/playground"
        primaryText="Playground"
        leftIcon={<TerminalIcon />}
      />
      {authStore.isAdmin && (
        <Menu.Item
          to="/users"
          primaryText="Users"
          leftIcon={<PeopleIcon />}
        />
      )}
    </Menu>
  );
});
