import { AppBar, TitlePortal, ToggleThemeButton } from "react-admin";
import { Link as RouterLink } from "react-router-dom";
import { Box, Link, Typography, IconButton } from "@mui/material";
import { Settings as SettingsIcon } from "@mui/icons-material";
import { FONT_MONO, ENTITY_COLORS } from "./tokens";

const BrandMark = () => (
  <Box sx={{ display: "flex", alignItems: "center", gap: 1, mr: 2 }}>
    <Box sx={{ display: "flex", gap: "2px" }}>
      {Object.values(ENTITY_COLORS)
        .slice(0, 5)
        .map((c, i) => (
          <Box
            key={i}
            sx={{
              width: 3,
              height: 14,
              backgroundColor: c,
              borderRadius: "1px",
              opacity: 0.9,
            }}
          />
        ))}
    </Box>
    <Typography
      sx={{
        fontFamily: FONT_MONO,
        fontSize: "0.72rem",
        fontWeight: 500,
        letterSpacing: "0.08em",
        opacity: 0.85,
      }}
    >
      RELICA
    </Typography>
  </Box>
);

export const MyAppBar = () => (
  <AppBar
    sx={{
      "& .RaAppBar-toolbar": {
        minHeight: "44px !important",
        px: 1.5,
      },
    }}
  >
    <BrandMark />
    <TitlePortal
      sx={{
        fontSize: "0.78rem",
        fontWeight: 400,
        opacity: 0.5,
        flex: 1,
      }}
    />
    <Box sx={{ display: "flex", alignItems: "center", gap: 0.25 }}>
      <ToggleThemeButton />
      <Link component={RouterLink} to="/settings" sx={{ display: "flex" }}>
        <IconButton size="small" color="inherit" sx={{ opacity: 0.5 }}>
          <SettingsIcon sx={{ fontSize: "1.1rem" }} />
        </IconButton>
      </Link>
    </Box>
  </AppBar>
);
