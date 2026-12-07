import { MeshBuilder } from '../rendering/mesh.js';
import { clamp, damp, lerp, mat4Multiply, mat4RotateX, mat4RotateY, mat4RotateZ, mat4Translate } from '../core/math.js';
import { modelMatrix } from '../rendering/renderer.js';
import { sampleVehicleSlope, availableLongitudinalTraction, vehicleAxleLoadDistribution, vehicleUphillEnvelope, vehicleSteeringAngle, vehicleCorneringStiffness, progressiveTireLateralForce, combinedSlipLateralLimit, combinedSlipLongitudinalLimit } from './slope-physics.js';
import { createChassisGroundProbePoints, refreshWheelSuspensionVisuals, resolveChassisTerrainContacts, stepFourWheelSuspension } from './vehicle-suspension.js';
import { buildVehicleDetailMesh } from './vehicle-geometry.js';

function hexColor(hex) {
  const value = Number.parseInt(String(hex || '#ffffff').replace('#', ''), 16);
  return [((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255];
}
function darken(color, amount) { return color.map(v => v * amount); }
function brighten(color, amount) { return color.map(v => clamp(v + amount, 0, 1)); }

export const CAR_DESIGNS = ['coupe','hyper','grand-tourer','track','rally','electric','muscle','drift','roadster','prototype','retro','offroad','touring','wedge','super-sedan'];
const DESIGN_PROFILES = {
  coupe:{width:1.90,length:4.55,roof:1.38,base:.76},hyper:{width:1.96,length:4.78,roof:1.26,base:.73},
  'grand-tourer':{width:2.00,length:4.92,roof:1.45,base:.79},track:{width:2.02,length:4.62,roof:1.32,base:.75},
  rally:{width:1.98,length:4.50,roof:1.55,base:.80},electric:{width:2.02,length:4.70,roof:1.42,base:.78},
  muscle:{width:2.08,length:4.88,roof:1.48,base:.84},drift:{width:2.10,length:4.60,roof:1.36,base:.79},
  roadster:{width:2.00,length:4.28,roof:1.18,base:.83},prototype:{width:2.08,length:4.92,roof:1.22,base:.70},
  retro:{width:1.88,length:4.38,roof:1.52,base:.82},offroad:{width:1.98,length:4.58,roof:1.68,base:.82},
  touring:{width:2.04,length:4.78,roof:1.49,base:.81},wedge:{width:2.02,length:4.96,roof:1.15,base:.70},
  'super-sedan':{width:2.02,length:4.96,roof:1.53,base:.83}
};
export function carDesignFor(spec) {
  if (CAR_DESIGNS.includes(spec.design)) return spec.design;
  const type = `${spec.type || ''} ${spec.name || ''}`.toLowerCase();
  if (/ралли|rally|pioneer/.test(type)) return 'rally';
  if (/дрифт|drift/.test(type)) return 'drift';
  if (/электро|electric|solstice|nebula/.test(type)) return 'electric';
  if (/классичес|muscle|striker/.test(type)) return 'muscle';
  if (/гран-|туризм|люкс|gt/.test(type)) return 'grand-tourer';
  if (/трек|track|quartz|vortex/.test(type)) return 'track';
  if (/гипер|hyper|суперкар|aether|tempest/.test(type)) return 'hyper';
  let hash=0;for(const char of String(spec.id||spec.name||''))hash=(hash*31+char.charCodeAt(0))|0;
  return CAR_DESIGNS[Math.abs(hash)%CAR_DESIGNS.length];
}

// Keep collision footprints aligned with the actual procedural body dimensions.
export function vehicleCollisionDimensions(spec = {}) {
  const design = carDesignFor(spec);
  const shape = DESIGN_PROFILES[design] || DESIGN_PROFILES.coupe;
  const variant = Math.max(0, Math.floor(spec.bodyVariant || 0));
  return {
    width: shape.width + (variant % 3) * .025,
    length: shape.length + (variant % 4) * .055,
    height: Math.max(1.35, shape.roof + .18),
  };
}

function wheelMesh(gl, spec, design) {
  const b = new MeshBuilder(), radius = design === 'rally' ? .38 : .36, width = design === 'muscle' || design === 'drift' ? .28 : .24, segments = 24;
  const tire = [.025, .033, .041], sidewall = [.07, .08, .09], rim = spec.wheelColor ? hexColor(spec.wheelColor) : [.48, .54, .58];
  for (let i = 0; i < segments; i++) {
    const a = i / segments * Math.PI * 2, c = (i + 1) / segments * Math.PI * 2;
    const y0 = Math.cos(a) * radius, z0 = Math.sin(a) * radius, y1 = Math.cos(c) * radius, z1 = Math.sin(c) * radius;
    // The tread is one continuous cylindrical strip across the tyre width.
    b.quad([-width / 2, y0, z0], [-width / 2, y1, z1], [width / 2, y1, z1], [width / 2, y0, z0], tire);

    // Sidewalls are annular faces perpendicular to the axle. The previous
    // implementation emitted a second copy of the tread quad with reversed
    // winding and a different colour. Those coplanar triangles competed in
    // the depth buffer and made every wheel visibly shimmer/flicker.
    const sidewallInner = radius * .73;
    for (const face of [-1, 1]) {
      const sideX = face * (width / 2 + .004);
      const outerA = [sideX, y0, z0], outerB = [sideX, y1, z1];
      const innerA = [sideX, Math.cos(a) * sidewallInner, Math.sin(a) * sidewallInner];
      const innerB = [sideX, Math.cos(c) * sidewallInner, Math.sin(c) * sidewallInner];
      if (face > 0) b.quad(outerA, outerB, innerB, innerA, sidewall);
      else b.quad(outerA, innerA, innerB, outerB, sidewall);
    }

    const inner = radius * .67;
    b.quad([width / 2 + .009, Math.cos(a) * inner, Math.sin(a) * inner], [width / 2 + .009, Math.cos(c) * inner, Math.sin(c) * inner], [-width / 2 - .009, Math.cos(c) * inner, Math.sin(c) * inner], [-width / 2 - .009, Math.cos(a) * inner, Math.sin(a) * inner], rim);
  }
  // Raised three-lane tread blocks give the rubber a visible contact texture.
  // They are placed just outside the continuous tyre shell, so the pattern
  // does not create coplanar duplicate faces or depth-buffer shimmer.
  for (let i = 0; i < segments; i++) {
    const center = i / segments * Math.PI * 2;
    const halfAngle = Math.PI / segments * .30;
    for (let lane = -1; lane <= 1; lane++) {
      const x0 = lane * width * .31 - width * .115;
      const x1 = lane * width * .31 + width * .115;
      const a = center - halfAngle, c = center + halfAngle, treadRadius = radius + .004;
      const point = (x, angle) => [x, Math.cos(angle) * treadRadius, Math.sin(angle) * treadRadius];
      b.quad(point(x0, a), point(x0, c), point(x1, c), point(x1, a), [.038, .046, .054]);
    }
  }
  // Brake disc, hub and a dozen narrow spokes create a recognizable wheel face.
  for (const face of [-1, 1]) {
    const x = face * (width * .515), inner = radius * .57;
    for (let i = 0; i < 20; i++) {
      const a = i / 20 * Math.PI * 2, c = (i + 1) / 20 * Math.PI * 2;
      b.tri([x, 0, 0], [x, Math.cos(a) * inner, Math.sin(a) * inner], [x, Math.cos(c) * inner, Math.sin(c) * inner], [.17, .19, .21]);
    }
    // Five visible wheel bolts and drilled rotor dimples add scale and depth
    // around the hub. They are separate low-poly details, not texture decals.
    for (let bolt = 0; bolt < 5; bolt++) {
      const angle = bolt / 5 * Math.PI * 2;
      const boltRadius = radius * .235;
      b.sphere(face * (width * .525), Math.cos(angle) * boltRadius, Math.sin(angle) * boltRadius, .018, [.76, .79, .81], 6, 4);
    }
    for (let hole = 0; hole < 10; hole++) {
      const angle = hole / 10 * Math.PI * 2 + .08;
      const rotorRadius = radius * .45;
      b.sphere(face * (width * .522), Math.cos(angle) * rotorRadius, Math.sin(angle) * rotorRadius, .012, [.045, .052, .058], 6, 4);
    }
  }
  b.sphere(0, 0, 0, radius * .15, [.72, .74, .76], 8, 4);
  for (let i = 0; i < 10; i++) {
    const a = i / 10 * Math.PI * 2, y = Math.cos(a), z = Math.sin(a), py = Math.cos(a + .22), pz = Math.sin(a + .22);
    const r0 = radius * .18, r1 = radius * .60, sw = radius * .065;
    const p1 = [width * .51, y * r0 - z * sw, z * r0 + y * sw];
    const p2 = [width * .51, y * r1 - z * sw * .48, z * r1 + y * sw * .48];
    const p3 = [width * .51, py * r1 + pz * sw * .48, pz * r1 - py * sw * .48];
    const p4 = [width * .51, py * r0 + pz * sw, pz * r0 - py * sw];
    b.quad(p1, p2, p3, p4, rim);
  }
  // Colored brake caliper is visible through the spokes.
  b.box(width * .30, -radius * .23, radius * .30, .055, radius * .33, radius * .19, spec.caliperColor ? hexColor(spec.caliperColor) : [.72, .12, .06]);
  return b.toMesh(gl);
}

function addCabin(builder, color, design) {
  const dark = [.025, .052, .071];
  const shape=DESIGN_PROFILES[design]||DESIGN_PROFILES.coupe;
  const roofWidth=shape.base*.75,baseWidth=shape.base,roofHeight=shape.roof,frontZ=design==='grand-tourer'?-.45:design==='roadster'?-.16:-.30;
  const rearZ=['grand-tourer','super-sedan','touring'].includes(design)?.82:['rally','offroad'].includes(design)?.76:.57;
  const a = [-baseWidth, .91, -.96], bb = [baseWidth, .91, -.96], c = [roofWidth, roofHeight, frontZ], d = [-roofWidth, roofHeight, frontZ];
  const e = [-roofWidth, roofHeight, rearZ], f = [roofWidth, roofHeight, rearZ], g = [baseWidth, .91, 1.04], h = [-baseWidth, .91, 1.04];
  builder.quad(a, bb, c, d, color); builder.quad(d, c, f, e, color); builder.quad(e, f, g, h, color);
  builder.quad(a, d, e, h, color); builder.quad(bb, g, f, c, color);
  // Dark panoramic glass is split into windshield, roof and rear window panels.
  builder.quad([-baseWidth * .90, .95, -.89], [baseWidth * .90, .95, -.89], [roofWidth * .92, roofHeight - .07, frontZ + .055], [-roofWidth * .92, roofHeight - .07, frontZ + .055], dark);
  builder.quad([-roofWidth * .91, roofHeight + .012, frontZ + .08], [roofWidth * .91, roofHeight + .012, frontZ + .08], [roofWidth * .91, roofHeight + .012, rearZ - .07], [-roofWidth * .91, roofHeight + .012, rearZ - .07], [.045, .09, .12]);
  builder.quad([-roofWidth * .92, roofHeight - .07, rearZ - .04], [roofWidth * .92, roofHeight - .07, rearZ - .04], [baseWidth * .91, .96, .96], [-baseWidth * .91, .96, .96], dark);
  // Side windows: dark inset shapes with slim body-colour pillars.
  for (const side of [-1, 1]) {
    builder.quad([side * (baseWidth * .98), .96, -.78], [side * (roofWidth * .98), roofHeight - .07, frontZ + .12], [side * (roofWidth * .98), roofHeight - .07, rearZ - .12], [side * (baseWidth * .98), .96, .84], [.035, .105, .14]);
  }
  if (design === 'electric') {
    builder.box(0, roofHeight + .04, .12, .35, .035, .38, [.07, .10, .12]);
  }
}

function makeBody(gl, spec, design) {
  const b = new MeshBuilder(), color = hexColor(spec.color), trim = darken(color, .48), carbon = [.025, .032, .04], chrome = [.52, .58, .62];
  const shape=DESIGN_PROFILES[design]||DESIGN_PROFILES.coupe;
  const width=shape.width+((spec.bodyVariant||0)%3)*.025,length=shape.length+((spec.bodyVariant||0)%4)*.055;
  // Main lower shell with separate hood, rear deck and raised shoulders.
  b.box(0, .57, 0, width, .43, length, color);
  b.box(0, .70, -1.34, width * .96, .18, 1.66, color);
  b.box(0, .68, 1.55, width * .95, .17, 1.16, color);
  b.box(0, .39, -2.20, width * 1.06, .12, .34, carbon);
  b.box(0, .40, 2.20, width * 1.04, .13, .34, carbon);
  b.box(0, .76, -1.78, width * .82, .10, .62, brighten(color, .06));
  b.box(0, .73, 1.84, width * .80, .10, .50, color);
  // Side skirts and sculpted air intakes.
  for (const side of [-1, 1]) {
    b.box(side * (width * .50), .47, 0, .11, .17, 2.92, trim);
    b.box(side * (width * .50), .68, .22, .07, .25, .68, carbon);
    b.box(side * (width * .51), .67, .22, .035, .17, .48, chrome);
    // Wheel-arch flares: four faceted segments around every wheel.
    for (const axle of [-1, 1]) {
      const z = axle * 1.43;
      b.box(side * (width * .47), .77, z, .18, .16, .83, trim);
      b.box(side * (width * .47), .84, z - .29, .17, .055, .26, color);
      b.box(side * (width * .47), .84, z + .29, .17, .055, .26, color);
    }
    b.box(side * (width * .49), .98, -.61, .22, .10, .30, trim);
    b.box(side * (width * .56), .99, -.62, .18, .075, .17, [.06, .08, .09]);
  }
  addCabin(b, color, design);
  // Front fascia changes by vehicle family.
  b.box(0, .56, -2.30, design === 'electric' ? .74 : 1.02, .20, .035, carbon);
  b.box(-.68, .65, -2.30, .37, .12, .04, design === 'hyper' ? trim : carbon);
  b.box(.68, .65, -2.30, .37, .12, .04, design === 'hyper' ? trim : carbon);
  if (design === 'electric') {
    b.box(0, .71, -2.31, .38, .045, .025, chrome);
    b.box(0, .48, -2.32, 1.45, .07, .035, trim);
  } else {
    for (let i = 0; i < 5; i++) b.box(-.30 + i * .15, .55, -2.325, .035, .11, .018, [.22, .25, .27]);
  }
  // Hood vents and bonnet sculpting.
  if (['track', 'hyper', 'muscle', 'rally'].includes(design)) {
    for (const side of [-1, 1]) {
      b.box(side * .37, .805, -1.37, .18, .035, .40, carbon);
      for (let j = 0; j < 3; j++) b.box(side * .37, .828, -1.50 + j * .12, .14, .012, .018, chrome);
    }
  }
  // Rear diffuser fins, tail deck and exhausts.
  b.box(0, .42, 2.29, 1.35, .20, .08, carbon);
  for (let i = -2; i <= 2; i++) b.box(i * .23, .37, 2.32, .045, .15, .12, [.16, .18, .20]);
  for (const side of [-1, 1]) {
    b.cylinder(side * .58, .48, 2.30, .105, .20, [.28, .30, .32], 10, .105);
    if (design === 'muscle') b.cylinder(side * .88, .50, 1.08, .09, .24, [.35, .37, .39], 10, .09);
  }
  // Style-specific aero packages.
  if (['hyper', 'track', 'drift'].includes(design)) {
    b.box(0, 1.16, 1.86, design === 'drift' ? 1.92 : 1.72, .075, .34, carbon);
    for (const side of [-1, 1]) b.box(side * .66, 1.02, 1.82, .075, .30, .085, chrome);
    b.box(0, .48, -2.34, width * 1.10, .09, .42, carbon);
  } else if (design === 'rally') {
    b.box(0, 1.46, 1.55, 1.55, .08, .34, carbon);
    b.box(-.62, 1.26, 1.54, .09, .38, .10, chrome); b.box(.62, 1.26, 1.54, .09, .38, .10, chrome);
    b.box(0, 1.57, .1, .56, .045, .32, carbon);
  } else if (design === 'muscle') {
    b.box(0, .90, -1.72, .46, .16, .52, trim);
    b.box(0, 1.13, 1.78, 1.54, .08, .27, trim);
  } else if (design === 'grand-tourer') {
    b.box(0, .93, 1.78, 1.32, .045, .22, trim);
  }
  // Unique silhouettes: roadster humps, prototype fins, retro chrome, rally arches,
  // touring skirts and wedge-shaped noses are distinct from the base families.
  if(design==='roadster'){
    for(const side of [-1,1]){b.box(side*.52,1.02,.76,.28,.17,.52,carbon);b.box(side*.50,1.11,.72,.22,.05,.36,chrome);}
    b.box(0,1.02,.12,.70,.055,.34,trim);
  } else if(design==='prototype'){
    b.box(0,.92,-1.58,.52,.23,.76,carbon);b.box(0,1.31,1.88,1.86,.09,.34,carbon);
    for(const side of [-1,1]){b.box(side*.82,.78,-.16,.17,.25,1.72,trim);b.box(side*.91,.91,.10,.12,.30,.62,chrome);}
  } else if(design==='retro'){
    for(const side of [-1,1]){b.cylinder(side*.68,.78,-2.28,.19,.06,[.82,.76,.62],16,.19);b.box(side*.80,.74,1.80,.18,.20,.40,trim);}
    b.box(0,.88,-1.70,.68,.12,.48,trim);
  } else if(design==='offroad'){
    for(const side of [-1,1]){b.box(side*1.01,.57,0,.16,.20,3.10,carbon);b.box(side*1.02,.86,-.10,.10,.18,1.2,chrome);}
    b.box(0,1.68,.20,1.72,.10,.32,carbon);b.box(0,.42,-2.30,1.9,.22,.22,chrome);
  } else if(design==='touring'){
    b.box(0,1.05,1.86,1.88,.13,.32,carbon);b.box(0,1.18,1.88,1.72,.045,.26,trim);
    for(const side of [-1,1])b.box(side*1.02,.48,.15,.12,.19,2.8,carbon);
  } else if(design==='wedge'){
    b.box(0,.78,-1.83,1.62,.07,.88,brighten(color,.05));b.box(0,1.12,1.60,1.66,.07,.22,carbon);
    for(const side of [-1,1])b.box(side*.88,.73,-.95,.10,.18,.88,trim);
  } else if(design==='super-sedan'){
    b.box(0,1.02,.42,1.55,.18,.70,color);b.box(0,1.16,.42,1.38,.045,.58,trim);
    for(const side of [-1,1])b.box(side*.94,.51,0,.10,.18,3.08,carbon);
  }
  if((spec.bodyVariant||0)%2===1){
    for(const side of [-1,1])b.box(side*(width*.50),.82,-.54,.045,.07,.86,spec.accentColor?hexColor(spec.accentColor):chrome);
  }
  // Door seams, handles, mirrors, small badges and a roof antenna.
  for (const side of [-1, 1]) {
    b.box(side * .965, .67, -.04, .018, .20, 1.56, carbon);
    b.box(side * .975, .77, .40, .035, .035, .18, chrome);
    b.box(side * .94, 1.03, -.66, .22, .09, .25, trim);
    b.box(side * .97, .53, -1.0, .03, .08, .32, carbon);
  }
  b.box(0, 1.04, .94, .025, .07, .18, carbon);
  return b.toMesh(gl);
}

function makeLights(gl, spec, design) {
  const b = new MeshBuilder(), accent = spec.lightColor ? hexColor(spec.lightColor) : [.78, .90, 1.0];
  // Headlamp housings plus twin LED elements.
  for (const side of [-1, 1]) {
    b.box(side * .61, .77, -2.32, .52, .13, .045, [.035, .05, .06]);
    b.box(side * .61, .79, -2.35, .38, .055, .028, accent);
    b.box(side * .60, .69, 2.31, .46, .065, .04, [.8, .025, .018]);
    b.box(side * .60, .69, 2.335, .30, .026, .02, [.98, .12, .07]);
  }
  if (design === 'rally' || design === 'offroad') {
    for (const side of [-1, 1]) b.cylinder(side * .60, .64, -2.34, .13, .08, [.90, .88, .72], 12, .13);
  }
  if(design==='retro')for(const side of [-1,1])b.cylinder(side*.76,.77,-2.35,.16,.055,[.91,.82,.58],16,.16);
  if(design==='prototype'||design==='wedge')b.box(0,.74,-2.36,.86,.045,.025,accent);
  b.box(0, .70, 2.32, 1.20, .045, .035, [.78, .035, .025]);
  return b.toMesh(gl);
}

function makeInterior(gl,spec,design){
  const b=new MeshBuilder(),style=Math.abs(spec.interiorStyle??0)%6;
  const carbon=[.025,.032,.040],dark=[.055,.070,.082],leather=spec.interiorColor?hexColor(spec.interiorColor):[.14,.10,.085];
  const accent=spec.accentColor?hexColor(spec.accentColor):hexColor(spec.color),screen=[.10,.29,.34],chrome=[.48,.54,.59];
  const digital=![1,4].includes(style),wideDash=[0,2,5].includes(style),sportSeat=['hyper','track','prototype','drift','rally'].includes(design);
  // Sculpted, model-specific upper dashboard and instrument binnacle.
  b.box(0,.94,-1.08,1.78,.25,.43,dark);b.box(0,1.08,-1.16,1.64,.075,.30,carbon);
  b.box(-.48,1.10,-.91,.67,.16,.32,carbon);b.box(.48,1.07,-.92,.70,.14,.30,carbon);
  if(digital){
    b.box(-.48,1.115,-1.078,wideDash?.55:.49,.105,.018,screen);
    b.box(.47,1.09,-1.082,wideDash?.59:.54,.085,.018,screen);
    if(style===2||style===5){for(let i=0;i<5;i++)b.box(-.68+i*.10,1.118,-1.09,.018,.045,.012,accent);}
  }else{
    const gauges=style===1?3:2;
    for(let i=0;i<gauges;i++){
      const x=gauges===3?-.64+i*.16:(i===0?-.57:.57);
      b.cylinder(x,1.12,-1.075,style===4?.078:.065,.025,[.72,.77,.72],20,style===4?.078:.065);
      b.box(x,1.12,-1.09,.012,.05,.012,accent);
      b.cylinder(x,1.12,-1.094,.012,.012,chrome,8,.012);
    }
  }
  b.box(0,.98,-.89,.18,.18,.30,carbon);b.box(0,1.055,-1.055,style===3?.19:.13,.075,.018,accent);
  // The center stack changes between floating-screen, vertical-screen and classic-console layouts.
  if(style===3){
    b.box(.30,.83,-.55,.48,.28,.78,carbon);b.box(.30,1.015,-.78,.42,.24,.035,screen);
    b.box(.30,.71,-.47,.32,.09,.16,chrome);for(let i=0;i<3;i++)b.cylinder(.15+i*.14,.68,-.30,.035,.028,accent,10,.035);
  }else if(style===4){
    b.box(.28,.80,-.48,.43,.31,.78,dark);b.box(.28,.97,-.78,.35,.24,.025,screen);
    for(let i=0;i<3;i++)b.cylinder(.16+i*.12,.72,-.18,.045,.035,chrome,12,.045);
  }else{
    b.box(.28,.77,-.42,.46,.22,.90,dark);b.box(.28,.91,-.73,.38,.20,.18,carbon);
    b.box(.28,.92,-.84,.30,.11,.018,screen);
    for(let i=0;i<4;i++)b.box(.14+i*.09,.79,-.55,.045,.045,.06,i===0?accent:chrome);
  }
  b.box(.28,.64,.18,.38,.13,.95,carbon);
  if(style===2||style===5){b.box(.28,.73,.18,.30,.07,.32,leather);b.box(.28,.69,.40,.26,.035,.16,accent);}
  b.cylinder(style===3?.30:.28,.78,.04,.075,.13,chrome,12,.06);b.sphere(style===3?.30:.28,.86,.04,.065,accent,10,6);
  // Seat shape, bolsters and stitching reflect track, luxury, retro and off-road trims.
  for(const side of [-1,1]){
    const x=side*.55,seatW=sportSeat?.52:.58,seatH=sportSeat?.76:.67;
    b.box(x,.57,.58,seatW,.19,.72,leather);b.box(x,.89,.92,seatW,seatH,.24,leather);
    b.box(x,.98,1.00,.44,.20,.12,accent);
    b.box(x-side*.20,.72,.54,.12,.36,.55,darken(leather,.76));b.box(x+side*.20,.72,.54,.12,.36,.55,darken(leather,.76));
    if(sportSeat){b.box(x,.88,.80,.17,.49,.08,darken(leather,.70));b.box(x,.55,.24,.43,.045,.04,accent);}
    else {b.box(x,.93,.90,.34,.025,.025,chrome);b.box(x,.51,.35,.39,.025,.025,accent);}
    b.box(side*.91,.78,-.05,.16,.31,1.72,dark);b.box(side*.96,.91,-.22,.06,.055,.48,accent);
    b.box(side*.78,1.20,-.93,.085,.60,.09,carbon);b.box(side*.68,1.42,-.18,.08,.07,1.55,dark);b.box(side*.92,.43,.02,.10,.13,2.75,chrome);
  }
  // Steering wheel profile is individual: round GT wheel, compact race yoke or classic rim.
  const cx=-.47,cy=1.00,cz=-.48,r=style===3?.205:.235,th=style===4?.042:.034;
  for(let i=0;i<32;i++){
    const a=i/32*Math.PI*2,c=(i+1)/32*Math.PI*2,mid=(a+c)*.5;
    if(style===3&&Math.sin(mid)>.62)continue;
    const p=(ang,rad)=>[cx+Math.cos(ang)*rad,cy+Math.sin(ang)*rad,cz];
    b.quad(p(a,r-th),p(a,r+th),p(c,r+th),p(c,r-th),spec.steeringColor?hexColor(spec.steeringColor):carbon);
  }
  b.box(cx,cy,cz+.014,.11,.11,.055,leather);
  b.quad([cx-.022,cy-.01,cz],[cx+.022,cy-.01,cz],[cx+.012,cy+.19,cz],[cx-.012,cy+.19,cz],chrome);
  b.quad([cx-.02,cy-.01,cz],[cx-.02,cy+.01,cz],[cx-.21,cy+.025,cz],[cx-.21,cy-.005,cz],chrome);
  b.quad([cx+.02,cy-.01,cz],[cx+.02,cy+.01,cz],[cx+.21,cy+.025,cz],[cx+.21,cy-.005,cz],chrome);
  // Vent slats, footwell, pedals, trim strips and small cabin-specific badges.
  for(const side of [-1,1])for(let i=0;i<4;i++)b.box(side*.42+i*.055,.99,-1.095,.022,.016,.012,chrome);
  b.box(-.43,.36,-.48,.66,.11,.75,[.025,.03,.035]);for(let i=0;i<3;i++)b.box(-.67+i*.18,.46,-.72,.08,.20,.045,[.28,.31,.33]);
  b.box(0,.48,.92,1.48,.075,.10,carbon);b.box(0,1.34,-.82,1.34,.075,.12,accent);
  if(['hyper','prototype','wedge'].includes(design))b.box(0,.68,-1.00,.54,.035,.025,accent);
  if(['retro','muscle'].includes(design))for(const side of [-1,1])b.cylinder(side*.73,.92,-.91,.075,.025,[.79,.70,.49],16,.075);
  if(design==='offroad'){b.box(0,.56,-.28,.11,.16,.40,chrome);b.box(0,1.22,-.60,.62,.06,.30,leather);}
  if(design==='electric'){b.box(.28,.67,-.08,.30,.045,.22,accent);b.box(-.48,1.22,-.99,.24,.025,.04,screen);}
  return b.toMesh(gl);
}

export function buildCarVisual(gl, spec) {
  const design = carDesignFor(spec);
  const style=Math.abs(spec.interiorStyle??0)%6,shape=DESIGN_PROFILES[design]||DESIGN_PROFILES.coupe;
  return { body: makeBody(gl, spec, design), details: buildVehicleDetailMesh(gl, spec, design, shape), wheels: wheelMesh(gl, spec, design), wheelRadius:design==='rally'?.38:.36, lights: makeLights(gl, spec, design), interior: makeInterior(gl,spec,design), design,
    cockpit:{eye:[-.30,1.10+(shape.roof-1.35)*.18+(style%3)*.018,.10],look:[0,-.17,-32],fov:Math.PI/2.55+(style===3?.025:0)}, hood:{forward:shape.length*.31,height:.02} };
}

export class Car {
  constructor(spec, visual, x = 0, z = 0) {
    this.spec = spec; this.visual = visual; this.x = x; this.z = z; this.y = 0; this.yaw = 0;
    this.vx = 0; this.vz = 0; this.forwardSpeed = 0; this.sideSpeed = 0; this.yawRate = 0; this.wheelSpin = 0;
    this.frontTireSlipState = 0; this.rearTireSlipState = 0;
    this.steer = 0; this.rpm = .12; this.gear = 1; this.nitro = 100; this.boosting = false;
    this.bounce = 0; this.bounceVelocity = 0;
    this.speedKmh = 0; this.surface = 'asphalt'; this.collisionImpulse = 0; this.collisionTimer = 0; this.collisionYawRate = 0;
    this.pitch=0;this.roll=0;this.verticalVelocity=0;this.pitchVelocity=0;this.rollVelocity=0;this.wheelCompression=[0,0,0,0];this.wheelSurfaceHeights=[0,0,0,0];this.lateralG=0;this.longitudinalG=0;
    this.suspensionSetup={...vehicleCollisionDimensions(spec),wheelRadius:visual?.wheelRadius||(carDesignFor(spec)==='rally'?.38:.36)};
    this._suspensionCompression=[0,0,0,0];this._suspensionInitialized=false;
    this._chassisGroundPoints=createChassisGroundProbePoints(this.suspensionSetup);
    this.suspensionTelemetry={groundedWheels:0,normalY:1,longitudinalGrade:0,lateralGrade:0,averageCompression:0};
    this.chassisContactStats={contacts:0,maxPenetration:0,residualPenetration:0};
    this.slopeAngle=0;this.slopeGrade=0;this.slopeLateralGrade=0;this.slopeTotalAngle=0;this.slopeGravityAcceleration=0;this.availableTraction=0;this.availableDriveTraction=0;this.effectiveGrip=0;this.steeringAngle=0;this.frontSlipAngle=0;this.rearSlipAngle=0;this.frontLateralForce=0;this.rearLateralForce=0;
    this._parkedWheelMatrices=new Array(4);this._parkedWheelMatrixKeys=new Array(4).fill('');
  }
  reset(world) {
    this.x = 0; this.z = 0; this.y = (world.surfaceHeightAt?.(0,0,0) ?? world.heightAt(0,0)) - .015; this.yaw = 0;
    this.vx = this.vz = this.forwardSpeed = this.sideSpeed = 0; this.yawRate = 0; this.collisionYawRate = 0; this.steer=0;this.steeringAngle=0;
    this.frontTireSlipState = 0; this.rearTireSlipState = 0;this.verticalVelocity=this.pitchVelocity=this.rollVelocity=0;this.pitch=this.roll=0;this._suspensionCompression=[0,0,0,0];this._suspensionInitialized=false;this.nitro = 100;
    this.slopeAngle=0;this.slopeGrade=0;this.slopeLateralGrade=0;this.slopeTotalAngle=0;this.slopeGravityAcceleration=0;this.availableTraction=0;this.availableDriveTraction=0;
  }
  update(dt,input,world,frameEnvironment=null){
    dt=Math.min(dt,.04);
    const f0=[Math.sin(this.yaw),-Math.cos(this.yaw)],r0=[Math.cos(this.yaw),Math.sin(this.yaw)];
    let fwd=this.vx*f0[0]+this.vz*f0[1],side=this.vx*r0[0]+this.vz*r0[1];
    const speed=Math.abs(fwd);
    const sampledSurface=world.surfaceInfoAt?.(this.x,this.z,this.yaw);
    const surfaceInfo=sampledSurface||(()=>{const type=world.surfaceAt(this.x,this.z,this.yaw);return {type,grip:type==='asphalt'?1:.70,rolling:.10,speed:.80};})();
    // Bad weather should reduce the grip envelope, not turn every road into ice.
    const weatherGrip=clamp(frameEnvironment?.grip??world.environment?.().grip??1,.82,1);
    // Tune dry-road friction to the full car catalogue instead of capping almost
    // every road car near 0.9g. Rain and snow still scale the surface coefficient.
    // The catalogue is tuned for performance road tyres. Use a stronger dry
    // baseline, then let weather and the sampled surface reduce it. The axle
    // load and combined-slip limits still cap the actual force at each tyre.
    const grip=clamp(surfaceInfo.grip*weatherGrip*(this.spec.grip/8.4)*1.52,.32,1.8);
    const slope=sampleVehicleSlope(world,this.x,this.z,this.yaw);
    const groundedWheels=clamp(Number(this.suspensionTelemetry?.groundedWheels??4),0,4);
    const groundedFraction=groundedWheels/4;

    const handbrake=!!input.handbrake,throttle=clamp(input.throttle||0,0,1)*(handbrake?0:1),brake=clamp(input.brake||0,0,1),steer=clamp(input.steer||0,-1,1);
    const brakeDemand=handbrake?1:brake;
    const boost=!!input.boost&&!handbrake&&this.nitro>0&&throttle>.3;
    this.boosting=boost;
    // Compute steering demand before engine force so the driven axle cannot
    // consume the entire friction budget and leave zero lateral grip.
    this.steer=damp(this.steer,steer,14,dt);
    const wheelBase=2.72;
    const steeringAngle=vehicleSteeringAngle(this.steer,Math.hypot(fwd,side),grip,slope.normalAcceleration,wheelBase);
    this.steeringAngle=steeringAngle;
    const layout=String(this.spec.drive||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
    const driveDirection=throttle>0?1:(brake>0&&fwd<=.35?-1:(fwd<-.35?-1:1));
    const uphillAngle=Math.max(0,slope.angle*driveDirection);
    const climbEnvelope=vehicleUphillEnvelope(this.spec,uphillAngle);
    const driveSlope=driveDirection===1?slope:{...slope,grade:-slope.grade};
    const massFactor=1500/this.spec.mass;
    const engineAcceleration=(5.4+this.spec.power/105)*massFactor*(1+(boost?.42:0)*this.spec.boost);
    // The driven axle(s) can only use the normal load carried by those tyres.
    // AWD shares torque in proportion to live axle load; FWD/RWD cannot borrow
    // grip from an undriven axle.
    const tireTraction=availableLongitudinalTraction(slope,grip)*groundedFraction;
    let axleLoads=vehicleAxleLoadDistribution(this.spec,driveSlope,
      (engineAcceleration*throttle-20.5*brakeDemand+slope.gravityAcceleration*groundedFraction)*driveDirection);
    const brakeFrontShare=clamp(axleLoads.frontShare+0.06,0.48,0.72);
    const brakeFrontCapacity=this.spec.mass*slope.normalAcceleration*grip*axleLoads.frontShare*groundedFraction/brakeFrontShare;
    const brakeRearCapacity=this.spec.mass*slope.normalAcceleration*grip*axleLoads.rearShare*groundedFraction/(1-brakeFrontShare);
    const brakeDeceleration=Math.min(20.5,tireTraction,brakeFrontCapacity/this.spec.mass,brakeRearCapacity/this.spec.mass);
    const longitudinalGravity=slope.gravityAcceleration*groundedFraction;
    const frontDriveShare=layout==='FWD'||layout.includes('FRONT')
      ? 1
      : layout.includes('AWD')||layout.includes('4WD')||layout.includes('4X4')
        ? axleLoads.frontShare
        : layout==='RWD'||layout.includes('REAR') ? 0 : 0.32;
    const rearDriveShare=1-frontDriveShare;
    const requestedLateralAcceleration=fwd*fwd*Math.tan(steeringAngle)/wheelBase;
    const driveBudgetForLoads=loads=>{
      const frontNormalLoad=this.spec.mass*slope.normalAcceleration*loads.frontShare*groundedFraction;
      const rearNormalLoad=this.spec.mass*slope.normalAcceleration*loads.rearShare*groundedFraction;
      const frontLateralDemand=this.spec.mass*requestedLateralAcceleration*loads.frontShare*groundedFraction;
      const rearLateralDemand=this.spec.mass*requestedLateralAcceleration*loads.rearShare*groundedFraction;
      const frontBudget=frontDriveShare>0
        ? combinedSlipLongitudinalLimit(frontNormalLoad,grip,frontLateralDemand)*frontDriveShare/(frontDriveShare||1)
        : 0;
      const rearBudget=rearDriveShare>0
        ? combinedSlipLongitudinalLimit(rearNormalLoad,grip,rearLateralDemand)*rearDriveShare/(rearDriveShare||1)
        : 0;
      return (frontBudget+rearBudget)/this.spec.mass;
    };
    let driveTractionLimit=driveBudgetForLoads(axleLoads);
    let driveAcceleration=Math.min(engineAcceleration,driveTractionLimit)*climbEnvelope.driveFactor;
    // Recompute axle loads from net acceleration so weight transfer and the
    // remaining combined-slip budget agree with the actual steering demand.
    for(let iteration=0;iteration<3;iteration++){
      const netAcceleration=driveAcceleration*throttle-brakeDeceleration*brakeDemand+longitudinalGravity;
      axleLoads=vehicleAxleLoadDistribution(this.spec,driveSlope,netAcceleration*driveDirection);
      driveTractionLimit=driveBudgetForLoads(axleLoads);
      driveAcceleration=Math.min(engineAcceleration,driveTractionLimit)*climbEnvelope.driveFactor;
    }
    this.effectiveGrip=grip;
    this.slopeAngle=slope.angle;this.slopeGrade=slope.grade;this.slopeLateralGrade=slope.lateralGrade;
    this.slopeTotalAngle=slope.totalAngle;this.slopeGravityAcceleration=slope.gravityAcceleration;
    this.availableTraction=tireTraction;this.availableDriveTraction=driveTractionLimit;this.maximumClimbAngle=climbEnvelope.maximumAngle;this.slopeDriveFactor=climbEnvelope.driveFactor;this.slopeSpeedLimit=climbEnvelope.maxUphillSpeed;
    this.surface=surfaceInfo.type;
    // S is a brake while moving forward and becomes reverse drive below walking speed.
    // W first brakes a reversing car to zero, then engages forward drive.
    const speedBeforeDriverForce=fwd;
    if(handbrake){
      if(fwd>.35)fwd-=Math.min(fwd,brakeDeceleration*dt);
      else if(fwd<-.35)fwd+=Math.min(-fwd,brakeDeceleration*dt);
    }else if(throttle>0&&brake===0){
      if(fwd<-.35)fwd+=Math.min(-fwd,driveAcceleration*throttle*dt);
      else fwd+=driveAcceleration*throttle*dt;
    }else if(brake>0&&throttle===0){
      if(fwd>.35)fwd-=Math.min(fwd,brakeDeceleration*brake*dt);
      else fwd-=driveAcceleration*.43*brake*dt;
    }else if(throttle>0&&brake>0){
      fwd*=Math.exp(-10*dt);
    }else if(groundedWheels>=2&&Math.abs(fwd)>.001){
      // Engine and rolling resistance should bring an unpowered car to rest
      // on level ground instead of preserving momentum almost indefinitely.
      // Keep this out of the airborne path; terrain gravity is applied below
      // so downhill coasting still responds naturally to the slope.
      const coastDeceleration=.65+Math.abs(fwd)*.035;
      fwd=Math.sign(fwd)*Math.max(0,Math.abs(fwd)-coastDeceleration*dt);
    }
    if(Math.abs(fwd)<.10&&throttle===0&&brake===0)fwd=0;
    const longitudinalInputAcceleration=(fwd-speedBeforeDriverForce)/Math.max(dt,0.001);

    // Ground gravity is tangent to the sampled surface only while tyres are in
    // contact. Once airborne, world gravity acts vertically in the suspension
    // integrator and the ground beneath the car no longer pulls it along a hill.
    fwd+=slope.gravityAcceleration*groundedFraction*dt;
    if(groundedWheels>=2&&climbEnvelope.excessAngle>0
      &&fwd*driveDirection>climbEnvelope.maxUphillSpeed){
      fwd=driveDirection*climbEnvelope.maxUphillSpeed;
    }
    const maxSpeed=this.spec.topSpeed/3.6*surfaceInfo.speed*(boost?1.045:1);
    const reverseMax=Math.min(18,this.spec.topSpeed/3.6*.24);
    fwd=clamp(fwd,-reverseMax,maxSpeed);
    const airSpeed=Math.hypot(fwd,side);
    const velocityDrag=Math.exp(-(surfaceInfo.rolling*groundedFraction+.00055*airSpeed)*dt);
    fwd*=velocityDrag;
    side*=velocityDrag;

    // Dynamic bicycle model with a combined-slip friction budget. Cornering
    // stiffness uses total contact-patch speed, not only forward speed: a car
    // sliding sideways must still generate tyre force to recover.
    const frontArm=wheelBase*.52,rearArm=wheelBase-frontArm;
    const tyreSpeed=Math.hypot(fwd,side),speedFactor=clamp(tyreSpeed/2.5,0,1);
    const travelSign=fwd<-.2?-1:1;
    let yawVelocity=clamp((Number.isFinite(this.yawRate)?this.yawRate:0)+(Number.isFinite(this.collisionYawRate)?this.collisionYawRate:0),-1.8,1.8);
    this.collisionYawRate=0;
    const speedForSlip=Math.max(1.5,Math.abs(fwd));
    const frontSlipTarget=Math.atan2(side+frontArm*yawVelocity,speedForSlip)-steeringAngle;
    const rearSlipTarget=Math.atan2(side-rearArm*yawVelocity,speedForSlip);
    // Tyre carcass relaxation prevents an instantaneous force step when the
    // steering changes. The time constant shortens with wheel speed.
    const relaxationRate=Math.max(2,tyreSpeed)/0.42;
    this.frontTireSlipState=damp(this.frontTireSlipState||0,frontSlipTarget,relaxationRate,dt);
    this.rearTireSlipState=damp(this.rearTireSlipState||0,rearSlipTarget,relaxationRate,dt);
    const frontSlip=this.frontTireSlipState,rearSlip=this.rearTireSlipState;
    const corneringStiffness=vehicleCorneringStiffness(this.spec,speedFactor);

    // Allocate longitudinal tyre force to the axle that actually supplies it.
    // Braking is load-proportional with a mild front bias; power follows FWD,
    // RWD or the live normal-load split for AWD.
    const brakeInput=(brake>0&&throttle===0||handbrake)&&Math.abs(speedBeforeDriverForce)>0.35;
    let frontLongitudinalShare;
    if(brakeInput){
      frontLongitudinalShare=clamp(axleLoads.frontShare+0.06,0.48,0.72);
    }else if(layout==='FWD'||layout.includes('FRONT')){
      frontLongitudinalShare=1;
    }else if(layout.includes('AWD')||layout.includes('4WD')||layout.includes('4X4')){
      frontLongitudinalShare=axleLoads.frontShare;
    }else if(layout==='RWD'||layout.includes('REAR')){
      frontLongitudinalShare=0;
    }else{
      frontLongitudinalShare=0.32;
    }
    const longitudinalTireForce=this.spec.mass*longitudinalInputAcceleration;
    const frontLongitudinalForce=longitudinalTireForce*frontLongitudinalShare;
    const rearLongitudinalForce=longitudinalTireForce-frontLongitudinalForce;
    const frontNormalLoad=this.spec.mass*slope.normalAcceleration*axleLoads.frontShare*groundedFraction;
    const rearNormalLoad=this.spec.mass*slope.normalAcceleration*axleLoads.rearShare*groundedFraction;
    const frontLateralLimit=combinedSlipLateralLimit(frontNormalLoad,grip,frontLongitudinalForce);
    const rearLateralLimit=combinedSlipLateralLimit(rearNormalLoad,grip,rearLongitudinalForce);
    const frontLateralForce=progressiveTireLateralForce(
      frontSlip,corneringStiffness*axleLoads.frontShare,frontLateralLimit,travelSign
    );
    const rearLateralForce=progressiveTireLateralForce(
      rearSlip,corneringStiffness*axleLoads.rearShare,rearLateralLimit,travelSign
    );
    this.frontSlipAngle=frontSlip;this.rearSlipAngle=rearSlip;
    this.frontLateralForce=frontLateralForce;this.rearLateralForce=rearLateralForce;

    // Front tyre forces act along the steered wheel plane, not the body axis.
    const frontSideForce=frontLateralForce*Math.cos(steeringAngle)
      +frontLongitudinalForce*Math.sin(steeringAngle);
    const frontForwardForce=-frontLateralForce*Math.sin(steeringAngle);
    side+=(frontSideForce+rearLateralForce)/this.spec.mass*dt;
    fwd+=frontForwardForce/this.spec.mass*dt;
    side+=slope.lateralGravityAcceleration*groundedFraction*dt;
    // Ground contact scrubs residual sideways motion before it can build into
    // a sustained slide. The effect fades when the vehicle leaves the surface.
    side*=Math.exp(-((1.05+0.02*tyreSpeed)*groundedFraction)*dt);

    const yawInertia=Math.max(1000,this.spec.mass*(this.suspensionSetup.length**2+this.suspensionSetup.width**2)/12);
    const yawTorque=frontArm*frontSideForce-rearArm*rearLateralForce;
    yawVelocity+=yawTorque/yawInertia*dt;
    // Prevent the chassis from rotating faster than its forward motion can
    // support. This is especially important during launch, when tyre forces
    // otherwise can spin a nearly stationary car around its vertical axis.
    // Limit low-speed yaw to a gentle, speed-proportional response. A large
    // steering input at launch must not rotate the chassis faster than it can
    // build forward speed; the cap opens up progressively for road-speed turns.
    // At low speeds the old linear cap prevented an ordinary parking-lot turn.
    // Let yaw build with speed, while the tyre/grip envelope limits high-speed rotation.
    const speedForYawLimit=Math.abs(fwd);
    const steeringYawLimit=0.08+speedForYawLimit*0.028;
    const gripYawLimit=grip*slope.normalAcceleration*groundedFraction*0.92/Math.max(4,speedForYawLimit);
    const physicalYawRateLimit=groundedFraction<0.25
      ? 1.8
      : Math.min(0.36,steeringYawLimit,gripYawLimit);
    yawVelocity=clamp(yawVelocity,-physicalYawRateLimit,physicalYawRateLimit);
    // Heading follows integrated tyre moment. There is deliberately no separate
    // kinematic yaw-rate assist that can rotate the body faster than its velocity.
    const velocityX=f0[0]*fwd+r0[0]*side,velocityZ=f0[1]*fwd+r0[1]*side;
    this.yaw+=yawVelocity*dt;
    this.yawRate=yawVelocity;
    const f=[Math.sin(this.yaw),-Math.cos(this.yaw)],r=[Math.cos(this.yaw),Math.sin(this.yaw)];
    fwd=velocityX*f[0]+velocityZ*f[1];side=velocityX*r[0]+velocityZ*r[1];
    this.lateralG=clamp((side-(this.sideSpeed||0))/Math.max(dt,.001)/9.81,-2.5,2.5);
    this.longitudinalG=clamp((fwd-(this.forwardSpeed||0))/Math.max(dt,.001)/9.81,-2.5,2.5);
    this.vx=f[0]*fwd+r[0]*side;this.vz=f[1]*fwd+r[1]*side;

    // Collision solver only handles physical props. Open terrain remains freely drivable.
    const travelX=this.vx*dt,travelZ=this.vz*dt,travelDistance=Math.hypot(travelX,travelZ);
    const collisionSteps=clamp(Math.ceil(travelDistance/(1.72*.55)),1,10);
    let collision={x:this.x+travelX,z:this.z+travelZ,vx:this.vx,vz:this.vz,hit:false,impact:0,type:''};
    // Sweep the vehicle footprint along its frame displacement. This prevents a
    // 400+ km/h car from skipping a thin pole or tree between discrete frames.
    for(let step=1;step<=collisionSteps;step++){
      const t=step/collisionSteps;
      collision=world.resolveVehicleCollision(this.x+travelX*t,this.z+travelZ*t,this.vx,this.vz,1.72);
      if(collision.hit)break;
    }
    this.x=collision.x;this.z=collision.z;this.vx=collision.vx;this.vz=collision.vz;
    if(collision.hit){this.collisionImpulse=Math.max(this.collisionImpulse,collision.impact);this.collisionTimer=.22;}
    else this.collisionTimer=Math.max(0,this.collisionTimer-dt);
    this.collisionImpulse=Math.max(0,this.collisionImpulse-dt*18);
    const nf=[Math.sin(this.yaw),-Math.cos(this.yaw)],nr=[Math.cos(this.yaw),Math.sin(this.yaw)];
    fwd=this.vx*nf[0]+this.vz*nf[1];side=this.vx*nr[0]+this.vz*nr[1];
    this.forwardSpeed=fwd;this.sideSpeed=side;
    // Reuse the frame's single surface sample for effects/HUD. The next frame
    // refreshes it at the post-collision position before applying tire forces.

    // Each wheel now contributes its own spring/damper load and angular moment.
    // The chassis solver then resolves any remaining overlap with the actual
    // visible road/terrain heightfield instead of allowing the body to sink.
    stepFourWheelSuspension(this,world,dt,this.suspensionSetup);
    resolveChassisTerrainContacts(this,world,dt,this._chassisGroundPoints);
    refreshWheelSuspensionVisuals(this,world,this.suspensionSetup);
    // The positional chassis solver can add a final contact impulse after the
    // spring/damper step. If three or four tyres still support the car, cap that
    // residual upward rebound so a sharp slope seam cannot launch the whole body.
    // Once the car is genuinely airborne, this support-only clamp is disabled.
    if((this.suspensionTelemetry?.groundedWheels||0)>=3&&this.verticalVelocity>0.85){
      this.verticalVelocity=0.85;
    }
    this.bounce=clamp(Math.abs(this.verticalVelocity)*.018,0,.16);
    this.wheelSpin+=fwd/(this.visual?.wheelRadius||.405)*dt;
    const gearSpeed=Math.abs(fwd*3.6);
    this.gear=fwd<-.55?-1:gearSpeed<62?1:gearSpeed<112?2:gearSpeed<168?3:gearSpeed<228?4:gearSpeed<288?5:gearSpeed<360?6:7;
    const gearTop=this.gear<0?54:[0,62,112,168,228,288,360,420][this.gear],rpmPos=clamp((gearSpeed-gearTop*.05)/(gearTop*.92),0,1);
    this.rpm=clamp(.17+rpmPos*.78+(this.gear<0?brake:throttle)*.08,.12,1);
    if(boost)this.nitro=Math.max(0,this.nitro-24*dt);else this.nitro=Math.min(100,this.nitro+4.8*dt);
    this.speedKmh=Math.round(Math.abs(fwd)*3.6);
  }
  draw(renderer, _time, cockpit=false) {
    // The chassis follows the physical suspension pose only. A decorative
    // wall-clock bob used to differ from the renderer's accumulated shadow
    // clock and made the car's receiver/caster silhouettes disagree each frame.
    const upright=modelMatrix([this.x,this.y,this.z],this.yaw);
    const base=mat4Multiply(upright,mat4Multiply(mat4RotateZ(this.roll),mat4RotateX(this.pitch)));
    if(cockpit){renderer.drawMesh(this.visual.interior,base,{receiveShadow:false});return;}
    renderer.drawMesh(this.visual.body, base,{receiveShadow:false});
    renderer.drawMesh(this.visual.details, base,{receiveShadow:false});
    renderer.drawMesh(this.visual.lights, base,{receiveShadow:false});
    for (const side of [-1, 1]) for (const axle of [-1, 1]) {
      const x=side*.86,z=axle*1.43,steerAngle=axle<0?(this.steeringAngle||0):0;
      const compressionIndex=(axle<0?2:0)+(side>0?1:0);
      const localWheelY=(this.visual.wheelRadius||.405)+.015+(this.wheelCompression?.[compressionIndex]||0);
      // Wheels are children of the same body transform (including pitch and roll).
      // Only bounded suspension travel changes their local Y; world-height steps at
      // road edges cannot pull a wheel away from the car body.
      let wheelLocal;
      const parked=Math.abs(this.wheelSpin)<1e-9&&Math.abs(this.steeringAngle||0)<1e-9;
      const cacheKey=parked?`${this.visual.wheelRadius||.405}|${this.wheelCompression?.join(',')||'0,0,0,0'}`:'';
      if(parked&&this._parkedWheelMatrixKeys?.[compressionIndex]===cacheKey&&this._parkedWheelMatrices?.[compressionIndex])wheelLocal=this._parkedWheelMatrices[compressionIndex];
      else{
        wheelLocal=mat4Multiply(mat4Translate(x,localWheelY,z),mat4Multiply(mat4RotateY(steerAngle),mat4RotateX(this.wheelSpin)));
        if(parked){if(!this._parkedWheelMatrices)this._parkedWheelMatrices=new Array(4);if(!this._parkedWheelMatrixKeys)this._parkedWheelMatrixKeys=new Array(4).fill('');this._parkedWheelMatrices[compressionIndex]=wheelLocal;this._parkedWheelMatrixKeys[compressionIndex]=cacheKey;}
        else{this._parkedWheelMatrices=new Array(4);this._parkedWheelMatrixKeys=new Array(4).fill('');}
      }
      renderer.drawMesh(this.visual.wheels,mat4Multiply(base,wheelLocal),{receiveShadow:false});
    }
  }
}

export function rendererPartMatrix(x, y, z, yaw, px, py, pz, steer, spin) {
  const c = Math.cos(yaw), s = Math.sin(yaw), wx = x + px * c - pz * s, wz = z + px * s + pz * c;
  const wheelYaw=yaw+steer,cy=Math.cos(wheelYaw),sy=Math.sin(wheelYaw),cw=Math.cos(spin),sw=Math.sin(spin);
  // Steering is yaw around vertical Y. Wheel spin is around the axle X;
  // rotating steering around Z only produced unwanted wheel camber.
  const RY = new Float32Array([cy, 0, sy, 0, 0, 1, 0, 0, -sy, 0, cy, 0, 0, 0, 0, 1]);
  const RX = new Float32Array([1, 0, 0, 0, 0, cw, sw, 0, 0, -sw, cw, 0, 0, 0, 0, 1]);
  const T = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, wx, y + py, wz, 1]);
  const mul = (a, b) => { const o = new Float32Array(16); for (let col = 0; col < 4; col++) for (let row = 0; row < 4; row++) o[col * 4 + row] = a[row] * b[col * 4] + a[4 + row] * b[col * 4 + 1] + a[8 + row] * b[col * 4 + 2] + a[12 + row] * b[col * 4 + 3]; return o; };
  return mul(T, mul(RY, RX));
}
