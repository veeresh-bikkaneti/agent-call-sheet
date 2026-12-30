export type Mascot = { face: string; name: string };
export type CrewRow = { id: string; face: string; active: boolean; head: string; task: string; who: string };

export type TalkEntry = {
  kind: "brief" | "resumed" | "report" | "message" | "nudge";
  from: string;
  to: string;
  text: string;
  at: number;
  status?: string;
};

declare module "claude-code" {
  interface PluginState {
    "call-sheet-live": {
      view: {
        rows: CrewRow[];
        summary: string;
        pending: { id: string; text: string; finished: boolean } | null;
        notice: string;
        sent: { id: string; at: number } | null;
        undelivered: string;
        mode: "status" | "talk";
        thread: string | null;
        talk: TalkEntry[];
        mascots: Record<string, Mascot>;
        talkRev: string;
      };
    };
  }
}
