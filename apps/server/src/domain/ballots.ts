export interface BallotInput {
  senderKey: string;
  nomineeId: string | null;
  sentAt: number;
  status: string;
}

export interface Tally {
  counts: Map<string, number>;
  /** People with at least one submission of any status. */
  uniqueParticipants: number;
  /** People whose ballot currently counts. */
  validNominations: number;
}

/** One ballot per participant: their most recent valid submission. */
export function tallyBallots(subs: BallotInput[]): Tally {
  const latest = new Map<string, BallotInput>();
  const participants = new Set<string>();
  for (const sub of subs) {
    participants.add(sub.senderKey);
    if (sub.status !== 'valid' || !sub.nomineeId) continue;
    const prev = latest.get(sub.senderKey);
    if (!prev || sub.sentAt >= prev.sentAt) latest.set(sub.senderKey, sub);
  }
  const counts = new Map<string, number>();
  for (const b of latest.values()) counts.set(b.nomineeId!, (counts.get(b.nomineeId!) ?? 0) + 1);
  return { counts, uniqueParticipants: participants.size, validNominations: latest.size };
}
