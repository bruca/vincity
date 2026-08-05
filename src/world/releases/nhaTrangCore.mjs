import { defineWorldRelease } from "../worldRelease.mjs";

export const NHA_TRANG_CORE_RELEASE_ID = "nha-trang-core-v2";

export const NHA_TRANG_CORE_RELEASE = defineWorldRelease({
  id: NHA_TRANG_CORE_RELEASE_ID,
  version: "0.2.0",
  status: "planned",
  title: "Nha Trang downtown miniature city core",
  bounds: [109.1927, 12.239, 109.199, 12.2441],
  storageCrs: "EPSG:4326",
  gameplayCrs: "EPSG:32649",
  center: {
    crs: "EPSG:4326",
    longitude: 109.19585,
    latitude: 12.24155,
  },
  sources: [
    {
      id: "openstreetmap-vietnam",
      license: "ODbL-1.0",
      url: "https://www.openstreetmap.org/copyright",
      attribution: "© OpenStreetMap contributors",
      purpose: "Roads, names, paths, land use, vegetation, and mapped places",
    },
    {
      id: "overture-buildings",
      license: "ODbL-1.0",
      url: "https://docs.overturemaps.org/guides/buildings/",
      attribution: "© OpenStreetMap contributors, Overture Maps Foundation",
      purpose:
        "OSM-first conflated building footprints and open coverage infill",
    },
  ],
  artifacts: [],
  limitations: [
    "The bounded v2 preview remains planned until its GeoJSON release boundary is reviewed.",
    "No exact façade, tenant, tree, or road-condition accuracy is claimed.",
    "Overture ML-source footprints improve coverage but remain lower-confidence geometry requiring visual and conflict review.",
    "Google Maps, Places, Street View, and Google tile content are not ingestion sources.",
  ],
});
