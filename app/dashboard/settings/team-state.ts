export interface TeamActionState {
  ok: boolean;
  message: string | null;
  /** Present only right after creating an invitation: the link cannot be shown again. */
  inviteToken?: string;
  inviteEmail?: string;
  /** Present only right after issuing a password reset link. */
  resetToken?: string;
  resetFor?: string;
}

export const TEAM_INITIAL: TeamActionState = { ok: false, message: null };
