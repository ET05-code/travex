export interface TeamActionState {
  ok: boolean;
  message: string | null;
  /** Present only right after creating an invitation: the link cannot be shown again. */
  inviteToken?: string;
  inviteEmail?: string;
}

export const TEAM_INITIAL: TeamActionState = { ok: false, message: null };
