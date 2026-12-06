const MIB=1024*1024;

// Upload work runs on the render thread. Prefer steady frame pacing over a
// speed-driven burst: chunk generation continues in workers, while completed
// meshes are uploaded over a few more frames during fast driving or after a
// recently slow frame. Geometry and texture detail are unchanged.
export function getChunkUploadBudget(speedKmh=0,simulating=false,frameDurationMs=0){
  const speed=Number.isFinite(speedKmh)?Math.max(0,speedKmh):0;
  const frameTime=Number.isFinite(frameDurationMs)?Math.max(0,frameDurationMs):0;
  const protectFrame=(simulating&&speed>=110)||frameTime>=24;
  return protectFrame
    ? {maxMeshes:2,maxBytes:3*MIB}
    : {maxMeshes:3,maxBytes:4*MIB};
}
