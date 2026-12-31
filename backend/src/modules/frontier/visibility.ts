export function visibleTo(viewer?: string, now = new Date()) {
  return {
    OR: [
      { publicAt: null },
      { publicAt: { lte: now } },
      ...(viewer ? [{ leadOwnerId: viewer }, { discoveredBy: viewer }] : []),
    ],
  };
}
