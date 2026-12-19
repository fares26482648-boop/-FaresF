# Security Specification — FARES RACING v2 (Full Database & Persistent Room Cars)

## Data Invariants
1. **Verified Admin Authority**: Only verified Firebase Auth users (`email_verified == true`) whose email matches `fares26482648@gmail.com`, `hazataame@gmail.com`, or `edxf542@gmail.com` (or whose UID exists in `/admins/{uid}`) can list all `/playerAccounts`, grant/edit balances, ban/unban accounts, delete player accounts, manage `/gameConfig/{configId}`, or override locked room states.
2. **Player Account Identity & Cloud Progression (`/playerAccounts/{playerId}`)**: Every player uses a unique ID matching `^FR-[A-Z0-9]{6,10}$`. Non-admin creation caps starter `moneyEgp` at `150000`, requires `banned == false`, `banReason == ''`, `adminMoneySeq == 0`, and optional `egyptianPoundBalance == 0` when present. All lists (`ownedCarIds`, `completedMissionIds`) and maps (`equippedUpgrades`, `ownedUpgrades`) are strictly bounded with index type checks.
3. **Global Game Catalog (`/gameConfig/{configId}`)**: Public single-doc `get` only (`list` forbidden); writes restricted to verified admins.
4. **Online Presence (`/presence/{playerId}`)**: Zero-PII live presence documents keyed by `FR-XXXXXXXX`. `allow list` requires `resource.data.online == true`.
5. **Direct Race Invites (`/invites/{inviteId}`)**: Invite IDs must equal `toUid + '_' + roomCode`. Self-invites are blocked (`fromUid != toUid`). Creating/updating requires an existing `playerAccounts/{fromUid}` and a `waiting` room at `/rooms/{roomCode}`. `currencyType` is optional for backward compatibility with legacy clients.
6. **Multiplayer Race Rooms (`/rooms/{roomId}`)**: Room IDs match `^[A-Z0-9]{6}$`. Supports **2 to 8 players** (`maxPlayers ∈ [2, 8]`, `playerCount ∈ [0, 8]`, `potEgp ∈ [0, 40000000]`). State transitions strictly follow `waiting -> countdown -> racing -> finished`, locking terminal state permanently except for admins. Empty/abandoned `waiting` rooms (`playerCount <= 1`) can be deleted cleanly.
7. **Persistent Room Participants (`/rooms/{roomId}/players/{playerId}`)**: Every joined racer stores exact car identity (`carId`, `colorHex`, optional `rimFinish`), grid slot (`slotIndex ∈ [0, 7]`), ready/bet/payout flags, full 80 km road coordinates (`x, z ∈ [-50000, 50000]`, `y ∈ [-500, 5000]`), wrapped `heading ∈ [-20, 20]`, `speedKmh ∈ [0, 650]`, full track `wpIndex ∈ [0, 500]`, finish state, optional `lastSeenMs`, and server timestamps. Requires a non-banned existing `playerAccounts/{playerId}` and an active parent room (`existsAfter`/`getAfter`).
8. **Legacy Private Profiles (`/users/{userId}`)**: Strictly owner-only (`request.auth.uid == userId`), `list` forbidden, immutable `createdAt`, no deletes.
9. **Admin Role Markers (`/admins/{userId}`)**: Read-only for the owning verified user, zero client writes.
10. **Server Timestamps**: All `createdAt`, `joinedAt`, and `updatedAt` fields must equal `request.time`.

## Dirty Dozen Malicious Payloads (All Must Return PERMISSION_DENIED)
1. Listing `/playerAccounts` as an unauthenticated client or non-admin user.
2. Creating `/playerAccounts/{id}` with shadow field `isAdmin: true` or `moneyEgp: 99999999` as a non-admin.
3. Self-unbanning, modifying `banReason`, or bumping `adminMoneySeq` on `/playerAccounts/{id}`.
4. Writing `/gameConfig/live` as a non-admin or listing `/gameConfig`.
5. Creating a room with `status: "finished"` or `playerCount: 5` on create.
6. Creating a room with a malformed `hostUid`, non-existent player account, or banned player account.
7. Accessing/updating a room with a malformed room ID (`bad!id` or 200-char string).
8. Modifying `winnerUid` or `status` on an already `finished` room as a non-admin.
9. Transitioning a room from `waiting` to `countdown` with fewer than 2 players.
10. Creating `/rooms/{roomId}/players/{id}` for a non-existent/banned account or orphan non-existent room.
11. Updating a room player's telemetry with shadow field `betPaid: true` / `payoutClaimed: true` or out-of-bounds `x: 999999`.
12. Sending a self-invite (`fromUid == toUid`), inviting into a missing/started room, or spoofing admin email with `email_verified: false`.
