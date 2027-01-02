import { riftLabel } from "../rifts/labels";
import { profile } from "../rifts/operation";
import { siteDetails } from "../frontier/sites";
import { regionSummary } from "../frontier/regions";
import { profileKey } from "../users/names";
import { overallStandings } from "../statistics/highscores";
import { protectionUntil } from "../users/protection";
import { prisma } from "../../lib/prisma";
import { fieldInfo, visibleStock } from "../mining/mining.service";
import { forecast, isMode, modes } from "../scans/rules";
import { overview } from "../rifts/overview";
import { conquestPercent } from "../conquest/progress";
import { Request, Response } from "express";
import * as mapService from "./map.service";
import { SpaceObjectType } from "../../generated/prisma";

type MapPlanet = Awaited<ReturnType<typeof mapService.getTargetInfo>>["targetObject"]["planet"];

async function commanderLookup(objects: { planet: MapPlanet }[], viewer: string) {
  const hasRival = objects.some(
    ({ planet }) => planet && planet.ownerId !== "SYSTEM" && planet.ownerId !== viewer,
  );
  const standings = hasRival ? await overallStandings() : undefined;
  return (planet: MapPlanet) => {
    if (!planet || planet.ownerId === "SYSTEM") return;
    return {
      key: profileKey(planet.ownerId),
      npc: planet.owner.isNpc,
      name: planet.owner.displayName || "Commander",
      planets: planet.owner._count.planets,
      overall: planet.ownerId === viewer ? undefined : standings?.get(planet.ownerId),
    };
  };
}

export const getObjectsInBounds = async (req: Request, res: Response) => {
  try {
    const minX = parseInt(req.query.minX as string, 10);
    const maxX = parseInt(req.query.maxX as string, 10);
    const minY = parseInt(req.query.minY as string, 10);
    const maxY = parseInt(req.query.maxY as string, 10);
    const userId = (req as any).auth?.userId;

    if (req.query.view === "atlas") {
      return res.set("Cache-Control", "private, no-store").json({
        data: await mapService.galaxyAtlas(userId),
      });
    }

    if (isNaN(minX) || isNaN(maxX) || isNaN(minY) || isNaN(maxY)) {
      return res.status(400).json({ error: "Invalid coordinate bounds" });
    }

    const spaceObjects = await mapService.getObjectsInBounds(
      minX,
      maxX,
      minY,
      maxY,
      userId,
      req.query.view === "galaxy",
    );

    const commander = await commanderLookup(spaceObjects, userId);

    // Map database enum types to frontend Map object types expected
    const formattedObjects = spaceObjects.map((obj) => {
      let mappedType = "planet";
      switch (obj.type) {
        case SpaceObjectType.SITE: mappedType = "site"; break;
        case SpaceObjectType.STAR:
          mappedType = "star";
          break;
        case SpaceObjectType.PLANET:
          mappedType = "planet";
          break;
        case SpaceObjectType.ASTEROID:
          mappedType = "asteroid";
          break;
        case SpaceObjectType.BLACK_HOLE:
          mappedType = "anomaly";
          break;
        case SpaceObjectType.WORMHOLE:
          mappedType = "wormhole";
          break;
      }

      let scanStatus = undefined;
      if (mappedType === "planet") {
        const scanReport = obj.planet?.scanReports?.[0];
        const data = scanReport?.data as {
          probeAt?: string | null; ownerId?: string; failed?: boolean;
        } | null;
        const probeAt = data?.probeAt === undefined ? scanReport?.createdAt : data.probeAt;
        if (!probeAt || (data?.ownerId && data.ownerId !== obj.planet?.ownerId)) {
          scanStatus = "unscanned";
        } else {
          scanStatus = data?.failed
            ? "failed"
            : Date.now() - +new Date(probeAt) >= 3600000
              ? "stale"
              : "success";
        }
      }

      // Include conquest data if active
      const conquest = obj.conquest;
      const conquestData = conquest
        ? {
            id: conquest.id,
            initiatorId: conquest.initiatorId,
            isActive: conquest.isActive,
            progress: conquestPercent(conquest.conquestPoints, conquest.conquestPointsRequired),
            conquestPoints: conquest.conquestPoints,
            conquestPointsRequired: conquest.conquestPointsRequired,
          }
        : undefined;

      // Include wormhole data
      const wormholeData = obj.wormhole
        ? {
            threatLevel: obj.wormhole.threatLevel,
            ...profile(obj.wormhole.signature, obj.wormhole.threatLevel),
            isClosed: obj.wormhole.isClosed,
          }
        : undefined;

      const primary = obj.primaryOf;
      const planets = primary?.members.filter((m) => m.type === SpaceObjectType.PLANET) ?? [];
      const inhabited = planets.filter((m) => m.planet && m.planet.ownerId !== "SYSTEM");
      return {
        system: obj.system
          ? { ...obj.system.star, id: obj.systemId, legacy: obj.system.legacy }
          : undefined,
        star: primary
          ? {
              stellarClass: primary.stellarClass,
              region: regionSummary(primary.development),
              legacy: primary.legacy,
              planets: planets.length,
              inhabited: inhabited.length,
              owned: inhabited.some((m) => m.planet?.ownerId === userId),
              asteroids: primary.members.filter((m) => m.type === SpaceObjectType.ASTEROID).length,
            }
          : undefined,
        id: obj.id,
        type: mappedType,
        site: siteDetails(obj),
        name: obj.wormhole ? riftLabel(obj.name) : obj.name,
        x: obj.x,
        y: obj.y,
        size: mappedType === "planet" ? 1.5 : 1,
        planetType: obj.planet?.planetType,
        owner: obj.planet?.ownerId,
        protected: obj.protected,
        housing: obj.planet && obj.planet.ownerId === userId
          ? { free: obj.planet.population, capacity: obj.planet.populationCapacity }
          : undefined,
        commander: commander(obj.planet),
        ...(mappedType === "asteroid"
          ? {
              ...visibleStock(obj, obj.asteroid),
              field: obj.asteroid ? fieldInfo(obj.asteroid, obj, obj.incomingFleets, userId) : undefined,
            }
          : {}),
        scanStatus,
        conquest: conquestData,
        wormhole: wormholeData,
      };
    });

    return res.status(200).json({
      message: "Map objects fetched successfully",
      data: formattedObjects,
    });
  } catch (error: any) {
    return res.status(500).json({ error: error.message });
  }
};

export const getTargetInfo = async (req: Request, res: Response) => {
  try {
    const x = parseInt(req.query.x as string, 10);
    const y = parseInt(req.query.y as string, 10);
    const originPlanetId = req.query.originPlanetId as string;

    if (isNaN(x) || isNaN(y) || !originPlanetId) {
      return res.status(400).json({ error: "Invalid parameters" });
    }

    const userId = (req as any).auth.userId;
    const { targetObject: obj, distance } = await mapService.getTargetInfo(x, y, originPlanetId, userId);
    const commander = await commanderLookup([obj], userId);

    let mappedType = "planet";
    switch (obj.type) {
        case SpaceObjectType.SITE: mappedType = "site"; break;
      case SpaceObjectType.STAR:
        mappedType = "star";
        break;
      case SpaceObjectType.PLANET:
        mappedType = "planet";
        break;
      case SpaceObjectType.ASTEROID:
        mappedType = "asteroid";
        break;
      case SpaceObjectType.BLACK_HOLE:
        mappedType = "anomaly";
        break;
      case SpaceObjectType.WORMHOLE:
        mappedType = "wormhole";
        break;
    }

    const conquest = (obj as any).conquest;
    const conquestData = conquest
      ? {
          id: conquest.id,
          initiatorId: conquest.initiatorId,
          isActive: conquest.isActive,
          progress: conquestPercent(conquest.conquestPoints, conquest.conquestPointsRequired),
        }
      : undefined;

    const wormholeData = (obj as any).wormhole
      ? {
          threatLevel: (obj as any).wormhole.threatLevel,
          isClosed: (obj as any).wormhole.isClosed,
        }
      : undefined;

    const formattedTarget = {
      id: obj.id,
      type: mappedType,
        site: siteDetails(obj),
      name: obj.wormhole ? riftLabel(obj.name) : obj.name,
      x: obj.x,
      y: obj.y,
      size: mappedType === "planet" ? 1.5 : 1,
      planetType: obj.planet?.planetType,
      owner: obj.planet?.ownerId,
      protected: obj.planet ? !!(await protectionUntil(obj.planet.ownerId)) : undefined,
      commander: commander(obj.planet),
      distance: Number(distance.toFixed(2)),
      ...(mappedType === "asteroid" ? visibleStock(obj, obj.asteroid) : {}),
      conquest: conquestData,
      wormhole: wormholeData,
    };

    return res.status(200).json({
      message: "Target info fetched successfully",
      data: formattedTarget,
    });
  } catch (error: any) {
    return res.status(404).json({ error: error.message });
  }
};

export const getSpaceObjectResources = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    if (!id) {
      return res.status(400).json({ error: "Missing space object ID" });
    }

    const resources = await mapService.getSpaceObjectResources(id, (req as any).auth.userId);
    return res.status(200).json({
      message: "Resources fetched successfully",
      data: resources,
    });
  } catch (error: any) {
    return res.status(404).json({ error: error.message });
  }
};

export const getSpaceObjectReport = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).auth?.userId;
    if (!userId) {
      return res.status(401).json({ error: "Unauthorized" });
    }

    const { id } = req.params;
    if (!id) {
      return res.status(400).json({ error: "Missing space object ID" });
    }

    const report = await mapService.getSpaceObjectReport(userId, id);
    return res.status(200).json({
      message: "Report fetched successfully",
      lastStand: req.query.plan === "conquest" ? await mapService.lastPlanet(id) : undefined,
      data: req.query.mode ? undefined : report,
      modes,
      forecast:
        isMode(req.query.mode) &&
        Number.isSafeInteger(Number(req.query.count)) &&
        Number(req.query.count) > 0
          ? forecast(
              Number(req.query.count),
              req.query.mode,
              (report?.data as { resistance?: string } | null)?.resistance,
            )
          : undefined,
    });
  } catch (error: any) {
    return res.status(404).json({ error: error.message });
  }
};

export const getWormholes = async (req: Request, res: Response) => {
  try {
    const planetId = req.query.planetId as string | undefined;
    const report = await overview((req as any).auth.userId, planetId);
    return res.status(200).json({
      message: "Rifts fetched successfully",
      ...report,
    });
  } catch (error: any) {
    return res.status(500).json({ error: error.message });
  }
};
