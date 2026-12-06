import { MeshBuilder } from '../rendering/mesh.js';

function hexColor(value, fallback = '#ffffff') {
  const source = String(value || fallback).replace('#', '');
  const parsed = Number.parseInt(source, 16);
  if (!Number.isFinite(parsed)) return [1, 1, 1];
  return [((parsed >> 16) & 255) / 255, ((parsed >> 8) & 255) / 255, (parsed & 255) / 255];
}

function shade(color, amount) {
  return color.map(channel => Math.max(0, Math.min(1, channel * amount)));
}

function mix(color, target, amount) {
  return color.map((channel, index) => channel * (1 - amount) + target[index] * amount);
}

function addSidePort(builder, x, y, z, outerRadius, innerRadius, outerColor, innerColor) {
  const segments = 16;
  for (let index = 0; index < segments; index++) {
    const a = index / segments * Math.PI * 2;
    const c = (index + 1) / segments * Math.PI * 2;
    const point = (radius, angle) => [x, y + Math.cos(angle) * radius, z + Math.sin(angle) * radius];
    builder.quad(
      point(outerRadius, a), point(innerRadius, a),
      point(innerRadius, c), point(outerRadius, c), outerColor
    );
    builder.tri([x - 0.002, y, z], point(innerRadius, a), point(innerRadius, c), innerColor);
  }
}

function addWindowPillars(builder, design, shape, trim, carbon) {
  const baseWidth = shape.base;
  const roofWidth = baseWidth * 0.75;
  const roofHeight = shape.roof;
  const frontZ = design === 'grand-tourer' ? -0.45 : design === 'roadster' ? -0.16 : -0.30;
  const rearZ = ['grand-tourer', 'super-sedan', 'touring'].includes(design) ? 0.82
    : ['rally', 'offroad'].includes(design) ? 0.76 : 0.57;

  for (const side of [-1, 1]) {
    const offset = side * 0.012;
    // A-, B- and C-pillars sit just above the side glazing so every model has
    // readable window divisions even at the normal third-person camera distance.
    const sideQuad = points => points.map(([x, y, z]) => [x + offset, y, z]);
    builder.quad(...sideQuad([
      [side * baseWidth * 0.98, 0.955, -0.79],
      [side * roofWidth * 0.98, roofHeight - 0.055, frontZ + 0.10],
      [side * roofWidth * 0.98, roofHeight - 0.055, frontZ + 0.18],
      [side * baseWidth * 0.98, 0.955, -0.66]
    ]), trim);
    builder.quad(...sideQuad([
      [side * baseWidth * 0.98, 0.955, -0.04],
      [side * roofWidth * 0.98, roofHeight - 0.055, 0.02],
      [side * roofWidth * 0.98, roofHeight - 0.055, 0.13],
      [side * baseWidth * 0.98, 0.955, 0.10]
    ]), carbon);
    builder.quad(...sideQuad([
      [side * roofWidth * 0.98, roofHeight - 0.055, rearZ - 0.15],
      [side * baseWidth * 0.98, 0.955, 0.78],
      [side * baseWidth * 0.98, 0.955, 0.87],
      [side * roofWidth * 0.98, roofHeight - 0.055, rearZ - 0.04]
    ]), trim);

    // Mirror glass and a lower belt-line brightwork strip are separate surfaces.
    builder.box(side * (baseWidth * 0.99 + 0.025), 1.035, -0.66, 0.028, 0.052, 0.13, [0.13, 0.20, 0.24]);
    builder.box(side * (baseWidth * 0.50 + 0.014), 0.925, 0.02, 0.018, 0.012, 1.45, trim);
  }
}

function addFrontAndRearDetails(builder, design, shape, chrome, carbon, accent) {
  const width = shape.width;
  // Fine grille bars make the front opening read as a recessed mesh rather than
  // a single dark rectangle. Electric noses retain a smoother, closed treatment.
  if (design !== 'electric') {
    for (let row = 0; row < 3; row++) {
      const y = 0.515 + row * 0.031;
      for (let column = 0; column < 9; column++) {
        const x = -0.46 + column * 0.115;
        builder.box(x, y, -2.342, 0.068, 0.009, 0.012, row === 1 ? chrome : carbon);
      }
    }
  } else {
    builder.box(0, 0.59, -2.342, 0.52, 0.012, 0.012, chrome);
    for (let side = -1; side <= 1; side += 2) {
      builder.box(side * 0.36, 0.50, -2.342, 0.22, 0.012, 0.012, carbon);
    }
  }

  // Rear lamp separators and exhaust interiors add depth to the rear fascia.
  for (const side of [-1, 1]) {
    builder.box(side * 0.61, 0.69, 2.354, 0.018, 0.052, 0.012, [0.96, 0.14, 0.10]);
    builder.box(side * 0.58, 0.48, 2.414, 0.16, 0.075, 0.016, [0.055, 0.065, 0.075]);
    builder.box(side * 0.58, 0.48, 2.424, 0.105, 0.039, 0.009, chrome);
  }

  if (['hyper', 'track', 'prototype', 'wedge', 'touring'].includes(design)) {
    // Small aerodynamic strakes sit below the rear deck and are unique to the
    // performance families without changing their collision footprint.
    for (let index = -2; index <= 2; index++) {
      builder.box(index * 0.24, 0.325, 2.18, 0.035, 0.15, 0.32, carbon);
    }
  }

  if (width > 2.0) {
    builder.box(0, 0.36, -2.34, width * 0.82, 0.025, 0.12, accent);
  }
}

function addRoofAndBonnetDetails(builder, spec, design, shape, accent, trim, carbon, chrome) {
  const roofWidth = shape.base * 0.75;
  const roofHeight = shape.roof;
  // Twin hood creases are deliberately raised above the paint surface; they
  // remain visible with vertex-colour shading and do not rely on textures.
  for (const side of [-1, 1]) {
    builder.box(side * 0.56, 0.815, -1.42, 0.022, 0.008, 0.78, mix(trim, [1, 1, 1], 0.18));
    builder.box(side * 0.78, 0.80, -1.16, 0.012, 0.008, 0.42, carbon);
  }

  // A compact badge and two wiper arms create scale cues on the hood and glass.
  builder.cylinder(0, 0.817, -1.04, 0.052, 0.012, accent, 12, 0.052);
  for (const side of [-1, 1]) {
    builder.box(side * 0.24, 0.973, -0.815, 0.43, 0.012, 0.016, carbon);
  }

  if (design === 'offroad' || design === 'rally') {
    for (const side of [-1, 1]) {
      builder.box(side * (roofWidth + 0.08), roofHeight + 0.045, 0.16, 0.045, 0.055, 1.02, carbon);
      builder.box(side * (roofWidth + 0.08), roofHeight + 0.075, 0.16, 0.022, 0.012, 0.92, chrome);
    }
    for (let index = -1; index <= 1; index++) {
      builder.box(index * 0.48, roofHeight + 0.01, 0.08, 0.11, 0.035, 0.16, carbon);
    }
  } else if (design === 'hyper' || design === 'prototype' || design === 'track') {
    builder.box(0, roofHeight + 0.025, 0.18, 0.045, 0.055, 0.34, carbon);
    builder.box(0, roofHeight + 0.054, 0.18, 0.022, 0.008, 0.26, accent);
  } else if (design === 'electric') {
    // Charging-port cover on the left rear quarter; the ring is a small
    // annular surface perpendicular to the side panel, so it remains visible
    // from the normal exterior camera rather than only from above.
    addSidePort(builder, -shape.width * 0.515, 0.72, 1.24, 0.095, 0.066, chrome, carbon);
  } else if (design === 'retro' || design === 'muscle') {
    for (const side of [-1, 1]) {
      builder.box(side * 0.89, 0.735, -1.32, 0.018, 0.018, 0.66, chrome);
      builder.box(side * 0.89, 0.735, 1.34, 0.018, 0.018, 0.48, chrome);
    }
  }

  if (spec.bodyVariant % 3 === 2) {
    for (const side of [-1, 1]) {
      builder.box(side * (roofWidth * 0.78), roofHeight + 0.014, 0.30, 0.035, 0.018, 0.38, accent);
    }
  }
}

function addSideSculpting(builder, spec, design, shape, color, trim, carbon, accent) {
  const halfWidth = shape.width * 0.5 + 0.015;
  const accentColor = spec.accentColor ? hexColor(spec.accentColor) : accent;
  for (const side of [-1, 1]) {
    // Full-length lower sill, upper character line and a sculpted door inset.
    builder.box(side * halfWidth, 0.455, 0.03, 0.024, 0.035, 2.52, carbon);
    builder.box(side * (halfWidth + 0.004), 0.735, 0.02, 0.012, 0.012, 1.64, mix(color, [1, 1, 1], 0.26));
    builder.box(side * (halfWidth + 0.006), 0.525, 0.12, 0.012, 0.018, 0.88, trim);
    builder.box(side * (halfWidth + 0.008), 0.49, -0.72, 0.014, 0.07, 0.20, carbon);
    builder.box(side * (halfWidth + 0.009), 0.49, 0.02, 0.014, 0.065, 0.52, mix(color, [0, 0, 0], 0.17));

    // Recessed louvres and a thin accent blade vary by body family.
    if (['hyper', 'track', 'prototype', 'drift', 'wedge'].includes(design)) {
      for (let index = 0; index < 4; index++) {
        builder.box(side * (halfWidth + 0.012), 0.66 + index * 0.028, 0.55, 0.018, 0.009, 0.36, carbon);
      }
    } else if (['rally', 'offroad', 'touring'].includes(design)) {
      for (let index = 0; index < 3; index++) {
        builder.box(side * (halfWidth + 0.012), 0.62 + index * 0.035, -0.18, 0.018, 0.012, 0.45, accentColor);
      }
    } else {
      builder.box(side * (halfWidth + 0.012), 0.58, 0.84, 0.018, 0.025, 0.34, carbon);
    }
  }
}

/**
 * Builds the supplementary exterior geometry shared by all 70 catalog cars.
 * The existing body mesh keeps its silhouette; this mesh supplies raised
 * panelwork, glazing trim, aero details, front/rear grilles and family accents.
 */
export function buildVehicleDetailMesh(gl, spec, design, shape) {
  const builder = new MeshBuilder();
  const color = hexColor(spec.color);
  const trim = shade(color, 0.46);
  const carbon = [0.022, 0.030, 0.038];
  const chrome = [0.58, 0.64, 0.68];
  const accent = spec.accentColor ? hexColor(spec.accentColor) : mix(color, [1, 1, 1], 0.42);

  addWindowPillars(builder, design, shape, trim, carbon);
  addSideSculpting(builder, spec, design, shape, color, trim, carbon, accent);
  addFrontAndRearDetails(builder, design, shape, chrome, carbon, accent);
  addRoofAndBonnetDetails(builder, spec, design, shape, accent, trim, carbon, chrome);

  return builder.toMesh(gl);
}
