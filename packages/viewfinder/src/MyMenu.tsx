import { Menu } from "react-admin";
import {
  BlurCircular as BlurCircularIcon,
  Plumbing as PlumbingIcon,
  Folder as FolderIcon,
  Foundation as FoundationIcon,
  People as PeopleIcon,
  AccountTree as AccountTreeIcon,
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
        to="/workflows"
        primaryText="Workflows"
        leftIcon={<FoundationIcon />}
      />
      <Menu.Item
        to="/modelling-session"
        primaryText="Sessions"
        leftIcon={<AccountTreeIcon />}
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
