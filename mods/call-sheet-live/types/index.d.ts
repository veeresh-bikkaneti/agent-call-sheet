export type CrewRow = { id: string; number: number; active: boolean; head: string; task: string; who: string };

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
      };
    };
  }
}
