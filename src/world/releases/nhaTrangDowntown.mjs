import { defineWorldRelease } from "../worldRelease.mjs";

export const NHA_TRANG_DOWNTOWN_RELEASE_ID = "nha-trang-downtown-v3";

export const NHA_TRANG_DOWNTOWN_RELEASE = defineWorldRelease({
  id: NHA_TRANG_DOWNTOWN_RELEASE_ID,
  version: "0.3.0",
  status: "planned",
  title: "Nha Trang downtown corridor miniature city",
  bounds: [109.179, 12.193, 109.22, 12.263],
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
      purpose:
        "Roads, names, paths, land use, vegetation, water, beaches, and mapped places",
    },
    {
      id: "overture-buildings",
      license: "ODbL-1.0",
      url: "https://docs.overturemaps.org/guides/buildings/",
      attribution: "© OpenStreetMap contributors, Overture Maps Foundation",
      purpose:
        "OSM-first conflated building footprints and compatible open coverage infill",
    },
  ],
  artifacts: [],
  limitations: [
    "This full corridor remains a planned, unpublished preview until geographic and traversal QA passes.",
    "The Geofabrik adapter imports bounded outer-only multipolygons; relations with inner rings or incomplete outer geometry remain excluded.",
    "Most building heights are labelled inference defaults; exact façades, tenants, trees, and road conditions are not claimed.",
    "Google Maps, Places, Street View, imagery, and tile content are not ingestion sources.",
  ],
});
