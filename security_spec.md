# Security Specification — FARES RACING Multiplayer Betting

## Data Invariants
1. **Private Wallets**: Only `request.auth.uid == userId` may read, create, or update `/users/{userId}`. No email, phone, or PII is ever stored in `/rooms` or `/rooms/{roomId}/players`.
2. **Room Identity & State Integrity**: Room IDs match `^[A-Z0-9]{6}$`. `hostUid` and `createdAt` are immutable. Transitions strictly follow `waiting -> countdown -> racing -> finished`. Once `finished`, rooms are permanently locked against edits.
3. **Participant Integrity**: A player document in `/rooms/{roomId}/players/{playerId}` requires `playerId == request.auth.uid`, an existing parent room, and `betPaid == true` / `payoutClaimed == false` on creation.
4. **Bounded Values**: All strings enforce explicit min/max lengths; `betEgp` is bounded `[0, 5000000]`; `potEgp` is bounded `[0, 20000000]`; `maxPlayers` is `[2, 4]`; `playerCount` is `[0, 4]`; `speedKmh` is `[0, 600]`.
5. **Server Timestamps**: All `createdAt`, `joinedAt`, and `updatedAt` fields must equal `request.time`.

## Dirty Dozen Malicious Payloads (All Must Return PERMISSION_DENIED)
1. Reading another user's `/users/{otherUid}` wallet.
2. Creating a `/users/{uid}` doc with a shadow field `isAdmin: true`.
3. Creating a `/users/{uid}` doc with negative `moneyEgp: -5000`.
4. Creating a room with `status: "finished"` to skip the race lifecycle.
5. Creating a room with `hostUid` spoofed to another player's UID.
6. Updating a room using a malformed room ID (`bad!id` or 200-char string).
7. Updating a finished room (`status: "finished"`) to change `winnerUid`.
8. Non-host trying to start a race (`status: "countdown"`).
9. Creating a `/rooms/{roomId}/players/{victimUid}` entry pretending to be another player.
10. Joining a room that does not exist (orphan subcollection write).
11. Updating another player's telemetry or `payoutClaimed` field.
12. Listing all `/rooms` including finished/private rooms (only `status == "waiting"` list queries pass).
