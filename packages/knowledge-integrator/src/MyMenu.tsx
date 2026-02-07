import { Menu } from "react-admin";
import { 
  Label as LabelIcon,
  TravelExplore as TravelExploreIcon,
  BlurCircular as BlurCircularIcon,
  Plumbing as PlumbingIcon,
  Folder as FolderIcon,
  Foundation as FoundationIcon
} from "@mui/icons-material";

export const MyMenu = () => (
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
  </Menu>
);
