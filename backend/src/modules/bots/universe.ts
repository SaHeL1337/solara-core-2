export const botsEnabled = () => process.env.SOLARA_BOTS === "1";
export const eligibleOwner = () =>
  botsEnabled() ? { isSetupComplete: true } : { isSetupComplete: true, isNpc: false };
