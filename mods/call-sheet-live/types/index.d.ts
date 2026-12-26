export type CrewRow = { id: string; line: string; active: boolean };

declare module "claude-code" {
  interface PluginState {
    "call-sheet-live": {
      view: {
        rows: CrewRow[];
        summary: string;
        pending: { id: string; text: string; finished: boolean } | null;
        notice: string;
      };
    };
  }
}
