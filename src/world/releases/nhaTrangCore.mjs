import { defineWorldRelease } from "../worldRelease.mjs";

export const NHA_TRANG_CORE_BASE_RELEASE_ID = "nha-trang-core-v1";

export const NHA_TRANG_CORE_RELEASE = defineWorldRelease({
  id: NHA_TRANG_CORE_BASE_RELEASE_ID,
  version: "0.1.0",
  status: "planned",
  title: "Nha Trang downtown and beachfront core",
  bounds: [109.185, 12.225, 109.21, 12.255],
  storageCrs: "EPSG:4326",
  gameplayCrs: "EPSG:32649",
  center: {
    crs: "EPSG:4326",
    longitude: 109.1975,
    latitude: 12.24,
  },
  sources: [
    {
      id: "openstreetmap-vietnam",
      license: "ODbL-1.0",
      url: "https://www.openstreetmap.org/copyright",
      attribution: "© OpenStreetMap contributors",
      purpose: "Roads, names, paths, land use, vegetation, and mapped places",
    },
  ],
  artifacts: [],
  limitations: [
    "The area of interest is provisional until reviewed as a GeoJSON release boundary.",
    "No exact façade, tenant, tree, or road-condition accuracy is claimed.",
    "Google Maps, Places, Street View, and Google tile content are not ingestion sources.",
  ],
});
