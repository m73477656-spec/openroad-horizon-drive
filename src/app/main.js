 const simulating=started&&!paused&&!ui.garageOpen;
 const uploadBudget=getChunkUploadBudget(car.speedKmh,simulating,dt*1000);
 if(!simulating&&!paused){
  // Keep the selected showcase car parked while the player chooses a map or vehicle.
  // The world, sky and weather continue animating behind the menu.
  car.vx=car.vz=car.forwardSpeed=car.sideSpeed=0;car.yawRate=car.collisionYawRate=0;car.speedKmh=0;car.wheelSpin=0;car.steer=0;car.pitch=car.roll=0;car.boosting=false;car.resetDynamics?.();car.verticalVelocity=car.pitchVelocity=car.rollVelocity=0;car._suspensionCompression=[0,0,0,0];car._suspensionInitialized=false;
 }
 // Update time and weather first, then calculate one environment sample shared