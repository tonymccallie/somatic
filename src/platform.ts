// Which call app this page is, and the actions and call state that differ between them.
import { meetingCode } from "./catalog.ts";
import * as meet from "./meet-actions.ts";
import * as teams from "./teams-actions.ts";

export type Platform = "meet" | "teams";
export const PLATFORM: Platform = location.hostname === "meet.google.com" ? "meet" : "teams";

/** Presets remembered for all Teams calls, since Teams URLs don't identify a meeting. */
export const TEAMS_KEY = "teams";

/** What the pill's preset choice is remembered under: a Meet code, or all of Teams. */
export function meetingKey(): string | null {
  return PLATFORM === "meet" ? meetingCode(location.pathname) : TEAMS_KEY;
}

/** Whether to show the in-call pill. */
export function inCall(): boolean {
  return PLATFORM === "meet" ? meetingCode(location.pathname) !== null : teams.inTeamsCall();
}

export function setMicrophone(muted: boolean): meet.ActionResult {
  return PLATFORM === "meet" ? meet.setMicrophone(muted) : teams.setMicrophone(muted);
}

export function sendReaction(emoji: string): Promise<meet.ActionResult> {
  return PLATFORM === "meet" ? meet.sendReaction(emoji) : teams.sendReaction(emoji);
}
