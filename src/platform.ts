// Which call app this page is, and the actions and call state that differ between them.
import { meetingCode } from "./catalog.ts";
import * as meet from "./meet-actions.ts";
import * as teams from "./teams-actions.ts";
import * as slack from "./slack-actions.ts";
import * as zoom from "./zoom-actions.ts";

export type Platform = "meet" | "teams" | "zoom" | "slack";
export const PLATFORM: Platform =
  location.hostname === "meet.google.com"
    ? "meet"
    : /(^|\.)zoom\.us$/.test(location.hostname)
      ? "zoom"
      : location.hostname === "app.slack.com"
        ? "slack"
        : "teams";

/** Presets remembered for all Teams calls, since Teams URLs don't identify a meeting. */
export const TEAMS_KEY = "teams";
/** Likewise for all Slack huddles. */
export const SLACK_KEY = "slack";

/** What the pill's preset choice is remembered under: a Meet code, a Zoom meeting id, or all of Teams. */
export function meetingKey(): string | null {
  if (PLATFORM === "meet") return meetingCode(location.pathname);
  if (PLATFORM === "zoom") return zoom.zoomMeetingKey(location.pathname);
  return PLATFORM === "slack" ? SLACK_KEY : TEAMS_KEY;
}

/** Whether to show the in-call pill (in Zoom, only in the frame holding the meeting). */
export function inCall(): boolean {
  if (PLATFORM === "meet") return meetingCode(location.pathname) !== null;
  if (PLATFORM === "slack") return slack.inSlackHuddle();
  return PLATFORM === "zoom" ? zoom.inZoomCall() : teams.inTeamsCall();
}

const ACTIONS = { meet, teams, zoom, slack };

export function setMicrophone(muted: boolean): meet.ActionResult {
  return ACTIONS[PLATFORM].setMicrophone(muted);
}

export function sendReaction(emoji: string): Promise<meet.ActionResult> {
  return ACTIONS[PLATFORM].sendReaction(emoji);
}
