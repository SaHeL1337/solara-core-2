import { prisma } from "../../lib/prisma";
import { availableName, NameError, rename as saveName, validName } from "./names";
import { commanderProfile } from "./profile";
import { markPresent, populationForViewer } from "../statistics/population";
import { Request, Response } from "express";
import { Webhook } from "svix";
import * as usersService from "./users.service";
import gameConfig from "../../config/game.json";

interface AuthenticatedRequest extends Request {
  auth: {
    userId: string;
  };
}

interface GameConfig {
  gameAdmins: string[];
}

const config = gameConfig as GameConfig;

export const createUser = async (req: Request, res: Response) => {
  //only usable by the clerk api
  const payload = (req as any).rawBody;
  const headers = req.headers;
  const wh = new Webhook(process.env.CLERK_WEBHOOK_SECRET!);
  let evt: any;
  try {
    evt = wh.verify(payload, headers as any);
  } catch (err) {
    return res.status(400).json({ error: "Invalid signature" });
  }
  const { id, username, email_addresses } = evt.data;
  // 2. Handle 'user.created' event
  if (evt.type === "user.created") {
    try {
      await usersService.createUser(id);
    } catch (err) {
      console.error("Failed to create user:", err);
    }

    res.status(200).json({ success: true });
  }
};

export const getUserState = async (req: Request, res: Response) => {
  const authReq = req as AuthenticatedRequest;
  const userId = authReq.auth.userId;
  const read = () =>
    req.query.view === "active"
      ? usersService.playerState(
          userId,
          String(req.query.planetId ?? ""),
          String(req.query.version ?? ""),
        )
      : usersService.getUserState(userId);
  let user = await read();

  if (!user) {
    // User has a Clerk account but no game data — set them up as a new player
    console.log(`[Users] Auto-creating game data for Clerk user: ${userId}`);
    try {
      await usersService.createUser(userId);
      user = await read();
    } catch (err) {
      console.error("[Users] Failed to auto-create user:", err);
      return res.status(500).json({ error: "Failed to initialize account" });
    }
  }

  if (!user) {
    return res.status(500).json({ error: "Failed to load user state" });
  }

  if (req.query.view === "active" && user.isSetupComplete && !user.isDefeated) {
    try {
      if (req.query.visible === "1" && !user.isNpc) await markPresent(userId);
      const population = await populationForViewer(config.gameAdmins.includes(userId));
      return res.set("Cache-Control", "private, no-store").json({ ...user, population });
    } catch (error) {
      // The planet and its orders should still load during a statistics outage.
      console.error("Could not update commander counts", error);
    }
  }
  res.status(200).json(user);
};

export const isAdmin = async (req: Request, res: Response) => {
  const authReq = req as AuthenticatedRequest;
  const userId = authReq.auth.userId;
  const isAdmin = config.gameAdmins.includes(userId);
  res.status(200).json({ isAdmin });
};

export const completeSetup = async (req: Request, res: Response) => {
  try {
    const authReq = req as AuthenticatedRequest;
    const userId = authReq.auth.userId;
    const { displayName, playerClass } = req.body;

    if (!displayName || !playerClass) {
      return res.status(400).json({ error: "displayName and playerClass are required" });
    }

    const result = await usersService.completePlayerSetup(userId, displayName, playerClass);
    res.status(200).json(result);
  } catch (error: any) {
    userError(res, error);
  }
};

function userError(res: Response, error: unknown) {
  if (error instanceof NameError) {
    res.status(400).json({ error: error.message });
    return;
  }
  console.error("[Users] Account operation failed", error);
  res.status(500).json({ error: "Could not update your account. Try again." });
}

export async function checkName(req: Request, res: Response) {
  try {
    const { name } = req.query;
    validName(name);
    res.json({
      available: await availableName(prisma, (req as AuthenticatedRequest).auth.userId, name),
    });
  } catch (error) {
    userError(res, error);
  }
}

export async function rename(req: Request, res: Response) {
  try {
    await saveName((req as AuthenticatedRequest).auth.userId, req.body?.name, req.body?.planetId);
    res.json({ success: true });
  } catch (error) {
    userError(res, error);
  }
}

export async function profile(req: Request, res: Response) {
  try {
    const data = await commanderProfile(
      (req as AuthenticatedRequest).auth.userId,
      req.params.key as string | undefined,
    );
    if (!data) {
      res.status(404).json({ error: "Commander unavailable." });
      return;
    }
    res.json(data);
  } catch (error) {
    userError(res, error);
  }
}
