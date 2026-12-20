// Backward-compatible facade for Plot Arcs (see ./arcs.js).
// Preserves the v4.39-v4.41 quests.js export surface while delegating all logic
// to the unified Plot Arcs module.

export {
    SEED_KINDS,
    OBVIOUSNESS,
    newArc as newQuest,
    newStage,
    normalizeArc,
    eligibleSeeds,
    pickSeed,
    seedBlock,
    recordSeed,
    checkAdvance,
    stepArcAdvance,
    evaluateAdvance,
    registerSeedSurface,
    unregisterSeedSurface,
    getSeedSurface,
    listSeedSurfaces,
    resolveSurfaceKey,
    surfaceForApp,
} from './arcs.js';
