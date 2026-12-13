# Security Specification — FARES RACING Online Challenges & Player Accounts

## Data Invariants
1. **Admin Authority (`km512028@gmail.com`)**: Only a verified Firebase Auth user whose email is `km512028@gmail.com` (or listed in `/admins/{uid}`) can list all `/playerAccounts`, edit `adminMoneySeq`, ban/unban players, or delete player accounts.
2. **Player Account Identity**: Players register with a unique ID matching `^FR-[A-Z0-9]{6,10}$` in `/playerAccounts/{playerId}`. Starter balance on creation is capped at `150000`, `banned == false`, `adminMoneySeq == 0`. Banned players cannot update their account or create/join race rooms.
3. **Room Identity & State Integrity**: Room IDs match `^[A-Z0-9]{6}$`. `hostUid` (`FR-...`) and `createdAt` are immutable. Transitions strictly follow `waiting -> countdown -> racing -> finished`. Once `finished`, rooms are permanently locked against edits.
4. **Participant Integrity**: A player document in `/rooms/{roomId}/players/{playerId}` requires `isValidPlayerId(playerId)`, a non-banned existing `/playerAccounts/{playerId}`, an active `waiting` parent room (`existsAfter`/`getAfter`), and `betPaid == true` / `payoutClaimed == false` on creation.
5. **Bounded Values**: All strings enforce explicit min/max lengths; `betEgp` is bounded `[0, 5000000]`; `potEgp` is bounded `[0, 20000000]`; `maxPlayers` is `[2, 4]`; `playerCount` is `[0, 4]`; `speedKmh` is `[0, 650]`.
6. **Server Timestamps**: All `createdAt`, `joinedAt`, and `updatedAt` fields must equal `request.time`.

## Dirty Dozen Malicious Payloads (All Must Return PERMISSION_DENIED)
1. Listing all `/playerAccounts` as an unauthenticated client or non-admin user.
2. Creating a `/playerAccounts/{id}` doc with a shadow field `isAdmin: true` or `moneyEgp: 99999999`.
3. Self-unbanning or bumping `adminMoneySeq` on `/playerAccounts/{id}`.
4. Creating a room with `status: "finished"` to skip the race lifecycle.
5. Creating a room with a malformed `hostUid` (not `FR-...`) or non-existent/banned player account.
6. Updating a room using a malformed room ID (`bad!id` or 200-char string).
7. Updating a finished room (`status: "finished"`) to change `winnerUid`.
8. Transitioning a room from `waiting` to `countdown` with fewer than 2 players.
9. Creating a `/rooms/{roomId}/players/{id}` entry with a non-existent or banned `playerAccounts/{id}`.
10. Joining a room that does not exist (orphan subcollection write).
11. Sending a `/invites/{inviteId}` pointing to a non-existent or already-started room, or inviting oneself (`fromUid == toUid`).
12. Listing all `/rooms` including finished/private rooms (only `status == "waiting"` list queries pass).
