# Security Specification — FARES RACING Online Challenges & Player Accounts

## Data Invariants
1. **Admin Authority (`hazataame@gmail.com`)**: Only a verified Firebase Auth user whose email is `hazataame@gmail.com` (or listed in `/admins/{uid}`) can list all `/playerAccounts`, create player accounts with custom starting balances, edit `adminMoneySeq` / `moneyEgp` / `displayName`, ban/unban players, delete player accounts, or write `/gameConfig/{configId}`.
2. **Player Account Identity & Cloud Progression**: Players register with a unique ID matching `^FR-[A-Z0-9]{6,10}$` in `/playerAccounts/{playerId}`. Non-admin starter balance on creation is capped at `150000`, `banned == false`, `adminMoneySeq == 0`. All garage cars, upgrades, missions, XP, drift/radar records, wins, and daily streaks are stored using bounded native maps and lists (no arbitrary JSON strings). Banned players cannot update their account or create/join race rooms.
3. **Global Game Catalog (`/gameConfig/{configId}`)**: Publicly readable via single-doc `get` (no `list`), writable only by the verified admin (`hazataame@gmail.com`), containing bounded lists of cars, tracks, and missions.
4. **Room Identity & State Integrity**: Room IDs match `^[A-Z0-9]{6}$`. `hostUid` (`FR-...`) and `createdAt` are immutable. Transitions strictly follow `waiting -> countdown -> racing -> finished`. Once `finished`, rooms are permanently locked against edits.
5. **Participant Integrity**: A player document in `/rooms/{roomId}/players/{playerId}` requires `isValidPlayerId(playerId)`, a non-banned existing `/playerAccounts/{playerId}`, an active `waiting` parent room (`existsAfter`/`getAfter`), and `betPaid == true` / `payoutClaimed == false` on creation.
6. **Bounded Values**: All strings enforce explicit min/max lengths; `betEgp` is bounded `[0, 5000000]`; `potEgp` is bounded `[0, 20000000]`; `maxPlayers` is `[2, 4]`; `playerCount` is `[0, 4]`; `speedKmh` is `[0, 650]`.
7. **Server Timestamps**: All `createdAt`, `joinedAt`, and `updatedAt` fields must equal `request.time`.

## Dirty Dozen Malicious Payloads (All Must Return PERMISSION_DENIED)
1. Listing all `/playerAccounts` as an unauthenticated client or non-admin user.
2. Creating a `/playerAccounts/{id}` doc with a shadow field `isAdmin: true` or `moneyEgp: 99999999` as a non-admin.
3. Self-unbanning or bumping `adminMoneySeq` on `/playerAccounts/{id}`.
4. Writing to `/gameConfig/live` as a non-admin client or listing `/gameConfig`.
5. Creating a room with `status: "finished"` to skip the race lifecycle.
6. Creating a room with a malformed `hostUid` (not `FR-...`) or non-existent/banned player account.
7. Updating a room using a malformed room ID (`bad!id` or 200-char string).
8. Updating a finished room (`status: "finished"`) to change `winnerUid`.
9. Transitioning a room from `waiting` to `countdown` with fewer than 2 players.
10. Creating a `/rooms/{roomId}/players/{id}` entry with a non-existent or banned `playerAccounts/{id}`.
11. Joining a room that does not exist (orphan subcollection write).
12. Sending a `/invites/{inviteId}` pointing to a non-existent or already-started room, or inviting oneself (`fromUid == toUid`).
