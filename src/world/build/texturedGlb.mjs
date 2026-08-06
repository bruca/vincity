import { deflateSync } from "node:zlib";
import earcut from "earcut";
import {
  EngineContractError,
  assertIdentifier,
  deepFreeze,
} from "../../engine/contracts.mjs";
import { localizeWgs84 } from "./projection.mjs";
import { partitionMeshBucketsToWorldTiles } from "./renderTiles.mjs";
import {
  createCityBuilderVisualProfile,
  resolveCityBuilderRecipe,
  stableStyleHash,
} from "./cityBuilderBuildingStyle.mjs";

const MAX_VERTICES = 250_000;
const MAX_CITY_SCALE_VERTICES = 2_500_000;
const MAX_PROCEDURAL_TREES = 48;
const MAX_STREETLIGHTS = 64;
const TEXTURE_SIZE = 32;
const DEFAULT_WORLD_BUILD_RECIPE = Object.freeze({
  id: "textured-city-massing",
  version: "2.0.0",
  seed: "vincity-default-world-art",
});
const ART_RECIPE = resolveCityBuilderRecipe(
  DEFAULT_WORLD_BUILD_RECIPE,
).artRecipe;

export const DEVELOPMENT_BUILDING_VISUAL_RECIPE = deepFreeze({
  id: "vincity-generic-building-visual-augmentation",
  version: "1.0.0",
  generator: "deterministic-procedural",
  purpose:
    "Original generic facade panels and trim layered over a canonical mock building; no image or model input.",
  maximumInwardTrimDepthM: 0.04,
  maximumInwardAwningDepthM: 0.24,
});

export const LICENSED_IMAGERY_BUILDING_VISUAL_RECIPE = deepFreeze({
  id: "vincity-licensed-imagery-building-visual",
  version: "1.0.0",
  generator: "deterministic-procedural",
  purpose:
    "Generic facade colours and coarse rhythm guided by a rights-cleared, non-reconstructive street-image descriptor; no source pixels, text, logos, geometry, or business identity are copied.",
  maximumInwardTrimDepthM: 0.04,
  maximumInwardAwningDepthM: 0.24,
});

// This palette is original generic game art. It is not derived from imagery or
// intended to reproduce any observed Nha Trang facade, storefront, or brand.
const MATERIALS = Object.freeze({
  ground: {
    style: "ground",
    base: [218, 211, 196],
    accent: [234, 228, 213],
    dark: [196, 190, 177],
    roughness: 1,
  },
  asphalt: {
    style: "asphalt",
    base: [48, 57, 63],
    accent: [67, 75, 79],
    dark: [35, 42, 47],
    roughness: 0.96,
  },
  sidewalk: {
    style: "pavers",
    base: [178, 174, 164],
    accent: [201, 197, 186],
    dark: [142, 140, 134],
    roughness: 0.94,
  },
  roadMarking: {
    style: "paint",
    base: [244, 215, 112],
    accent: [255, 235, 157],
    dark: [216, 184, 83],
    roughness: 0.72,
  },
  facadeCream: {
    style: "facade",
    base: [224, 209, 179],
    accent: [248, 237, 209],
    dark: [91, 129, 142],
    roughness: 0.86,
  },
  facadeCoral: {
    style: "facade",
    base: [203, 132, 106],
    accent: [232, 166, 137],
    dark: [65, 105, 121],
    roughness: 0.86,
  },
  facadeSea: {
    style: "facade",
    base: [142, 187, 177],
    accent: [185, 218, 203],
    dark: [55, 94, 112],
    roughness: 0.86,
  },
  facadeOchre: {
    style: "facade",
    base: [207, 169, 103],
    accent: [235, 203, 139],
    dark: [70, 105, 119],
    roughness: 0.87,
  },
  facadeBlue: {
    style: "facade",
    base: [136, 169, 190],
    accent: [184, 207, 216],
    dark: [51, 84, 102],
    roughness: 0.85,
  },
  storefront: {
    style: "storefront",
    base: [202, 190, 169],
    accent: [238, 220, 184],
    dark: [42, 75, 88],
    roughness: 0.68,
  },
  roofTerracotta: {
    style: "roof-tile",
    base: [158, 78, 57],
    accent: [191, 103, 75],
    dark: [118, 59, 48],
    roughness: 0.93,
  },
  roofConcrete: {
    style: "roof-concrete",
    base: [178, 180, 174],
    accent: [207, 208, 197],
    dark: [145, 148, 142],
    roughness: 0.96,
  },
  roofTeal: {
    style: "roof-metal",
    base: [66, 126, 128],
    accent: [93, 157, 154],
    dark: [44, 91, 96],
    roughness: 0.72,
    metallic: 0.08,
  },
  green: {
    style: "grass",
    base: [78, 139, 83],
    accent: [108, 161, 96],
    dark: [56, 111, 69],
    roughness: 1,
  },
  sand: {
    style: "ground",
    base: [224, 198, 143],
    accent: [239, 219, 171],
    dark: [195, 165, 112],
    roughness: 1,
  },
  water: {
    style: "water",
    base: [39, 132, 171],
    accent: [75, 174, 201],
    dark: [30, 103, 149],
    roughness: 0.26,
    metallic: 0.04,
  },
  treeTrunk: {
    style: "bark",
    base: [91, 68, 47],
    accent: [119, 87, 55],
    dark: [65, 52, 40],
    roughness: 1,
  },
  treeFoliage: {
    style: "foliage",
    base: [43, 111, 65],
    accent: [73, 145, 75],
    dark: [28, 81, 55],
    roughness: 0.98,
  },
  treeFoliageLight: {
    style: "foliage",
    base: [75, 139, 72],
    accent: [111, 166, 83],
    dark: [48, 105, 60],
    roughness: 0.98,
  },
  streetMetal: {
    style: "metal",
    base: [57, 70, 73],
    accent: [92, 106, 107],
    dark: [38, 48, 53],
    roughness: 0.62,
    metallic: 0.38,
  },
  streetLight: {
    style: "light",
    base: [255, 229, 159],
    accent: [255, 247, 211],
    dark: [221, 182, 98],
    roughness: 0.35,
    emissive: [0.28, 0.2, 0.08],
  },
  placeCafe: {
    style: "place",
    base: [206, 108, 69],
    accent: [239, 154, 91],
    dark: [158, 73, 54],
    roughness: 0.76,
  },
  placeStay: {
    style: "place",
    base: [62, 139, 157],
    accent: [100, 181, 190],
    dark: [43, 98, 125],
    roughness: 0.76,
  },
  placeRetail: {
    style: "place",
    base: [205, 148, 58],
    accent: [239, 187, 88],
    dark: [157, 103, 43],
    roughness: 0.76,
  },
  placeGeneral: {
    style: "place",
    base: [114, 100, 165],
    accent: [158, 143, 196],
    dark: [81, 71, 127],
    roughness: 0.76,
  },
  dioramaGround: {
    style: "flat",
    base: [232, 238, 244],
    accent: [232, 238, 244],
    dark: [232, 238, 244],
    roughness: 0.98,
  },
  dioramaAsphalt: {
    style: "flat",
    base: [56, 56, 61],
    accent: [56, 56, 61],
    dark: [56, 56, 61],
    roughness: 0.92,
  },
  dioramaSidewalk: {
    style: "flat",
    base: [160, 168, 201],
    accent: [160, 168, 201],
    dark: [160, 168, 201],
    roughness: 0.9,
  },
  dioramaRoadMarking: {
    style: "flat",
    base: [255, 255, 255],
    accent: [255, 255, 255],
    dark: [255, 255, 255],
    roughness: 0.7,
  },
  dioramaFacadeOrange: {
    style: "flat",
    base: [255, 126, 68],
    accent: [255, 126, 68],
    dark: [255, 126, 68],
    roughness: 0.84,
  },
  dioramaFacadeCoral: {
    style: "flat",
    base: [207, 83, 79],
    accent: [207, 83, 79],
    dark: [207, 83, 79],
    roughness: 0.84,
  },
  dioramaFacadeBlue: {
    style: "flat",
    base: [103, 148, 217],
    accent: [103, 148, 217],
    dark: [103, 148, 217],
    roughness: 0.84,
  },
  dioramaFacadeGreen: {
    style: "flat",
    base: [97, 203, 139],
    accent: [97, 203, 139],
    dark: [97, 203, 139],
    roughness: 0.84,
  },
  dioramaFacadePurple: {
    style: "flat",
    base: [168, 120, 232],
    accent: [168, 120, 232],
    dark: [168, 120, 232],
    roughness: 0.84,
  },
  dioramaTrim: {
    style: "flat",
    base: [253, 228, 199],
    accent: [253, 228, 199],
    dark: [253, 228, 199],
    roughness: 0.82,
  },
  dioramaRoof: {
    style: "flat",
    base: [208, 232, 255],
    accent: [208, 232, 255],
    dark: [208, 232, 255],
    roughness: 0.88,
  },
  dioramaWindow: {
    style: "flat",
    base: [79, 82, 96],
    accent: [79, 82, 96],
    dark: [79, 82, 96],
    roughness: 0.58,
  },
  dioramaStorefront: {
    style: "flat",
    base: [56, 56, 61],
    accent: [56, 56, 61],
    dark: [56, 56, 61],
    roughness: 0.58,
  },
  dioramaGreen: {
    style: "flat",
    base: [97, 203, 139],
    accent: [97, 203, 139],
    dark: [97, 203, 139],
    roughness: 0.98,
  },
  dioramaSand: {
    style: "flat",
    base: [244, 207, 133],
    accent: [244, 207, 133],
    dark: [244, 207, 133],
    roughness: 0.98,
  },
  dioramaWater: {
    style: "flat",
    base: [103, 148, 217],
    accent: [103, 148, 217],
    dark: [103, 148, 217],
    roughness: 0.32,
  },
  dioramaTreeTrunk: {
    style: "flat",
    base: [176, 96, 65],
    accent: [176, 96, 65],
    dark: [176, 96, 65],
    roughness: 0.96,
  },
  dioramaTreeFoliage: {
    style: "flat",
    base: [97, 203, 139],
    accent: [97, 203, 139],
    dark: [97, 203, 139],
    roughness: 0.96,
  },
  dioramaTreeFoliageLight: {
    style: "flat",
    base: [134, 219, 168],
    accent: [134, 219, 168],
    dark: [134, 219, 168],
    roughness: 0.96,
  },
  dioramaStreetMetal: {
    style: "flat",
    base: [253, 228, 199],
    accent: [253, 228, 199],
    dark: [253, 228, 199],
    roughness: 0.62,
  },
  dioramaStreetLight: {
    style: "flat",
    base: [255, 192, 68],
    accent: [255, 192, 68],
    dark: [255, 192, 68],
    roughness: 0.35,
    emissive: [0.28, 0.2, 0.08],
  },
  dioramaPlaceCafe: {
    style: "flat",
    base: [255, 126, 68],
    accent: [255, 126, 68],
    dark: [255, 126, 68],
    roughness: 0.76,
  },
  dioramaPlaceStay: {
    style: "flat",
    base: [103, 148, 217],
    accent: [103, 148, 217],
    dark: [103, 148, 217],
    roughness: 0.76,
  },
  dioramaPlaceRetail: {
    style: "flat",
    base: [255, 192, 68],
    accent: [255, 192, 68],
    dark: [255, 192, 68],
    roughness: 0.76,
  },
  dioramaPlaceGeneral: {
    style: "flat",
    base: [168, 120, 232],
    accent: [168, 120, 232],
    dark: [168, 120, 232],
    roughness: 0.76,
  },
});

const FACADE_MATERIALS = Object.freeze([
  "facadeCream",
  "facadeCoral",
  "facadeSea",
  "facadeOchre",
  "facadeBlue",
]);
const ROOF_MATERIALS = Object.freeze([
  "roofTerracotta",
  "roofConcrete",
  "roofTeal",
]);
const CITY_BUILDER_PALETTES = Object.freeze({
  sandstone: Object.freeze({
    facade: "facadeCream",
    accent: "facadeOchre",
    roof: "roofConcrete",
  }),
  sunset: Object.freeze({
    facade: "facadeCoral",
    accent: "facadeCream",
    roof: "roofTerracotta",
  }),
  "sea-glass": Object.freeze({
    facade: "facadeSea",
    accent: "facadeCream",
    roof: "roofTeal",
  }),
  ochre: Object.freeze({
    facade: "facadeOchre",
    accent: "facadeCream",
    roof: "roofTerracotta",
  }),
  "blue-stone": Object.freeze({
    facade: "facadeBlue",
    accent: "facadeCream",
    roof: "roofConcrete",
  }),
});
const DIORAMA_PALETTES = Object.freeze({
  sandstone: Object.freeze({
    facade: "dioramaFacadeOrange",
    accent: "dioramaTrim",
    roof: "dioramaRoof",
    window: "dioramaWindow",
    storefront: "dioramaStorefront",
  }),
  sunset: Object.freeze({
    facade: "dioramaFacadeCoral",
    accent: "dioramaTrim",
    roof: "dioramaRoof",
    window: "dioramaWindow",
    storefront: "dioramaStorefront",
  }),
  "sea-glass": Object.freeze({
    facade: "dioramaFacadeGreen",
    accent: "dioramaTrim",
    roof: "dioramaRoof",
    window: "dioramaWindow",
    storefront: "dioramaStorefront",
  }),
  ochre: Object.freeze({
    facade: "dioramaFacadeOrange",
    accent: "dioramaTrim",
    roof: "dioramaRoof",
    window: "dioramaWindow",
    storefront: "dioramaStorefront",
  }),
  "blue-stone": Object.freeze({
    facade: "dioramaFacadeBlue",
    accent: "dioramaTrim",
    roof: "dioramaRoof",
    window: "dioramaWindow",
    storefront: "dioramaStorefront",
  }),
});
const NON_MOTORIZED_ROADS = new Set([
  "cycleway",
  "footway",
  "path",
  "pedestrian",
  "steps",
]);
const ROAD_ASPHALT_ELEVATION_M = 0.08;
const ROAD_SIDEWALK_ELEVATION_M = 0.13;
const ROAD_MARKING_ELEVATION_M = 0.155;
const DIORAMA_ROAD_SIDEWALK_JOIN_ELEVATION_M = 0.165;
const DIORAMA_ROAD_BEND_ELEVATION_M = 0.18;
const DIORAMA_ROAD_JUNCTION_ELEVATION_M = 0.18;

function isDioramaRecipe(recipe) {
  return recipe.presentationProfile === "flat-diorama";
}

function meshBucket() {
  return { positions: [], normals: [], uvs: [], indices: [] };
}

function addVertex(bucket, [x, y, z], [nx, ny, nz], [u, v]) {
  const index = bucket.positions.length / 3;
  bucket.positions.push(x, y, z);
  bucket.normals.push(nx, ny, nz);
  bucket.uvs.push(u, v);
  return index;
}

function addQuad(
  bucket,
  points,
  normal,
  uvs = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ],
) {
  const start = bucket.positions.length / 3;
  points.forEach((point, index) =>
    addVertex(bucket, point, normal, uvs[index]),
  );
  bucket.indices.push(start, start + 1, start + 2, start, start + 2, start + 3);
}

function addTriangle(bucket, points, normals, uvs) {
  const start = bucket.positions.length / 3;
  points.forEach((point, index) =>
    addVertex(bucket, point, normals[index], uvs[index]),
  );
  bucket.indices.push(start, start + 1, start + 2);
}

function addUpwardQuad(bucket, points, uvs) {
  const [first, second, third] = points;
  const geometricNormalY =
    (second[2] - first[2]) * (third[0] - first[0]) -
    (second[0] - first[0]) * (third[2] - first[2]);
  if (geometricNormalY >= 0) {
    addQuad(bucket, points, [0, 1, 0], uvs);
    return;
  }
  const order = [0, 3, 2, 1];
  addQuad(
    bucket,
    order.map((index) => points[index]),
    [0, 1, 0],
    uvs ? order.map((index) => uvs[index]) : undefined,
  );
}

function polygonPoints(feature, origin) {
  const ring = feature.geometry.coordinates[0];
  return ring
    .slice(0, -1)
    .map((coordinate) => localizeWgs84(coordinate, origin));
}

function polygonArea(points) {
  let area = 0;
  for (let index = 0; index < points.length; index += 1) {
    const current = points[index];
    const next = points[(index + 1) % points.length];
    area += current.x * next.z - next.x * current.z;
  }
  return Math.abs(area) / 2;
}

function addHorizontalPolygon(bucket, points, elevationM, textureScaleM = 8) {
  if (points.length < 3) return;
  const flattened = points.flatMap(({ x, z }) => [x, z]);
  const triangles = earcut(flattened, null, 2);
  const start = bucket.positions.length / 3;
  for (const { x, z } of points) {
    addVertex(
      bucket,
      [x, elevationM, z],
      [0, 1, 0],
      [x / textureScaleM, z / textureScaleM],
    );
  }
  for (let offset = 0; offset < triangles.length; offset += 3) {
    const first = triangles[offset];
    const second = triangles[offset + 1];
    const third = triangles[offset + 2];
    const firstPoint = points[first];
    const secondPoint = points[second];
    const thirdPoint = points[third];
    const geometricNormalY =
      (secondPoint.z - firstPoint.z) * (thirdPoint.x - firstPoint.x) -
      (secondPoint.x - firstPoint.x) * (thirdPoint.z - firstPoint.z);
    if (geometricNormalY >= 0) {
      bucket.indices.push(start + first, start + second, start + third);
    } else {
      bucket.indices.push(start + first, start + third, start + second);
    }
  }
}

function stableHash(value) {
  let result = 2166136261;
  for (const character of value) {
    result ^= character.codePointAt(0);
    result = Math.imul(result, 16777619);
  }
  return result >>> 0;
}

function stableFraction(value) {
  return stableHash(value) / 0x1_0000_0000;
}

function segmentFrame(start, end) {
  const deltaX = end.x - start.x;
  const deltaZ = end.z - start.z;
  const length = Math.hypot(deltaX, deltaZ);
  if (length < 0.01) return null;
  const along = { x: deltaX / length, z: deltaZ / length };
  return {
    length,
    along,
    across: { x: -along.z, z: along.x },
  };
}

function outwardFrame(start, end, polygon) {
  const frame = segmentFrame(start, end);
  if (!frame) return null;
  const midpoint = { x: (start.x + end.x) / 2, z: (start.z + end.z) / 2 };
  const sampleDistance = Math.min(0.08, frame.length / 8);
  const candidateInside = pointInPolygon(
    {
      x: midpoint.x + frame.across.x * sampleDistance,
      z: midpoint.z + frame.across.z * sampleDistance,
    },
    polygon,
  );
  const direction = candidateInside ? -1 : 1;
  return {
    ...frame,
    outward: {
      x: frame.across.x * direction,
      z: frame.across.z * direction,
    },
  };
}

function addWallBand(bucket, start, end, bottom, top, normal, length) {
  addQuad(
    bucket,
    [
      [start.x, bottom, start.z],
      [end.x, bottom, end.z],
      [end.x, top, end.z],
      [start.x, top, start.z],
    ],
    [normal.x, 0, normal.z],
    [
      [0, 0],
      [length / 4, 0],
      [length / 4, (top - bottom) / 3.2],
      [0, (top - bottom) / 3.2],
    ],
  );
}

function addOrientedBox(
  bucket,
  { x, z },
  along,
  across,
  length,
  width,
  bottom,
  height,
) {
  const halfLengthX = (along.x * length) / 2;
  const halfLengthZ = (along.z * length) / 2;
  const halfWidthX = (across.x * width) / 2;
  const halfWidthZ = (across.z * width) / 2;
  const corners = [
    [x - halfLengthX - halfWidthX, z - halfLengthZ - halfWidthZ],
    [x + halfLengthX - halfWidthX, z + halfLengthZ - halfWidthZ],
    [x + halfLengthX + halfWidthX, z + halfLengthZ + halfWidthZ],
    [x - halfLengthX + halfWidthX, z - halfLengthZ + halfWidthZ],
  ];
  const top = bottom + height;
  addUpwardQuad(
    bucket,
    corners.map(([cornerX, cornerZ]) => [cornerX, top, cornerZ]),
  );
  for (let index = 0; index < corners.length; index += 1) {
    const current = corners[index];
    const next = corners[(index + 1) % corners.length];
    const frame = segmentFrame(
      { x: current[0], z: current[1] },
      { x: next[0], z: next[1] },
    );
    addQuad(
      bucket,
      [
        [current[0], bottom, current[1]],
        [next[0], bottom, next[1]],
        [next[0], top, next[1]],
        [current[0], top, current[1]],
      ],
      [frame.across.x, 0, frame.across.z],
    );
  }
}

function addFacadePanel(
  bucket,
  { x, z },
  frame,
  length,
  bottom,
  height,
  offsetM = 0.012,
) {
  const halfLengthX = (frame.along.x * length) / 2;
  const halfLengthZ = (frame.along.z * length) / 2;
  const offsetX = frame.outward.x * offsetM;
  const offsetZ = frame.outward.z * offsetM;
  const start = [x - halfLengthX + offsetX, bottom, z - halfLengthZ + offsetZ];
  const end = [x + halfLengthX + offsetX, bottom, z + halfLengthZ + offsetZ];
  addQuad(
    bucket,
    [
      start,
      end,
      [end[0], bottom + height, end[2]],
      [start[0], bottom + height, start[2]],
    ],
    [frame.outward.x, 0, frame.outward.z],
  );
}

function incrementCounter(counters, key) {
  counters[key] = (counters[key] || 0) + 1;
}

function polygonCenter(points) {
  return points.reduce(
    (center, point) => ({
      x: center.x + point.x / points.length,
      z: center.z + point.z / points.length,
    }),
    { x: 0, z: 0 },
  );
}

function polygonIsConvex(points) {
  let winding = 0;
  for (let index = 0; index < points.length; index += 1) {
    const prior = points[(index + points.length - 1) % points.length];
    const current = points[index];
    const next = points[(index + 1) % points.length];
    const cross =
      (current.x - prior.x) * (next.z - current.z) -
      (current.z - prior.z) * (next.x - current.x);
    if (Math.abs(cross) < 1e-8) continue;
    const direction = Math.sign(cross);
    if (winding !== 0 && direction !== winding) return false;
    winding = direction;
  }
  return winding !== 0;
}

function insetPolygon(points, amount) {
  if (!polygonIsConvex(points)) return null;
  const center = polygonCenter(points);
  if (!pointInPolygon(center, points)) return null;
  const inset = points.map((point) => {
    const distance = Math.hypot(point.x - center.x, point.z - center.z);
    const ratio = distance > amount ? (distance - amount) / distance : 0.55;
    return {
      x: center.x + (point.x - center.x) * ratio,
      y: 0,
      z: center.z + (point.z - center.z) * ratio,
    };
  });
  return inset.every((point) => pointInPolygon(point, points)) ? inset : null;
}

function fallbackVisualProfile(feature, points, recipe) {
  const xs = points.map(({ x }) => x);
  const zs = points.map(({ z }) => z);
  const heightM = feature.properties.heightM;
  return createCityBuilderVisualProfile({
    feature,
    mockProfile: {
      massing: {
        footprintAreaM2: polygonArea(points),
        eastWestSpanM: Math.max(...xs) - Math.min(...xs),
        northSouthSpanM: Math.max(...zs) - Math.min(...zs),
        heightM,
      },
    },
    recipe,
  });
}

function addCanopyBuilding(buckets, points, heightM, palette, details) {
  const slabDepthM = Math.min(0.4, Math.max(0.22, heightM * 0.08));
  const slabBottomM = Math.max(0.2, heightM - slabDepthM);
  addHorizontalPolygon(buckets[palette.roof], points, heightM, 5.5);
  for (let index = 0; index < points.length; index += 1) {
    const current = points[index];
    const next = points[(index + 1) % points.length];
    const frame = outwardFrame(current, next, points);
    if (!frame) continue;
    addWallBand(
      buckets[palette.roof],
      current,
      next,
      slabBottomM,
      heightM,
      frame.outward,
      frame.length,
    );
  }
  const columnCount = Math.min(8, points.length);
  for (let index = 0; index < columnCount; index += 1) {
    const pointIndex = Math.floor((index * points.length) / columnCount);
    const point = points[pointIndex];
    const next = points[(pointIndex + 1) % points.length];
    const frame = outwardFrame(point, next, points);
    if (!frame) continue;
    const column = {
      x: (point.x + next.x) / 2 - frame.outward.x * 0.32,
      z: (point.z + next.z) / 2 - frame.outward.z * 0.32,
    };
    if (!pointInPolygon(column, points)) continue;
    addCylinder(
      buckets[palette.accent],
      column,
      0.18,
      0.12,
      Math.max(0.3, slabBottomM - 0.12),
      6,
    );
    details.canopyColumnCount += 1;
  }
}

function addDioramaWindows(
  buckets,
  points,
  wallTopM,
  profile,
  palette,
  details,
) {
  const maximumRows = profile.facade.maximumWindowRows || 0;
  const maximumColumns = profile.facade.maximumWindowColumns || 0;
  if (
    !profile.facade.modeledWindows ||
    !palette.window ||
    maximumRows === 0 ||
    maximumColumns === 0
  ) {
    return;
  }
  const windowBaseM = profile.facade.storefront
    ? Math.min(wallTopM, 3.48)
    : 0.35;
  const availableHeightM = wallTopM - windowBaseM - 0.35;
  if (availableHeightM < 0.65) return;
  const rowCount = Math.min(
    maximumRows,
    Math.max(1, Math.floor(availableHeightM / 2.1)),
  );
  const rowSlotHeightM = availableHeightM / rowCount;
  const windowHeightM = Math.min(1.35, rowSlotHeightM * 0.62);

  for (let index = 0; index < points.length; index += 1) {
    const current = points[index];
    const next = points[(index + 1) % points.length];
    const frame = outwardFrame(current, next, points);
    if (!frame || frame.length < 1.1) continue;
    const availableLengthM = frame.length - 0.5;
    const columnCount = Math.min(
      maximumColumns,
      Math.max(1, Math.floor(availableLengthM / 2.2)),
    );
    const columnSlotWidthM = availableLengthM / columnCount;
    const windowWidthM = Math.min(1.35, columnSlotWidthM * 0.58);
    for (let row = 0; row < rowCount; row += 1) {
      const bottomM =
        windowBaseM + rowSlotHeightM * (row + 0.5) - windowHeightM / 2;
      for (let column = 0; column < columnCount; column += 1) {
        const center = pointAlong(
          current,
          frame,
          0.25 + columnSlotWidthM * (column + 0.5),
        );
        addFacadePanel(
          buckets[palette.window],
          center,
          frame,
          windowWidthM,
          bottomM,
          windowHeightM,
        );
        details.facadeWindowCount += 1;
      }
    }
  }
}

function addFacadeDetails(
  buckets,
  points,
  wallTopM,
  profile,
  palette,
  details,
) {
  if (wallTopM < 1) return;
  addDioramaWindows(buckets, points, wallTopM, profile, palette, details);
  const floorCount = Math.max(1, Math.floor(wallTopM / 3.2));
  const floorBands = Math.min(
    profile.facade.maximumFloorBands,
    Math.max(0, floorCount - 1),
  );
  for (let index = 0; index < points.length; index += 1) {
    const current = points[index];
    const next = points[(index + 1) % points.length];
    const frame = outwardFrame(current, next, points);
    if (!frame || frame.length < 0.8) continue;
    const insetLength = Math.max(0.4, frame.length - 0.24);
    const bandElevations = new Set();
    for (let band = 1; band <= floorBands; band += 1) {
      const representedFloor = Math.max(
        1,
        Math.round((band * floorCount) / (floorBands + 1)),
      );
      const elevationM = Math.min(wallTopM - 0.14, representedFloor * 3.2);
      if (elevationM <= 0.2 || bandElevations.has(elevationM)) continue;
      bandElevations.add(elevationM);
      const center = pointAlong(current, frame, frame.length / 2);
      addFacadePanel(
        buckets[palette.accent],
        center,
        frame,
        insetLength,
        elevationM,
        0.08,
      );
      details.facadeFloorBandCount += 1;
    }

    const bayCount = Math.min(
      profile.facade.maximumBays,
      Math.max(0, Math.floor(frame.length / profile.facade.bayWidthM) - 1),
    );
    for (let bay = 1; bay <= bayCount; bay += 1) {
      const center = pointAlong(
        current,
        frame,
        (frame.length * bay) / (bayCount + 1),
      );
      addFacadePanel(
        buckets[palette.accent],
        center,
        frame,
        0.08,
        0.2,
        Math.max(0.2, wallTopM - 0.4),
      );
      details.facadeBayCount += 1;
    }

    if (profile.facade.storefront && wallTopM > 2.7 && frame.length >= 1.2) {
      const awningDepthM = Math.min(0.36, frame.length / 12);
      addOrientedBox(
        buckets[palette.roof],
        {
          x: (current.x + next.x) / 2 - frame.outward.x * (awningDepthM / 2),
          z: (current.z + next.z) / 2 - frame.outward.z * (awningDepthM / 2),
        },
        frame.along,
        frame.outward,
        Math.max(0.6, frame.length - 0.3),
        awningDepthM,
        Math.min(2.82, wallTopM - 0.18),
        0.1,
      );
      details.awningSegmentCount += 1;
    }
  }
}

function addBuilding(
  buckets,
  feature,
  origin,
  details,
  recipe,
  visualProfiles,
) {
  const points = polygonPoints(feature, origin);
  if (points.length < 3) return;
  const heightM = feature.properties.heightM;
  const profile =
    visualProfiles?.get(feature.id) ||
    fallbackVisualProfile(feature, points, recipe);
  const identity = stableStyleHash(`${recipe.seed}:${feature.id}:render`);
  const palettes = isDioramaRecipe(recipe)
    ? DIORAMA_PALETTES
    : CITY_BUILDER_PALETTES;
  const palette =
    palettes[profile.paletteId] ||
    Object.freeze({
      facade: FACADE_MATERIALS[identity % FACADE_MATERIALS.length],
      accent: "facadeCream",
      roof: ROOF_MATERIALS[(identity >>> 3) % ROOF_MATERIALS.length],
    });

  incrementCounter(details.buildingArchetypes, profile.formArchetype);
  incrementCounter(details.buildingUses, profile.useArchetype);

  // City-scale packs preserve every admitted source footprint in the streamed
  // render products. A single wall band and flat roof per building keeps that
  // coverage bounded; the registered Kenney layer adds richer presentation to
  // the nearby miniature core without changing canonical geometry.
  if (recipe.simplifiedBuildingShells) {
    const wallTopM = Math.max(0.5, heightM);
    for (let index = 0; index < points.length; index += 1) {
      const current = points[index];
      const next = points[(index + 1) % points.length];
      const frame = outwardFrame(current, next, points);
      if (!frame) continue;
      addWallBand(
        buckets[palette.facade],
        current,
        next,
        0.12,
        wallTopM,
        frame.outward,
        frame.length,
      );
    }
    addHorizontalPolygon(buckets[palette.roof], points, wallTopM, 5.5);
    details.buildingCount += 1;
    return;
  }
  if (profile.formArchetype === "canopy") {
    addCanopyBuilding(buckets, points, heightM, palette, details);
    details.buildingCount += 1;
    return;
  }

  const steppedTop =
    profile.roof.style === "stepped-flat" && heightM >= 3.2
      ? insetPolygon(points, Math.min(1.2, Math.max(0.45, heightM * 0.06)))
      : null;
  const parapetHeightM = steppedTop
    ? Math.min(1.1, Math.max(0.55, heightM * 0.08))
    : heightM >= 5
      ? 0.38
      : 0;
  const wallTopM = Math.max(0.5, heightM - parapetHeightM);
  const storefrontTop = profile.facade.storefront
    ? Math.min(wallTopM, 3.25)
    : 0.12;

  for (let index = 0; index < points.length; index += 1) {
    const current = points[index];
    const next = points[(index + 1) % points.length];
    const frame = outwardFrame(current, next, points);
    if (!frame) continue;
    if (profile.facade.storefront) {
      addWallBand(
        buckets[palette.storefront || "storefront"],
        current,
        next,
        0.12,
        storefrontTop,
        frame.outward,
        frame.length,
      );
    }
    if (wallTopM > storefrontTop + 0.05) {
      addWallBand(
        buckets[palette.facade],
        current,
        next,
        storefrontTop,
        wallTopM,
        frame.outward,
        frame.length,
      );
    }
    if (!steppedTop && parapetHeightM > 0 && frame.length >= 1.2) {
      const width = Math.min(0.32, frame.length / 5);
      addOrientedBox(
        buckets[palette.roof],
        {
          x: (current.x + next.x) / 2 - frame.outward.x * (width / 2),
          z: (current.z + next.z) / 2 - frame.outward.z * (width / 2),
        },
        frame.along,
        frame.outward,
        frame.length,
        width,
        wallTopM,
        parapetHeightM,
      );
      details.parapetSegmentCount += 1;
    }
  }
  addHorizontalPolygon(buckets[palette.roof], points, wallTopM, 5.5);
  if (steppedTop) {
    for (let index = 0; index < steppedTop.length; index += 1) {
      const current = steppedTop[index];
      const next = steppedTop[(index + 1) % steppedTop.length];
      const frame = outwardFrame(current, next, steppedTop);
      if (!frame) continue;
      addWallBand(
        buckets[palette.accent],
        current,
        next,
        wallTopM,
        heightM,
        frame.outward,
        frame.length,
      );
    }
    addHorizontalPolygon(buckets[palette.roof], steppedTop, heightM, 5.5);
    details.roofTierCount += 1;
  }
  addFacadeDetails(buckets, points, wallTopM, profile, palette, details);
  details.buildingCount += 1;
}

function addRoadQuad(bucket, start, end, halfWidth, elevation) {
  const frame = segmentFrame(start, end);
  if (!frame) return null;
  const offsetX = frame.across.x * halfWidth;
  const offsetZ = frame.across.z * halfWidth;
  addUpwardQuad(
    bucket,
    [
      [start.x + offsetX, elevation, start.z + offsetZ],
      [end.x + offsetX, elevation, end.z + offsetZ],
      [end.x - offsetX, elevation, end.z - offsetZ],
      [start.x - offsetX, elevation, start.z - offsetZ],
    ],
    [
      [0, 0],
      [0, frame.length / 4],
      [1, frame.length / 4],
      [1, 0],
    ],
  );
  return frame;
}

function addRoadsideBand(
  bucket,
  start,
  end,
  frame,
  side,
  innerOffset,
  outerOffset,
  elevation,
) {
  const inner = {
    x: frame.across.x * innerOffset * side,
    z: frame.across.z * innerOffset * side,
  };
  const outer = {
    x: frame.across.x * outerOffset * side,
    z: frame.across.z * outerOffset * side,
  };
  addUpwardQuad(
    bucket,
    [
      [start.x + inner.x, elevation, start.z + inner.z],
      [end.x + inner.x, elevation, end.z + inner.z],
      [end.x + outer.x, elevation, end.z + outer.z],
      [start.x + outer.x, elevation, start.z + outer.z],
    ],
    [
      [0, 0],
      [0, frame.length / 2],
      [1, frame.length / 2],
      [1, 0],
    ],
  );
}

function roadSidewalkWidthM(widthM) {
  return widthM >= 8 ? 1.8 : 1.35;
}

function roadCoordinateKey(coordinate) {
  return `${coordinate[0]},${coordinate[1]}`;
}

function roadJoinPointKey({ x, z }) {
  return `${Math.round(x * 1_000_000)},${Math.round(z * 1_000_000)}`;
}

function roadJoinCrossProduct(origin, left, right) {
  return (
    (left.x - origin.x) * (right.z - origin.z) -
    (left.z - origin.z) * (right.x - origin.x)
  );
}

function convexRoadJoinPolygon(points) {
  const uniquePoints = [];
  const seen = new Set();
  for (const point of [...points].sort(
    (left, right) => left.x - right.x || left.z - right.z,
  )) {
    const key = roadJoinPointKey(point);
    if (seen.has(key)) continue;
    seen.add(key);
    uniquePoints.push(point);
  }
  if (uniquePoints.length < 3) return [];

  const lower = [];
  for (const point of uniquePoints) {
    while (
      lower.length >= 2 &&
      roadJoinCrossProduct(lower.at(-2), lower.at(-1), point) <= 0
    ) {
      lower.pop();
    }
    lower.push(point);
  }
  const upper = [];
  for (const point of [...uniquePoints].reverse()) {
    while (
      upper.length >= 2 &&
      roadJoinCrossProduct(upper.at(-2), upper.at(-1), point) <= 0
    ) {
      upper.pop();
    }
    upper.push(point);
  }
  const polygon = [...lower.slice(0, -1), ...upper.slice(0, -1)];
  return polygon.length >= 3 && polygonArea(polygon) > 0.000_001 ? polygon : [];
}

function roadJunctionEnvelope(center, incidents, crossSectionPoints) {
  const dominant = [...incidents].sort(
    (left, right) =>
      right.joinOffsetM - left.joinOffsetM ||
      left.segmentId.localeCompare(right.segmentId),
  )[0];
  const projections = crossSectionPoints.map((point) => {
    const deltaX = point.x - center.x;
    const deltaZ = point.z - center.z;
    return {
      along: deltaX * dominant.along.x + deltaZ * dominant.along.z,
      across: deltaX * dominant.across.x + deltaZ * dominant.across.z,
    };
  });
  const minimumAlong = Math.min(...projections.map(({ along }) => along));
  const maximumAlong = Math.max(...projections.map(({ along }) => along));
  const minimumAcross = Math.min(...projections.map(({ across }) => across));
  const maximumAcross = Math.max(...projections.map(({ across }) => across));

  return convexRoadJoinPolygon(
    [
      [minimumAlong, minimumAcross],
      [maximumAlong, minimumAcross],
      [maximumAlong, maximumAcross],
      [minimumAlong, maximumAcross],
    ].map(([along, across]) => ({
      x: center.x + dominant.along.x * along + dominant.across.x * across,
      z: center.z + dominant.along.z * along + dominant.across.z * across,
    })),
  );
}

/**
 * Add presentation-only asphalt joins at exact source vertices. Two-segment
 * bends use the compact convex bevel between their source-width cross-sections.
 * True junctions use a four-corner envelope aligned to the widest incident
 * source segment and cover its raised sidewalk ends. Nearby but distinct
 * coordinates are deliberately never snapped together.
 */
function addDioramaRoadAsphaltJoins(buckets, world, origin, details) {
  const vertices = new Map();
  const roads = world.features
    .filter(({ kind }) => kind === "road")
    .sort((left, right) => left.id.localeCompare(right.id));

  for (const feature of roads) {
    const coordinates = feature.geometry.coordinates;
    const widthM = feature.properties.widthM;
    const halfWidthM = widthM / 2;
    const supportsSidewalk =
      !NON_MOTORIZED_ROADS.has(feature.properties.highway) && widthM >= 3.5;
    const sidewalkWidthM = supportsSidewalk ? roadSidewalkWidthM(widthM) : 0;
    const points = coordinates.map((coordinate) =>
      localizeWgs84(coordinate, origin),
    );

    for (let index = 0; index < points.length - 1; index += 1) {
      const frame = segmentFrame(points[index], points[index + 1]);
      if (!frame) continue;
      const segmentId = `${feature.id}:${index}`;
      for (const endpointIndex of [index, index + 1]) {
        const key = roadCoordinateKey(coordinates[endpointIndex]);
        const vertex = vertices.get(key) || {
          center: points[endpointIndex],
          incidents: new Map(),
        };
        vertex.incidents.set(segmentId, {
          segmentId,
          along: frame.along,
          across: frame.across,
          halfWidthM,
          sidewalkWidthM,
        });
        vertices.set(key, vertex);
      }
    }
  }

  for (const [, vertex] of [...vertices.entries()].sort(([left], [right]) =>
    left.localeCompare(right),
  )) {
    const incidents = [...vertex.incidents.values()];
    if (incidents.length < 2) continue;
    const coversSidewalkEnds = incidents.length >= 3;
    const joinIncidents = incidents.map((incident) => ({
      ...incident,
      joinOffsetM: coversSidewalkEnds
        ? incident.halfWidthM + incident.sidewalkWidthM
        : incident.halfWidthM,
    }));
    const crossSectionPoints = joinIncidents.flatMap(
      ({ across, joinOffsetM }) => [
        {
          x: vertex.center.x + across.x * joinOffsetM,
          z: vertex.center.z + across.z * joinOffsetM,
        },
        {
          x: vertex.center.x - across.x * joinOffsetM,
          z: vertex.center.z - across.z * joinOffsetM,
        },
      ],
    );
    if (
      !coversSidewalkEnds &&
      incidents.every(({ sidewalkWidthM }) => sidewalkWidthM > 0)
    ) {
      const sidewalkCrossSectionPoints = incidents.flatMap(
        ({ across, halfWidthM, sidewalkWidthM }) => {
          const outerOffsetM = halfWidthM + sidewalkWidthM;
          return [
            {
              x: vertex.center.x + across.x * outerOffsetM,
              z: vertex.center.z + across.z * outerOffsetM,
            },
            {
              x: vertex.center.x - across.x * outerOffsetM,
              z: vertex.center.z - across.z * outerOffsetM,
            },
          ];
        },
      );
      const sidewalkPoints = convexRoadJoinPolygon(sidewalkCrossSectionPoints);
      if (sidewalkPoints.length >= 3) {
        addHorizontalPolygon(
          buckets.dioramaSidewalk,
          sidewalkPoints,
          DIORAMA_ROAD_SIDEWALK_JOIN_ELEVATION_M,
          4,
        );
        details.roadSidewalkJoinCount += 1;
      }
    }
    const elevationM = coversSidewalkEnds
      ? DIORAMA_ROAD_JUNCTION_ELEVATION_M
      : DIORAMA_ROAD_BEND_ELEVATION_M;
    const points = coversSidewalkEnds
      ? roadJunctionEnvelope(vertex.center, joinIncidents, crossSectionPoints)
      : convexRoadJoinPolygon(crossSectionPoints);
    if (points.length < 3) continue;
    addHorizontalPolygon(buckets.dioramaAsphalt, points, elevationM, 4);
    details.roadAsphaltJoinCount += 1;
    details.roadAsphaltJoinCornerCount += points.length;
    details.roadAsphaltJoinMaximumCornerCount = Math.max(
      details.roadAsphaltJoinMaximumCornerCount,
      points.length,
    );
  }
}

function pointAlong(start, frame, distance, sideOffset = 0) {
  return {
    x: start.x + frame.along.x * distance + frame.across.x * sideOffset,
    z: start.z + frame.along.z * distance + frame.across.z * sideOffset,
  };
}

function addHorizontalMark(bucket, center, frame, length, width, elevation) {
  const halfLengthX = (frame.along.x * length) / 2;
  const halfLengthZ = (frame.along.z * length) / 2;
  const halfWidthX = (frame.across.x * width) / 2;
  const halfWidthZ = (frame.across.z * width) / 2;
  addUpwardQuad(bucket, [
    [
      center.x - halfLengthX - halfWidthX,
      elevation,
      center.z - halfLengthZ - halfWidthZ,
    ],
    [
      center.x + halfLengthX - halfWidthX,
      elevation,
      center.z + halfLengthZ - halfWidthZ,
    ],
    [
      center.x + halfLengthX + halfWidthX,
      elevation,
      center.z + halfLengthZ + halfWidthZ,
    ],
    [
      center.x - halfLengthX + halfWidthX,
      elevation,
      center.z - halfLengthZ + halfWidthZ,
    ],
  ]);
}

function addCylinder(bucket, center, radius, bottom, height, sides = 8) {
  const top = bottom + height;
  for (let side = 0; side < sides; side += 1) {
    const angle = (side / sides) * Math.PI * 2;
    const nextAngle = ((side + 1) / sides) * Math.PI * 2;
    const current = {
      x: center.x + Math.cos(angle) * radius,
      z: center.z + Math.sin(angle) * radius,
    };
    const next = {
      x: center.x + Math.cos(nextAngle) * radius,
      z: center.z + Math.sin(nextAngle) * radius,
    };
    addQuad(
      bucket,
      [
        [current.x, bottom, current.z],
        [next.x, bottom, next.z],
        [next.x, top, next.z],
        [current.x, top, current.z],
      ],
      [Math.cos(angle + Math.PI / sides), 0, Math.sin(angle + Math.PI / sides)],
      [
        [side / sides, 0],
        [(side + 1) / sides, 0],
        [(side + 1) / sides, height],
        [side / sides, height],
      ],
    );
    addTriangle(
      bucket,
      [
        [center.x, top, center.z],
        [next.x, top, next.z],
        [current.x, top, current.z],
      ],
      [
        [0, 1, 0],
        [0, 1, 0],
        [0, 1, 0],
      ],
      [
        [0.5, 0.5],
        [0, 0],
        [1, 0],
      ],
    );
  }
}

function addCone(bucket, center, radius, bottom, height, sides = 7) {
  const apex = [center.x, bottom + height, center.z];
  const slope = radius / height;
  const normalLength = Math.hypot(1, slope);
  for (let side = 0; side < sides; side += 1) {
    const angle = (side / sides) * Math.PI * 2;
    const nextAngle = ((side + 1) / sides) * Math.PI * 2;
    const midpointAngle = angle + Math.PI / sides;
    const normal = [
      Math.cos(midpointAngle) / normalLength,
      slope / normalLength,
      Math.sin(midpointAngle) / normalLength,
    ];
    addTriangle(
      bucket,
      [
        [
          center.x + Math.cos(angle) * radius,
          bottom,
          center.z + Math.sin(angle) * radius,
        ],
        [
          center.x + Math.cos(nextAngle) * radius,
          bottom,
          center.z + Math.sin(nextAngle) * radius,
        ],
        apex,
      ],
      [normal, normal, normal],
      [
        [side / sides, 0],
        [(side + 1) / sides, 0],
        [(side + 0.5) / sides, 1],
      ],
    );
  }
}

function addEllipsoid(
  bucket,
  center,
  radius,
  verticalRadius,
  sides = 8,
  rings = 4,
) {
  for (let ring = 0; ring < rings; ring += 1) {
    const topPhi = (ring / rings) * Math.PI;
    const bottomPhi = ((ring + 1) / rings) * Math.PI;
    for (let side = 0; side < sides; side += 1) {
      const angle = (side / sides) * Math.PI * 2;
      const nextAngle = ((side + 1) / sides) * Math.PI * 2;
      const point = (phi, theta) => [
        center.x + Math.sin(phi) * Math.cos(theta) * radius,
        center.y + Math.cos(phi) * verticalRadius,
        center.z + Math.sin(phi) * Math.sin(theta) * radius,
      ];
      const normal = (phi, theta) => [
        Math.sin(phi) * Math.cos(theta),
        Math.cos(phi),
        Math.sin(phi) * Math.sin(theta),
      ];
      addQuad(
        bucket,
        [
          point(topPhi, angle),
          point(topPhi, nextAngle),
          point(bottomPhi, nextAngle),
          point(bottomPhi, angle),
        ],
        normal((topPhi + bottomPhi) / 2, angle + Math.PI / sides),
        [
          [side / sides, ring / rings],
          [(side + 1) / sides, ring / rings],
          [(side + 1) / sides, (ring + 1) / rings],
          [side / sides, (ring + 1) / rings],
        ],
      );
    }
  }
}

function addStreetlight(buckets, center, frame, facesRoad, details, materials) {
  addCylinder(buckets[materials.metal], center, 0.07, 0.15, 4.6, 6);
  const towardRoad = {
    x: frame.across.x * facesRoad,
    z: frame.across.z * facesRoad,
  };
  const armCenter = {
    x: center.x + towardRoad.x * 0.34,
    z: center.z + towardRoad.z * 0.34,
  };
  addOrientedBox(
    buckets[materials.metal],
    armCenter,
    towardRoad,
    frame.along,
    0.72,
    0.08,
    4.62,
    0.08,
  );
  addOrientedBox(
    buckets[materials.light],
    {
      x: center.x + towardRoad.x * 0.7,
      z: center.z + towardRoad.z * 0.7,
    },
    towardRoad,
    frame.along,
    0.34,
    0.18,
    4.53,
    0.12,
  );
  details.streetlightCount += 1;
}

function addRoad(buckets, feature, origin, details, recipe) {
  const points = feature.geometry.coordinates.map((coordinate) =>
    localizeWgs84(coordinate, origin),
  );
  const widthM = feature.properties.widthM;
  const halfWidth = widthM / 2;
  const roadClass = feature.properties.highway;
  const supportsVehicles = !NON_MOTORIZED_ROADS.has(roadClass);
  const supportsFurniture = [
    "primary",
    "secondary",
    "tertiary",
    "trunk",
  ].includes(roadClass);
  const identity = stableHash(feature.id);
  const materials = isDioramaRecipe(recipe)
    ? {
        asphalt: "dioramaAsphalt",
        sidewalk: "dioramaSidewalk",
        roadMarking: "dioramaRoadMarking",
        metal: "dioramaStreetMetal",
        light: "dioramaStreetLight",
      }
    : {
        asphalt: "asphalt",
        sidewalk: "sidewalk",
        roadMarking: "roadMarking",
        metal: "streetMetal",
        light: "streetLight",
      };

  for (let index = 0; index < points.length - 1; index += 1) {
    const start = points[index];
    const end = points[index + 1];
    const frame = addRoadQuad(
      buckets[materials.asphalt],
      start,
      end,
      halfWidth,
      ROAD_ASPHALT_ELEVATION_M,
    );
    if (!frame) continue;

    if (supportsVehicles && widthM >= 3.5) {
      const sidewalkWidth = roadSidewalkWidthM(widthM);
      for (const side of [-1, 1]) {
        addRoadsideBand(
          buckets[materials.sidewalk],
          start,
          end,
          frame,
          side,
          halfWidth + 0.08,
          halfWidth + sidewalkWidth,
          ROAD_SIDEWALK_ELEVATION_M,
        );
      }
      details.sidewalkSegmentCount += 2;
    }

    if (supportsVehicles && widthM >= 5) {
      const spacing = widthM >= 9 ? 8 : 10;
      const dashLength = widthM >= 9 ? 3.2 : 2.5;
      const first = ((identity + index * 13) % spacing) + dashLength / 2;
      for (
        let distance = first;
        distance + dashLength / 2 < frame.length;
        distance += spacing
      ) {
        addHorizontalMark(
          buckets[materials.roadMarking],
          pointAlong(start, frame, distance),
          frame,
          dashLength,
          0.14,
          ROAD_MARKING_ELEVATION_M,
        );
        details.roadMarkingCount += 1;
      }
    }

    if (supportsFurniture && details.streetlightCount < MAX_STREETLIGHTS) {
      const spacing = 34;
      const first = 10 + ((identity + index * 7) % 13);
      for (
        let distance = first;
        distance < frame.length - 4 &&
        details.streetlightCount < MAX_STREETLIGHTS;
        distance += spacing
      ) {
        const side =
          ((identity + index + Math.round(distance)) & 1) === 0 ? 1 : -1;
        const center = pointAlong(
          start,
          frame,
          distance,
          side * (halfWidth + 1.05),
        );
        addStreetlight(buckets, center, frame, -side, details, materials);
      }
    }
  }
  details.roadCount += 1;
}

function addTreeAt(buckets, center, identity, details, procedural, recipe) {
  const scale = 0.86 + stableFraction(`${identity}:scale`) * 0.34;
  if (isDioramaRecipe(recipe)) {
    const trunkHeight = 2.2 * scale;
    addCylinder(
      buckets.dioramaTreeTrunk,
      center,
      0.17 * scale,
      0.12,
      trunkHeight,
      6,
    );
    const firstFoliage =
      stableHash(`${identity}:foliage`) % 2 === 0
        ? buckets.dioramaTreeFoliage
        : buckets.dioramaTreeFoliageLight;
    const secondFoliage =
      firstFoliage === buckets.dioramaTreeFoliage
        ? buckets.dioramaTreeFoliageLight
        : buckets.dioramaTreeFoliage;
    addCone(firstFoliage, center, 1.7 * scale, 1.25 * scale, 3.45 * scale, 7);
    addCone(secondFoliage, center, 1.3 * scale, 2.65 * scale, 3.15 * scale, 7);
    details.conicalTreeCount += 1;
    if (procedural) details.proceduralTreeCount += 1;
    else details.sourcedTreeCount += 1;
    return;
  }
  const trunkHeight = 3.1 * scale;
  addCylinder(buckets.treeTrunk, center, 0.16 * scale, 0.12, trunkHeight, 7);
  const foliage =
    stableHash(`${identity}:foliage`) % 2 === 0
      ? buckets.treeFoliage
      : buckets.treeFoliageLight;
  addEllipsoid(
    foliage,
    { x: center.x, y: trunkHeight + 1.2 * scale, z: center.z },
    1.75 * scale,
    2.05 * scale,
    8,
    4,
  );
  addEllipsoid(
    foliage,
    {
      x: center.x + 0.35 * scale,
      y: trunkHeight + 2.1 * scale,
      z: center.z - 0.2 * scale,
    },
    1.25 * scale,
    1.45 * scale,
    7,
    3,
  );
  if (procedural) details.proceduralTreeCount += 1;
  else details.sourcedTreeCount += 1;
}

function squaredDistanceToSegment(point, start, end) {
  const deltaX = end.x - start.x;
  const deltaZ = end.z - start.z;
  const denominator = deltaX ** 2 + deltaZ ** 2;
  if (denominator === 0) {
    return (point.x - start.x) ** 2 + (point.z - start.z) ** 2;
  }
  const position = Math.max(
    0,
    Math.min(
      1,
      ((point.x - start.x) * deltaX + (point.z - start.z) * deltaZ) /
        denominator,
    ),
  );
  const nearest = {
    x: start.x + position * deltaX,
    z: start.z + position * deltaZ,
  };
  return (point.x - nearest.x) ** 2 + (point.z - nearest.z) ** 2;
}

function pointInPolygon(point, polygon) {
  let inside = false;
  for (
    let index = 0, previous = polygon.length - 1;
    index < polygon.length;
    previous = index, index += 1
  ) {
    const current = polygon[index];
    const prior = polygon[previous];
    if (
      current.z > point.z !== prior.z > point.z &&
      point.x <
        ((prior.x - current.x) * (point.z - current.z)) /
          (prior.z - current.z) +
          current.x
    ) {
      inside = !inside;
    }
  }
  return inside;
}

function clearOfCanonicalGeometry(point, exclusions) {
  for (const polygon of exclusions.buildings) {
    if (pointInPolygon(point, polygon)) return false;
    for (let index = 0; index < polygon.length; index += 1) {
      if (
        squaredDistanceToSegment(
          point,
          polygon[index],
          polygon[(index + 1) % polygon.length],
        ) < 6.25
      ) {
        return false;
      }
    }
  }
  for (const road of exclusions.roads) {
    const clearanceSquared = (road.widthM / 2 + 1.8) ** 2;
    for (let index = 0; index < road.points.length - 1; index += 1) {
      if (
        squaredDistanceToSegment(
          point,
          road.points[index],
          road.points[index + 1],
        ) < clearanceSquared
      ) {
        return false;
      }
    }
  }
  return true;
}

function addProceduralGreenery(
  buckets,
  feature,
  origin,
  exclusions,
  occupied,
  details,
  recipe,
) {
  const polygon = polygonPoints(feature, origin);
  if (
    polygon.length < 3 ||
    details.proceduralTreeCount >= MAX_PROCEDURAL_TREES
  ) {
    return;
  }
  const area = polygonArea(polygon);
  const target = Math.min(8, Math.max(1, Math.floor(area / 320)));
  const bounds = polygon.reduce(
    (result, point) => ({
      minX: Math.min(result.minX, point.x),
      maxX: Math.max(result.maxX, point.x),
      minZ: Math.min(result.minZ, point.z),
      maxZ: Math.max(result.maxZ, point.z),
    }),
    { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity },
  );
  let placed = 0;
  for (
    let attempt = 0;
    attempt < target * 18 &&
    placed < target &&
    details.proceduralTreeCount < MAX_PROCEDURAL_TREES;
    attempt += 1
  ) {
    const candidate = {
      x:
        bounds.minX +
        stableFraction(`${feature.id}:tree:${attempt}:x`) *
          (bounds.maxX - bounds.minX),
      z:
        bounds.minZ +
        stableFraction(`${feature.id}:tree:${attempt}:z`) *
          (bounds.maxZ - bounds.minZ),
    };
    if (!pointInPolygon(candidate, polygon)) continue;
    if (
      polygon.some(
        (point, index) =>
          squaredDistanceToSegment(
            candidate,
            point,
            polygon[(index + 1) % polygon.length],
          ) < 4,
      )
    ) {
      continue;
    }
    if (!clearOfCanonicalGeometry(candidate, exclusions)) continue;
    if (
      occupied.some(
        (point) =>
          (point.x - candidate.x) ** 2 + (point.z - candidate.z) ** 2 < 25,
      )
    ) {
      continue;
    }
    occupied.push(candidate);
    addTreeAt(
      buckets,
      candidate,
      `${feature.id}:procedural-tree:${attempt}`,
      details,
      true,
      recipe,
    );
    placed += 1;
  }
}

function placeMaterial(category = "", recipe) {
  const prefix = isDioramaRecipe(recipe) ? "dioramaPlace" : "place";
  if (category.includes("cafe") || category.includes("restaurant")) {
    return `${prefix}Cafe`;
  }
  if (category.includes("hotel") || category.includes("guest_house")) {
    return `${prefix}Stay`;
  }
  if (category.startsWith("shop:")) return `${prefix}Retail`;
  return `${prefix}General`;
}

function addPlace(buckets, feature, origin, details, recipe) {
  const center = localizeWgs84(feature.geometry.coordinates, origin);
  const material = placeMaterial(feature.properties.category, recipe);
  const streetMetal = isDioramaRecipe(recipe)
    ? "dioramaStreetMetal"
    : "streetMetal";
  addCylinder(buckets[material], center, 0.48, 0.14, 0.18, 10);
  addCylinder(buckets[streetMetal], center, 0.055, 0.3, 1.25, 6);
  addEllipsoid(
    buckets[material],
    { x: center.x, y: 1.72, z: center.z },
    0.34,
    0.42,
    8,
    3,
  );
  details.placeBeaconCount += 1;
}

function clampByte(value) {
  return Math.max(0, Math.min(255, Math.round(value)));
}

function tint(color, amount) {
  return [
    clampByte(color[0] + amount),
    clampByte(color[1] + amount),
    clampByte(color[2] + amount),
    255,
  ];
}

function pixelNoise(x, y, seed) {
  let value = Math.imul(x + 17, 0x45d9f3b) ^ Math.imul(y + 31, 0x27d4eb2d);
  value ^= Math.imul(seed + 101, 0x165667b1);
  value ^= value >>> 16;
  value = Math.imul(value, 0x45d9f3b);
  value ^= value >>> 16;
  return (value >>> 0) % 17;
}

function materialPixel(material, x, y, seed) {
  if (material.style === "flat") return [...material.base, 255];
  const noise = pixelNoise(x, y, seed) - 8;
  const localX = x % 16;
  const localY = y % 16;
  if (material.style === "facade") {
    const window = localX >= 3 && localX <= 12 && localY >= 3 && localY <= 11;
    if (window) {
      if (localX === 3 || localY === 3) return tint(material.accent, 12);
      if (localX === 7 || localX === 8) return tint(material.dark, 14);
      return tint(material.dark, noise / 2);
    }
    if (localY === 13) return tint(material.accent, -10);
    return tint(material.base, noise / 2);
  }
  if (material.style === "storefront") {
    const glass = localX >= 2 && localX <= 13 && localY >= 3 && localY <= 13;
    if (glass) {
      if (localX === 7 || localX === 8 || localY === 3) {
        return tint(material.accent, -18);
      }
      return tint(material.dark, noise / 3);
    }
    if (localY <= 1) return tint(material.accent, noise / 2);
    return tint(material.base, noise / 2);
  }
  if (material.style === "pavers") {
    if (x % 8 === 0 || y % 8 === 0 || (y % 8 === 4 && x % 4 === 0)) {
      return tint(material.dark, 8);
    }
    return tint(material.base, noise / 2);
  }
  if (material.style === "roof-tile") {
    if (y % 6 === 0 || (x + (Math.floor(y / 6) % 2) * 4) % 8 === 0) {
      return tint(material.dark, noise / 3);
    }
    return tint(material.base, noise);
  }
  if (material.style === "roof-metal") {
    return x % 5 === 0
      ? tint(material.accent, noise / 3)
      : tint(material.base, noise / 2);
  }
  if (material.style === "water") {
    if ((y + Math.floor(x / 5)) % 9 === 0) return tint(material.accent, noise);
    return tint(material.base, noise / 2);
  }
  if (material.style === "grass" || material.style === "foliage") {
    return pixelNoise(x, y, seed + 19) % 5 === 0
      ? tint(material.accent, noise)
      : tint(material.base, noise);
  }
  if (material.style === "asphalt") {
    return pixelNoise(x, y, seed + 37) % 13 === 0
      ? tint(material.accent, noise / 2)
      : tint(material.base, noise / 2);
  }
  if (material.style === "bark") {
    return x % 6 === 0
      ? tint(material.dark, noise / 2)
      : tint(material.base, noise);
  }
  if (material.style === "place") {
    return (x + y) % 9 <= 1
      ? tint(material.accent, noise / 2)
      : tint(material.base, noise / 2);
  }
  if (material.style === "ground") {
    if (x % 16 === 0 || y % 16 === 0) return tint(material.dark, noise / 3);
    return tint(material.base, noise / 2);
  }
  if (material.style === "roof-concrete") {
    return pixelNoise(x, y, seed + 71) % 17 === 0
      ? tint(material.accent, noise)
      : tint(material.base, noise / 2);
  }
  return tint(material.base, noise / 2);
}

function crc32(buffer) {
  let result = 0xffffffff;
  for (const byte of buffer) {
    result ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      result = (result >>> 1) ^ (0xedb88320 & -(result & 1));
    }
  }
  return (result ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBytes = Buffer.from(type, "ascii");
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(Buffer.concat([typeBytes, data])));
  return Buffer.concat([length, typeBytes, data, checksum]);
}

function proceduralTexture(material, seed, size = TEXTURE_SIZE) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8;
  header[9] = 6;
  const rows = [];
  for (let y = 0; y < size; y += 1) {
    const row = Buffer.alloc(1 + size * 4);
    for (let x = 0; x < size; x += 1) {
      const color = materialPixel(material, x, y, seed);
      for (let channel = 0; channel < 4; channel += 1) {
        row[1 + x * 4 + channel] = color[channel];
      }
    }
    rows.push(row);
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", header),
    pngChunk("IDAT", deflateSync(Buffer.concat(rows), { level: 9 })),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function padded(buffer, fill = 0) {
  const padding = (4 - (buffer.length % 4)) % 4;
  return padding
    ? Buffer.concat([buffer, Buffer.alloc(padding, fill)])
    : buffer;
}

function vectorBounds(values, width) {
  const minimum = Array(width).fill(Infinity);
  const maximum = Array(width).fill(-Infinity);
  for (let offset = 0; offset < values.length; offset += width) {
    for (let index = 0; index < width; index += 1) {
      minimum[index] = Math.min(minimum[index], values[offset + index]);
      maximum[index] = Math.max(maximum[index], values[offset + index]);
    }
  }
  return { minimum, maximum };
}

function encodeGlb(
  buckets,
  origin,
  {
    nodeName = "Nha Trang downtown procedural streetscape",
    coordinateSystem = "local right-handed metres; X=east, Y=up, -Z=north",
    extras = {},
    materialDefinitions = MATERIALS,
    artRecipe = ART_RECIPE,
    textureRecipe = artRecipe,
    textureSeed = null,
  } = {},
) {
  const binaryParts = [];
  const bufferViews = [];
  const accessors = [];
  let byteOffset = 0;

  function appendBuffer(buffer, target) {
    const aligned = padded(buffer);
    const index = bufferViews.length;
    bufferViews.push({
      buffer: 0,
      byteOffset,
      byteLength: buffer.length,
      ...(target ? { target } : {}),
    });
    binaryParts.push(aligned);
    byteOffset += aligned.length;
    return index;
  }

  function appendAccessor(values, componentType, type, target) {
    const typed =
      componentType === 5126
        ? new Float32Array(values)
        : new Uint32Array(values);
    const buffer = Buffer.from(
      typed.buffer,
      typed.byteOffset,
      typed.byteLength,
    );
    const width = { SCALAR: 1, VEC2: 2, VEC3: 3 }[type];
    const bounds = vectorBounds(values, width);
    const index = accessors.length;
    accessors.push({
      bufferView: appendBuffer(buffer, target),
      byteOffset: 0,
      componentType,
      count: values.length / width,
      type,
      min: bounds.minimum,
      max: bounds.maximum,
    });
    return index;
  }

  const materialNames = Object.keys(materialDefinitions).filter(
    (name) => buckets[name].indices.length > 0,
  );
  const images = [];
  const textures = [];
  const materials = [];
  for (const name of materialNames) {
    const definition = materialDefinitions[name];
    const image = proceduralTexture(
      definition,
      stableHash(textureSeed ? `${textureSeed}:${name}` : name),
    );
    images.push({
      bufferView: appendBuffer(image),
      mimeType: "image/png",
      name: `${name}-${textureRecipe.id}-${textureRecipe.version}`,
    });
    textures.push({ sampler: 0, source: images.length - 1 });
    materials.push({
      name,
      doubleSided: true,
      pbrMetallicRoughness: {
        baseColorTexture: { index: textures.length - 1 },
        metallicFactor: definition.metallic || 0,
        roughnessFactor: definition.roughness,
      },
      ...(definition.emissive
        ? {
            emissiveTexture: { index: textures.length - 1 },
            emissiveFactor: definition.emissive,
          }
        : {}),
    });
  }

  const primitives = [];
  for (const name of materialNames) {
    const bucket = buckets[name];
    primitives.push({
      attributes: {
        POSITION: appendAccessor(bucket.positions, 5126, "VEC3", 34962),
        NORMAL: appendAccessor(bucket.normals, 5126, "VEC3", 34962),
        TEXCOORD_0: appendAccessor(bucket.uvs, 5126, "VEC2", 34962),
      },
      indices: appendAccessor(bucket.indices, 5125, "SCALAR", 34963),
      material: materialNames.indexOf(name),
      mode: 4,
    });
  }

  const binary = Buffer.concat(binaryParts);
  const gltf = {
    asset: { version: "2.0", generator: "Vincity world-builder 2.0.0" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name: nodeName }],
    meshes: [{ primitives }],
    buffers: [{ byteLength: binary.length }],
    bufferViews,
    accessors,
    images,
    samplers: [
      { magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 },
    ],
    textures,
    materials,
    extras: {
      coordinateSystem,
      sourceCrs: "EPSG:4326",
      gameplayCrs: "EPSG:32649",
      origin,
      artRecipe,
      artTruthBoundary:
        "Generic procedural detail only; canonical geography remains source-derived.",
      ...extras,
    },
  };
  const json = padded(Buffer.from(JSON.stringify(gltf)), 0x20);
  const jsonHeader = Buffer.alloc(8);
  jsonHeader.writeUInt32LE(json.length, 0);
  jsonHeader.writeUInt32LE(0x4e4f534a, 4);
  const binHeader = Buffer.alloc(8);
  binHeader.writeUInt32LE(binary.length, 0);
  binHeader.writeUInt32LE(0x004e4942, 4);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + json.length + 8 + binary.length, 8);
  return {
    bytes: Buffer.concat([header, jsonHeader, json, binHeader, binary]),
    materialNames,
  };
}

function populatedBucketBounds(buckets) {
  const bounds = {
    minX: Infinity,
    minY: Infinity,
    minZ: Infinity,
    maxX: -Infinity,
    maxY: -Infinity,
    maxZ: -Infinity,
  };
  for (const bucket of Object.values(buckets)) {
    for (let offset = 0; offset < bucket.positions.length; offset += 3) {
      const [x, y, z] = bucket.positions.slice(offset, offset + 3);
      bounds.minX = Math.min(bounds.minX, x);
      bounds.minY = Math.min(bounds.minY, y);
      bounds.minZ = Math.min(bounds.minZ, z);
      bounds.maxX = Math.max(bounds.maxX, x);
      bounds.maxY = Math.max(bounds.maxY, y);
      bounds.maxZ = Math.max(bounds.maxZ, z);
    }
  }
  if (Object.values(bounds).some((value) => !Number.isFinite(value))) {
    throw new EngineContractError(
      "empty_building_visual",
      "A building visual must contain finite generated geometry.",
    );
  }
  return bounds;
}

function samePoint(left, right) {
  return Math.abs(left.x - right.x) < 1e-9 && Math.abs(left.z - right.z) < 1e-9;
}

/**
 * Create an original generic facade augmentation for one canonical building.
 * The caller supplies source-derived local geometry and owns the separate
 * candidate review/publication boundary. The returned GLB never contains a
 * place name, tenant, source URL, upload, or remote asset reference.
 *
 * @param {{featureId:string, footprint:Array<{x:number,z:number}>, heightM:number, anchor:{crs:"EPSG:32649",eastingM:number,northingM:number,elevationM:number}}} input
 */
function createBuildingVisualGlb(input, visualOptions) {
  const {
    recipe,
    materialDefinitions,
    textureRecipe,
    bayWidthM,
    floorHeightM,
    visualInfluence,
  } = visualOptions;
  assertIdentifier(input?.featureId, "building visual feature id");
  if (
    !Array.isArray(input.footprint) ||
    input.footprint.length < 4 ||
    input.footprint.some(
      (point) => !Number.isFinite(point?.x) || !Number.isFinite(point?.z),
    ) ||
    !Number.isFinite(input.heightM) ||
    input.heightM < 2.4 ||
    input.heightM > 256 ||
    input.anchor?.crs !== "EPSG:32649" ||
    !Number.isFinite(input.anchor.eastingM) ||
    !Number.isFinite(input.anchor.northingM) ||
    !Number.isFinite(input.anchor.elevationM)
  ) {
    throw new EngineContractError(
      "invalid_building_visual_constraint",
      "Building visuals require a finite EPSG:32649 anchor, a bounded height, and a closed local footprint.",
    );
  }
  const closed = samePoint(input.footprint[0], input.footprint.at(-1));
  if (!closed) {
    throw new EngineContractError(
      "invalid_building_visual_constraint",
      "Building visual footprints must be explicitly closed.",
    );
  }
  const points = input.footprint.slice(0, -1).map(({ x, z }) => ({ x, z }));
  if (points.length < 3 || polygonArea(points) < 4) {
    throw new EngineContractError(
      "invalid_building_visual_constraint",
      "Building visual footprints must enclose at least four square metres.",
    );
  }

  const buckets = Object.fromEntries(
    Object.keys(MATERIALS).map((name) => [name, meshBucket()]),
  );
  const panelBottomM = 0;
  const panelTopM = Math.max(panelBottomM + 1.6, input.heightM - 0.12);
  const awningBottomM = Math.min(panelTopM - 0.5, 2.55);
  let segmentCount = 0;
  let trimCount = 0;

  for (let index = 0; index < points.length; index += 1) {
    const current = points[index];
    const next = points[(index + 1) % points.length];
    const frame = outwardFrame(current, next, points);
    if (!frame || frame.length < 0.8) continue;
    const start = { x: current.x, z: current.z };
    const end = { x: next.x, z: next.z };
    addWallBand(
      buckets.facadeSea,
      start,
      end,
      panelBottomM,
      panelTopM,
      frame.outward,
      frame.length,
    );

    const insetLength = Math.max(0.4, frame.length - 0.3);
    addOrientedBox(
      buckets.facadeCream,
      {
        x:
          (start.x + end.x) / 2 -
          frame.outward.x * (recipe.maximumInwardTrimDepthM / 2),
        z:
          (start.z + end.z) / 2 -
          frame.outward.z * (recipe.maximumInwardTrimDepthM / 2),
      },
      frame.along,
      frame.outward,
      insetLength,
      recipe.maximumInwardTrimDepthM,
      panelTopM - 0.12,
      0.1,
    );

    const awningProjection = Math.min(
      recipe.maximumInwardAwningDepthM,
      Math.max(0.12, frame.length / 20),
    );
    addOrientedBox(
      buckets.roofTeal,
      {
        x: (start.x + end.x) / 2 + frame.outward.x * (-awningProjection / 2),
        z: (start.z + end.z) / 2 + frame.outward.z * (-awningProjection / 2),
      },
      frame.along,
      frame.outward,
      insetLength,
      awningProjection,
      awningBottomM,
      0.1,
    );

    const bayCount = Math.min(
      12,
      Math.max(1, Math.floor(frame.length / bayWidthM)),
    );
    for (let bay = 1; bay < bayCount; bay += 1) {
      const distance = (frame.length * bay) / bayCount;
      const center = pointAlong(start, frame, distance);
      center.x -= frame.outward.x * 0.02;
      center.z -= frame.outward.z * 0.02;
      addOrientedBox(
        buckets.facadeCream,
        center,
        frame.along,
        frame.outward,
        0.07,
        recipe.maximumInwardTrimDepthM,
        panelBottomM,
        panelTopM - panelBottomM,
      );
      trimCount += 1;
    }
    if (floorHeightM !== null) {
      const floorCount = Math.min(
        32,
        Math.max(1, Math.floor(panelTopM / floorHeightM)),
      );
      for (let floor = 1; floor < floorCount; floor += 1) {
        const center = pointAlong(start, frame, frame.length / 2);
        center.x -= frame.outward.x * 0.02;
        center.z -= frame.outward.z * 0.02;
        addOrientedBox(
          buckets.facadeCream,
          center,
          frame.along,
          frame.outward,
          insetLength,
          recipe.maximumInwardTrimDepthM,
          Math.min(panelTopM - 0.08, floor * floorHeightM),
          0.06,
        );
        trimCount += 1;
      }
    }
    segmentCount += 1;
  }
  if (segmentCount < 3) {
    throw new EngineContractError(
      "invalid_building_visual_constraint",
      "Building visual footprints require at least three usable edges.",
    );
  }

  const localBounds = populatedBucketBounds(buckets);
  const encoded = encodeGlb(buckets, input.anchor, {
    nodeName: visualInfluence
      ? "Vincity licensed-imagery generic building candidate"
      : "Vincity generic building visual development candidate",
    coordinateSystem:
      "feature-anchor-local right-handed metres; X=east, Y=up, -Z=north",
    extras: {
      artRecipe: recipe,
      artTruthBoundary: visualInfluence
        ? "Generic visual augmentation only; canonical footprint, height, collision, names, occupancy, and provenance remain unchanged."
        : "Original generic visual augmentation only; canonical footprint, height, collision, names, and occupancy remain unchanged.",
      featureBinding: {
        featureId: input.featureId,
        presentation: "overlay-canonical-mock",
        canonicalGeographyMutation: false,
      },
      ...(visualInfluence ? { visualInfluence } : {}),
    },
    materialDefinitions,
    artRecipe: recipe,
    textureRecipe,
  });
  const vertexCount = Object.values(buckets).reduce(
    (count, bucket) => count + bucket.positions.length / 3,
    0,
  );
  const triangleCount = Object.values(buckets).reduce(
    (count, bucket) => count + bucket.indices.length / 3,
    0,
  );
  return Object.freeze({
    bytes: encoded.bytes,
    localBounds: deepFreeze(localBounds),
    stats: deepFreeze({
      vertexCount,
      triangleCount,
      materialCount: encoded.materialNames.length,
      segmentCount,
      trimCount,
      artRecipe: recipe,
    }),
  });
}

function assertVisualRgb(value, label) {
  if (
    !Array.isArray(value) ||
    value.length !== 3 ||
    value.some(
      (channel) =>
        !Number.isSafeInteger(channel) || channel < 0 || channel > 255,
    )
  ) {
    throw new EngineContractError(
      "invalid_building_visual_profile",
      `${label} must contain three RGB byte values.`,
    );
  }
  return [...value];
}

function blendRgb(left, right, amount) {
  return left.map((value, index) =>
    clampByte(value * (1 - amount) + right[index] * amount),
  );
}

function observedMaterial(style, color, roughness) {
  return {
    style,
    base: color,
    accent: blendRgb(color, [238, 234, 220], 0.22),
    dark: blendRgb(color, [34, 48, 55], 0.52),
    roughness,
  };
}

function defineLicensedVisualOptions(visualProfile, source) {
  if (
    !visualProfile ||
    typeof visualProfile !== "object" ||
    !visualProfile.palette ||
    !visualProfile.facade ||
    !source ||
    typeof source !== "object"
  ) {
    throw new EngineContractError(
      "invalid_building_visual_profile",
      "Licensed-imagery building visuals require bounded visual cues and provenance.",
    );
  }
  const facade = assertVisualRgb(visualProfile.palette.facade, "Facade colour");
  const accent = assertVisualRgb(visualProfile.palette.accent, "Accent colour");
  const openings = assertVisualRgb(
    visualProfile.palette.openings,
    "Opening colour",
  );
  for (const value of [
    visualProfile.facade.verticalRhythm,
    visualProfile.facade.horizontalRhythm,
    visualProfile.facade.openingRatio,
  ]) {
    if (!Number.isFinite(value) || value < 0 || value > 1) {
      throw new EngineContractError(
        "invalid_building_visual_profile",
        "Licensed-imagery facade cues must be normalized finite values.",
      );
    }
  }
  for (const [value, label] of [
    [source.observationId, "building observation id"],
    [source.sourceRegistryId, "street imagery source registry id"],
  ]) {
    assertIdentifier(value, label);
  }
  if (
    source.providerId !== "kartaview" ||
    source.licenseId !== "CC-BY-SA-4.0" ||
    !/^\d{1,20}$/.test(source.itemId || "") ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$/.test(
      source.capturedAt || "",
    ) ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$/.test(
      source.observedAt || "",
    ) ||
    !Number.isFinite(Date.parse(source.capturedAt)) ||
    !Number.isFinite(Date.parse(source.observedAt)) ||
    Date.parse(source.capturedAt) > Date.parse(source.observedAt) ||
    typeof source.observationSha256 !== "string" ||
    !/^[a-f0-9]{64}$/.test(source.observationSha256) ||
    typeof source.sourceImageSha256 !== "string" ||
    !/^[a-f0-9]{64}$/.test(source.sourceImageSha256) ||
    typeof source.descriptorSha256 !== "string" ||
    !/^[a-f0-9]{64}$/.test(source.descriptorSha256) ||
    typeof source.attribution !== "string" ||
    source.attribution.length < 3 ||
    source.attribution.length > 256 ||
    /https?:|google\s*(?:maps?|earth)|street\s*view|logo|trademark|trade.?dress/i.test(
      source.attribution,
    )
  ) {
    throw new EngineContractError(
      "invalid_building_visual_profile",
      "Licensed-imagery visual provenance is unsupported or incomplete.",
    );
  }
  return {
    recipe: LICENSED_IMAGERY_BUILDING_VISUAL_RECIPE,
    textureRecipe: LICENSED_IMAGERY_BUILDING_VISUAL_RECIPE,
    materialDefinitions: {
      ...MATERIALS,
      facadeSea: observedMaterial("facade", facade, 0.88),
      facadeCream: observedMaterial("facade-trim", accent, 0.84),
      roofTeal: observedMaterial("generic-opening-band", openings, 0.72),
    },
    bayWidthM: Number(
      (2.2 + (1 - visualProfile.facade.verticalRhythm) * 2).toFixed(3),
    ),
    floorHeightM: Number(
      (2.8 + (1 - visualProfile.facade.horizontalRhythm) * 0.8).toFixed(3),
    ),
    visualInfluence: deepFreeze({
      kind: "licensed-street-imagery-descriptor",
      observationId: source.observationId,
      observationSha256: source.observationSha256,
      sourceItemId: source.itemId,
      capturedAt: source.capturedAt,
      observedAt: source.observedAt,
      sourceImageSha256: source.sourceImageSha256,
      descriptorSha256: source.descriptorSha256,
      sourceRegistryId: source.sourceRegistryId,
      providerId: source.providerId,
      licenseId: source.licenseId,
      attribution: source.attribution,
      inputMode: "muted-palette-and-coarse-rhythm-only",
      sourcePixelsEmbedded: false,
      exactFacadeReconstruction: false,
    }),
  };
}

export function createDeterministicBuildingVisualGlb(input) {
  return createBuildingVisualGlb(input, {
    recipe: DEVELOPMENT_BUILDING_VISUAL_RECIPE,
    textureRecipe: ART_RECIPE,
    materialDefinitions: MATERIALS,
    bayWidthM: 2.8,
    floorHeightM: null,
    visualInfluence: null,
  });
}

/**
 * Generate a generic, envelope-bound GLB from a licensed image descriptor.
 * The input image itself is never embedded and cannot author geometry.
 */
export function createLicensedImageryBuildingVisualGlb({
  visualProfile,
  source,
  ...constraint
}) {
  return createBuildingVisualGlb(
    constraint,
    defineLicensedVisualOptions(visualProfile, source),
  );
}

function canonicalExclusions(world, origin) {
  return {
    buildings: world.features
      .filter(({ kind }) => kind === "building")
      .map((feature) => polygonPoints(feature, origin)),
    roads: world.features
      .filter(({ kind }) => kind === "road")
      .map((feature) => ({
        points: feature.geometry.coordinates.map((coordinate) =>
          localizeWgs84(coordinate, origin),
        ),
        widthM: feature.properties.widthM,
      })),
  };
}

function createTexturedWorldGeometry({
  world,
  bounds,
  origin,
  recipe = DEFAULT_WORLD_BUILD_RECIPE,
  visualProfiles = new Map(),
}) {
  const resolvedRecipe = resolveCityBuilderRecipe(recipe);
  const buckets = Object.fromEntries(
    Object.keys(MATERIALS).map((name) => [name, meshBucket()]),
  );
  const details = {
    buildingCount: 0,
    roadCount: 0,
    parapetSegmentCount: 0,
    sidewalkSegmentCount: 0,
    roadMarkingCount: 0,
    streetlightCount: 0,
    sourcedTreeCount: 0,
    proceduralTreeCount: 0,
    placeBeaconCount: 0,
    beachAreaCount: 0,
    facadeFloorBandCount: 0,
    facadeBayCount: 0,
    awningSegmentCount: 0,
    roofTierCount: 0,
    canopyColumnCount: 0,
    buildingArchetypes: {},
    buildingUses: {},
    ...(isDioramaRecipe(resolvedRecipe)
      ? {
          facadeWindowCount: 0,
          conicalTreeCount: 0,
          roadAsphaltJoinCount: 0,
          roadAsphaltJoinCornerCount: 0,
          roadAsphaltJoinMaximumCornerCount: 0,
          roadSidewalkJoinCount: 0,
        }
      : {}),
  };
  const surfaceMaterials = isDioramaRecipe(resolvedRecipe)
    ? {
        ground: "dioramaGround",
        green: "dioramaGreen",
        sand: "dioramaSand",
        water: "dioramaWater",
      }
    : { ground: "ground", green: "green", sand: "sand", water: "water" };
  const [minLon, minLat, maxLon, maxLat] = bounds;
  addHorizontalPolygon(
    buckets[surfaceMaterials.ground],
    [
      [minLon, minLat],
      [maxLon, minLat],
      [maxLon, maxLat],
      [minLon, maxLat],
    ].map((coordinate) => localizeWgs84(coordinate, origin)),
    0,
    10,
  );

  const exclusions = canonicalExclusions(world, origin);
  const occupiedTrees = world.features
    .filter(({ kind }) => kind === "tree")
    .map((feature) => localizeWgs84(feature.geometry.coordinates, origin));

  for (const feature of world.features) {
    if (feature.kind === "green-space") {
      addHorizontalPolygon(
        buckets[surfaceMaterials.green],
        polygonPoints(feature, origin),
        0.04,
        4,
      );
    }
    if (feature.kind === "water") {
      addHorizontalPolygon(
        buckets[surfaceMaterials.water],
        polygonPoints(feature, origin),
        0.06,
        8,
      );
    }
    if (feature.kind === "beach") {
      addHorizontalPolygon(
        buckets[surfaceMaterials.sand],
        polygonPoints(feature, origin),
        0.055,
        5,
      );
      details.beachAreaCount += 1;
    }
  }
  for (const feature of world.features) {
    if (feature.kind === "building") {
      addBuilding(
        buckets,
        feature,
        origin,
        details,
        resolvedRecipe,
        visualProfiles,
      );
    }
    if (feature.kind === "road") {
      addRoad(buckets, feature, origin, details, resolvedRecipe);
    }
  }
  if (isDioramaRecipe(resolvedRecipe)) {
    addDioramaRoadAsphaltJoins(buckets, world, origin, details);
  }
  for (const feature of world.features) {
    if (feature.kind === "tree") {
      addTreeAt(
        buckets,
        localizeWgs84(feature.geometry.coordinates, origin),
        feature.id,
        details,
        false,
        resolvedRecipe,
      );
    }
  }
  for (const feature of world.features) {
    if (feature.kind === "green-space") {
      addProceduralGreenery(
        buckets,
        feature,
        origin,
        exclusions,
        occupiedTrees,
        details,
        resolvedRecipe,
      );
    }
    if (feature.kind === "place") {
      addPlace(buckets, feature, origin, details, resolvedRecipe);
    }
  }

  const vertexCount = Object.values(buckets).reduce(
    (count, bucket) => count + bucket.positions.length / 3,
    0,
  );
  const maximumVertices = resolvedRecipe.cityScale
    ? MAX_CITY_SCALE_VERTICES
    : MAX_VERTICES;
  if (vertexCount > maximumVertices) {
    throw new EngineContractError(
      "geometry_budget_exceeded",
      `World chunk has ${vertexCount} vertices; limit is ${maximumVertices}.`,
    );
  }
  const triangleCount = Object.values(buckets).reduce(
    (count, bucket) => count + bucket.indices.length / 3,
    0,
  );
  return {
    buckets,
    stats: {
      vertexCount,
      triangleCount,
      artRecipe: resolvedRecipe.artRecipe,
      buildRecipe: {
        id: resolvedRecipe.id,
        version: resolvedRecipe.version,
        seed: resolvedRecipe.seed,
      },
      details,
    },
  };
}

function encodedWorldGeometry(geometry, origin) {
  const encoded = encodeGlb(geometry.buckets, origin, {
    artRecipe: geometry.stats.artRecipe,
    textureRecipe: geometry.stats.artRecipe,
    textureSeed: geometry.stats.buildRecipe.seed,
    extras: { buildRecipe: geometry.stats.buildRecipe },
  });
  return Object.freeze({
    bytes: encoded.bytes,
    stats: deepFreeze({
      ...geometry.stats,
      materialCount: encoded.materialNames.length,
    }),
  });
}

export function createTexturedWorldGlb(input) {
  return encodedWorldGeometry(createTexturedWorldGeometry(input), input.origin);
}

/**
 * Produces the compatibility whole-world GLB and preview street-lod0 render
 * tiles from one deterministic procedural geometry build. Tile partitioning
 * operates on the finished triangles, so the 12 m logical membership buffer
 * is not used as a render-generation envelope in this preview-only slice.
 */
export function createTexturedWorldRenderArtifacts({
  world,
  bounds,
  origin,
  tileIndex,
  recipe = DEFAULT_WORLD_BUILD_RECIPE,
  visualProfiles = new Map(),
}) {
  const geometry = createTexturedWorldGeometry({
    world,
    bounds,
    origin,
    recipe,
    visualProfiles,
  });
  const worldGlb = resolveCityBuilderRecipe(recipe).wholePackGlb
    ? encodedWorldGeometry(geometry, origin)
    : null;
  const partition = partitionMeshBucketsToWorldTiles({
    buckets: geometry.buckets,
    tileIndex,
    origin,
  });
  const tiles = partition.tiles.map((tile) => {
    if (tile.stats.vertexCount > MAX_VERTICES) {
      throw new EngineContractError(
        "geometry_budget_exceeded",
        `Render tile ${tile.tileId} has ${tile.stats.vertexCount} vertices; limit is ${MAX_VERTICES}.`,
      );
    }
    const encoded = encodeGlb(tile.buckets, tile.localOrigin, {
      nodeName: `Vincity ${tile.tileId} street-lod0`,
      coordinateSystem:
        "tile-anchor-local right-handed metres; X=east, Y=up, -Z=north",
      extras: {
        tileId: tile.tileId,
        lodId: "street-lod0",
        releaseOrigin: origin,
        clippingPolicy: partition.validation.policy,
        boundaryOwnership: partition.validation.boundaryOwnership,
        buildRecipe: geometry.stats.buildRecipe,
      },
      artRecipe: geometry.stats.artRecipe,
      textureRecipe: geometry.stats.artRecipe,
      textureSeed: geometry.stats.buildRecipe.seed,
    });
    const decodedTextureBytes =
      encoded.materialNames.length * TEXTURE_SIZE * TEXTURE_SIZE * 4;
    return Object.freeze({
      tileId: tile.tileId,
      localOrigin: deepFreeze({ ...tile.localOrigin }),
      bytes: encoded.bytes,
      stats: deepFreeze({
        ...tile.stats,
        materialCount: encoded.materialNames.length,
        estimatedDecodedBytes: tile.stats.geometryBytes + decodedTextureBytes,
        estimatedGpuBytes: tile.stats.geometryBytes + decodedTextureBytes,
      }),
    });
  });
  return Object.freeze({
    worldGlb,
    geometryStats: deepFreeze({ ...geometry.stats }),
    tiles: Object.freeze(tiles),
    validation: partition.validation,
    limitations: deepFreeze([
      "Only street-lod0 render tiles are generated; block and overview LODs remain indexed-not-generated.",
      "The builder creates one deterministic geometry graph in memory and routes each triangle only to intersecting render tiles; independent per-tile source generation remains a later optimization.",
      "Textures remain embedded deterministic PNGs per GLB; shared KTX2 textures and instanced props are not generated.",
      "Collision and navigation remain whole-pack preview products; runtime render selection, prefetch, eviction, and recovery are separate client responsibilities.",
    ]),
  });
}

export const WORLD_MESH_LIMITS = deepFreeze({
  maxVertices: MAX_VERTICES,
  maxCityScaleVertices: MAX_CITY_SCALE_VERTICES,
  maxProceduralTrees: MAX_PROCEDURAL_TREES,
  maxStreetlights: MAX_STREETLIGHTS,
});
